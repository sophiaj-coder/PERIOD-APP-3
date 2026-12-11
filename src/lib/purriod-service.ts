import crypto from 'node:crypto';
import { and, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  checkinSymptoms,
  cyclePredictions,
  cycleSettings,
  dailyCheckins,
  notifications,
  partnerInvitations,
  partnerLoveNotes,
  partnerRelationships,
  periodRecords,
  profiles,
  reminderPreferences,
  sharingPermissions,
  users,
} from '../db/schema.ts';
import {
  calculateCycleState,
  diffDays,
  getTodayISO,
  PHASE_INFO,
  type CyclePhase,
  type FlowLevel,
  type Severity,
  type SymptomShareMode,
  type UserRole,
} from '../shared/cycleEngine.ts';

export const GIRL_REMINDER_DEFAULTS = [
  { category: 'daily_checkin', reminderTime: '20:00', frequency: 'daily' },
  { category: 'upcoming_period', reminderTime: '09:00', frequency: 'cycle_based' },
  { category: 'period_logging', reminderTime: '10:00', frequency: 'cycle_based' },
  { category: 'ovulation', reminderTime: '09:00', frequency: 'cycle_based' },
  { category: 'hydration', reminderTime: '14:00', frequency: 'daily' },
  { category: 'general_wellness', reminderTime: '18:00', frequency: 'daily' },
];

export const PARTNER_REMINDER_DEFAULTS = [
  { category: 'period_approaching', reminderTime: '09:00', frequency: 'cycle_based' },
  { category: 'support_check', reminderTime: '19:00', frequency: 'daily' },
  { category: 'love_note', reminderTime: '12:00', frequency: 'daily' },
  { category: 'hydration_care', reminderTime: '15:00', frequency: 'daily' },
  { category: 'comfort_prep', reminderTime: '18:00', frequency: 'cycle_based' },
];

export async function ensureUserDefaults(
  userId: number,
  displayName: string,
  role?: UserRole | null,
) {
  try {
    const existingProfile = await db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .limit(1);

    let profile = existingProfile[0];
    if (!profile) {
      const inserted = await db
        .insert(profiles)
        .values({
          userId,
          displayName: displayName || 'Kitty Friend',
          role: role ?? null,
          onboardingCompleted: false,
        })
        .returning();
      profile = inserted[0];
    }

    const existingSettings = await db
      .select()
      .from(cycleSettings)
      .where(eq(cycleSettings.userId, userId))
      .limit(1);

    if (!existingSettings[0]) {
      await db.insert(cycleSettings).values({
        userId,
        averageCycleLength: 28,
        averagePeriodDuration: 5,
        cycleRegularity: 'regular',
      });
    }

    return profile;
  } catch (error) {
    console.error('Failed to ensure user defaults:', error);
    throw new Error('Could not initialize user profile.', { cause: error });
  }
}

export async function ensureReminderDefaults(userId: number, role: UserRole) {
  const defaults = role === 'partner' ? PARTNER_REMINDER_DEFAULTS : GIRL_REMINDER_DEFAULTS;
  const existing = await db
    .select()
    .from(reminderPreferences)
    .where(eq(reminderPreferences.userId, userId));

  const existingCats = new Set(existing.map((r) => r.category));
  const missing = defaults.filter((d) => !existingCats.has(d.category));

  if (missing.length > 0) {
    await db
      .insert(reminderPreferences)
      .values(
        missing.map((m) => ({
          userId,
          category: m.category,
          enabled: true,
          reminderTime: m.reminderTime,
          frequency: m.frequency,
        })),
      )
      .onConflictDoNothing();
  }

  return db
    .select()
    .from(reminderPreferences)
    .where(eq(reminderPreferences.userId, userId));
}

export async function recomputeAndStorePredictions(userId: number, timezone = 'UTC') {
  try {
    const [settingsRow] = await db
      .select()
      .from(cycleSettings)
      .where(eq(cycleSettings.userId, userId))
      .limit(1);

    const records = await db
      .select()
      .from(periodRecords)
      .where(eq(periodRecords.userId, userId))
      .orderBy(desc(periodRecords.startDate));

    const todayISO = getTodayISO(timezone);
    const state = calculateCycleState(settingsRow ?? null, records, todayISO);

    await db
      .insert(cyclePredictions)
      .values({
        userId,
        predictedNextPeriodStart: state.predictedNextPeriodStart,
        predictedNextPeriodEnd: state.predictedNextPeriodEnd,
        estimatedOvulationDate: state.estimatedOvulationDate,
        fertileWindowStart: state.fertileWindowStart,
        fertileWindowEnd: state.fertileWindowEnd,
        computedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: cyclePredictions.userId,
        set: {
          predictedNextPeriodStart: state.predictedNextPeriodStart,
          predictedNextPeriodEnd: state.predictedNextPeriodEnd,
          estimatedOvulationDate: state.estimatedOvulationDate,
          fertileWindowStart: state.fertileWindowStart,
          fertileWindowEnd: state.fertileWindowEnd,
          computedAt: new Date(),
        },
      });

    return { settings: settingsRow ?? null, periodRecords: records, cycleState: state };
  } catch (error) {
    console.error('Failed to recompute predictions:', error);
    throw new Error('Could not compute cycle predictions.', { cause: error });
  }
}

export async function getApprovedPartnerIdForGirl(girlUserId: number): Promise<number | null> {
  const [rel] = await db
    .select()
    .from(partnerRelationships)
    .where(
      and(
        eq(partnerRelationships.girlUserId, girlUserId),
        eq(partnerRelationships.status, 'approved'),
      ),
    )
    .limit(1);
  return rel?.partnerUserId ?? null;
}

export async function createInAppNotification(
  userId: number,
  type: string,
  title: string,
  message: string,
) {
  try {
    await db.insert(notifications).values({
      userId,
      type,
      title,
      message,
      isRead: false,
    });
  } catch (error) {
    console.error('Notification insert failed:', error);
  }
}

export interface SharedCheckinOutput {
  entryDate: string;
  hasUpdate: boolean;
  message: string;
  overallMood: string | null;
  flowLevel: FlowLevel | null;
  energyLevel: string | null;
  physicalSymptoms: Array<{ key: string; label: string; severity: Severity }>;
  emotionalSymptoms: Array<{ key: string; label: string; severity: Severity }>;
  supportiveSuggestion: string | null;
}

function buildSupportiveSuggestion(
  phase: CyclePhase | null,
  symptoms: Array<{ key: string; category: string; severity: string }>,
  mood: string | null,
): string {
  const severeOrModerate = symptoms.filter(
    (s) => s.severity === 'severe' || s.severity === 'moderate',
  );
  const keys = new Set(symptoms.map((s) => s.key));

  if (keys.has('cramps') || keys.has('lower_abdominal_pain') || keys.has('backache')) {
    return 'She is experiencing physical discomfort today. Offering a warm heating pad, tea, and quiet rest would mean a lot.';
  }
  if (
    keys.has('stress') ||
    keys.has('anxiety') ||
    keys.has('feeling_overwhelmed') ||
    keys.has('sadness') ||
    mood === 'Anxious or stressed' ||
    mood === 'Sensitive & emotional'
  ) {
    return 'She might appreciate some extra patience, gentle listening, and warm reassurance today.';
  }
  if (keys.has('fatigue') || keys.has('sleep_disturbances') || severeOrModerate.length >= 3) {
    return 'Her energy seems lower today—handling a small errand or bringing her favorite comfort snack is a thoughtful touch.';
  }
  if (keys.has('happiness') || keys.has('feeling_energetic') || mood === 'Happy & bright') {
    return 'She is feeling bright today! A sweet compliment or planning a cozy date together would be wonderful.';
  }
  if (phase && PHASE_INFO[phase]) {
    return PHASE_INFO[phase].partnerSupport[0];
  }
  return 'Send a gentle check-in text to let her know you are thinking of her today.';
}

export function filterCheckinForPartner(
  checkin: typeof dailyCheckins.$inferSelect | undefined,
  symptoms: Array<typeof checkinSymptoms.$inferSelect>,
  perms: typeof sharingPermissions.$inferSelect,
  sharedPhase: CyclePhase | null,
  entryDate: string,
): SharedCheckinOutput {
  if (
    perms.sharingPaused ||
    perms.keepCheckinsPrivate ||
    !checkin ||
    checkin.isHiddenFromPartner
  ) {
    return {
      entryDate,
      hasUpdate: false,
      message: "She hasn't updated today's check-in yet.",
      overallMood: null,
      flowLevel: null,
      energyLevel: null,
      physicalSymptoms: [],
      emotionalSymptoms: [],
      supportiveSuggestion: null,
    };
  }

  const mode = perms.symptomShareMode as SymptomShareMode;
  const selectedSet = new Set(perms.selectedSymptomKeys ?? []);

  const allowedSymptoms = symptoms.filter((s) => {
    if (mode === 'none') return false;
    if (mode === 'all') return s.category === 'physical' || s.category === 'emotional';
    if (mode === 'physical_only') return s.category === 'physical';
    if (mode === 'emotional_only') return s.category === 'emotional';
    if (mode === 'selected') return selectedSet.has(s.symptomKey);
    return false;
  });

  const physicalSymptoms = allowedSymptoms
    .filter((s) => s.category === 'physical')
    .map((s) => ({
      key: s.symptomKey,
      label: s.symptomLabel,
      severity: s.severity as Severity,
    }));

  const emotionalSymptoms = allowedSymptoms
    .filter((s) => s.category === 'emotional')
    .map((s) => ({
      key: s.symptomKey,
      label: s.symptomLabel,
      severity: s.severity as Severity,
    }));

  const overallMood = perms.shareMood ? checkin.overallMood : null;
  const flowLevel = perms.shareFlowLevel ? ((checkin.flowLevel as FlowLevel | null) ?? null) : null;
  const energyLevel = perms.shareGeneralSummary ? checkin.energyLevel : null;

  const hasAnySharedDetails =
    physicalSymptoms.length > 0 ||
    emotionalSymptoms.length > 0 ||
    Boolean(overallMood) ||
    Boolean(flowLevel) ||
    Boolean(energyLevel);

  const supportiveSuggestion = perms.shareGeneralSummary
    ? buildSupportiveSuggestion(
        sharedPhase,
        allowedSymptoms.map((s) => ({
          key: s.symptomKey,
          category: s.category,
          severity: s.severity,
        })),
        overallMood,
      )
    : null;

  return {
    entryDate,
    hasUpdate: hasAnySharedDetails || perms.shareGeneralSummary,
    message: hasAnySharedDetails
      ? "Today's update about your girl"
      : 'She checked in today with private symptom details.',
    overallMood,
    flowLevel,
    energyLevel,
    physicalSymptoms,
    emotionalSymptoms,
    supportiveSuggestion,
  };
}

export async function getAuthorizedPartnerDashboard(partnerUserId: number) {
  const [rel] = await db
    .select()
    .from(partnerRelationships)
    .where(
      and(
        eq(partnerRelationships.partnerUserId, partnerUserId),
        eq(partnerRelationships.status, 'approved'),
      ),
    )
    .limit(1);

  if (!rel) {
    // Check if pending or disconnected
    const [latestRel] = await db
      .select()
      .from(partnerRelationships)
      .where(eq(partnerRelationships.partnerUserId, partnerUserId))
      .orderBy(desc(partnerRelationships.updatedAt))
      .limit(1);

    return {
      connected: false,
      relationshipStatus: latestRel?.status ?? 'none',
      girlName: null,
      sharingPaused: false,
      permissions: null,
      cycle: null,
      todayUpdate: null,
    };
  }

  const [girlProfile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, rel.girlUserId))
    .limit(1);

  let [perms] = await db
    .select()
    .from(sharingPermissions)
    .where(eq(sharingPermissions.relationshipId, rel.id))
    .limit(1);

  if (!perms) {
    const inserted = await db
      .insert(sharingPermissions)
      .values({
        relationshipId: rel.id,
        girlUserId: rel.girlUserId,
      })
      .returning();
    perms = inserted[0];
  }

  const girlName = girlProfile?.displayName || 'Your Girl';

  if (perms.sharingPaused) {
    return {
      connected: true,
      relationshipStatus: 'approved',
      girlName,
      sharingPaused: true,
      permissions: {
        shareCyclePhase: false,
        shareCycleDay: false,
        shareUpcomingPeriod: false,
        shareOvulation: false,
        shareFlowLevel: false,
        shareGeneralSummary: false,
        shareMood: false,
        symptomShareMode: 'none',
      },
      cycle: null,
      todayUpdate: {
        entryDate: getTodayISO(girlProfile?.timezone || 'UTC'),
        hasUpdate: false,
        message: 'Sharing is currently paused by her privacy settings.',
        overallMood: null,
        flowLevel: null,
        energyLevel: null,
        physicalSymptoms: [],
        emotionalSymptoms: [],
        supportiveSuggestion: 'Give her quiet space and check back when she resumes sharing.',
      },
    };
  }

  const [settings] = await db
    .select()
    .from(cycleSettings)
    .where(eq(cycleSettings.userId, rel.girlUserId))
    .limit(1);

  const periods = await db
    .select()
    .from(periodRecords)
    .where(eq(periodRecords.userId, rel.girlUserId))
    .orderBy(desc(periodRecords.startDate));

  const todayISO = getTodayISO(girlProfile?.timezone || 'UTC');
  const cycleState = calculateCycleState(settings ?? null, periods, todayISO);

  const [todayCheckin] = await db
    .select()
    .from(dailyCheckins)
    .where(
      and(
        eq(dailyCheckins.userId, rel.girlUserId),
        eq(dailyCheckins.entryDate, todayISO),
      ),
    )
    .limit(1);

  const todaySymptoms = todayCheckin
    ? await db
        .select()
        .from(checkinSymptoms)
        .where(eq(checkinSymptoms.checkinId, todayCheckin.id))
    : [];

  const sharedPhase = perms.shareCyclePhase ? cycleState.phase : null;
  const todayUpdate = filterCheckinForPartner(
    todayCheckin,
    todaySymptoms,
    perms,
    sharedPhase,
    todayISO,
  );

  return {
    connected: true,
    relationshipStatus: 'approved',
    girlName,
    sharingPaused: false,
    permissions: {
      shareCyclePhase: perms.shareCyclePhase,
      shareCycleDay: perms.shareCycleDay,
      shareUpcomingPeriod: perms.shareUpcomingPeriod,
      shareOvulation: perms.shareOvulation,
      shareFlowLevel: perms.shareFlowLevel,
      shareGeneralSummary: perms.shareGeneralSummary,
      shareMood: perms.shareMood,
      symptomShareMode: perms.symptomShareMode,
    },
    cycle: {
      hasBaseline: cycleState.hasBaseline,
      phase: sharedPhase,
      phaseDetails: sharedPhase ? PHASE_INFO[sharedPhase] : null,
      cycleDay: perms.shareCycleDay ? cycleState.cycleDay : null,
      cycleLength: perms.shareCycleDay ? cycleState.effectiveCycleLength : null,
      predictedNextPeriodStart: perms.shareUpcomingPeriod
        ? cycleState.predictedNextPeriodStart
        : null,
      daysUntilNextPeriod: perms.shareUpcomingPeriod
        ? cycleState.daysUntilNextPeriod
        : null,
      estimatedOvulationDate: perms.shareOvulation
        ? cycleState.estimatedOvulationDate
        : null,
      fertileWindowStart: perms.shareOvulation ? cycleState.fertileWindowStart : null,
      fertileWindowEnd: perms.shareOvulation ? cycleState.fertileWindowEnd : null,
      disclaimer: cycleState.disclaimer,
    },
    todayUpdate,
  };
}

export async function getAuthorizedPartnerUpdates(partnerUserId: number) {
  const [rel] = await db
    .select()
    .from(partnerRelationships)
    .where(
      and(
        eq(partnerRelationships.partnerUserId, partnerUserId),
        eq(partnerRelationships.status, 'approved'),
      ),
    )
    .limit(1);

  if (!rel) return { connected: false, sharingPaused: false, updates: [] };

  const [perms] = await db
    .select()
    .from(sharingPermissions)
    .where(eq(sharingPermissions.relationshipId, rel.id))
    .limit(1);

  if (!perms || perms.sharingPaused || perms.keepCheckinsPrivate) {
    return {
      connected: true,
      sharingPaused: perms?.sharingPaused ?? false,
      keepCheckinsPrivate: perms?.keepCheckinsPrivate ?? false,
      updates: [],
    };
  }

  const checkins = await db
    .select()
    .from(dailyCheckins)
    .where(
      and(
        eq(dailyCheckins.userId, rel.girlUserId),
        eq(dailyCheckins.isHiddenFromPartner, false),
      ),
    )
    .orderBy(desc(dailyCheckins.entryDate))
    .limit(14);

  if (checkins.length === 0) {
    return { connected: true, sharingPaused: false, updates: [] };
  }

  const checkinIds = checkins.map((c) => c.id);
  const allSymptoms = await db
    .select()
    .from(checkinSymptoms)
    .where(inArray(checkinSymptoms.checkinId, checkinIds));

  const symptomsByCheckin = new Map<number, Array<typeof checkinSymptoms.$inferSelect>>();
  for (const s of allSymptoms) {
    const arr = symptomsByCheckin.get(s.checkinId) ?? [];
    arr.push(s);
    symptomsByCheckin.set(s.checkinId, arr);
  }

  const updates = checkins.map((ci) =>
    filterCheckinForPartner(
      ci,
      symptomsByCheckin.get(ci.id) ?? [],
      perms,
      null,
      ci.entryDate,
    ),
  );

  return { connected: true, sharingPaused: false, updates };
}

export async function buildGirlInsights(userId: number) {
  const periods = await db
    .select()
    .from(periodRecords)
    .where(eq(periodRecords.userId, userId))
    .orderBy(desc(periodRecords.startDate));

  const checkins = await db
    .select()
    .from(dailyCheckins)
    .where(eq(dailyCheckins.userId, userId))
    .orderBy(desc(dailyCheckins.entryDate))
    .limit(120);

  const checkinIds = checkins.map((c) => c.id);
  const symptoms =
    checkinIds.length > 0
      ? await db
          .select()
          .from(checkinSymptoms)
          .where(inArray(checkinSymptoms.checkinId, checkinIds))
      : [];

  // 1. Frequently logged symptoms
  const symptomCounts = new Map<
    string,
    {
      key: string;
      label: string;
      category: string;
      count: number;
      mild: number;
      moderate: number;
      severe: number;
    }
  >();

  for (const s of symptoms) {
    const cur = symptomCounts.get(s.symptomKey) ?? {
      key: s.symptomKey,
      label: s.symptomLabel,
      category: s.category,
      count: 0,
      mild: 0,
      moderate: 0,
      severe: 0,
    };
    cur.count += 1;
    if (s.severity === 'mild') cur.mild += 1;
    if (s.severity === 'moderate') cur.moderate += 1;
    if (s.severity === 'severe') cur.severe += 1;
    symptomCounts.set(s.symptomKey, cur);
  }

  const frequentSymptoms = Array.from(symptomCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  // 2. Mood patterns
  const moodMap = new Map<string, number>();
  for (const c of checkins) {
    if (c.overallMood) {
      moodMap.set(c.overallMood, (moodMap.get(c.overallMood) ?? 0) + 1);
    }
  }
  const moodPatterns = Array.from(moodMap.entries())
    .map(([mood, count]) => ({ mood, count }))
    .sort((a, b) => b.count - a.count);

  // 3. Cycle length & Period duration history
  const sortedAsc = [...periods].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const cycleHistory: Array<{
    startDate: string;
    cycleLength: number | null;
    periodDuration: number | null;
  }> = [];

  for (let i = 0; i < sortedAsc.length; i++) {
    const cur = sortedAsc[i];
    const next = sortedAsc[i + 1];
    const cycleLength = next ? diffDays(cur.startDate, next.startDate) : null;
    const periodDuration = cur.endDate ? diffDays(cur.startDate, cur.endDate) + 1 : null;
    cycleHistory.push({
      startDate: cur.startDate,
      cycleLength: cycleLength && cycleLength >= 15 && cycleLength <= 60 ? cycleLength : null,
      periodDuration:
        periodDuration && periodDuration >= 1 && periodDuration <= 14 ? periodDuration : null,
    });
  }

  // 4. Symptom trends by date (last 21 check-ins chronological)
  const symptomsPerCheckin = new Map<number, number>();
  const painPerCheckin = new Map<number, number | null>();
  for (const s of symptoms) {
    symptomsPerCheckin.set(s.checkinId, (symptomsPerCheckin.get(s.checkinId) ?? 0) + 1);
  }
  for (const c of checkins) {
    painPerCheckin.set(c.id, c.painIntensity);
  }

  const symptomTrends = [...checkins]
    .slice(0, 21)
    .reverse()
    .map((c) => ({
      date: c.entryDate,
      symptomCount: symptomsPerCheckin.get(c.id) ?? 0,
      painIntensity: c.painIntensity ?? 0,
      waterIntake: c.waterIntake ?? 0,
    }));

  // 5. Monthly summaries
  const monthMap = new Map<
    string,
    { month: string; checkinsCount: number; totalSymptoms: number; avgWater: number; waterSum: number }
  >();
  for (const c of checkins) {
    const m = c.entryDate.slice(0, 7);
    const cur = monthMap.get(m) ?? {
      month: m,
      checkinsCount: 0,
      totalSymptoms: 0,
      avgWater: 0,
      waterSum: 0,
    };
    cur.checkinsCount += 1;
    cur.totalSymptoms += symptomsPerCheckin.get(c.id) ?? 0;
    cur.waterSum += c.waterIntake ?? 0;
    cur.avgWater = Math.round((cur.waterSum / cur.checkinsCount) * 10) / 10;
    monthMap.set(m, cur);
  }

  const monthlySummaries = Array.from(monthMap.values())
    .sort((a, b) => b.month.localeCompare(a.month))
    .slice(0, 6);

  return {
    totalCheckins: checkins.length,
    totalPeriods: periods.length,
    frequentSymptoms,
    moodPatterns,
    cycleHistory,
    symptomTrends,
    monthlySummaries,
    disclaimer:
      'These patterns summarize your personal logs to support self-awareness and are not intended to diagnose any medical condition.',
  };
}

export function generatePasswordResetToken(): { raw: string; hash: string } {
  const raw = crypto.randomBytes(24).toString('hex');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  return { raw, hash };
}
