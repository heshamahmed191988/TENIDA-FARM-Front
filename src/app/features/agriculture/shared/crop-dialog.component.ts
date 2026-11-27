import { Component, EventEmitter, Input, OnInit, Output, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import { ApiService } from '../../../core/services/api.service';
import { FinanceStateService } from '../../../core/services/finance-state.service';
import { CROP_COLOR, CROP_ICON, CROP_TYPE_LABEL, CropInput, CropSummary, CropType } from '../../../core/models/models';
import { apiError } from '../../../core/utils/format';

/** Add / edit a crop card and its link to a journal activity (the source of its money). */
@Component({
  selector: 'app-crop-dialog',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './crop-dialog.component.html',
  styleUrls: ['./agri-dialogs.scss'],
})
export class CropDialogComponent implements OnInit {
  /** null = new crop. */
  @Input() crop: CropSummary | null = null;
  /** All crops — activities already linked to another crop are not offered. */
  @Input() crops: CropSummary[] = [];
  @Output() saved = new EventEmitter<CropSummary>();
  @Output() closed = new EventEmitter<void>();

  private api = inject(ApiService);
  private toastr = inject(ToastrService);
  private fb = inject(FormBuilder);
  private state = inject(FinanceStateService);

  readonly NEW_ACTIVITY = '__new__';
  saving = signal(false);
  cropTypes = Object.entries(CROP_TYPE_LABEL).map(([value, label]) => ({ value: value as CropType, label }));

  form = this.fb.group({
    nameAr: ['', [Validators.required, Validators.maxLength(100)]],
    nameEn: ['', Validators.maxLength(100)],
    cropType: ['SeasonalCrop' as CropType, Validators.required],
    description: ['', Validators.maxLength(500)],
    isActive: [true],
    activity: [''],          // '' = not linked · NEW_ACTIVITY = create with the crop's name · otherwise an activity id
  });

  /**
   * Activities the crop can be linked to: active, non-system activities not used by another crop
   * (one activity ↔ one crop), plus the crop's current activity even if it was deactivated.
   */
  activityOptions = computed(() => {
    const current = this.crop;
    const taken = new Set(this.crops.filter(c => c.id !== current?.id && c.activityId).map(c => c.activityId));
    const list = (this.state.lookups()?.activities ?? [])
      .filter(a => !taken.has(a.id) && !a.code && !a.isSystem)   // system activities are farm-wide
      .map(a => ({ id: a.id, name: a.nameAr }));
    if (current?.activityId && !list.some(a => a.id === current.activityId))
      list.unshift({ id: current.activityId, name: current.activityName ?? '—' });
    return list;
  });

  ngOnInit() {
    this.state.loadLookups().subscribe({ error: () => {} });
    const c = this.crop;
    this.form.reset({
      nameAr: c?.nameAr ?? '',
      nameEn: c && c.nameEn !== c.nameAr ? c.nameEn : '',
      cropType: c?.cropType ?? 'SeasonalCrop',
      description: c?.description ?? '',
      isActive: c?.isActive ?? true,
      activity: c ? (c.activityId ?? '') : this.NEW_ACTIVITY,
    });
  }

  icon(t: CropType | null | undefined) { return CROP_ICON[t ?? 'Other'] ?? '🌱'; }
  color(t: CropType | null | undefined) { return CROP_COLOR[t ?? 'Other'] ?? '#4caf50'; }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue();
    const createActivity = v.activity === this.NEW_ACTIVITY;
    const input: CropInput = {
      nameAr: v.nameAr!.trim(), nameEn: v.nameEn?.trim() || null, cropType: v.cropType!,
      description: v.description?.trim() || null, isActive: !!v.isActive,
      createActivity, activityId: createActivity || !v.activity ? null : v.activity,
    };
    this.saving.set(true);
    const req$ = this.crop ? this.api.updateCrop(this.crop.id, input) : this.api.createCrop(input);
    req$.subscribe({
      next: saved => {
        this.saving.set(false);
        this.toastr.success(this.crop ? `تم تحديث «${saved.nameAr}»` : `تمت إضافة «${saved.nameAr}»`);
        if (createActivity) this.state.changed({ lookups: true });   // new activity → refresh journal lists
        this.saved.emit(saved);
      },
      error: e => { this.saving.set(false); this.toastr.error(apiError(e, 'تعذر حفظ المحصول')); }
    });
  }
}
