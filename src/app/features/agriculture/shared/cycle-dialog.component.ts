import { Component, EventEmitter, Input, OnInit, Output, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import { ApiService } from '../../../core/services/api.service';
import { CropCycle, CropCycleInput } from '../../../core/models/models';
import { apiError, todayIso } from '../../../core/utils/format';

/** New cycle for a crop, or edit an existing cycle. */
@Component({
  selector: 'app-cycle-dialog',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  styleUrls: ['./agri-dialogs.scss'],
  template: `
<div class="modal-overlay" (click)="closed.emit()">
  <div class="modal" (click)="$event.stopPropagation()">
    <div class="modal-header">
      <h3>{{ cycle ? '✏️ تعديل الدورة — ' + cycle.cycleName : '🌱 دورة زراعية جديدة — ' + cropName }}</h3>
      <button class="close-btn" (click)="closed.emit()">✕</button>
    </div>
    <div class="modal-body">
      <div class="help-note" *ngIf="!cycle">
        <span>ℹ️</span>
        <span>يمكن إضافة <b>أكثر من دورة لنفس المحصول في نفس السنة</b> (مثل حشات البرسيم أو أكثر من قطعة قمح) —
          كل دورة لها تواريخها ومساحتها وسجلات حصادها.</span>
      </div>
      <form [formGroup]="form" class="modal-form">
        <div class="form-group">
          <label>اسم الدورة <span class="req">*</span></label>
          <input class="form-control" formControlName="cycleName" placeholder="مثال: قمح القطعة الشرقية — شتاء 2026" maxlength="200"
                 [class.invalid]="form.controls.cycleName.invalid && form.controls.cycleName.touched">
        </div>
        <div class="grid-2">
          <div class="form-group"><label>تاريخ الزراعة <span class="req">*</span></label>
            <input type="date" class="form-control" formControlName="plantingDate"></div>
          <div class="form-group"><label>الحصاد المتوقع</label>
            <input type="date" class="form-control" formControlName="expectedHarvestDate" [min]="form.value.plantingDate || ''"></div>
        </div>
        <div class="grid-2">
          <div class="form-group"><label>المساحة (فدان) <span class="req">*</span></label>
            <input type="number" class="form-control" formControlName="areaFeddan" min="0.1" step="0.5"
                   [class.invalid]="form.controls.areaFeddan.invalid && form.controls.areaFeddan.touched"></div>
          <div class="form-group"><label>تكلفة التقاوي (ج.م)</label>
            <input type="number" class="form-control" formControlName="seedCost" min="0">
            <span class="field-hint">للمعلومة فقط — المصروف الفعلي يُسجَّل في دفتر اليومية</span></div>
        </div>
        <div class="form-group"><label>ملاحظات</label><input class="form-control" formControlName="notes" maxlength="1000"></div>
      </form>
    </div>
    <div class="modal-footer">
      <button class="btn btn-ghost" (click)="closed.emit()">إلغاء</button>
      <button class="btn btn-primary" (click)="save()" [disabled]="saving()">
        {{ saving() ? 'جاري الحفظ...' : (cycle ? 'حفظ التعديل' : 'إضافة الدورة') }}</button>
    </div>
  </div>
</div>`,
})
export class CycleDialogComponent implements OnInit {
  @Input({ required: true }) cropId!: string;
  @Input() cropName = '';
  /** null = new cycle. */
  @Input() cycle: CropCycle | null = null;
  @Output() saved = new EventEmitter<CropCycle>();
  @Output() closed = new EventEmitter<void>();

  private api = inject(ApiService);
  private toastr = inject(ToastrService);
  private fb = inject(FormBuilder);
  saving = signal(false);

  form = this.fb.group({
    cycleName: ['', [Validators.required, Validators.maxLength(200)]],
    plantingDate: [todayIso(), Validators.required],
    expectedHarvestDate: [''],
    areaFeddan: [1 as number | null, [Validators.required, Validators.min(0.1), Validators.max(1000)]],
    seedCost: [null as number | null, Validators.min(0)],
    notes: [''],
  });

  ngOnInit() {
    const c = this.cycle;
    if (c) this.form.reset({
      cycleName: c.cycleName, plantingDate: c.plantingDate.slice(0, 10),
      expectedHarvestDate: c.expectedHarvestDate?.slice(0, 10) ?? '', areaFeddan: c.areaFeddan,
      seedCost: c.seedCost ?? null, notes: c.notes ?? '',
    });
  }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue();
    if (v.expectedHarvestDate && v.expectedHarvestDate <= v.plantingDate!) {
      this.toastr.warning('تاريخ الحصاد المتوقع يجب أن يكون بعد تاريخ الزراعة'); return;
    }
    const input: CropCycleInput = {
      cycleName: v.cycleName!.trim(), plantingDate: v.plantingDate!, expectedHarvestDate: v.expectedHarvestDate || null,
      areaFeddan: Number(v.areaFeddan), seedCost: v.seedCost ?? null, notes: v.notes?.trim() || null,
    };
    this.saving.set(true);
    const req$ = this.cycle ? this.api.updateCycle(this.cycle.id, input) : this.api.createCycle(this.cropId, input);
    req$.subscribe({
      next: c => {
        this.saving.set(false);
        this.toastr.success(this.cycle ? 'تم تعديل الدورة' : 'تمت إضافة دورة الزراعة');
        this.saved.emit(c);
      },
      error: e => { this.saving.set(false); this.toastr.error(apiError(e, 'تعذر حفظ الدورة')); }
    });
  }
}
