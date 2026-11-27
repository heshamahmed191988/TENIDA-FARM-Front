import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { forkJoin } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { CROP_COLOR, CROP_ICON, CropCycle, CropSummary, CropType } from '../../core/models/models';
import { apiError } from '../../core/utils/format';
import { FORMAT_PIPES } from '../../shared/components/pipes/formatting.pipe';
import { CYCLE_HELP, harvestTotals } from './shared/cycle-utils';
import { CropDialogComponent } from './shared/crop-dialog.component';
import { CycleDialogComponent } from './shared/cycle-dialog.component';
import { HarvestDialogComponent } from './shared/harvest-dialog.component';
import { EndCycleDialogComponent } from './shared/end-cycle-dialog.component';

/** Agriculture overview: crop cards, running cycles, revenue comparison. Each crop has its own page (/agriculture/:id). */
@Component({
  selector: 'app-agriculture',
  standalone: true,
  imports: [CommonModule, RouterLink, ...FORMAT_PIPES,
            CropDialogComponent, CycleDialogComponent, HarvestDialogComponent, EndCycleDialogComponent],
  templateUrl: './agriculture.component.html',
  styleUrls: ['./agriculture.component.scss']
})
export class AgricultureComponent implements OnInit {
  private api = inject(ApiService);
  private toastr = inject(ToastrService);
  auth = inject(AuthService);

  crops = signal<CropSummary[]>([]);
  activeCycles = signal<CropCycle[]>([]);
  loading = signal(true);

  // dialogs
  /** `{ crop: null }` = new crop, `{ crop }` = edit. */
  cropEdit = signal<{ crop: CropSummary | null } | null>(null);
  cycleFor = signal<CropSummary | null>(null);
  harvestFor = signal<CropCycle | null>(null);
  endFor = signal<CropCycle | null>(null);

  readonly help = CYCLE_HELP;
  harvestTotals = harvestTotals;

  totalRevenue = computed(() => this.crops().reduce((a, c) => a + c.revenue, 0));
  totalCost = computed(() => this.crops().reduce((a, c) => a + c.cost, 0));
  maxRevenue = computed(() => Math.max(1, ...this.crops().map(c => c.revenue)));
  canEdit = computed(() => this.auth.hasRole('Admin', 'FieldSupervisor'));

  ngOnInit() { this.load(); }

  load() {
    this.loading.set(true);
    forkJoin({ crops: this.api.getCrops(), cycles: this.api.getActiveCycles() }).subscribe({
      next: ({ crops, cycles }) => {
        this.crops.set(crops);
        this.activeCycles.set(cycles);
        this.loading.set(false);
      },
      error: e => { this.loading.set(false); this.toastr.error(apiError(e, 'تعذر تحميل بيانات الزراعة')); }
    });
  }

  cropIcon(t: CropType) { return CROP_ICON[t] ?? '🌱'; }
  cropColor(t: CropType) { return CROP_COLOR[t] ?? '#4caf50'; }

  /** Close any dialog and reload after a successful save. */
  afterChange() {
    this.cropEdit.set(null); this.cycleFor.set(null); this.harvestFor.set(null); this.endFor.set(null);
    this.load();
  }
}
