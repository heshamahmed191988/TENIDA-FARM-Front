import { Component, EventEmitter, Input, OnInit, Output, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import { ApiService } from '../../../core/services/api.service';
import { CropCycle } from '../../../core/models/models';
import { apiError, todayIso } from '../../../core/utils/format';
import { FORMAT_PIPES } from '../../../shared/components/pipes/formatting.pipe';
import { CYCLE_HELP, harvestTotals } from './cycle-utils';

/** «إنهاء الدورة» — confirm with the actual end date and a clear explanation of the effect. */
@Component({
  selector: 'app-end-cycle-dialog',
  standalone: true,
  imports: [CommonModule, FormsModule, ...FORMAT_PIPES],
  styleUrls: ['./agri-dialogs.scss'],
  template: `
<div class="modal-overlay" (click)="closed.emit()">
  <div class="modal" (click)="$event.stopPropagation()">
    <div class="modal-header">
      <h3>✔ إنهاء الدورة — {{ cycle.cycleName }}</h3>
      <button class="close-btn" (click)="closed.emit()">✕</button>
    </div>
    <div class="modal-body">
      <div class="help-note"><span>ℹ️</span><span>{{ help.long }}</span></div>
      <div class="facts">
        <div><span class="l">تاريخ الزراعة: </span>{{ cycle.plantingDate | arDate }}</div>
        <div><span class="l">المساحة: </span>{{ cycle.areaFeddan | egp:'plain' }} فدان</div>
        <div><span class="l">سجلات الحصاد: </span>{{ cycle.harvests.length | egp:'plain' }}</div>
        <div><span class="l">المحصود: </span>
          <span *ngFor="let t of totals; let last = last">{{ t.quantity | egp:'plain' }} {{ t.unit }}{{ last ? '' : '، ' }}</span>
          <span *ngIf="!totals.length" class="text-muted">لا يوجد</span></div>
      </div>
      <div class="form-group">
        <label>تاريخ انتهاء الدورة <span class="req">*</span></label>
        <input type="date" class="form-control" [(ngModel)]="endDate" [min]="minDate" [max]="today">
        <span class="field-hint">لا يمكن أن يكون قبل تاريخ الزراعة أو آخر حصاد مسجل</span>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-ghost" (click)="closed.emit()">إلغاء</button>
      <button class="btn btn-primary" (click)="confirm()" [disabled]="saving() || !endDate">
        {{ saving() ? 'جاري الحفظ...' : 'تأكيد إنهاء الدورة' }}</button>
    </div>
  </div>
</div>`,
})
export class EndCycleDialogComponent implements OnInit {
  @Input({ required: true }) cycle!: CropCycle;
  @Output() saved = new EventEmitter<CropCycle>();
  @Output() closed = new EventEmitter<void>();

  private api = inject(ApiService);
  private toastr = inject(ToastrService);

  readonly help = CYCLE_HELP.end;
  readonly today = todayIso();
  endDate = todayIso();
  minDate = '';
  totals: { unit: string; quantity: number }[] = [];
  saving = signal(false);

  ngOnInit() {
    const dates = [this.cycle.plantingDate, ...this.cycle.harvests.map(h => h.harvestDate)].map(d => d.slice(0, 10)).sort();
    this.minDate = dates[dates.length - 1];
    if (this.endDate < this.minDate) this.endDate = this.minDate;
    this.totals = harvestTotals(this.cycle);
  }

  confirm() {
    this.saving.set(true);
    this.api.completeCycle(this.cycle.id, this.endDate).subscribe({
      next: c => { this.saving.set(false); this.toastr.success(`تم إنهاء الدورة «${c.cycleName}»`); this.saved.emit(c); },
      error: e => { this.saving.set(false); this.toastr.error(apiError(e, 'تعذر إنهاء الدورة')); }
    });
  }
}
