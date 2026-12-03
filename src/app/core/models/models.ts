// All money values are in Egyptian pounds (EGP / ج.م).
// Enums are serialized by the API as strings (JsonStringEnumConverter).

// ── Auth ──────────────────────────────────────────────────────────
export interface LoginRequest { username: string; password: string; }
export interface AuthResponse { accessToken: string; refreshToken: string; }

export interface JwtPayload {
  /** Role / name / id claims may use short names or full .NET claim URIs — read them via AuthService. */
  [claim: string]: unknown;
  FullName: string;
  ShareholderId: string;
  exp: number;
}

// ── API envelope ──────────────────────────────────────────────────
export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
  errors?: Record<string, string[]>;
}

// ── Enums ─────────────────────────────────────────────────────────
export type TransactionType = 'Income' | 'Expense';
export type LookupKind = 'IncomeItem' | 'ExpenseItem' | 'Activity' | 'PaymentMethod';
export type MaintenanceStatus = 'Pending' | 'InProgress' | 'Completed' | 'Cancelled';
export type MaintenancePriority = 'Low' | 'Normal' | 'High' | 'Critical';
export type CropType = 'Alfalfa' | 'SeasonalCrop' | 'Lemon' | 'Mango' | 'SaidiDates' | 'Livestock' | 'FishFarm' | 'MedjoolDates' | 'Other';
export type InfrastructureCategory = 'Well' | 'SolarEnergy' | 'IrrigationNetwork' | 'LandPreparation' | 'Roads'
  | 'Buildings' | 'Equipment' | 'Windbreaks' | 'WaterPond' | 'Electricity';

/** Stable codes of lookup items with business meaning (names are editable). */
export const LOOKUP_CODES = {
  partnerContribution: 'PartnerContribution',
  salaries: 'Salaries',
  generalActivity: 'General',
  payrollActivity: 'Payroll',
} as const;

// ── Journal ───────────────────────────────────────────────────────
export interface JournalEntry {
  id: string;
  sequenceNo: number;
  transactionDate: string;
  type: TransactionType;
  itemId: string;
  itemName: string;
  itemCode?: string | null;
  activityId: string;
  activityName: string;
  description: string;
  amount: number;
  income: number;
  expense: number;
  runningBalance: number;
  shareholderId?: string | null;
  workerId?: string | null;
  partyName?: string | null;
  paymentMethodId?: string | null;
  paymentMethodName?: string | null;
  documentNumber?: string | null;
  notes?: string | null;
  createdAt: string;
  createdBy?: string | null;
  /** Full name of createdBy (null for imported rows → «استيراد Excel»). */
  createdByName?: string | null;
  updatedAt?: string | null;
  /** Last real edit by a user (null = never edited). Unlike updatedAt, not changed by balance recalculation. */
  editedBy?: string | null;
  editedByName?: string | null;
  editedAt?: string | null;
  attachmentCount: number;
  /** Partner contributions only: amount paid in Saudi riyals. */
  amountSar?: number | null;
  /** Optional crop cycle (الدورة) — null = general farm movement. */
  cropCycleId?: string | null;
  cropCycleName?: string | null;
  cropName?: string | null;
}

/** Proof document (image / PDF) attached to a journal movement. */
export interface Attachment {
  id: string;
  transactionId?: string | null;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  isImage: boolean;
  createdAt: string;
  createdBy?: string | null;
}

export interface JournalEntryInput {
  transactionDate: string;
  type: TransactionType;
  itemId: string;
  activityId: string;
  description: string;
  amount: number;
  /** Required when the item is «مساهمة شريك»: amount paid in SAR. */
  amountSar?: number | null;
  /** Optional crop cycle — must belong to a crop whose activity is `activityId` (when the crop has one). */
  cropCycleId?: string | null;
  shareholderId?: string | null;
  workerId?: string | null;
  paymentMethodId?: string | null;
  documentNumber?: string | null;
  notes?: string | null;
  /** Uploaded proof documents to link — required on create when settings.requireAttachments. */
  attachmentIds?: string[];
}

export interface JournalQuery {
  page?: number;
  pageSize?: number;
  from?: string;
  to?: string;
  type?: TransactionType | '';
  itemId?: string;
  activityId?: string;
  shareholderId?: string;
  workerId?: string;
  paymentMethodId?: string;
  search?: string;
  hasAttachments?: boolean;
  cropCycleId?: string;
  /** true = only movements linked to a cycle, false = only general ones. */
  hasCycle?: boolean;
  sort?: 'asc' | 'desc';
}

export interface JournalQueryResult {
  items: JournalEntry[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  totalIncome: number;
  totalExpense: number;
  currentBalance: number;
}

// ── Summary (الملخص) ──────────────────────────────────────────────
export interface YearAmount { year: number; amount: number; }

export interface FinanceKpis {
  openingBalance: number;
  totalIncome: number;
  totalExpense: number;
  currentBalance: number;
  partnerContributions: number;
  activityRevenue: number;
  movementCount: number;
  lastMovementDate?: string | null;
}

export interface ItemBreakdownRow {
  itemId: string;
  itemName: string;
  byYear: YearAmount[];
  total: number;
  percentage: number;
}

export interface MonthlyRow {
  year: number;
  month: number;
  income: number;
  expense: number;
  net: number;
  closingBalance: number;
}

export interface ActivitySummaryRow {
  activityId: string;
  activityName: string;
  income: number;
  expense: number;
  net: number;
  count: number;
  lastDate?: string | null;
}

export interface FinanceSummary {
  kpis: FinanceKpis;
  years: number[];
  expenseByItem: ItemBreakdownRow[];
  incomeByItem: ItemBreakdownRow[];
  incomeByYear: YearAmount[];
  expenseByYear: YearAmount[];
  monthly: MonthlyRow[];
  activities: ActivitySummaryRow[];
}

// ── Activity report ───────────────────────────────────────────────
export interface AmountShareRow { id: string; name: string; amount: number; percentage: number; }
export interface ActivityYearRow { year: number; income: number; expense: number; net: number; margin: number; }
export interface ActivityMovementRow {
  id: string; date: string; type: TransactionType; itemName: string; description: string;
  income: number; expense: number; cumulativeNet: number;
}
export interface ActivityReport {
  activityId: string;
  activityName: string;
  income: number;
  expense: number;
  net: number;
  margin: number;
  count: number;
  lastDate?: string | null;
  byYear: ActivityYearRow[];
  expenseByItem: AmountShareRow[];
  incomeByItem: AmountShareRow[];
  movements: ActivityMovementRow[];
}

// ── Payroll ───────────────────────────────────────────────────────
export interface PayrollEmployeeRow {
  workerId: string; workerName: string; role: string; isActive: boolean;
  byYear: YearAmount[]; total: number; payments: number; lastPaymentDate?: string | null; percentage: number;
}
export interface PayrollMonthRow { year: number; month: number; total: number; payments: number; }
export interface PayrollPaymentRow {
  transactionId: string; date: string; workerId?: string | null; workerName?: string | null;
  description: string; amount: number; notes?: string | null;
}
export interface PayrollReport {
  total: number;
  employeesPaid: number;
  paymentsCount: number;
  averageMonthly: number;
  lastPaymentDate?: string | null;
  shareOfExpense: number;
  paymentsWithoutWorker: number;
  years: number[];
  employees: PayrollEmployeeRow[];
  months: PayrollMonthRow[];
  payments: PayrollPaymentRow[];
}

// ── Shareholders ──────────────────────────────────────────────────
// What partners actually paid: SAR (each contribution's riyal amount) and EGP received. No target / schedule.
export interface ShareholderPosition {
  id: string;
  nameAr: string;
  nameEn: string;
  ownershipPercentage: number;
  phoneWhatsApp?: string | null;
  email?: string | null;
  isActive: boolean;
  /** SAR */
  totalPaid: number;
  /** Share of all partners' SAR contributions, 0–100. */
  sharePct: number;
  contributionsCount: number;
  lastContributionDate?: string | null;
  paidByYear: YearAmount[];
  /** EGP actually received into the treasury. */
  totalPaidEgp: number;
  /** Σ EGP ÷ Σ SAR of the contributions. */
  averageRate?: number | null;
  contributionsWithoutSar: number;
  paidEgpByYear: YearAmount[];
  /** Fixed info «رسوم التأسيس» = مبالغ مساهمة تأسيس المزرعة (SAR) — not tracked against payments. */
  foundingContributionSar?: number;
}

export interface ShareholdersOverview {
  totalPaid: number;
  totalPaidEgp: number;
  averageRate?: number | null;
  contributionsCount: number;
  contributionsWithoutSar: number;
  years: number[];
  shareholders: ShareholderPosition[];
  /** Fixed info «رسوم التأسيس» per partner (SAR). */
  foundingContributionSar?: number;
}

export interface ShareholderInput {
  nameAr: string; nameEn?: string | null; ownershipPercentage: number;
  phoneWhatsApp?: string | null; email?: string | null;
}
export interface ContributionInput {
  attachmentIds?: string[];
  date: string;
  /** Paid in Saudi riyals. */
  amountSar: number;
  /** Received in EGP — booked in the journal. */
  amount: number;
  description?: string | null; activityId?: string | null;
  paymentMethodId?: string | null; documentNumber?: string | null; notes?: string | null;
}

// ── Workers ───────────────────────────────────────────────────────
export interface Worker {
  id: string;
  nameAr: string;
  nameEn: string;
  role: string;
  monthlySalary?: number | null;
  hireDate?: string | null;
  terminationDate?: string | null;
  isActive: boolean;
  phone?: string | null;
  nationalId?: string | null;
  notes?: string | null;
  totalPaid: number;
  paymentsCount: number;
  lastPaymentDate?: string | null;
  lastPaymentAmount?: number | null;
}
export interface WorkerInput {
  nameAr: string; nameEn?: string | null; role: string; monthlySalary?: number | null;
  hireDate?: string | null; phone?: string | null; nationalId?: string | null; notes?: string | null; isActive: boolean;
}
export interface SalaryPaymentInput {
  attachmentIds?: string[];
  date: string; amount: number; description?: string | null; activityId?: string | null;
  paymentMethodId?: string | null; documentNumber?: string | null; notes?: string | null;
}

// ── Assets ────────────────────────────────────────────────────────
export interface Maintenance {
  id: string; infrastructureItemId: string; itemName: string; title: string; description?: string | null;
  priority: MaintenancePriority; status: MaintenanceStatus; estimatedCost?: number | null; actualCost?: number | null;
  requestDate: string; completionDate?: string | null; assignedTo?: string | null; notes?: string | null;
}
export interface AssetRow {
  id: string;
  category: InfrastructureCategory;
  nameAr: string;
  nameEn: string;
  description?: string | null;
  expenseItemId: string;
  expenseItemName: string;
  totalCost: number;
  costByYear: YearAmount[];
  movementsCount: number;
  firstExpenseDate?: string | null;
  lastExpenseDate?: string | null;
  usefulLifeYears?: number | null;
  annualDepreciation: number;
  accumulatedDepreciation: number;
  netBookValue: number;
  isOperational: boolean;
  location?: string | null;
  specifications?: string | null;
  openMaintenanceCount: number;
}
export interface AssetsOverview {
  totalCost: number;
  totalAccumulatedDepreciation: number;
  totalNetBookValue: number;
  shareOfExpense: number;
  years: number[];
  items: AssetRow[];
  openMaintenance: Maintenance[];
}
export interface AssetDetail { asset: AssetRow; movements: JournalEntry[]; maintenance: Maintenance[]; }
export interface AssetInput {
  category: InfrastructureCategory; nameAr: string; nameEn?: string | null; description?: string | null;
  expenseItemId: string; usefulLifeYears?: number | null; isOperational: boolean;
  location?: string | null; specifications?: string | null;
}
export interface MaintenanceInput {
  title: string; description?: string | null; priority: MaintenancePriority;
  estimatedCost?: number | null; assignedTo?: string | null;
}
export interface MaintenanceUpdateInput {
  status: MaintenanceStatus; actualCost?: number | null; completionDate?: string | null;
  assignedTo?: string | null; notes?: string | null;
}

// ── Lookups & settings ────────────────────────────────────────────
export interface LookupItem {
  id: string; kind: LookupKind; nameAr: string; code?: string | null;
  sortOrder: number; isActive: boolean; isSystem: boolean; usageCount: number;
}
export interface PartyOption { id: string; nameAr: string; isActive: boolean; }
export interface LookupBundle {
  incomeItems: LookupItem[];
  expenseItems: LookupItem[];
  activities: LookupItem[];
  paymentMethods: LookupItem[];
  shareholders: PartyOption[];
  workers: PartyOption[];
}
export interface LookupInput { kind: LookupKind; nameAr: string; sortOrder?: number | null; isActive: boolean; }

export interface FarmSettings {
  projectName: string;
  openingBalance: number;
  ledgerStartDate: string;
  currencyCode: string;
  currencyNameAr: string;
  currencySymbol: string;
  dataSource?: string | null;
  requireAttachments: boolean;
}
export interface FarmSettingsInput { projectName: string; openingBalance: number; ledgerStartDate: string; requireAttachments: boolean; }

// ── Dashboard ─────────────────────────────────────────────────────
/** Paid in SAR and share of all partners' contributions (0–100). */
export interface ShareholderMini { id: string; nameAr: string; totalPaid: number; sharePct: number; }
export interface DashboardData {
  kpis: FinanceKpis;
  selectedYear: number;
  years: number[];
  yearIncome: number;
  yearExpense: number;
  monthly: MonthlyRow[];
  topExpenseItems: AmountShareRow[];
  incomeItems: AmountShareRow[];
  activities: ActivitySummaryRow[];
  shareholders: ShareholderMini[];
  /** Σ SAR paid by all partners. */
  shareholdersPaidSar: number;
  recentMovements: JournalEntry[];
}

// ── Agriculture ───────────────────────────────────────────────────
export interface CropSummary {
  id: string; cropType: CropType; nameAr: string; nameEn: string; isActive: boolean; description?: string | null;
  activityId?: string | null; activityName?: string | null;
  revenue: number; cost: number; net: number; cyclesCount: number; activeCyclesCount: number;
}
export interface Harvest {
  id: string; cropCycleId: string; harvestDate: string; quantity: number; unit: string;
  pricePerUnit?: number | null; totalValue?: number | null; buyerName?: string | null; notes?: string | null;
}
export interface CropCycle {
  id: string; cropId: string; cropName: string; cycleName: string; plantingDate: string;
  expectedHarvestDate?: string | null; actualHarvestDate?: string | null; areaFeddan: number; seedCost?: number | null;
  isCompleted: boolean; notes?: string | null; harvests: Harvest[];
  /** Journal movements linked to this cycle (EGP). */
  income: number; expense: number; net: number; movementsCount: number;
  /** Number of field photos (filled on the crop page). */
  photoCount?: number;
}

// ── Crop cycle photos (timeline: land preparation → harvest) ──────
export type CropStage = 'LandPreparation' | 'Planting' | 'Growth' | 'Flowering' | 'Harvest' | 'Other';
export const CROP_STAGES: CropStage[] = ['LandPreparation', 'Planting', 'Growth', 'Flowering', 'Harvest', 'Other'];
export const CROP_STAGE_AR: Record<CropStage, string> = {
  LandPreparation: 'تجهيز الأرض (التصليح)', Planting: 'الزراعة / الشتل', Growth: 'النمو والخدمة',
  Flowering: 'التزهير والإثمار', Harvest: 'الحصاد', Other: 'أخرى',
};
export const CROP_STAGE_ICON: Record<CropStage, string> = {
  LandPreparation: '🚜', Planting: '🌱', Growth: '🌿', Flowering: '🌼', Harvest: '🌾', Other: '📷',
};
/** `url` / `thumbUrl` are signed paths relative to the API base — usable directly in <img src>. */
export interface CropPhoto {
  id: string; cropCycleId: string; stage: CropStage; takenOn: string; caption?: string | null; fileName: string;
  sizeBytes: number; width?: number | null; height?: number | null; url: string; thumbUrl: string;
  createdAt: string; createdBy?: string | null;
}
export interface CropPhotoPage {
  items: CropPhoto[]; total: number; totalBytes: number; byStage: { stage: CropStage; count: number }[];
  skip: number; take: number;
}
export interface CropPhotoFilter { stage?: CropStage | null; from?: string | null; to?: string | null; }
export interface CropPhotoUpdate { stage: CropStage; takenOn: string; caption?: string | null; }
export interface CropPhotoStorageRow {
  cropId: string; cropName: string; cycleId: string; cycleName: string; isCompleted: boolean;
  count: number; bytes: number; firstTakenOn?: string | null; lastTakenOn?: string | null;
}
export interface CropPhotoStorage { count: number; bytes: number; cycles: CropPhotoStorageRow[]; }
export interface CropPhotoDeleteResult { count: number; bytes: number; }

export interface CropDetail {
  crop: CropSummary; cycles: CropCycle[]; byYear: ActivityYearRow[];
  /** Movements of the crop's activity not linked to any cycle. */
  unassignedIncome: number; unassignedExpense: number; unassignedCount: number;
}
/** Light cycle entry for the journal «الدورة» field and filter. */
export interface CycleOption {
  id: string; cycleName: string; cropId: string; cropName: string; activityId?: string | null;
  isCompleted: boolean; plantingDate: string;
}
/** Create / edit a crop card. `createActivity` links it to an activity with the crop's name (created if missing). */
export interface CropInput {
  nameAr: string; nameEn?: string | null; cropType: CropType; description?: string | null; isActive: boolean;
  activityId?: string | null; createActivity?: boolean;
}
export interface CropCycleInput {
  cycleName: string; plantingDate: string; expectedHarvestDate?: string | null;
  areaFeddan: number; seedCost?: number | null; notes?: string | null;
}
export interface HarvestInput {
  harvestDate: string; quantity: number; unit: string; pricePerUnit?: number | null;
  buyerName?: string | null; notes?: string | null;
}

// ── Backup / restore (admin) ──────────────────────────────────────
export interface BackupTableInfo { name: string; nameAr: string; rows: number; }
export interface BackupInfo { schemaVersion: string; generatedAtUtc: string; tables: BackupTableInfo[]; totalRows: number; }
export interface RestoreResult {
  backupCreatedAtUtc: string; backupSchemaVersion: string; tables: BackupTableInfo[]; totalRows: number;
  /** Automatic backup of the data as it was just before the restore (kept on the server). */
  safetyBackupFile: string; currentBalance: number;
}

// ── Arabic labels ─────────────────────────────────────────────────
export const TYPE_LABEL: Record<TransactionType, string> = { Income: 'وارد', Expense: 'منصرف' };

export const MAINTENANCE_STATUS_LABEL: Record<MaintenanceStatus, string> = {
  Pending: 'قيد الانتظار', InProgress: 'جاري التنفيذ', Completed: 'مكتمل', Cancelled: 'ملغي',
};
export const MAINTENANCE_PRIORITY_LABEL: Record<MaintenancePriority, string> = {
  Low: 'منخفضة', Normal: 'عادية', High: 'عالية', Critical: 'حرجة',
};
export const MAINTENANCE_PRIORITY_BADGE: Record<MaintenancePriority, string> = {
  Low: 'badge-info', Normal: 'badge-success', High: 'badge-warning', Critical: 'badge-danger',
};

export const ASSET_CATEGORY_LABEL: Record<InfrastructureCategory, string> = {
  Well: 'البئر', SolarEnergy: 'الطاقة الشمسية', IrrigationNetwork: 'شبكة الري', LandPreparation: 'تجهيز الأرض',
  Roads: 'الطرق', Buildings: 'الإنشاءات', Equipment: 'المعدات', Windbreaks: 'مصدات الرياح',
  WaterPond: 'بركة المياه', Electricity: 'الكهرباء',
};
export const ASSET_CATEGORY_ICON: Record<InfrastructureCategory, string> = {
  Well: '💧', SolarEnergy: '☀️', IrrigationNetwork: '🌊', LandPreparation: '🚜', Roads: '🛣️',
  Buildings: '🏠', Equipment: '⚙️', Windbreaks: '🌬️', WaterPond: '🏞️', Electricity: '⚡',
};

export const LOOKUP_KIND_LABEL: Record<LookupKind, string> = {
  IncomeItem: 'بنود الوارد', ExpenseItem: 'بنود المنصرف', Activity: 'الأنشطة / المحاصيل', PaymentMethod: 'طرق الدفع',
};

export const CROP_ICON: Record<CropType, string> = {
  Alfalfa: '🌿', SeasonalCrop: '🌾', Lemon: '🍋', Mango: '🥭', SaidiDates: '🌴',
  Livestock: '🐄', FishFarm: '🐟', MedjoolDates: '🌴', Other: '🌱',
};
/** Crop types in the order shown in the crop form. */
export const CROP_TYPE_LABEL: Record<CropType, string> = {
  SeasonalCrop: 'زراعة موسمية (قمح، ذرة ...)', Alfalfa: 'البرسيم الحجازي', SaidiDates: 'نخيل صعيدي',
  MedjoolDates: 'نخيل مجدول', Lemon: 'ليمون / موالح', Mango: 'مانجو / فاكهة', Livestock: 'إنتاج حيواني',
  FishFarm: 'مزرعة سمكية', Other: 'أخرى',
};
export const CROP_COLOR: Record<CropType, string> = {
  Alfalfa: '#4caf50', SeasonalCrop: '#c8a84b', Lemon: '#ffeb3b', Mango: '#ff9800',
  SaidiDates: '#8d6e63', Livestock: '#9e9e9e', FishFarm: '#03a9f4', MedjoolDates: '#a1887f', Other: '#66bb6a',
};
