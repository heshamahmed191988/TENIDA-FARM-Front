import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpResponse } from '@angular/common/http';
import { ToastrService } from 'ngx-toastr';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { FinanceStateService } from '../../../core/services/finance-state.service';
import { BackupInfo, RestoreResult } from '../../../core/models/models';
import { apiError, downloadBlob } from '../../../core/utils/format';
import { FORMAT_PIPES } from '../../../shared/components/pipes/formatting.pipe';

/** Word the admin must type before a restore — the server checks it too (BackupController.ConfirmWord). */
const CONFIRM_WORD = 'استعادة';

/**
 * Admin-only: download a full backup (Excel / SQL) and restore from an Excel backup.
 * The restore replaces ALL farm data (user accounts are kept) and the server saves the current data first.
 */
@Component({
  selector: 'app-backup-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, ...FORMAT_PIPES],
  styles: [`
    .bk-actions { display:flex; gap:.6rem; flex-wrap:wrap; align-items:center; }
    .bk-tables { display:grid; grid-template-columns:repeat(auto-fill,minmax(210px,1fr)); gap:.4rem .9rem; margin:.9rem 0 0; font-size:.8rem; }
    .bk-tables div { display:flex; justify-content:space-between; gap:.5rem; padding:.3rem .55rem; border-radius:6px; background:var(--overlay-1); }
    .danger-box { padding:.8rem 1rem; border-radius:10px; background:rgba(244,67,54,.08); border:1px solid rgba(244,67,54,.35);
      color:var(--c-neg); font-size:.84rem; line-height:1.8; }
    .danger-box ul { margin:.3rem 1.2rem 0 0; }
    .step { display:flex; gap:.7rem; align-items:flex-start; margin-top:1rem; }
    .step .n { width:26px; height:26px; flex-shrink:0; border-radius:50%; display:flex; align-items:center; justify-content:center;
      background:var(--primary); color:#fff; font-weight:800; font-size:.8rem; }
    .step .body { flex:1; min-width:0; }
    .confirm-input { max-width:220px; }
    .result-ok { padding:.8rem 1rem; border-radius:10px; background:rgba(76,175,80,.1); border:1px solid rgba(76,175,80,.35); font-size:.85rem; }
  `],
  template: `
<div class="card mb-3" *ngIf="auth.isAdminUser()">
  <div class="card-header">
    <h3>💾 النسخ الاحتياطي والاستعادة</h3>
    <span class="badge badge-danger">لمدير النظام فقط</span>
  </div>
  <div class="card-body">
    <p class="text-sm text-muted mb-2">
      نسخة كاملة من كل بيانات النظام: دفتر اليومية، المساهمون، الموظفون، القوائم، المحاصيل والدورات، الأصول والإعدادات.
      حسابات المستخدمين وملفات المستندات (الصور / PDF) ليست داخل النسخة.
    </p>
    <div class="bk-actions">
      <button class="btn btn-primary" (click)="download('excel')" [disabled]="busy()">
        {{ busy() === 'excel' ? 'جاري التجهيز...' : '⬇ نسخة احتياطية (Excel)' }}</button>
      <button class="btn btn-ghost" (click)="download('sql')" [disabled]="busy()" title="سكريبت SQL للاستعادة من خلال SQL Server Management Studio">
        {{ busy() === 'sql' ? 'جاري التجهيز...' : '⬇ نسخة احتياطية (SQL)' }}</button>
      <span class="flex-1"></span>
      <button class="btn btn-danger" (click)="openRestore()" [disabled]="busy()">⬆ استعادة من نسخة احتياطية</button>
    </div>
    <div class="bk-tables" *ngIf="info() as i">
      <div *ngFor="let t of i.tables"><span>{{ t.nameAr }}</span><b>{{ t.rows | egp:'plain' }}</b></div>
      <div><span class="fw-bold">الإجمالي</span><b>{{ i.totalRows | egp:'plain' }} صف</b></div>
    </div>
    <div class="field-hint mt-1">
      ملف Excel: ورقة لكل جدول ويُستخدم للاستعادة من هنا • ملف SQL: للاستعادة بواسطة مختص من SQL Server Management Studio.
    </div>
  </div>
</div>

<!-- Restore dialog -->
<div class="modal-overlay" *ngIf="restoreOpen()" (click)="closeRestore()">
  <div class="modal lg" (click)="$event.stopPropagation()">
    <div class="modal-header">
      <h3>⬆ استعادة البيانات من نسخة احتياطية</h3>
      <button class="close-btn" (click)="closeRestore()" [disabled]="restoring()">✕</button>
    </div>
    <div class="modal-body">
      <ng-container *ngIf="!result(); else done">
        <div class="danger-box">
          <b>⚠ تنبيه مهم — هذه العملية تستبدل كل بيانات النظام الحالية ببيانات ملف النسخة:</b>
          <ul>
            <li>كل الحركات والمساهمات والمحاصيل والإعدادات الحالية تُستبدل بما في الملف.</li>
            <li>أي شيء أُضيف بعد تاريخ النسخة سيختفي.</li>
            <li>حسابات المستخدمين وكلمات المرور لا تتغير، وملفات المستندات لا تُحذف.</li>
            <li>قبل الاستعادة يحفظ النظام تلقائياً نسخة من البيانات الحالية على الخادم، والعملية كلها تتم مرة واحدة: إن حدث خطأ لا يتغير شيء.</li>
          </ul>
        </div>

        <div class="step">
          <span class="n">١</span>
          <div class="body">
            <div class="fw-bold mb-1">احتفظ بنسخة من البيانات الحالية (مستحسن)</div>
            <button class="btn btn-ghost btn-sm" (click)="download('excel')" [disabled]="busy() || restoring()">
              {{ busy() === 'excel' ? 'جاري التجهيز...' : '⬇ تنزيل نسخة من البيانات الحالية' }}</button>
          </div>
        </div>

        <div class="step">
          <span class="n">٢</span>
          <div class="body">
            <div class="fw-bold mb-1">اختر ملف النسخة الاحتياطية (Excel)</div>
            <input type="file" class="form-control" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                   (change)="pick($event)" [disabled]="restoring()">
            <div class="field-hint" *ngIf="file() as f">{{ f.name }} — {{ (f.size / 1024 / 1024) | egp:'plain' }} ميجابايت</div>
          </div>
        </div>

        <div class="step">
          <span class="n">٣</span>
          <div class="body">
            <div class="fw-bold mb-1">للتأكيد اكتب كلمة «{{ confirmWord }}»</div>
            <input class="form-control confirm-input" [(ngModel)]="confirmText" [placeholder]="confirmWord" [disabled]="restoring()">
          </div>
        </div>

        <div class="info-banner mt-2" *ngIf="error()" style="background:rgba(244,67,54,.08);border-color:rgba(244,67,54,.35);color:var(--c-neg);white-space:pre-line">
          {{ error() }}
        </div>
      </ng-container>

      <ng-template #done>
        <div class="result-ok" *ngIf="result() as r">
          <div class="fw-bold mb-1">✅ تمت استعادة البيانات بنجاح</div>
          <div>النسخة المستعادة بتاريخ: <b>{{ r.backupCreatedAtUtc | arDate }}</b> — {{ r.totalRows | egp:'plain' }} صف</div>
          <div>رصيد الخزينة بعد الاستعادة: <b>{{ r.currentBalance | egp }}</b></div>
          <div class="text-sm text-muted mt-1">نسخة البيانات السابقة محفوظة على الخادم باسم: <code>{{ r.safetyBackupFile }}</code></div>
        </div>
        <div class="bk-tables" *ngIf="result() as r">
          <div *ngFor="let t of r.tables"><span>{{ t.nameAr }}</span><b>{{ t.rows | egp:'plain' }}</b></div>
        </div>
      </ng-template>
    </div>
    <div class="modal-footer">
      <ng-container *ngIf="!result(); else closeOnly">
        <button class="btn btn-ghost" (click)="closeRestore()" [disabled]="restoring()">إلغاء</button>
        <button class="btn btn-danger" (click)="restore()" [disabled]="!canRestore()">
          {{ restoring() ? 'جاري الاستعادة... لا تغلق الصفحة' : '⬆ استعادة البيانات' }}</button>
      </ng-container>
      <ng-template #closeOnly><button class="btn btn-primary" (click)="closeRestore()">تم</button></ng-template>
    </div>
  </div>
</div>
`,
})
export class BackupPanelComponent implements OnInit {
  private api = inject(ApiService);
  private toastr = inject(ToastrService);
  private state = inject(FinanceStateService);
  auth = inject(AuthService);

  readonly confirmWord = CONFIRM_WORD;
  info = signal<BackupInfo | null>(null);
  busy = signal<'excel' | 'sql' | null>(null);

  restoreOpen = signal(false);
  restoring = signal(false);
  file = signal<File | null>(null);
  confirmText = '';
  error = signal<string | null>(null);
  result = signal<RestoreResult | null>(null);
  canRestore = () => !!this.file() && this.confirmText.trim() === CONFIRM_WORD && !this.restoring() && !this.busy();

  ngOnInit() {
    if (this.auth.isAdminUser()) this.loadInfo();
  }

  private loadInfo() {
    this.api.backupInfo().subscribe({ next: i => this.info.set(i), error: () => {} });
  }

  download(kind: 'excel' | 'sql') {
    this.busy.set(kind);
    this.api.downloadBackup(kind).subscribe({
      next: res => {
        this.busy.set(null);
        downloadBlob(res.body!, fileName(res) ?? `tenida-backup.${kind === 'excel' ? 'xlsx' : 'sql'}`);
        this.toastr.success(kind === 'excel' ? 'تم تنزيل النسخة الاحتياطية (Excel)' : 'تم تنزيل النسخة الاحتياطية (SQL)');
      },
      error: async e => {
        this.busy.set(null);
        this.toastr.error(await blobError(e, 'تعذر تجهيز النسخة الاحتياطية'));
      }
    });
  }

  openRestore() {
    this.file.set(null); this.confirmText = ''; this.error.set(null); this.result.set(null);
    this.restoreOpen.set(true);
  }

  closeRestore() {
    if (this.restoring()) return;
    this.restoreOpen.set(false);
  }

  pick(ev: Event) {
    const input = ev.target as HTMLInputElement;
    this.file.set(input.files?.[0] ?? null);
    this.error.set(null);
  }

  restore() {
    const f = this.file();
    if (!f || !this.canRestore()) return;
    this.restoring.set(true);
    this.error.set(null);
    this.api.restoreBackup(f, this.confirmText.trim()).subscribe({
      next: r => {
        this.restoring.set(false);
        this.result.set(r);
        this.toastr.success('تمت استعادة البيانات');
        this.state.changed({ lookups: true });   // balance + cached lists come from the restored data
        this.loadInfo();
      },
      error: e => {
        this.restoring.set(false);
        this.error.set(apiError(e, 'تعذرت الاستعادة — لم يتغير أي شيء'));
      }
    });
  }
}

/** File name from Content-Disposition (handles RFC 5987 «filename*=UTF-8''…»). */
function fileName(res: HttpResponse<Blob>): string | null {
  const cd = res.headers.get('Content-Disposition') ?? '';
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  if (star) return decodeURIComponent(star[1]);
  const plain = /filename="?([^";]+)"?/i.exec(cd);
  return plain ? plain[1] : null;
}

/** Error responses of blob requests arrive as Blob — read the JSON message out of it. */
async function blobError(e: any, fallback: string): Promise<string> {
  try {
    if (e?.error instanceof Blob) return JSON.parse(await e.error.text())?.message || fallback;
  } catch { /* not JSON */ }
  return apiError(e, fallback);
}
