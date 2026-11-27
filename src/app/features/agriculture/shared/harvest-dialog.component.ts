import { Component, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import { ApiService } from '../../../core/services/api.service';
import { CropCycle } from '../../../core/models/models';
import { apiError, todayIso } from '../../../core/utils/format';
import { FORMAT_PIPES } from '../../../shared/components/pipes/formatting.pipe';
import { CYCLE_HELP } from './cycle-utils';

/** «تسجيل حصاد» — a production record on a running cycle. */
@Component({
  selector: 'app-harvest-dialog',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, ...FORMAT_PIPES],
  styleUrls: ['./agri-dialogs.scss'],
  template: `
<div class="modal-overlay" (click)="closed.emit()">
  <div class="modal" (click)="$event.stopPropagation()">
    <div class="modal-header">
      <h3>🌾 تسجيل حصاد — {{ cycle.cycleName }}</h3>
      <button class="close-btn" (click)="closed.emit()">✕</button>
    </div>
    <div class="modal-body">
      <div class="help-note"><span>ℹ️</span><span>{{ help.long }}</span></div>
      <form [formGroup]="form" class="modal-form">
        <div class="form-group"><label>تاريخ الحصاد <span class="req">*</span></label>
          <input type="date" class="form-control" formControlName="harvestDate" [min]="cycle.plantingDate.slice(0, 10)" [max]="today"></div>
        <div class="grid-3">
          <div class="form-group"><label>الكمية <span class="req">*</span></label>
            <input type="number" class="form-control" formControlName="quantity" min="0"
                   [class.invalid]="form.controls.quantity.invalid && form.controls.quantity.touched"></div>
          <div class="form-group"><label>الوحدة</label>
            <select class="form-control" formControlName="unit"><option *ngFor="let u of units" [value]="u">{{ u }}</option></select></div>
          <div class="form-group"><label>سعر الوحدة (ج.م)</label>
            <input type="number" class="form-control" formControlName="pricePerUnit" min="0"></div>
        </div>
        <div class="form-group"><label>المشتري</label><input class="form-control" formControlName="buyerName"></div>
        <div class="form-group"><label>ملاحظات</label><input class="form-control" formControlName="notes"></div>
        <div class="harvest-calc" *ngIf="value()">
          <span>القيمة التقديرية (للمعلومة):</span><span class="text-success fw-800">{{ value() | egp }}</span>
        </div>
      </form>
    </div>
    <div class="modal-footer">
      <button class="btn btn-ghost" (click)="closed.emit()">إلغاء</button>
      <button class="btn btn-secondary" (click)="save()" [disabled]="saving()">{{ saving() ? 'جاري الحفظ...' : 'تسجيل الحصاد' }}</button>
    </div>
  </div>
</div>`,
})
export class HarvestDialogComponent {
  @Input({ required: true }) cycle!: CropCycle;
  @Output() saved = new EventEmitter<void>();
  @Output() closed = new EventEmitter<void>();

  private api = inject(ApiService);
  private toastr = inject(ToastrService);
  private fb = inject(FormBuilder);

  readonly help = CYCLE_HELP.harvest;
  readonly units = ['كجم', 'طن', 'أردب', 'بالة', 'قيراط', 'رأس', 'صندوق'];
  readonly today = todayIso();
  saving = signal(false);

  form = this.fb.group({
    harvestDate: [todayIso(), Validators.required],
    quantity: [null as number | null, [Validators.required, Validators.min(0.001)]],
    unit: ['كجم', Validators.required],
    pricePerUnit: [null as number | null, Validators.min(0)],
    buyerName: [''],
    notes: [''],
  });

  value() {
    const v = this.form.value;
    return (v.quantity || 0) * (v.pricePerUnit || 0);
  }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.api.addHarvest(this.cycle.id, {
      harvestDate: v.harvestDate!, quantity: Number(v.quantity), unit: v.unit!,
      pricePerUnit: v.pricePerUnit ?? null, buyerName: v.buyerName?.trim() || null, notes: v.notes?.trim() || null,
    }).subscribe({
      next: () => { this.saving.set(false); this.toastr.success('تم تسجيل الحصاد'); this.saved.emit(); },
      error: e => { this.saving.set(false); this.toastr.error(apiError(e, 'تعذر تسجيل الحصاد')); }
    });
  }
}
