export type CyclePhase = 'menstrual' | 'follicular' | 'ovulation' | 'luteal';
export type UserRole = 'girl' | 'partner';
export type Severity = 'mild' | 'moderate' | 'severe';
export type FlowLevel = 'spotting' | 'light' | 'medium' | 'heavy';
export type SymptomCategory = 'physical' | 'emotional' | 'menstrual';
export type SymptomShareMode = 'none' | 'all' | 'physical_only' | 'emotional_only' | 'selected';

export interface SymptomCatalogItem {
  key: string;
  label: string;
  category: SymptomCategory;
}

export const PHYSICAL_SYMPTOMS: SymptomCatalogItem[] = [
  { key: 'cramps', label: 'Cramps', category: 'physical' },
  { key: 'lower_abdominal_pain', label: 'Lower abdominal pain', category: 'physical' },
  { key: 'backache', label: 'Backache', category: 'physical' },
  { key: 'headache', label: 'Headache', category: 'physical' },
  { key: 'breast_tenderness', label: 'Breast tenderness', category: 'physical' },
  { key: 'bloating', label: 'Bloating', category: 'physical' },
  { key: 'nausea', label: 'Nausea', category: 'physical' },
  { key: 'dizziness', label: 'Dizziness', category: 'physical' },
  { key: 'fatigue', label: 'Fatigue', category: 'physical' },
  { key: 'acne', label: 'Acne', category: 'physical' },
  { key: 'food_cravings', label: 'Food cravings', category: 'physical' },
  { key: 'appetite_changes', label: 'Appetite changes', category: 'physical' },
  { key: 'sleep_disturbances', label: 'Sleep disturbances', category: 'physical' },
];

export const EMOTIONAL_SYMPTOMS: SymptomCatalogItem[] = [
  { key: 'stress', label: 'Stress', category: 'emotional' },
  { key: 'anxiety', label: 'Anxiety', category: 'emotional' },
  { key: 'irritability', label: 'Irritability', category: 'emotional' },
  { key: 'sadness', label: 'Sadness', category: 'emotional' },
  { key: 'mood_swings', label: 'Mood swings', category: 'emotional' },
  { key: 'feeling_overwhelmed', label: 'Feeling overwhelmed', category: 'emotional' },
  { key: 'happiness', label: 'Happiness', category: 'emotional' },
  { key: 'low_motivation', label: 'Low motivation', category: 'emotional' },
  { key: 'feeling_energetic', label: 'Feeling energetic', category: 'emotional' },
  { key: 'difficulty_concentrating', label: 'Difficulty concentrating', category: 'emotional' },
];

export const ALL_SYMPTOMS: SymptomCatalogItem[] = [
  ...PHYSICAL_SYMPTOMS,
  ...EMOTIONAL_SYMPTOMS,
];

export const MOOD_OPTIONS = [
  'Calm & cozy',
  'Happy & bright',
  'Sensitive & emotional',
  'Tired & quiet',
  'Anxious or stressed',
  'Irritable',
  'Hopeful & motivated',
  'Need extra cuddles',
];

export const PHASE_INFO: Record<
  CyclePhase,
  {
    name: string;
    shortName: string;
    catTitle: string;
    girlSummary: string;
    partnerExplanation: string;
    partnerSupport: string[];
    accentBg: string;
    accentText: string;
    accentBorder: string;
    accentHex: string;
  }
> = {
  menstrual: {
    name: 'Menstrual Phase',
    shortName: 'Menstrual',
    catTitle: 'Cozy Blanket Kitty',
    girlSummary:
      'Your body is shedding the uterine lining. Rest, warmth, gentle hydration, and extra self-kindness help most right now.',
    partnerExplanation:
      'Her period is currently active. Hormone levels are at their lowest, which often brings physical fatigue, cramps, and a stronger need for rest and warmth.',
    partnerSupport: [
      'Offer a warm heating pad, cozy blanket, or her favorite hot tea without being asked.',
      'Take over small chores or errands so she can rest comfortably.',
      'Be extra gentle, patient, and reassuring with her energy levels.',
    ],
    accentBg: 'bg-rose-50',
    accentText: 'text-rose-800',
    accentBorder: 'border-rose-200',
    accentHex: '#E88DA3',
  },
  follicular: {
    name: 'Follicular Phase',
    shortName: 'Follicular',
    catTitle: 'Curious Bloom Kitty',
    girlSummary:
      'Estrogen is rising gently after your period. Many people notice fresh curiosity, lighter moods, and returning steady energy.',
    partnerExplanation:
      'Her body is preparing a new cycle after her period ends. Estrogen rises gradually, often bringing clearer focus, lightness, and playful energy.',
    partnerSupport: [
      'Plan a casual walk, coffee date, or creative activity together.',
      'Celebrate her renewed energy and match her enthusiasm.',
      'Keep communication open and lighthearted.',
    ],
    accentBg: 'bg-violet-50',
    accentText: 'text-violet-800',
    accentBorder: 'border-violet-200',
    accentHex: '#B6A6E8',
  },
  ovulation: {
    name: 'Ovulation Phase',
    shortName: 'Ovulation',
    catTitle: 'Sunbeam Daisy Kitty',
    girlSummary:
      'Estimated mid-cycle transition when hormones peak. Remember this window is only an estimate and not contraception guidance.',
    partnerExplanation:
      'This is the estimated mid-cycle window when hormones peak. She may feel more social or expressive, or sometimes experience mild mid-cycle sensitivity.',
    partnerSupport: [
      'Share genuine compliments and plan quality time together.',
      'Listen closely to how she feels—some people feel glowing while others feel tender or bloated.',
      'Show affection in her favorite way.',
    ],
    accentBg: 'bg-amber-50',
    accentText: 'text-amber-800',
    accentBorder: 'border-amber-200',
    accentHex: '#F3B89A',
  },
  luteal: {
    name: 'Luteal Phase',
    shortName: 'Luteal',
    catTitle: 'Moonlight Tea Kitty',
    girlSummary:
      'Progesterone rises and later tapers before your next period. Cravings, slower mornings, and deeper emotional sensitivity are very common.',
    partnerExplanation:
      'In the days leading up to her next period, progesterone rises and then drops. This can cause lower energy, bloating, cravings, or heightened emotional sensitivity.',
    partnerSupport: [
      'Offer calm reassurance and avoid taking sudden mood shifts personally.',
      'Keep her favorite snacks or comfort food nearby.',
      'Create a peaceful, low-pressure evening together.',
    ],
    accentBg: 'bg-sky-50',
    accentText: 'text-sky-800',
    accentBorder: 'border-sky-200',
    accentHex: '#93BEE2',
  },
};

export function getTodayISO(timezone?: string): string {
  try {
    if (timezone) {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date());
      const y = parts.find((p) => p.type === 'year')?.value;
      const m = parts.find((p) => p.type === 'month')?.value;
      const d = parts.find((p) => p.type === 'day')?.value;
      if (y && m && d) return `${y}-${m}-${d}`;
    }
  } catch {
    // fallback to UTC date
  }
  return new Date().toISOString().slice(0, 10);
}

export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export function formatISODate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(iso: string, days: number): string {
  const d = parseISODate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return formatISODate(d);
}

export function diffDays(fromISO: string, toISO: string): number {
  const a = parseISODate(fromISO).getTime();
  const b = parseISODate(toISO).getTime();
  return Math.round((b - a) / 86400000);
}

export interface CycleSettingsInput {
  lastPeriodStartDate: string | null;
  lastPeriodEndDate: string | null;
  averageCycleLength: number;
  averagePeriodDuration: number;
  cycleRegularity: string;
}

export interface PeriodRecordInput {
  id: number;
  startDate: string;
  endDate: string | null;
  flowSummary: string | null;
  notes?: string | null;
}

export interface CalculatedCycleState {
  hasBaseline: boolean;
  effectiveLastPeriodStart: string | null;
  effectiveCycleLength: number;
  effectivePeriodDuration: number;
  cycleDay: number | null;
  phase: CyclePhase | null;
  cycleProgressPercent: number;
  predictedNextPeriodStart: string | null;
  predictedNextPeriodEnd: string | null;
  daysUntilNextPeriod: number | null;
  estimatedOvulationDate: string | null;
  fertileWindowStart: string | null;
  fertileWindowEnd: string | null;
  isRegular: boolean;
  disclaimer: string;
}

export function calculateCycleState(
  settings: CycleSettingsInput | null | undefined,
  periodRecords: PeriodRecordInput[],
  referenceDate: string,
): CalculatedCycleState {
  const sortedPeriods = [...periodRecords].sort((a, b) =>
    b.startDate.localeCompare(a.startDate),
  );

  // Derive empirical cycle length if >= 2 period records exist within sensible bounds (18-50 days)
  let effectiveCycleLength = settings?.averageCycleLength ?? 28;
  if (sortedPeriods.length >= 2) {
    const intervals: number[] = [];
    for (let i = 0; i < sortedPeriods.length - 1; i++) {
      const gap = diffDays(sortedPeriods[i + 1].startDate, sortedPeriods[i].startDate);
      if (gap >= 18 && gap <= 55) {
        intervals.push(gap);
      }
    }
    if (intervals.length > 0) {
      const avg = Math.round(intervals.reduce((acc, v) => acc + v, 0) / intervals.length);
      effectiveCycleLength = Math.max(20, Math.min(45, avg));
    }
  }

  let effectivePeriodDuration = settings?.averagePeriodDuration ?? 5;
  const durations = sortedPeriods
    .filter((p) => p.endDate)
    .map((p) => diffDays(p.startDate, p.endDate!) + 1)
    .filter((d) => d >= 1 && d <= 12);
  if (durations.length > 0) {
    effectivePeriodDuration = Math.round(
      durations.reduce((acc, v) => acc + v, 0) / durations.length,
    );
  }

  // Pick most recent start date from period records or cycle settings
  let effectiveLastStart = settings?.lastPeriodStartDate ?? null;
  if (sortedPeriods.length > 0) {
    const latestFromRecords = sortedPeriods[0].startDate;
    if (!effectiveLastStart || latestFromRecords >= effectiveLastStart) {
      effectiveLastStart = latestFromRecords;
    }
  }

  const disclaimer =
    'All cycle phases, ovulation dates, and fertile windows shown in PURRiod are estimates based on logged data and are not medical advice or contraception guidance.';

  if (!effectiveLastStart) {
    return {
      hasBaseline: false,
      effectiveLastPeriodStart: null,
      effectiveCycleLength,
      effectivePeriodDuration,
      cycleDay: null,
      phase: null,
      cycleProgressPercent: 0,
      predictedNextPeriodStart: null,
      predictedNextPeriodEnd: null,
      daysUntilNextPeriod: null,
      estimatedOvulationDate: null,
      fertileWindowStart: null,
      fertileWindowEnd: null,
      isRegular: (settings?.cycleRegularity ?? 'regular') === 'regular',
      disclaimer,
    };
  }

  const daysSinceStart = diffDays(effectiveLastStart, referenceDate);
  // If user entered a period that starts in future or way past, handle gracefully
  const rawCycleDay = daysSinceStart >= 0 ? daysSinceStart + 1 : 1;

  // Determine cycle anchor for current cycle predictions
  const cyclesElapsed =
    rawCycleDay > effectiveCycleLength
      ? Math.floor((rawCycleDay - 1) / effectiveCycleLength)
      : 0;
  const currentCycleAnchor =
    cyclesElapsed > 0
      ? addDays(effectiveLastStart, cyclesElapsed * effectiveCycleLength)
      : effectiveLastStart;

  const cycleDay =
    daysSinceStart >= 0
      ? ((rawCycleDay - 1) % effectiveCycleLength) + 1
      : 1;

  const predictedNextPeriodStart = addDays(currentCycleAnchor, effectiveCycleLength);
  const predictedNextPeriodEnd = addDays(
    predictedNextPeriodStart,
    Math.max(0, effectivePeriodDuration - 1),
  );
  const daysUntilNextPeriod = diffDays(referenceDate, predictedNextPeriodStart);

  const ovulationOffset = Math.max(8, effectiveCycleLength - 14);
  const estimatedOvulationDate = addDays(currentCycleAnchor, ovulationOffset);
  const fertileWindowStart = addDays(estimatedOvulationDate, -4);
  const fertileWindowEnd = addDays(estimatedOvulationDate, 1);

  // Check if referenceDate falls inside an explicitly logged period record
  const activeLoggedPeriod = sortedPeriods.find((p) => {
    const end = p.endDate ?? addDays(p.startDate, effectivePeriodDuration - 1);
    return referenceDate >= p.startDate && referenceDate <= end;
  });

  let phase: CyclePhase;
  if (activeLoggedPeriod || cycleDay <= effectivePeriodDuration) {
    phase = 'menstrual';
  } else if (cycleDay < ovulationOffset) {
    phase = 'follicular';
  } else if (cycleDay <= ovulationOffset + 2) {
    phase = 'ovulation';
  } else {
    phase = 'luteal';
  }

  const cycleProgressPercent = Math.min(
    100,
    Math.max(4, Math.round((cycleDay / effectiveCycleLength) * 100)),
  );

  return {
    hasBaseline: true,
    effectiveLastPeriodStart: effectiveLastStart,
    effectiveCycleLength,
    effectivePeriodDuration,
    cycleDay,
    phase,
    cycleProgressPercent,
    predictedNextPeriodStart,
    predictedNextPeriodEnd,
    daysUntilNextPeriod,
    estimatedOvulationDate,
    fertileWindowStart,
    fertileWindowEnd,
    isRegular: (settings?.cycleRegularity ?? 'regular') === 'regular',
    disclaimer,
  };
}

export interface CalendarDayInfo {
  date: string;
  dayOfMonth: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isActualPeriod: boolean;
  isPredictedPeriod: boolean;
  isEstimatedOvulation: boolean;
  isFertileWindow: boolean;
  estimatedPhase: CyclePhase | null;
  hasCheckin: boolean;
  flowLevel: FlowLevel | null;
}

export function buildCalendarMonth(
  year: number,
  monthZeroIndexed: number,
  settings: CycleSettingsInput | null | undefined,
  periodRecords: PeriodRecordInput[],
  checkins: Array<{ entryDate: string; flowLevel: string | null }>,
  todayISO: string,
): CalendarDayInfo[] {
  const firstDay = new Date(Date.UTC(year, monthZeroIndexed, 1));
  const startWeekday = firstDay.getUTCDay(); // 0 = Sun
  const gridStart = formatISODate(
    new Date(Date.UTC(year, monthZeroIndexed, 1 - startWeekday)),
  );

  const checkinMap = new Map<string, { flowLevel: string | null }>();
  for (const c of checkins) {
    checkinMap.set(c.entryDate, { flowLevel: c.flowLevel });
  }

  const state = calculateCycleState(settings, periodRecords, todayISO);
  const days: CalendarDayInfo[] = [];

  for (let i = 0; i < 42; i++) {
    const iso = addDays(gridStart, i);
    const d = parseISODate(iso);
    const inCurrentMonth = d.getUTCMonth() === monthZeroIndexed;

    // Check actual logged period
    const isActualPeriod = periodRecords.some((p) => {
      const end = p.endDate ?? addDays(p.startDate, (settings?.averagePeriodDuration ?? 5) - 1);
      return iso >= p.startDate && iso <= end;
    });

    // Check predicted period across next 2 cycles
    let isPredictedPeriod = false;
    let isEstimatedOvulation = false;
    let isFertileWindow = false;
    let estimatedPhase: CyclePhase | null = null;

    if (state.hasBaseline && state.effectiveLastPeriodStart) {
      const len = state.effectiveCycleLength;
      const dur = state.effectivePeriodDuration;
      const ovOffset = Math.max(8, len - 14);
      const dayDelta = diffDays(state.effectiveLastPeriodStart, iso);

      if (dayDelta >= 0) {
        const modDay = (dayDelta % len) + 1;
        if (iso >= (state.predictedNextPeriodStart ?? '') && modDay <= dur) {
          isPredictedPeriod = !isActualPeriod;
        } else if (
          state.predictedNextPeriodStart &&
          iso >= state.predictedNextPeriodStart &&
          iso <= addDays(state.predictedNextPeriodStart, dur - 1)
        ) {
          isPredictedPeriod = !isActualPeriod;
        }
        if (modDay === ovOffset + 1) {
          isEstimatedOvulation = true;
        }
        if (modDay >= ovOffset - 3 && modDay <= ovOffset + 2) {
          isFertileWindow = true;
        }
        if (isActualPeriod || modDay <= dur) {
          estimatedPhase = 'menstrual';
        } else if (modDay < ovOffset) {
          estimatedPhase = 'follicular';
        } else if (modDay <= ovOffset + 2) {
          estimatedPhase = 'ovulation';
        } else {
          estimatedPhase = 'luteal';
        }
      }
    }

    const ci = checkinMap.get(iso);

    days.push({
      date: iso,
      dayOfMonth: d.getUTCDate(),
      inCurrentMonth,
      isToday: iso === todayISO,
      isActualPeriod,
      isPredictedPeriod,
      isEstimatedOvulation,
      isFertileWindow,
      estimatedPhase,
      hasCheckin: Boolean(ci),
      flowLevel: (ci?.flowLevel as FlowLevel | null) ?? null,
    });
  }

  return days;
}
