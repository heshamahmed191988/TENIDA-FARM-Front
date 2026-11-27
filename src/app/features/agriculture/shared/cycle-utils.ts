import { CropCycle } from '../../../core/models/models';

/**
 * What each cycle action does — one source for button tooltips, the help panel and the dialogs,
 * so the explanation is identical everywhere.
 */
export const CYCLE_HELP = {
  harvest: {
    title: '🌾 تسجيل حصاد',
    short: 'يسجل كمية محصودة من الدورة — لا ينهي الدورة ولا يضيف مبلغاً للخزينة',
    long: 'يسجل كمية تم حصادها من هذه الدورة (مثل حشة برسيم أو حصاد قطعة قمح). يمكن تسجيل أكثر من حصاد لنفس الدورة. '
        + 'لا ينهي الدورة، ولا يضيف أي مبلغ للخزينة — ثمن البيع يُسجَّل في دفتر اليومية كحركة «وارد».',
  },
  end: {
    title: '✔ إنهاء الدورة',
    short: 'يغلق الموسم بتاريخ انتهاء — تنتقل للدورات السابقة ولا يُسجَّل عليها حصاد جديد',
    long: 'يغلق الموسم بتاريخ انتهاء فعلي، فتنتقل الدورة إلى «الدورات السابقة» ولا يمكن تسجيل حصاد جديد عليها. '
        + 'لا يحذف أي بيانات، ويمكن إعادة فتحها لاحقاً إذا تم الإنهاء بالخطأ.',
  },
  reopen: {
    title: '↺ إعادة فتح',
    short: 'يعيد الدورة جارية ويلغي تاريخ الانتهاء',
    long: 'يعيد الدورة إلى «جارية» ويلغي تاريخ الانتهاء — لتصحيح إنهاء تم بالخطأ أو لاستكمال الحصاد.',
  },
  delete: {
    title: '🗑️ حذف الدورة',
    short: 'متاح فقط لدورة أُضيفت بالخطأ وليس عليها حصاد ولا حركات في دفتر اليومية',
  },
} as const;

export interface UnitTotal { unit: string; quantity: number; }

/** Harvested quantity per unit, e.g. [{ unit: 'طن', quantity: 12.5 }, { unit: 'بالة', quantity: 300 }]. */
export function harvestTotals(c: CropCycle): UnitTotal[] {
  const byUnit = new Map<string, number>();
  c.harvests.forEach(h => byUnit.set(h.unit, (byUnit.get(h.unit) ?? 0) + h.quantity));
  return [...byUnit.entries()].map(([unit, quantity]) => ({ unit, quantity }));
}

/** Σ estimated harvest value (only records that have a unit price). */
export function harvestValue(c: CropCycle): number {
  return c.harvests.reduce((a, h) => a + (h.totalValue ?? 0), 0);
}

/** Days from planting to the end date (or today while running). */
export function cycleDays(c: CropCycle): number {
  const start = new Date(c.plantingDate.slice(0, 10) + 'T00:00:00');
  const end = c.actualHarvestDate ? new Date(c.actualHarvestDate.slice(0, 10) + 'T00:00:00') : new Date();
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 86_400_000));
}

/** Season year of a cycle = planting year. */
export function cycleYear(c: CropCycle): number {
  return Number(c.plantingDate.slice(0, 4));
}
