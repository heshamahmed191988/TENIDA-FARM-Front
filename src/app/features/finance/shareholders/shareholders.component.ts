import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { FinanceStateService } from '../../../core/services/finance-state.service';
import { JournalEntry, ShareholderPosition, ShareholdersOverview } from '../../../core/models/models';
import { apiError, todayIso, yearLabel } from '../../../core/utils/format';
import { FORMAT_PIPES } from '../../../shared/components/pipes/formatting.pipe';
import { AttachmentUploaderComponent } from '../../../shared/components/attachments/attachment-uploader.component';

/**
 * «المساهمين» — what each partner actually paid: SAR (each contribution's riyal amount) and the EGP received into the
 * treasury, with the effective rate and each partner's share of all contributions. No target / schedule tracking.
 */
@Component({
  selector: 'app-finance-shareholders',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, RouterLink, AttachmentUploaderComponent, ...FORMAT_PIPES],
  templateUrl: './shareholders.component.html',
  styles: [`
    .sh-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(300px,1fr)); gap:1.1rem; }
    .sh-card { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius); padding:1.15rem 1.25rem; display:flex; flex-direction:column; gap:.85rem; transition:var(--tr); }
    .sh-card:hover { transform:translateY(-2px); box-shadow:var(--shadow); }
    .sh-top { display:flex; align-items:center; gap:.8rem; }
    .sh-top h3 { font-size:1rem; }
    .sh-figs { display:grid; grid-template-columns:repeat(3,1fr); gap:.5rem; }
    .sh-figs > div { background:var(--overlay-1); border:1px solid var(--border-light); border-radius:8px; padding:.5rem .6rem; }
    .sh-figs .l { font-size:.68rem; color:var(--text-muted); }
    .sh-figs .v { font-size:.88rem; font-weight:800; font-variant-numeric:tabular-nums; }
    .sh-figs .v .u { font-size:.62rem; font-weight:600; color:var(--text-muted); }
    .founding { margin-top:.55rem; padding:.4rem .65rem; border-radius:8px; font-size:.78rem; color:var(--text-secondary);
      background:var(--overlay-1); border:1px dashed var(--border-light); }
    .founding b { color:var(--text-primary); font-variant-numeric:tabular-nums; }
    .sh-egp { display:flex; justify-content:space-between; gap:.5rem; font-size:.75rem; color:var(--text-muted); }
    .sh-egp b { color:var(--text-secondary); font-variant-numeric:tabular-nums; }
    .rate-box { display:flex; justify-content:space-between; align-items:center; gap:.75rem; padding:.6rem .85rem; border-radius:8px;
      background:rgba(200,168,75,.08); border:1px solid rgba(200,168,75,.25); font-size:.85rem; }
    .rate-box b { color:var(--secondary-light); }
  `]
})
export class ShareholdersComponent implements OnInit {
  private api = inject(ApiService);
  private toastr = inject(ToastrService);
  private fb = inject(FormBuilder);
  auth = inject(AuthService);
  state = inject(FinanceStateService);

  data = signal<ShareholdersOverview | null>(null);
  loading = signal(true);
  saving = signal(false);
  attachmentIds: string[] = [];
  uploading = signal(false);
  submitted = signal(false);

  detail = signal<ShareholderPosition | null>(null);
  detailContributions = signal<JournalEntry[] | null>(null);
  contributeFor = signal<ShareholderPosition | null>(null);
  editProfile = signal<ShareholderPosition | null>(null);

  yearLabel = yearLabel;
  today = todayIso();

  contributionForm = this.fb.group({
    date: [todayIso(), Validators.required],
    amountSar: [null as number | null, [Validators.required, Validators.min(1)]],
    amount: [null as number | null, [Validators.required, Validators.min(1)]],
    description: [''],
    paymentMethodId: [''],
    documentNumber: [''],
    notes: [''],
  });

  profileForm = this.fb.group({
    nameAr: ['', Validators.required],
    nameEn: [''],
    ownershipPercentage: [25, [Validators.required, Validators.min(0), Validators.max(100)]],
    phoneWhatsApp: [''],
    email: [''],
  });

  ngOnInit() {
    this.state.loadLookups().subscribe();
    this.state.loadSettings();
    this.load();
  }

  load(reopenId?: string) {
    this.loading.set(true);
    this.api.getShareholders().subscribe({
      next: d => {
        this.data.set(d);
        this.loading.set(false);
        if (reopenId) this.openDetail(d.shareholders.find(s => s.id === reopenId) ?? null);
      },
      error: e => { this.loading.set(false); this.toastr.error(apiError(e, 'تعذر تحميل بيانات المساهمين')); }
    });
  }

  /** Statement: position + the shareholder's contribution movements (SAR and EGP). */
  openDetail(sh: ShareholderPosition | null) {
    this.detail.set(sh);
    this.detailContributions.set(null);
    if (!sh) return;
    this.api.queryJournal({ shareholderId: sh.id, pageSize: 200, sort: 'asc' }).subscribe({
      next: r => { if (this.detail()?.id === sh.id) this.detailContributions.set(r.items); },
      error: () => this.detailContributions.set([]),
    });
  }

  /** EGP per SAR of one movement. */
  rateOf(e: JournalEntry) { return e.amountSar ? e.amount / e.amountSar : null; }

  /** Live rate in the contribution form. */
  formRate() {
    const v = this.contributionForm.getRawValue();
    const sar = Number(v.amountSar), egp = Number(v.amount);
    return sar > 0 && egp > 0 ? egp / sar : null;
  }

  paidIn(sh: ShareholderPosition, year: number) { return sh.paidByYear.find(y => y.year === year)?.amount ?? 0; }
  paidInYear(year: number) { return (this.data()?.shareholders ?? []).reduce((a, s) => a + this.paidIn(s, year), 0); }
  paidEgpIn(sh: ShareholderPosition, year: number) { return sh.paidEgpByYear.find(y => y.year === year)?.amount ?? 0; }
  paidEgpInYear(year: number) { return (this.data()?.shareholders ?? []).reduce((a, s) => a + this.paidEgpIn(s, year), 0); }

  initial(name: string) {
    const parts = name.replace('م/', '').trim().split(/\s+/);
    return (parts[parts.length - 1] || name).charAt(0);
  }

  // ── Contribution ──────────────────────────────────────────────
  openContribution(sh: ShareholderPosition) {
    this.contributionForm.reset({
      date: todayIso(), amountSar: null, amount: null, description: '', paymentMethodId: '', documentNumber: '', notes: '',
    });
    this.attachmentIds = [];
    this.submitted.set(false);
    this.contributeFor.set(sh);
  }

  saveContribution() {
    const sh = this.contributeFor();
    this.submitted.set(true);
    if (!sh || this.contributionForm.invalid) { this.contributionForm.markAllAsTouched(); return; }
    if (this.uploading()) { this.toastr.info('انتظر حتى يكتمل رفع المستندات'); return; }
    if (this.state.requireAttachments() && !this.attachmentIds.length) { this.toastr.warning('أرفق إثبات التحويل / الإيصال'); return; }
    const v = this.contributionForm.getRawValue();
    this.saving.set(true);
    this.api.addContribution(sh.id, {
      date: v.date!, amountSar: Number(v.amountSar), amount: Number(v.amount), description: v.description || null,
      paymentMethodId: v.paymentMethodId || null, documentNumber: v.documentNumber || null, notes: v.notes || null,
      attachmentIds: this.attachmentIds,
    }).subscribe({
      next: () => {
        this.saving.set(false);
        this.contributeFor.set(null);
        this.toastr.success(`تم تسجيل مساهمة ${sh.nameAr} في دفتر اليومية`);
        this.state.changed();
        this.load(this.detail()?.id);
      },
      error: e => { this.saving.set(false); this.toastr.error(apiError(e, 'تعذر تسجيل المساهمة')); }
    });
  }

  // ── Profile (admin) ───────────────────────────────────────────
  openProfile(sh: ShareholderPosition) {
    this.profileForm.reset({
      nameAr: sh.nameAr, nameEn: sh.nameEn, ownershipPercentage: sh.ownershipPercentage,
      phoneWhatsApp: sh.phoneWhatsApp ?? '', email: sh.email ?? '',
    });
    this.editProfile.set(sh);
  }

  saveProfile() {
    const sh = this.editProfile();
    if (!sh || this.profileForm.invalid) { this.profileForm.markAllAsTouched(); return; }
    const v = this.profileForm.getRawValue();
    this.saving.set(true);
    this.api.updateShareholder(sh.id, {
      nameAr: v.nameAr!, nameEn: v.nameEn || null, ownershipPercentage: Number(v.ownershipPercentage),
      phoneWhatsApp: v.phoneWhatsApp || null, email: v.email || null,
    }).subscribe({
      next: () => {
        this.saving.set(false);
        this.editProfile.set(null);
        this.toastr.success('تم تحديث بيانات المساهم');
        this.state.changed({ lookups: true });
        this.load(this.detail()?.id);
      },
      error: e => { this.saving.set(false); this.toastr.error(apiError(e, 'تعذر الحفظ')); }
    });
  }
}
