import {
  AfterViewInit, Component, ElementRef, EventEmitter, HostListener, Input, OnDestroy, Output, ViewChild,
  computed, inject, signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpEventType } from '@angular/common/http';
import { ToastrService } from 'ngx-toastr';
import { Subscription } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import {
  CROP_STAGES, CROP_STAGE_AR, CROP_STAGE_ICON, CropCycle, CropPhoto, CropPhotoFilter, CropStage,
} from '../../../core/models/models';
import { apiError, downloadBlob, fmtBytes, todayIso } from '../../../core/utils/format';
import { preparePhoto } from '../../../core/utils/image-prep';
import { FORMAT_PIPES } from '../../../shared/components/pipes/formatting.pipe';

interface UploadItem {
  key: number; file: File; status: 'waiting' | 'preparing' | 'uploading' | 'done' | 'error';
  progress: number; error?: string;
}
interface StageGroup { stage: CropStage; items: CropPhoto[]; }

const PAGE = 48;
const PARALLEL_UPLOADS = 2;

/**
 * Field photos of one crop cycle — a timeline from land preparation (التصليح) to harvest.
 *
 * Performance: nothing is requested until the section is opened and on screen; the grid shows small previews
 * with native lazy loading (signed URLs → the browser caches them); pages of 48 load while scrolling; uploads are
 * resized in the browser and sent two at a time. Old photos can be exported to ZIP and then removed from the server.
 */
@Component({
  selector: 'app-cycle-photos',
  standalone: true,
  imports: [CommonModule, FormsModule, ...FORMAT_PIPES],
  templateUrl: './cycle-photos.component.html',
  styleUrls: ['./cycle-photos.component.scss'],
})
export class CyclePhotosComponent implements AfterViewInit, OnDestroy {
  @Input({ required: true }) cycle!: CropCycle;
  @Input() canEdit = false;
  @Input() isAdmin = false;
  /** Total photos of the cycle after a change (upload / delete). */
  @Output() countChange = new EventEmitter<number>();

  @ViewChild('sentinel') sentinel?: ElementRef<HTMLElement>;

  private api = inject(ApiService);
  private toastr = inject(ToastrService);
  private host = inject(ElementRef<HTMLElement>);

  readonly stages = CROP_STAGES;
  readonly stageAr = CROP_STAGE_AR;
  readonly stageIcon = CROP_STAGE_ICON;
  readonly today = todayIso();
  fmtBytes = fmtBytes;

  // ── gallery ──
  open = signal(false);
  private onScreen = signal(false);
  private loaded = false;
  /** True after the first page arrived (counts shown come from the server from then on). */
  loadedOnce = signal(false);
  items = signal<CropPhoto[]>([]);
  total = signal(0);
  totalBytes = signal(0);
  byStage = signal<{ stage: CropStage; count: number }[]>([]);
  stageFilter = signal<CropStage | null>(null);
  loading = signal(false);
  broken = signal<Set<string>>(new Set());
  cycleCount = computed(() => this.byStage().reduce((a, s) => a + s.count, 0));
  hasMore = computed(() => this.items().length < this.total());
  /** Consecutive photos of the same stage (list is ordered by stage, then date). */
  groups = computed<StageGroup[]>(() => {
    const out: StageGroup[] = [];
    for (const p of this.items()) {
      const last = out[out.length - 1];
      if (last && last.stage === p.stage) last.items.push(p); else out.push({ stage: p.stage, items: [p] });
    }
    return out;
  });
  stageCount = (s: CropStage) => this.byStage().find(x => x.stage === s)?.count ?? 0;

  // ── selection ──
  selectMode = signal(false);
  selected = signal<Set<string>>(new Set());

  // ── viewer ──
  viewIndex = signal<number | null>(null);
  current = computed(() => { const i = this.viewIndex(); return i === null ? null : this.items()[i] ?? null; });
  editing = signal(false);
  editModel: { stage: CropStage; takenOn: string; caption: string } = { stage: 'Other', takenOn: '', caption: '' };
  private touchX: number | null = null;

  // ── upload ──
  pending = signal<File[] | null>(null);
  pendingPreviews = signal<string[]>([]);
  uploadStage: CropStage | 'auto' = 'auto';
  uploadCaption = '';
  queue = signal<UploadItem[]>([]);
  uploading = computed(() => this.queue().some(q => q.status === 'waiting' || q.status === 'preparing' || q.status === 'uploading'));
  queueDone = computed(() => this.queue().filter(q => q.status === 'done').length);
  queueFailed = computed(() => this.queue().filter(q => q.status === 'error').length);
  dragOver = signal(false);
  private seq = 0;
  private uploadSubs = new Set<Subscription>();

  // ── export / clean-up ──
  cleanup = signal(false);
  cleanFilter: CropPhotoFilter = { stage: null, from: null, to: null };
  cleanMatch = signal<{ count: number; bytes: number } | null>(null);
  exportProgress = signal<number | null>(null);
  exportedKey = signal<string | null>(null);
  confirmSaved = false;
  deleting = signal(false);
  private exportSub?: Subscription;

  private io?: IntersectionObserver;
  private moreIo?: IntersectionObserver;

  ngAfterViewInit() {
    const running = !this.cycle.isCompleted;
    if (running && (this.cycle.photoCount ?? 0) > 0) this.open.set(true);
    // load only when the section is actually on screen
    this.io = new IntersectionObserver(entries => {
      this.onScreen.set(entries.some(e => e.isIntersecting));
      this.maybeLoad();
    }, { rootMargin: '300px' });
    this.io.observe(this.host.nativeElement);
  }

  ngOnDestroy() {
    this.io?.disconnect();
    this.moreIo?.disconnect();
    this.exportSub?.unsubscribe();
    this.uploadSubs.forEach(s => s.unsubscribe());
    this.revokePreviews();
  }

  toggle() {
    this.open.set(!this.open());
    this.maybeLoad();
  }

  private maybeLoad() {
    if (this.open() && this.onScreen() && !this.loaded) { this.loaded = true; this.reload(); }
  }

  setStage(s: CropStage | null) {
    if (this.stageFilter() === s) return;
    this.stageFilter.set(s);
    this.reload();
  }

  reload() {
    this.items.set([]);
    this.selected.set(new Set());
    this.fetch(0);
  }

  loadMore() {
    if (!this.loading() && this.hasMore()) this.fetch(this.items().length);
  }

  private fetch(skip: number) {
    this.loading.set(true);
    this.api.getCyclePhotos(this.cycle.id, { stage: this.stageFilter() }, skip, PAGE).subscribe({
      next: page => {
        const known = new Set(this.items().map(i => i.id));
        this.items.set([...(skip ? this.items() : []), ...page.items.filter(i => skip === 0 || !known.has(i.id))]);
        this.total.set(page.total);
        this.totalBytes.set(page.totalBytes);
        this.byStage.set(page.byStage);
        this.loadedOnce.set(true);
        this.loading.set(false);
        queueMicrotask(() => this.watchSentinel());
      },
      error: e => { this.loading.set(false); this.toastr.error(apiError(e, 'تعذر تحميل الصور')); },
    });
  }

  /** Infinite scroll: the next page loads when the end of the grid comes near. */
  private watchSentinel() {
    this.moreIo?.disconnect();
    if (!this.sentinel || !this.hasMore()) return;
    this.moreIo = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) this.loadMore(); }, { rootMargin: '600px' });
    this.moreIo.observe(this.sentinel.nativeElement);
  }

  src(path: string) { return this.api.photoSrc(path); }
  onBroken(id: string) { this.broken.set(new Set(this.broken()).add(id)); }
  trackId = (_: number, p: CropPhoto) => p.id;

  // ── tiles / selection ─────────────────────────────────────────

  tileClick(p: CropPhoto) {
    if (this.selectMode()) { this.toggleSelect(p.id); return; }
    this.toastr.clear();   // toasts sit over the viewer's buttons
    this.viewIndex.set(this.items().indexOf(p));
    this.editing.set(false);
  }

  toggleSelect(id: string) {
    const s = new Set(this.selected());
    s.has(id) ? s.delete(id) : s.add(id);
    this.selected.set(s);
  }

  selectAllLoaded() { this.selected.set(new Set(this.items().map(i => i.id))); }

  exitSelect() { this.selectMode.set(false); this.selected.set(new Set()); }

  deleteSelected() {
    const ids = [...this.selected()];
    if (!ids.length) return;
    if (!confirm(`حذف ${ids.length} صورة نهائياً من الخادم؟\nلن يمكن استرجاعها — صدّرها أولاً إن أردت الاحتفاظ بنسخة.`)) return;
    this.api.deleteCropPhotos(ids).subscribe({
      next: r => { this.toastr.success(`تم حذف ${r.count} صورة (${fmtBytes(r.bytes)})`); this.exitSelect(); this.afterChange(); },
      error: e => this.toastr.error(apiError(e, 'تعذر حذف الصور')),
    });
  }

  // ── viewer ────────────────────────────────────────────────────

  closeViewer() { this.viewIndex.set(null); this.editing.set(false); }

  step(delta: number) {
    const i = this.viewIndex();
    if (i === null) return;
    const next = i + delta;
    if (next < 0) return;
    if (next >= this.items().length) { if (this.hasMore()) this.loadMore(); return; }
    this.viewIndex.set(next);
    this.editing.set(false);
    if (next >= this.items().length - 3) this.loadMore();   // keep a few photos ahead
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    if (this.viewIndex() === null || this.editing()) return;
    // RTL: the left arrow moves forward
    if (e.key === 'ArrowLeft') { this.step(1); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { this.step(-1); e.preventDefault(); }
    else if (e.key === 'Escape') this.closeViewer();
  }

  touchStart(e: TouchEvent) { this.touchX = e.touches[0]?.clientX ?? null; }
  touchEnd(e: TouchEvent) {
    if (this.touchX === null) return;
    const dx = (e.changedTouches[0]?.clientX ?? this.touchX) - this.touchX;
    this.touchX = null;
    if (Math.abs(dx) > 50) this.step(dx > 0 ? 1 : -1);   // RTL: swipe right = next
  }

  startEdit(p: CropPhoto) {
    this.editModel = { stage: p.stage, takenOn: p.takenOn.slice(0, 10), caption: p.caption ?? '' };
    this.editing.set(true);
  }

  saveEdit(p: CropPhoto) {
    if (!this.editModel.takenOn) { this.toastr.warning('اختر تاريخ الصورة'); return; }
    this.api.updateCropPhoto(p.id, {
      stage: this.editModel.stage, takenOn: this.editModel.takenOn, caption: this.editModel.caption.trim() || null,
    }).subscribe({
      next: u => {
        this.toastr.success('تم حفظ بيانات الصورة');
        this.editing.set(false);
        if (u.stage !== p.stage) { this.closeViewer(); this.reload(); return; }   // moves to another stage group
        this.items.set(this.items().map(i => (i.id === u.id ? u : i)));
      },
      error: e => this.toastr.error(apiError(e, 'تعذر حفظ بيانات الصورة')),
    });
  }

  deleteOne(p: CropPhoto) {
    if (!confirm('حذف هذه الصورة نهائياً من الخادم؟')) return;
    this.api.deleteCropPhotos([p.id]).subscribe({
      next: () => {
        this.toastr.success('تم حذف الصورة');
        const i = this.items().indexOf(p);
        this.items.set(this.items().filter(x => x.id !== p.id));
        this.total.set(this.total() - 1);
        this.totalBytes.set(Math.max(0, this.totalBytes() - p.sizeBytes));
        this.byStage.set(this.byStage().map(s => (s.stage === p.stage ? { ...s, count: s.count - 1 } : s)).filter(s => s.count > 0));
        this.countChange.emit(this.cycleCount());
        if (!this.items().length) this.closeViewer(); else this.viewIndex.set(Math.min(i, this.items().length - 1));
      },
      error: e => this.toastr.error(apiError(e, 'تعذر حذف الصورة')),
    });
  }

  downloadUrl(p: CropPhoto) { return this.src(p.url) + '&download=true'; }

  // ── upload ────────────────────────────────────────────────────

  pick(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = '';
    this.offer(files);
  }

  onDragOver(e: DragEvent) { if (!this.canEdit) return; e.preventDefault(); this.dragOver.set(true); }
  onDrop(e: DragEvent) {
    if (!this.canEdit) return;
    e.preventDefault();
    this.dragOver.set(false);
    this.offer(Array.from(e.dataTransfer?.files ?? []));
  }

  private offer(files: File[]) {
    const images = files.filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
    if (files.length && !images.length) { this.toastr.warning('اختر صوراً فقط (JPG / PNG / WEBP)'); return; }
    if (!images.length) return;
    this.revokePreviews();
    this.pendingPreviews.set(images.slice(0, 12).map(f => URL.createObjectURL(f)));
    this.uploadStage = 'auto';
    this.uploadCaption = '';
    this.pending.set(images);
  }

  cancelPending() { this.pending.set(null); this.revokePreviews(); }

  private revokePreviews() { this.pendingPreviews().forEach(u => URL.revokeObjectURL(u)); this.pendingPreviews.set([]); }

  startUpload() {
    const files = this.pending();
    if (!files?.length) return;
    const items: UploadItem[] = files.map(file => ({ key: ++this.seq, file, status: 'waiting', progress: 0 }));
    this.queue.set([...this.queue().filter(q => q.status !== 'done'), ...items]);
    this.cancelPending();
    this.open.set(true);
    for (let i = 0; i < PARALLEL_UPLOADS; i++) this.pump();
  }

  retryFailed() {
    this.queue.set(this.queue().map(q => (q.status === 'error' ? { ...q, status: 'waiting', progress: 0, error: undefined } : q)));
    for (let i = 0; i < PARALLEL_UPLOADS; i++) this.pump();
  }

  clearQueue() { this.queue.set(this.queue().filter(q => q.status !== 'done' && q.status !== 'error')); }

  private readonly stageForQueue = new Map<number, { stage: CropStage | 'auto'; caption: string }>();

  /** One worker: prepares (resize) and uploads the next waiting photo; two workers run side by side. */
  private async pump() {
    const item = this.queue().find(q => q.status === 'waiting');
    if (!item) { this.onQueueIdle(); return; }
    if (!this.stageForQueue.has(item.key)) this.stageForQueue.set(item.key, { stage: this.uploadStage, caption: this.uploadCaption });
    const meta = this.stageForQueue.get(item.key)!;
    this.patch(item.key, { status: 'preparing' });
    let prepared;
    try {
      prepared = await preparePhoto(item.file);
    } catch {
      this.patch(item.key, { status: 'error', error: 'تعذر قراءة الصورة (الصيغة غير مدعومة في هذا المتصفح)' });
      this.pump();
      return;
    }
    const form = new FormData();
    form.append('file', prepared.blob, prepared.name);
    form.append('thumb', prepared.thumb, 'thumb.jpg');
    form.append('stage', meta.stage === 'auto' ? this.guessStage(prepared.takenOn) : meta.stage);
    form.append('takenOn', prepared.takenOn > this.today ? this.today : prepared.takenOn);
    form.append('width', String(prepared.width));
    form.append('height', String(prepared.height));
    if (meta.caption.trim()) form.append('caption', meta.caption.trim());

    this.patch(item.key, { status: 'uploading', progress: 0 });
    const sub = this.api.uploadCyclePhoto(this.cycle.id, form).subscribe({
      next: ev => {
        if (ev.type === HttpEventType.UploadProgress && ev.total) this.patch(item.key, { progress: Math.round((ev.loaded / ev.total) * 100) });
        if (ev.type === HttpEventType.Response) { this.patch(item.key, { status: 'done', progress: 100 }); this.stageForQueue.delete(item.key); }
      },
      error: e => { this.uploadSubs.delete(sub); this.patch(item.key, { status: 'error', error: apiError(e, 'فشل الرفع') }); this.pump(); },
      complete: () => { this.uploadSubs.delete(sub); this.pump(); },
    });
    this.uploadSubs.add(sub);
  }

  private onQueueIdle() {
    if (this.uploading()) return;
    const done = this.queueDone();
    if (!done) return;
    const failed = this.queueFailed();
    if (failed) this.toastr.warning(`تم رفع ${done} صورة، وفشلت ${failed} — يمكنك إعادة المحاولة`);
    else this.toastr.success(`تم رفع ${done} صورة`);
    this.queue.set(this.queue().filter(q => q.status === 'error'));
    this.afterChange();
  }

  private patch(key: number, changes: Partial<UploadItem>) {
    this.queue.set(this.queue().map(q => (q.key === key ? { ...q, ...changes } : q)));
  }

  /** «تلقائي»: stage from the photo date compared with the cycle dates. */
  guessStage(day: string): CropStage {
    const planting = this.cycle.plantingDate.slice(0, 10);
    if (day < planting) return 'LandPreparation';
    const firstHarvest = this.cycle.harvests.map(h => h.harvestDate.slice(0, 10)).sort()[0];
    if (firstHarvest && day >= firstHarvest) return 'Harvest';
    const days = (Date.parse(day) - Date.parse(planting)) / 86_400_000;
    return days <= 14 ? 'Planting' : 'Growth';
  }

  private afterChange() {
    this.loaded = true;
    this.api.getCyclePhotos(this.cycle.id, {}, 0, 1).subscribe({
      next: p => this.countChange.emit(p.total),
      error: () => {},
    });
    this.reload();
  }

  // ── export / clean-up ─────────────────────────────────────────

  openCleanup() {
    this.cleanFilter = { stage: null, from: null, to: null };
    this.exportedKey.set(null);
    this.confirmSaved = false;
    this.cleanup.set(true);
    this.refreshMatch();
  }

  closeCleanup() {
    if (this.exportProgress() !== null || this.deleting()) return;
    this.cleanup.set(false);
  }

  private filterKey() { return JSON.stringify(this.cleanFilter); }

  refreshMatch() {
    this.confirmSaved = false;
    this.cleanMatch.set(null);
    this.api.getCyclePhotos(this.cycle.id, this.cleanFilter, 0, 1).subscribe({
      next: p => this.cleanMatch.set({ count: p.total, bytes: p.totalBytes }),
      error: e => this.toastr.error(apiError(e)),
    });
  }

  exportZip() {
    this.exportProgress.set(0);
    const key = this.filterKey();
    this.exportSub = this.api.exportCyclePhotos(this.cycle.id, this.cleanFilter).subscribe({
      next: ev => {
        if (ev.type === HttpEventType.DownloadProgress) this.exportProgress.set(ev.total ? Math.round((ev.loaded / ev.total) * 100) : 0);
        if (ev.type === HttpEventType.Response && ev.body) {
          downloadBlob(ev.body, this.zipName(ev.headers.get('content-disposition')));
          this.exportProgress.set(null);
          this.exportedKey.set(key);
          this.toastr.success('تم تنزيل ملف الصور — احفظه في مكان آمن');
        }
      },
      error: e => { this.exportProgress.set(null); this.toastr.error(apiError(e, 'تعذر تصدير الصور')); },
    });
  }

  private zipName(disposition: string | null) {
    const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? '');
    if (star) { try { return decodeURIComponent(star[1]); } catch { /* fall through */ } }
    const plain = /filename="?([^";]+)"?/i.exec(disposition ?? '');
    return plain?.[1] ?? `صور ${this.cycle.cycleName}.zip`;
  }

  exportedCurrent() { return this.exportedKey() === this.filterKey(); }

  purge() {
    const m = this.cleanMatch();
    if (!m?.count || !this.exportedCurrent() || !this.confirmSaved) return;
    if (!confirm(`حذف ${m.count} صورة (${fmtBytes(m.bytes)}) نهائياً من الخادم؟`)) return;
    this.deleting.set(true);
    this.api.purgeCyclePhotos(this.cycle.id, this.cleanFilter).subscribe({
      next: r => {
        this.deleting.set(false);
        this.toastr.success(`تم حذف ${r.count} صورة وتوفير ${fmtBytes(r.bytes)}`);
        this.cleanup.set(false);
        this.afterChange();
      },
      error: e => { this.deleting.set(false); this.toastr.error(apiError(e, 'تعذر حذف الصور')); },
    });
  }
}
