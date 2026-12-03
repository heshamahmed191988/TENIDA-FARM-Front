import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { Subject, debounceTime } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { FinanceStateService } from '../../../core/services/finance-state.service';
import { CycleOption, JournalEntry, JournalQuery, JournalQueryResult, LookupBundle, TransactionType } from '../../../core/models/models';
import { apiError, downloadBlob, fmtDateTimeParts, todayIso } from '../../../core/utils/format';
import { FORMAT_PIPES } from '../../../shared/components/pipes/formatting.pipe';
import { EntryFormComponent } from '../shared/entry-form.component';
import { AttachmentViewerComponent } from '../../../shared/components/attachments/attachment-viewer.component';

interface Filters {
  search: string; from: string; to: string; type: TransactionType | '';
  itemId: string; activityId: string; party: string; paymentMethodId: string;
  proof: '' | 'with' | 'without';
  /** '' = all · CYCLE_NONE = general only · CYCLE_ANY = linked to any cycle · otherwise a cycle id. */
  cycle: string;
}
const EMPTY: Filters = { search: '', from: '', to: '', type: '', itemId: '', activityId: '', party: '', paymentMethodId: '', proof: '', cycle: '' };
export const CYCLE_NONE = 'none';
export const CYCLE_ANY = 'any';

@Component({
  selector: 'app-journal',
  standalone: true,
  imports: [CommonModule, FormsModule, EntryFormComponent, AttachmentViewerComponent, ...FORMAT_PIPES],
  templateUrl: './journal.component.html',
  styles: [`
    .audit-col { white-space: nowrap; }
    .audit-date { font-size: .78rem; color: var(--text-secondary); }

    .desc-cell { min-width: 200px; }
    .party-cell { white-space: nowrap; }
    /* laptops / normal monitors: fit the 16 columns without losing information (the full layout needs ~1800px) */
    @media (max-width: 1800px) {
      .j-table table.tbl thead th, .j-table table.tbl tbody td { padding: .55rem .45rem; }
      .j-table .desc-cell { min-width: 150px; }
      .j-table .badge-warning { font-size: .68rem; padding: .15rem .45rem; }
    }
    @media (max-width: 1540px) {
      .j-table .col-type { display: none; }      /* type is already shown by the وارد / منصرف amount column */
      .j-table th.audit-col { white-space: normal; line-height: 1.3; min-width: 52px; }
      .j-table td.audit-col:not(.audit-date) { white-space: normal; min-width: 60px; line-height: 1.35; }
      .j-table .badge-warning { white-space: normal; line-height: 1.25; text-align: center; }
    }
    @media (max-width: 1440px) {
      .j-table .party-cell { white-space: normal; }
      .j-table .desc-cell { min-width: 130px; }
    }

    /* expanded row: details that are not in the columns; stays inside the visible width even if the table scrolls */
    .j-table { container-type: inline-size; }
    .detail-row > td { padding: 0 !important; background: var(--overlay-1); }
    .j-detail { position: sticky; inset-inline-start: 0; width: calc(100cqi - 2px); box-sizing: border-box;
      display: flex; flex-wrap: wrap; gap: .5rem; padding: .7rem .9rem; }
    .jd { display: flex; flex-direction: column; gap: .15rem; padding: .45rem .7rem; min-width: 150px;
      border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border-light); font-size: .84rem; }
    .jd .l { font-size: .7rem; color: var(--text-muted); }
    .jd.wide { flex: 1 1 100%; }

    /* phones: cards instead of the wide table */
    .j-cards { display: none; }
    @media (max-width: 768px) {
      .j-table { display: none; }
      .j-cards { display: flex; flex-direction: column; gap: .7rem; padding: .75rem; }
    }
    .j-card { border: 1px solid var(--border); border-radius: 12px; background: var(--overlay-1); padding: .8rem .9rem;
      border-inline-start: 4px solid var(--border); min-width: 0; }
    .j-card.in  { border-inline-start-color: var(--c-pos); }
    .j-card.out { border-inline-start-color: var(--c-neg); }
    .j-top { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
    .j-date { font-size: .8rem; color: var(--text-secondary); font-weight: 600; }
    .j-seq { font-size: .72rem; color: var(--text-muted); }
    .j-amount { margin-inline-start: auto; font-weight: 800; font-size: 1.05rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .j-desc { font-weight: 700; font-size: .92rem; margin: .45rem 0 .35rem; overflow-wrap: anywhere; }
    .j-tags { display: flex; gap: .35rem; flex-wrap: wrap; }
    .j-tags .chip { font-size: .72rem; max-width: 100%; white-space: normal; }
    .j-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .45rem .8rem; margin-top: .6rem; font-size: .82rem; }
    .j-grid > div { display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }
    .j-grid .l, .j-audit .l { font-size: .7rem; color: var(--text-muted); }
    .j-notes { margin-top: .5rem; font-size: .76rem; color: var(--text-secondary); overflow-wrap: anywhere; }
    .j-audit { margin-top: .6rem; padding-top: .5rem; border-top: 1px dashed var(--border-light); font-size: .76rem;
      display: grid; gap: .25rem; }
    .j-audit > div { display: flex; flex-wrap: wrap; align-items: baseline; gap: .15rem .4rem; }
    .j-audit .l { min-width: 3.2rem; }
    .j-btns { display: inline-flex; gap: .4rem; }
    .j-audit .t { color: var(--text-muted); font-size: .72rem; }
    .j-actions { display: flex; align-items: center; gap: .4rem; flex-wrap: wrap; margin-top: .6rem; }
  `],
})
export class JournalComponent implements OnInit {
  private api = inject(ApiService);
  private toastr = inject(ToastrService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  auth = inject(AuthService);
  state = inject(FinanceStateService);

  result = signal<JournalQueryResult | null>(null);
  loading = signal(true);
  exporting = signal(false);
  filters = signal<Filters>({ ...EMPTY });
  page = signal(1);
  pageSize = signal(25);
  sort = signal<'desc' | 'asc'>('desc');
  showFilters = signal(window.innerWidth > 900);
  /** Filters list every item/party, including deactivated ones (old rows still reference them). */
  filterLookups = signal<LookupBundle | null>(null);
  cycleOptions = signal<CycleOption[]>([]);
  readonly CYCLE_NONE = CYCLE_NONE;
  readonly CYCLE_ANY = CYCLE_ANY;
  /** Cycle filter options grouped by crop. */
  cycleGroups = computed(() => {
    const groups = new Map<string, CycleOption[]>();
    this.cycleOptions().forEach(c => groups.set(c.cropName, [...(groups.get(c.cropName) ?? []), c]));
    return [...groups.entries()].map(([crop, cycles]) => ({ crop, cycles }));
  });

  editing = signal<JournalEntry | null>(null);
  showForm = signal(false);
  deleting = signal<JournalEntry | null>(null);
  deleteReason = '';
  expanded = signal<string | null>(null);
  viewing = signal<JournalEntry | null>(null);

  private search$ = new Subject<void>();

  filterItems = computed(() => {
    const l = this.filterLookups();
    const t = this.filters().type;
    if (!l) return [];
    return t === 'Income' ? l.incomeItems : t === 'Expense' ? l.expenseItems : [...l.incomeItems, ...l.expenseItems];
  });
  activeFilterCount = computed(() => Object.values(this.filters()).filter(v => !!v).length);
  net = computed(() => (this.result()?.totalIncome ?? 0) - (this.result()?.totalExpense ?? 0));

  ngOnInit() {
    this.state.loadLookups().subscribe();
    this.api.getLookups(true).subscribe(b => this.filterLookups.set(b));
    this.api.getCycleOptions().subscribe({ next: c => this.cycleOptions.set(c), error: () => {} });
    const qp = this.route.snapshot.queryParamMap;
    this.filters.set({
      ...EMPTY,
      itemId: qp.get('itemId') ?? '',
      activityId: qp.get('activityId') ?? '',
      type: (qp.get('type') as TransactionType) ?? '',
      party: qp.get('shareholderId') ? `s:${qp.get('shareholderId')}` : qp.get('workerId') ? `w:${qp.get('workerId')}` : '',
      from: qp.get('from') ?? '',
      to: qp.get('to') ?? '',
      cycle: qp.get('cropCycleId') ?? (qp.get('cycle') === CYCLE_NONE ? CYCLE_NONE : ''),
    });
    this.search$.pipe(debounceTime(350)).subscribe(() => { this.page.set(1); this.load(); });
    this.load();
  }

  private query(): JournalQuery {
    const f = this.filters();
    return {
      page: this.page(), pageSize: this.pageSize(), sort: this.sort(),
      search: f.search || undefined, from: f.from || undefined, to: f.to || undefined,
      type: f.type || undefined, itemId: f.itemId || undefined, activityId: f.activityId || undefined,
      paymentMethodId: f.paymentMethodId || undefined,
      hasAttachments: f.proof === 'with' ? true : f.proof === 'without' ? false : undefined,
      shareholderId: f.party.startsWith('s:') ? f.party.slice(2) : undefined,
      workerId: f.party.startsWith('w:') ? f.party.slice(2) : undefined,
      cropCycleId: f.cycle && f.cycle !== CYCLE_NONE && f.cycle !== CYCLE_ANY ? f.cycle : undefined,
      hasCycle: f.cycle === CYCLE_NONE ? false : f.cycle === CYCLE_ANY ? true : undefined,
    };
  }

  load() {
    this.loading.set(true);
    this.api.queryJournal(this.query()).subscribe({
      next: r => { this.result.set(r); this.loading.set(false); },
      error: e => { this.loading.set(false); this.toastr.error(apiError(e, 'تعذر تحميل دفتر اليومية')); }
    });
  }

  setFilter<K extends keyof Filters>(key: K, value: Filters[K]) {
    this.filters.update(f => {
      const next = { ...f, [key]: value };
      if (key === 'type' && next.itemId && !this.itemsFor(next.type).some(i => i.id === next.itemId)) next.itemId = '';
      return next;
    });
    if (key === 'search') { this.search$.next(); return; }
    this.page.set(1);
    this.load();
  }

  private itemsFor(t: TransactionType | '') {
    const l = this.filterLookups();
    if (!l) return [];
    return t === 'Income' ? l.incomeItems : t === 'Expense' ? l.expenseItems : [...l.incomeItems, ...l.expenseItems];
  }

  clearFilters() {
    this.filters.set({ ...EMPTY });
    this.router.navigate([], { queryParams: {} });
    this.page.set(1);
    this.load();
  }

  quickRange(kind: 'month' | 'year' | 'lastYear') {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    let from = '', to = todayIso();
    if (kind === 'month') from = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
    if (kind === 'year') from = `${d.getFullYear()}-01-01`;
    if (kind === 'lastYear') { from = `${d.getFullYear() - 1}-01-01`; to = `${d.getFullYear() - 1}-12-31`; }
    this.filters.update(f => ({ ...f, from, to }));
    this.page.set(1);
    this.load();
  }

  toggleSort() { this.sort.update(s => (s === 'desc' ? 'asc' : 'desc')); this.page.set(1); this.load(); }
  goPage(p: number) { this.page.set(p); this.load(); }
  changePageSize(n: number) { this.pageSize.set(+n); this.page.set(1); this.load(); }

  pages(): number[] {
    const total = this.result()?.totalPages ?? 1;
    const cur = this.page();
    const start = Math.max(1, Math.min(cur - 2, total - 4));
    return Array.from({ length: Math.min(5, total) }, (_, i) => start + i).filter(p => p <= total);
  }

  openNew() { this.editing.set(null); this.showForm.set(true); }
  openEdit(e: JournalEntry) { this.editing.set(e); this.showForm.set(true); }
  onSaved() { this.showForm.set(false); this.load(); }

  askDelete(e: JournalEntry) { this.deleteReason = ''; this.deleting.set(e); }
  confirmDelete() {
    const e = this.deleting();
    if (!e) return;
    this.api.deleteEntry(e.id, this.deleteReason || undefined).subscribe({
      next: () => {
        this.toastr.success('تم حذف الحركة وإعادة احتساب الأرصدة');
        this.deleting.set(null);
        this.state.changed();
        this.load();
      },
      error: err => this.toastr.error(apiError(err, 'تعذر الحذف'))
    });
  }

  exportCsv() {
    this.exporting.set(true);
    this.api.exportJournal(this.query()).subscribe({
      next: blob => { downloadBlob(blob, `دفتر-اليومية-${todayIso()}.csv`); this.exporting.set(false); },
      error: e => { this.exporting.set(false); this.toastr.error(apiError(e, 'تعذر التصدير')); }
    });
  }

  onAttachmentsChanged(count: number) {
    const v = this.viewing();
    if (!v) return;
    this.result.update(r => r ? { ...r, items: r.items.map(t => t.id === v.id ? { ...t, attachmentCount: count } : t) } : r);
  }

  rowNumber(i: number) { return (this.page() - 1) * this.pageSize() + i + 1; }
  toggleRow(id: string) { this.expanded.update(x => (x === id ? null : id)); }
  trackById = (_: number, e: JournalEntry) => e.id;

  /** Audit timestamp (UTC from the server) → [local date, local time] for a two-line cell; null when empty. */
  stamp(value: string | null | undefined): [string, string] | null {
    const p = fmtDateTimeParts(value);
    return p ? [p.date, p.time] : null;
  }

  /** Display name of a user who created / edited a movement (full name, else username; imported rows → «استيراد Excel»). */
  who(name: string | null | undefined, username: string | null | undefined): string {
    if (name) return name;
    if (!username) return '—';
    return username === 'ExcelImport' ? 'استيراد Excel' : username;
  }
}
