import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { CROP_COLOR, CROP_ICON, CropCycle, CropDetail, CropSummary } from '../../../core/models/models';
import { apiError, yearLabel } from '../../../core/utils/format';
import { FORMAT_PIPES } from '../../../shared/components/pipes/formatting.pipe';
import { CYCLE_HELP, cycleDays, cycleYear, harvestTotals, harvestValue } from '../shared/cycle-utils';
import { CropDialogComponent } from '../shared/crop-dialog.component';
import { CycleDialogComponent } from '../shared/cycle-dialog.component';
import { HarvestDialogComponent } from '../shared/harvest-dialog.component';
import { EndCycleDialogComponent } from '../shared/end-cycle-dialog.component';
import { CyclePhotosComponent } from '../cycle-photos/cycle-photos.component';

/**
 * Crop page (/agriculture/:id): every cycle of the crop — running ones first, then previous cycles grouped by
 * season year (a year can hold several cycles of the same crop) — with dates, area, harvest records and actions.
 */
@Component({
  selector: 'app-crop-detail',
  standalone: true,
  imports: [CommonModule, RouterLink, ...FORMAT_PIPES,
            CropDialogComponent, CycleDialogComponent, HarvestDialogComponent, EndCycleDialogComponent, CyclePhotosComponent],
  templateUrl: './crop-detail.component.html',
  styleUrls: ['./crop-detail.component.scss'],
})
export class CropDetailComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private api = inject(ApiService);
  private toastr = inject(ToastrService);
  auth = inject(AuthService);

  detail = signal<CropDetail | null>(null);
  allCrops = signal<CropSummary[]>([]);
  loading = signal(true);
  notFound = signal(false);
  showHelp = signal(true);
  /** null = all years. */
  yearFilter = signal<number | null>(null);

  // dialogs
  editingCrop = signal(false);
  cycleDialog = signal<{ cycle: CropCycle | null } | null>(null);
  harvestFor = signal<CropCycle | null>(null);
  endFor = signal<CropCycle | null>(null);

  readonly help = CYCLE_HELP;
  yearLabel = yearLabel;
  harvestTotals = harvestTotals;
  harvestValue = harvestValue;
  cycleDays = cycleDays;
  canEdit = computed(() => this.auth.hasRole('Admin', 'FieldSupervisor'));
  isAdmin = computed(() => this.auth.hasRole('Admin'));

  running = computed(() => (this.detail()?.cycles ?? []).filter(c => !c.isCompleted)
    .sort((a, b) => a.plantingDate.localeCompare(b.plantingDate)));
  finished = computed(() => (this.detail()?.cycles ?? []).filter(c => c.isCompleted));
  /** Years that have at least one cycle (newest first) — used for the filter chips. */
  years = computed(() => [...new Set((this.detail()?.cycles ?? []).map(cycleYear))].sort((a, b) => b - a));
  /** Previous cycles grouped by season year, newest first. */
  finishedByYear = computed(() => {
    const y = this.yearFilter();
    const groups = new Map<number, CropCycle[]>();
    this.finished().filter(c => y === null || cycleYear(c) === y)
      .sort((a, b) => b.plantingDate.localeCompare(a.plantingDate))
      .forEach(c => groups.set(cycleYear(c), [...(groups.get(cycleYear(c)) ?? []), c]));
    return [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([year, cycles]) => ({ year, cycles }));
  });
  runningInYear = (year: number) => this.running().filter(c => cycleYear(c) === year).length;
  currentYearArea = computed(() => {
    const y = new Date().getFullYear();
    return (this.detail()?.cycles ?? []).filter(c => cycleYear(c) === y).reduce((a, c) => a + c.areaFeddan, 0);
  });

  ngOnInit() {
    this.route.paramMap.subscribe(p => this.load(p.get('id')!));
  }

  load(id = this.detail()?.crop.id) {
    if (!id) return;
    this.loading.set(true);
    this.api.getCrop(id).subscribe({
      next: d => { this.detail.set(d); this.loading.set(false); this.notFound.set(false); },
      error: e => {
        this.loading.set(false);
        if (e?.status === 404) this.notFound.set(true); else this.toastr.error(apiError(e, 'تعذر تحميل بيانات المحصول'));
      }
    });
  }

  icon() { return CROP_ICON[this.detail()?.crop.cropType ?? 'Other'] ?? '🌱'; }
  color() { return CROP_COLOR[this.detail()?.crop.cropType ?? 'Other'] ?? '#4caf50'; }

  openEditCrop() {
    // all crops are needed so the form can hide activities linked to other crops
    this.api.getCrops().subscribe({ next: c => { this.allCrops.set(c); this.editingCrop.set(true); }, error: e => this.toastr.error(apiError(e)) });
  }

  afterChange() {
    this.editingCrop.set(false); this.cycleDialog.set(null); this.harvestFor.set(null); this.endFor.set(null);
    this.load();
  }

  reopen(c: CropCycle) {
    if (!confirm(`إعادة فتح الدورة «${c.cycleName}»؟\n${this.help.reopen.long}`)) return;
    this.api.reopenCycle(c.id).subscribe({
      next: () => { this.toastr.success('تمت إعادة فتح الدورة'); this.load(); },
      error: e => this.toastr.error(apiError(e))
    });
  }

  deleteCycle(c: CropCycle) {
    if (!confirm(`حذف الدورة «${c.cycleName}»؟ (متاح فقط لدورة أضيفت بالخطأ وليس عليها حصاد ولا حركات)`)) return;
    this.api.deleteCycle(c.id).subscribe({
      next: () => { this.toastr.success('تم حذف الدورة'); this.load(); },
      error: e => this.toastr.error(apiError(e, 'تعذر حذف الدورة'))
    });
  }

  /** Keeps the cycle's photo count in sync after uploads / deletes (no page reload). */
  photoCountChanged(cycleId: string, count: number) {
    const d = this.detail();
    if (!d) return;
    this.detail.set({ ...d, cycles: d.cycles.map(c => (c.id === cycleId ? { ...c, photoCount: count } : c)) });
  }

  trackCycle = (_: number, c: CropCycle) => c.id;

  deleteHarvest(id: string) {
    if (!confirm('حذف سجل الحصاد؟')) return;
    this.api.deleteHarvest(id).subscribe({
      next: () => { this.toastr.success('تم حذف سجل الحصاد'); this.load(); },
      error: e => this.toastr.error(apiError(e))
    });
  }
}
