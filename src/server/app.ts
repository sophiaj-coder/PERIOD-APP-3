import 'dotenv/config';
import express from 'express';
import { and, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import { ensureDatabaseSchema } from '../db/init.ts';
import {
  checkinSymptoms,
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
  clearSessionCookie,
  generateInviteCode,
  hashPassword,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from '../lib/auth-tokens.ts';
import {
  buildGirlInsights,
  createInAppNotification,
  ensureReminderDefaults,
  ensureUserDefaults,
  getApprovedPartnerIdForGirl,
  getAuthorizedPartnerDashboard,
  getAuthorizedPartnerUpdates,
  recomputeAndStorePredictions,
} from '../lib/purriod-service.ts';
import { notifyUsers } from '../lib/ws-hub.ts';
import {
  COUPLE_GIRL_UID,
  COUPLE_PARTNER_UID,
  requireAuth,
  requireGirl,
  requirePartner,
  type AuthRequest,
} from '../middleware/auth.ts';
import { getTodayISO, type UserRole } from '../shared/cycleEngine.ts';

export function createApiApp(options: { realtime?: boolean } = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Healthcheck (never requires DB so deployment probes succeed immediately)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      databaseConfigured: isDatabaseConfigured(),
      realtime: options.realtime ?? !process.env['VERCEL'],
    });
  });

  // Ensure DB is configured and tables exist before any API route touches Postgres
  app.use('/api', async (req, res, next) => {
    if (req.path === '/health') {
      next();
      return;
    }
    if (!isDatabaseConfigured()) {
      res.status(503).json({
        error:
          'Database is not connected yet. Add DATABASE_URL (PostgreSQL) in your Vercel Project Settings → Environment Variables and redeploy.',
      });
      return;
    }
    try {
      await ensureDatabaseSchema();
      next();
    } catch (err) {
      console.error('Database initialization failed:', err);
      res.status(503).json({
        error:
          'Could not connect to the PostgreSQL database. Check your DATABASE_URL environment variable.',
      });
    }
  });

  // In-memory rate limiter for entry attempts (protects name/PIN/code verification)
  const attemptBuckets = new Map<string, { count: number; resetAt: number }>();
  function checkEntryRateLimit(req: express.Request, bucketName: string): boolean {
    const ip =
      (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
      req.ip ||
      'unknown';
    const key = `${bucketName}:${ip}`;
    const now = Date.now();
    const existing = attemptBuckets.get(key);
    if (!existing || existing.resetAt < now) {
      attemptBuckets.set(key, { count: 1, resetAt: now + 10 * 60 * 1000 });
      return true;
    }
    if (existing.count >= 20) {
      return false;
    }
    existing.count += 1;
    return true;
  }

  async function getCoupleGirlRecord() {
    const [girl] = await db
      .select({
        id: users.id,
        uid: users.uid,
        passwordHash: users.passwordHash,
        displayName: profiles.displayName,
        timezone: profiles.timezone,
      })
      .from(users)
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(eq(users.uid, COUPLE_GIRL_UID))
      .limit(1);
    return girl ?? null;
  }

  async function ensureActiveInviteForGirl(girlUserId: number) {
    const existing = await db
      .select()
      .from(partnerInvitations)
      .where(
        and(
          eq(partnerInvitations.girlUserId, girlUserId),
          eq(partnerInvitations.status, 'active'),
        ),
      )
      .orderBy(desc(partnerInvitations.createdAt))
      .limit(1);

    if (existing[0] && existing[0].expiresAt > new Date()) {
      return existing[0];
    }

    const code = generateInviteCode();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    const [created] = await db
      .insert(partnerInvitations)
      .values({
        girlUserId,
        code,
        status: 'active',
        expiresAt,
      })
      .returning();
    return created;
  }

  async function connectPartnerWithCode(
    girlUserId: number,
    cleanCode: string,
    optionalPartnerName?: string,
  ): Promise<{ error?: string; status?: number; partnerUser?: typeof users.$inferSelect }> {
    const [invite] = await db
      .select()
      .from(partnerInvitations)
      .where(
        and(
          eq(partnerInvitations.girlUserId, girlUserId),
          eq(partnerInvitations.code, cleanCode),
        ),
      )
      .limit(1);

    if (!invite) {
      return { error: 'Partner code not found. Ask her to check her Partner Mode code.', status: 404 };
    }
    if (invite.status !== 'active') {
      return {
        error: 'This partner code has already been used or replaced. Ask her to generate a fresh code.',
        status: 400,
      };
    }
    if (invite.expiresAt < new Date()) {
      await db
        .update(partnerInvitations)
        .set({ status: 'expired' })
        .where(eq(partnerInvitations.id, invite.id));
      return { error: 'This partner code has expired. Ask her to generate a fresh one.', status: 400 };
    }

    // Atomically consume the single-use code
    const [consumed] = await db
      .update(partnerInvitations)
      .set({ status: 'used', usedAt: new Date() })
      .where(
        and(
          eq(partnerInvitations.id, invite.id),
          eq(partnerInvitations.status, 'active'),
        ),
      )
      .returning();

    if (!consumed) {
      return { error: 'This partner code was just used. Ask her for a new one.', status: 409 };
    }

    // Ensure the single Partner slot exists (strictly 2 people total)
    let [partnerUser] = await db
      .select()
      .from(users)
      .where(eq(users.uid, COUPLE_PARTNER_UID))
      .limit(1);

    if (!partnerUser) {
      const [inserted] = await db
        .insert(users)
        .values({
          uid: COUPLE_PARTNER_UID,
          email: 'partner@purriod.couple',
          authProvider: 'couple_code',
        })
        .onConflictDoNothing()
        .returning();

      if (inserted) {
        partnerUser = inserted;
      } else {
        const [refetched] = await db
          .select()
          .from(users)
          .where(eq(users.uid, COUPLE_PARTNER_UID))
          .limit(1);
        partnerUser = refetched;
      }
    }

    const cleanName = (optionalPartnerName ?? '').trim().slice(0, 60);
    const partnerProfile = await ensureUserDefaults(
      partnerUser.id,
      cleanName || 'Partner',
      'partner',
    );

    const profileUpdates: Partial<typeof profiles.$inferInsert> = {
      role: 'partner',
      onboardingCompleted: true,
      updatedAt: new Date(),
    };
    if (cleanName) {
      profileUpdates.displayName = cleanName;
    }
    await db
      .update(profiles)
      .set(profileUpdates)
      .where(eq(profiles.userId, partnerUser.id));

    await ensureReminderDefaults(partnerUser.id, 'partner');

    // Update invite audit reference
    await db
      .update(partnerInvitations)
      .set({ partnerUserId: partnerUser.id })
      .where(eq(partnerInvitations.id, invite.id));

    // Reuse or approve relationship between the couple
    const existingRels = await db
      .select()
      .from(partnerRelationships)
      .where(
        and(
          eq(partnerRelationships.girlUserId, girlUserId),
          eq(partnerRelationships.partnerUserId, partnerUser.id),
        ),
      )
      .orderBy(desc(partnerRelationships.updatedAt))
      .limit(1);

    let relationshipId: number;
    if (existingRels[0]) {
      const [updatedRel] = await db
        .update(partnerRelationships)
        .set({
          status: 'approved',
          approvedAt: new Date(),
          disconnectedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(partnerRelationships.id, existingRels[0].id))
        .returning();
      relationshipId = updatedRel.id;
    } else {
      const [createdRel] = await db
        .insert(partnerRelationships)
        .values({
          girlUserId,
          partnerUserId: partnerUser.id,
          status: 'approved',
          approvedAt: new Date(),
        })
        .returning();
      relationshipId = createdRel.id;
    }

    await db
      .insert(sharingPermissions)
      .values({
        relationshipId,
        girlUserId,
      })
      .onConflictDoNothing();

    const finalPartnerName = cleanName || partnerProfile.displayName || 'Your partner';
    await createInAppNotification(
      girlUserId,
      'partner_connected',
      'Partner Connected',
      `${finalPartnerName} entered your partner code and joined your shared care space.`,
    );

    notifyUsers([girlUserId, partnerUser.id], 'partner:status_changed', {
      status: 'approved',
    });

    return { partnerUser };
  }

  // ---------------------------------------------------------------------------
  // 2-PERSON COUPLE SPACE ACCESS (NO EMAIL / NO SIGNUP)
  // ---------------------------------------------------------------------------
  app.get('/api/space/status', async (_req, res) => {
    try {
      const girl = await getCoupleGirlRecord();
      res.json({
        initialized: Boolean(girl),
        hasGirlPin: Boolean(girl?.passwordHash),
      });
    } catch (error) {
      console.error('GET /api/space/status failed:', error);
      res.status(500).json({ error: 'Could not check PURRiod space status.' });
    }
  });

  app.post('/api/space/setup-girl', async (req, res) => {
    try {
      const { displayName, lastPeriodStartDate, averageCycleLength, averagePeriodDuration, timezone } =
        req.body as {
          displayName?: string;
          lastPeriodStartDate?: string | null;
          averageCycleLength?: number;
          averagePeriodDuration?: number;
          timezone?: string;
        };

      const cleanName = (displayName ?? '').trim().slice(0, 60);
      if (!cleanName) {
        res.status(400).json({ error: 'Please enter your name.' });
        return;
      }

      const existing = await getCoupleGirlRecord();
      if (existing) {
        res.status(409).json({
          error: 'This PURRiod space is already set up. Enter your name or partner code to open it.',
        });
        return;
      }

      const [created] = await db
        .insert(users)
        .values({
          uid: COUPLE_GIRL_UID,
          email: 'girl@purriod.couple',
          authProvider: 'couple_name',
        })
        .returning();

      await ensureUserDefaults(created.id, cleanName, 'girl');
      const cleanTz = typeof timezone === 'string' && timezone.trim() ? timezone.trim().slice(0, 60) : 'UTC';

      const [profile] = await db
        .update(profiles)
        .set({
          displayName: cleanName,
          role: 'girl',
          onboardingCompleted: true,
          timezone: cleanTz,
          updatedAt: new Date(),
        })
        .where(eq(profiles.userId, created.id))
        .returning();

      await ensureReminderDefaults(created.id, 'girl');

      const cleanStart =
        lastPeriodStartDate && /^\d{4}-\d{2}-\d{2}$/.test(lastPeriodStartDate)
          ? lastPeriodStartDate
          : null;
      const cleanCycleLen = Math.max(18, Math.min(55, Number(averageCycleLength) || 28));
      const cleanPeriodDur = Math.max(1, Math.min(14, Number(averagePeriodDuration) || 5));

      await db
        .update(cycleSettings)
        .set({
          lastPeriodStartDate: cleanStart,
          averageCycleLength: cleanCycleLen,
          averagePeriodDuration: cleanPeriodDur,
          updatedAt: new Date(),
        })
        .where(eq(cycleSettings.userId, created.id));

      if (cleanStart) {
        await db.insert(periodRecords).values({
          userId: created.id,
          startDate: cleanStart,
        });
      }

      await recomputeAndStorePredictions(created.id, cleanTz);
      const invite = await ensureActiveInviteForGirl(created.id);

      const token = signSessionToken({
        userId: created.id,
        uid: created.uid,
        email: '',
      });
      setSessionCookie(req, res, token);

      res.status(201).json({
        sessionToken: token,
        profile,
        inviteCode: invite.code,
      });
    } catch (error) {
      console.error('POST /api/space/setup-girl failed:', error);
      res.status(500).json({ error: 'Could not set up PURRiod. Please try again.' });
    }
  });

  app.post('/api/space/enter-girl', async (req, res) => {
    try {
      if (!checkEntryRateLimit(req, 'enter_girl')) {
        res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
        return;
      }

      const { name, pin } = req.body as { name?: string; pin?: string };
      const cleanName = (name ?? '').trim();
      if (!cleanName) {
        res.status(400).json({ error: 'Please enter your name.' });
        return;
      }

      const girl = await getCoupleGirlRecord();
      if (!girl) {
        res.status(404).json({ error: 'PURRiod has not been set up yet.' });
        return;
      }

      if ((girl.displayName ?? '').trim().toLowerCase() !== cleanName.toLowerCase()) {
        res.status(401).json({
          error: 'Name did not match. If you are her partner, switch to Partner Access and enter her code.',
        });
        return;
      }

      if (girl.passwordHash) {
        if (!pin || !verifyPassword(pin.trim(), girl.passwordHash)) {
          res.status(401).json({ error: 'Please enter the correct diary PIN.' });
          return;
        }
      }

      const token = signSessionToken({
        userId: girl.id,
        uid: girl.uid,
        email: '',
      });
      setSessionCookie(req, res, token);

      res.json({ sessionToken: token, ok: true });
    } catch (error) {
      console.error('POST /api/space/enter-girl failed:', error);
      res.status(500).json({ error: 'Could not open diary. Please try again.' });
    }
  });

  app.post('/api/space/enter-partner', async (req, res) => {
    try {
      if (!checkEntryRateLimit(req, 'enter_partner')) {
        res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
        return;
      }

      const { code, displayName } = req.body as { code?: string; displayName?: string };
      const cleanCode = (code ?? '').trim().toUpperCase();
      if (!cleanCode) {
        res.status(400).json({ error: 'Please enter the partner code she shared with you.' });
        return;
      }

      const girl = await getCoupleGirlRecord();
      if (!girl) {
        res.status(404).json({ error: 'Ask her to open PURRiod and enter her name first.' });
        return;
      }

      const result = await connectPartnerWithCode(girl.id, cleanCode, displayName);
      if (result.error || !result.partnerUser) {
        res.status(result.status ?? 400).json({ error: result.error ?? 'Could not connect.' });
        return;
      }

      const token = signSessionToken({
        userId: result.partnerUser.id,
        uid: result.partnerUser.uid,
        email: '',
      });
      setSessionCookie(req, res, token);

      res.json({ sessionToken: token, ok: true });
    } catch (error) {
      console.error('POST /api/space/enter-partner failed:', error);
      res.status(500).json({ error: 'Could not verify partner code. Please try again.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/profile/pin', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const { pin } = req.body as { pin?: string | null };

      if (pin === null || pin === '') {
        await db
          .update(users)
          .set({ passwordHash: null, updatedAt: new Date() })
          .where(eq(users.id, userId));
        res.json({ ok: true, hasPin: false, message: 'Diary PIN removed.' });
        return;
      }

      const cleanPin = String(pin).trim();
      if (cleanPin.length < 4 || cleanPin.length > 12) {
        res.status(400).json({ error: 'PIN must be between 4 and 12 characters.' });
        return;
      }

      await db
        .update(users)
        .set({ passwordHash: hashPassword(cleanPin), updatedAt: new Date() })
        .where(eq(users.id, userId));

      res.json({ ok: true, hasPin: true, message: 'Optional diary PIN saved.' });
    } catch (error) {
      console.error('POST /api/profile/pin failed:', error);
      res.status(500).json({ error: 'Could not update diary PIN.' });
    }
  });

  // ---------------------------------------------------------------------------
  // CURRENT USER & PROFILE
  // ---------------------------------------------------------------------------
  app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const authUser = req.authUser!;
      const profile = await ensureUserDefaults(
        authUser.id,
        authUser.displayName,
        authUser.role,
      );

      const [settings] = await db
        .select()
        .from(cycleSettings)
        .where(eq(cycleSettings.userId, authUser.id))
        .limit(1);

      const unreadRows = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, authUser.id),
            eq(notifications.isRead, false),
          ),
        );

      res.json({
        user: {
          id: authUser.id,
          uid: authUser.uid,
          role: authUser.role,
          hasPin: authUser.hasPin,
        },
        profile,
        cycleSettings: settings ?? null,
        unreadNotifications: unreadRows.length,
      });
    } catch (error) {
      console.error('GET /api/me failed:', error);
      res.status(500).json({ error: 'Failed to load profile.' });
    }
  });

  app.put('/api/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const role = req.authUser!.role;
      const { displayName, avatarCat, timezone } = req.body as {
        displayName?: string;
        avatarCat?: string;
        timezone?: string;
      };

      const updateFields: Partial<typeof profiles.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (typeof displayName === 'string' && displayName.trim()) {
        updateFields.displayName = displayName.trim().slice(0, 60);
      }
      if (typeof avatarCat === 'string' && avatarCat.trim()) {
        updateFields.avatarCat = avatarCat.trim().slice(0, 30);
      }
      if (typeof timezone === 'string' && timezone.trim()) {
        updateFields.timezone = timezone.trim().slice(0, 60);
      }

      const [updated] = await db
        .update(profiles)
        .set(updateFields)
        .where(eq(profiles.userId, userId))
        .returning();

      await ensureReminderDefaults(userId, role);

      if (role === 'girl') {
        const partnerId = await getApprovedPartnerIdForGirl(userId);
        if (partnerId) {
          notifyUsers([partnerId], 'partner:profile_updated', {});
        }
      }

      res.json({ profile: updated });
    } catch (error) {
      console.error('PUT /api/profile failed:', error);
      res.status(500).json({ error: 'Failed to update profile.' });
    }
  });

  // ---------------------------------------------------------------------------
  // CYCLE TRACKER & PERIOD RECORDS (GIRL)
  // ---------------------------------------------------------------------------
  app.get('/api/cycle', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);

      const data = await recomputeAndStorePredictions(
        userId,
        profile?.timezone || 'UTC',
      );
      res.json(data);
    } catch (error) {
      console.error('GET /api/cycle failed:', error);
      res.status(500).json({ error: 'Failed to load cycle data.' });
    }
  });

  app.put('/api/cycle/settings', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const {
        lastPeriodStartDate,
        lastPeriodEndDate,
        averageCycleLength,
        averagePeriodDuration,
        cycleRegularity,
      } = req.body as {
        lastPeriodStartDate?: string | null;
        lastPeriodEndDate?: string | null;
        averageCycleLength?: number;
        averagePeriodDuration?: number;
        cycleRegularity?: string;
      };

      const cleanCycleLen = Math.max(
        18,
        Math.min(55, Number(averageCycleLength) || 28),
      );
      const cleanPeriodDur = Math.max(
        1,
        Math.min(14, Number(averagePeriodDuration) || 5),
      );
      const cleanReg =
        cycleRegularity === 'somewhat_irregular' || cycleRegularity === 'irregular'
          ? cycleRegularity
          : 'regular';

      await db
        .insert(cycleSettings)
        .values({
          userId,
          lastPeriodStartDate: lastPeriodStartDate || null,
          lastPeriodEndDate: lastPeriodEndDate || null,
          averageCycleLength: cleanCycleLen,
          averagePeriodDuration: cleanPeriodDur,
          cycleRegularity: cleanReg,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: cycleSettings.userId,
          set: {
            lastPeriodStartDate: lastPeriodStartDate || null,
            lastPeriodEndDate: lastPeriodEndDate || null,
            averageCycleLength: cleanCycleLen,
            averagePeriodDuration: cleanPeriodDur,
            cycleRegularity: cleanReg,
            updatedAt: new Date(),
          },
        });

      // Ensure a matching period record exists if lastPeriodStartDate was provided and none exists yet for that startDate
      if (lastPeriodStartDate) {
        const existingPeriod = await db
          .select()
          .from(periodRecords)
          .where(
            and(
              eq(periodRecords.userId, userId),
              eq(periodRecords.startDate, lastPeriodStartDate),
            ),
          )
          .limit(1);

        if (!existingPeriod[0]) {
          await db.insert(periodRecords).values({
            userId,
            startDate: lastPeriodStartDate,
            endDate: lastPeriodEndDate || null,
          });
        }
      }

      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);

      const data = await recomputeAndStorePredictions(
        userId,
        profile?.timezone || 'UTC',
      );

      const partnerId = await getApprovedPartnerIdForGirl(userId);
      if (partnerId) {
        notifyUsers([partnerId], 'partner:cycle_updated', {});
      }

      res.json(data);
    } catch (error) {
      console.error('PUT /api/cycle/settings failed:', error);
      res.status(500).json({ error: 'Failed to save cycle settings.' });
    }
  });

  app.post('/api/cycle/periods', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const { startDate, endDate, flowSummary, notes } = req.body as {
        startDate?: string;
        endDate?: string | null;
        flowSummary?: string | null;
        notes?: string | null;
      };

      if (!startDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
        res.status(400).json({ error: 'Valid period start date (YYYY-MM-DD) is required.' });
        return;
      }

      const [inserted] = await db
        .insert(periodRecords)
        .values({
          userId,
          startDate,
          endDate: endDate || null,
          flowSummary: flowSummary || null,
          notes: notes || null,
        })
        .returning();

      // Sync latest period start to cycleSettings
      const allPeriods = await db
        .select()
        .from(periodRecords)
        .where(eq(periodRecords.userId, userId))
        .orderBy(desc(periodRecords.startDate));

      if (allPeriods[0]) {
        await db
          .update(cycleSettings)
          .set({
            lastPeriodStartDate: allPeriods[0].startDate,
            lastPeriodEndDate: allPeriods[0].endDate,
            updatedAt: new Date(),
          })
          .where(eq(cycleSettings.userId, userId));
      }

      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);

      const data = await recomputeAndStorePredictions(
        userId,
        profile?.timezone || 'UTC',
      );

      const partnerId = await getApprovedPartnerIdForGirl(userId);
      if (partnerId) {
        notifyUsers([partnerId], 'partner:cycle_updated', {});
      }

      res.status(201).json({ record: inserted, ...data });
    } catch (error) {
      console.error('POST /api/cycle/periods failed:', error);
      res.status(500).json({ error: 'Failed to save period record.' });
    }
  });

  app.put('/api/cycle/periods/:id', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const id = Number(req.params['id']);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid record ID.' });
        return;
      }

      const { startDate, endDate, flowSummary, notes } = req.body as {
        startDate?: string;
        endDate?: string | null;
        flowSummary?: string | null;
        notes?: string | null;
      };

      const [updated] = await db
        .update(periodRecords)
        .set({
          ...(startDate ? { startDate } : {}),
          endDate: endDate ?? null,
          flowSummary: flowSummary ?? null,
          notes: notes ?? null,
          updatedAt: new Date(),
        })
        .where(and(eq(periodRecords.id, id), eq(periodRecords.userId, userId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Period record not found.' });
        return;
      }

      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);
      const data = await recomputeAndStorePredictions(
        userId,
        profile?.timezone || 'UTC',
      );

      const partnerId = await getApprovedPartnerIdForGirl(userId);
      if (partnerId) {
        notifyUsers([partnerId], 'partner:cycle_updated', {});
      }

      res.json({ record: updated, ...data });
    } catch (error) {
      console.error('PUT /api/cycle/periods/:id failed:', error);
      res.status(500).json({ error: 'Failed to update period record.' });
    }
  });

  app.delete('/api/cycle/periods/:id', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const id = Number(req.params['id']);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid record ID.' });
        return;
      }

      const deleted = await db
        .delete(periodRecords)
        .where(and(eq(periodRecords.id, id), eq(periodRecords.userId, userId)))
        .returning();

      if (!deleted[0]) {
        res.status(404).json({ error: 'Period record not found.' });
        return;
      }

      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);
      const data = await recomputeAndStorePredictions(
        userId,
        profile?.timezone || 'UTC',
      );

      const partnerId = await getApprovedPartnerIdForGirl(userId);
      if (partnerId) {
        notifyUsers([partnerId], 'partner:cycle_updated', {});
      }

      res.json(data);
    } catch (error) {
      console.error('DELETE /api/cycle/periods/:id failed:', error);
      res.status(500).json({ error: 'Failed to delete period record.' });
    }
  });

  // ---------------------------------------------------------------------------
  // DAILY CHECK-INS & SYMPTOMS (GIRL)
  // ---------------------------------------------------------------------------
  app.get('/api/checkins', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const from = typeof req.query['from'] === 'string' ? req.query['from'] : undefined;
      const to = typeof req.query['to'] === 'string' ? req.query['to'] : undefined;

      const conditions = [eq(dailyCheckins.userId, userId)];
      if (from) conditions.push(gte(dailyCheckins.entryDate, from));
      if (to) conditions.push(lte(dailyCheckins.entryDate, to));

      const rows = await db
        .select()
        .from(dailyCheckins)
        .where(and(...conditions))
        .orderBy(desc(dailyCheckins.entryDate))
        .limit(90);

      const ids = rows.map((r) => r.id);
      const symRows =
        ids.length > 0
          ? await db
              .select()
              .from(checkinSymptoms)
              .where(inArray(checkinSymptoms.checkinId, ids))
          : [];

      const byId = new Map<number, typeof symRows>();
      for (const s of symRows) {
        const list = byId.get(s.checkinId) ?? [];
        list.push(s);
        byId.set(s.checkinId, list);
      }

      res.json({
        checkins: rows.map((r) => ({
          ...r,
          symptoms: byId.get(r.id) ?? [],
        })),
      });
    } catch (error) {
      console.error('GET /api/checkins failed:', error);
      res.status(500).json({ error: 'Failed to load check-ins.' });
    }
  });

  app.get('/api/checkins/:date', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const entryDate = String(req.params['date'] ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) {
        res.status(400).json({ error: 'Invalid date format (YYYY-MM-DD).' });
        return;
      }

      const [checkin] = await db
        .select()
        .from(dailyCheckins)
        .where(
          and(
            eq(dailyCheckins.userId, userId),
            eq(dailyCheckins.entryDate, entryDate),
          ),
        )
        .limit(1);

      if (!checkin) {
        res.json({ checkin: null });
        return;
      }

      const symptoms = await db
        .select()
        .from(checkinSymptoms)
        .where(eq(checkinSymptoms.checkinId, checkin.id));

      res.json({ checkin: { ...checkin, symptoms } });
    } catch (error) {
      console.error('GET /api/checkins/:date failed:', error);
      res.status(500).json({ error: 'Failed to load check-in.' });
    }
  });

  app.put('/api/checkins/:date', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const entryDate = String(req.params['date'] ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) {
        res.status(400).json({ error: 'Invalid date format (YYYY-MM-DD).' });
        return;
      }

      const {
        bleedingIntensity,
        flowLevel,
        painIntensity,
        sleepQuality,
        waterIntake,
        energyLevel,
        physicalActivity,
        appetite,
        overallMood,
        personalNotes,
        isHiddenFromPartner,
        symptoms,
      } = req.body as {
        bleedingIntensity?: string | null;
        flowLevel?: string | null;
        painIntensity?: number | null;
        sleepQuality?: string | null;
        waterIntake?: number | null;
        energyLevel?: string | null;
        physicalActivity?: string | null;
        appetite?: string | null;
        overallMood?: string | null;
        personalNotes?: string | null;
        isHiddenFromPartner?: boolean;
        symptoms?: Array<{
          category: string;
          symptomKey: string;
          symptomLabel: string;
          severity: string;
        }>;
      };

      const [saved] = await db
        .insert(dailyCheckins)
        .values({
          userId,
          entryDate,
          bleedingIntensity: bleedingIntensity ?? null,
          flowLevel: flowLevel ?? null,
          painIntensity:
            typeof painIntensity === 'number'
              ? Math.max(0, Math.min(10, painIntensity))
              : null,
          sleepQuality: sleepQuality ?? null,
          waterIntake:
            typeof waterIntake === 'number'
              ? Math.max(0, Math.min(20, waterIntake))
              : null,
          energyLevel: energyLevel ?? null,
          physicalActivity: physicalActivity ?? null,
          appetite: appetite ?? null,
          overallMood: overallMood ?? null,
          personalNotes: personalNotes ?? null,
          isHiddenFromPartner: Boolean(isHiddenFromPartner),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [dailyCheckins.userId, dailyCheckins.entryDate],
          set: {
            bleedingIntensity: bleedingIntensity ?? null,
            flowLevel: flowLevel ?? null,
            painIntensity:
              typeof painIntensity === 'number'
                ? Math.max(0, Math.min(10, painIntensity))
                : null,
            sleepQuality: sleepQuality ?? null,
            waterIntake:
              typeof waterIntake === 'number'
                ? Math.max(0, Math.min(20, waterIntake))
                : null,
            energyLevel: energyLevel ?? null,
            physicalActivity: physicalActivity ?? null,
            appetite: appetite ?? null,
            overallMood: overallMood ?? null,
            personalNotes: personalNotes ?? null,
            isHiddenFromPartner: Boolean(isHiddenFromPartner),
            updatedAt: new Date(),
          },
        })
        .returning();

      await db
        .delete(checkinSymptoms)
        .where(eq(checkinSymptoms.checkinId, saved.id));

      const cleanSymptoms = Array.isArray(symptoms)
        ? symptoms.filter(
            (s) =>
              s &&
              typeof s.symptomKey === 'string' &&
              typeof s.symptomLabel === 'string' &&
              ['physical', 'emotional', 'menstrual'].includes(s.category) &&
              ['mild', 'moderate', 'severe'].includes(s.severity),
          )
        : [];

      let insertedSymptoms: Array<typeof checkinSymptoms.$inferSelect> = [];
      if (cleanSymptoms.length > 0) {
        insertedSymptoms = await db
          .insert(checkinSymptoms)
          .values(
            cleanSymptoms.map((s) => ({
              checkinId: saved.id,
              userId,
              category: s.category,
              symptomKey: s.symptomKey,
              symptomLabel: s.symptomLabel,
              severity: s.severity,
            })),
          )
          .returning();
      }

      const partnerId = await getApprovedPartnerIdForGirl(userId);
      if (partnerId) {
        notifyUsers([partnerId], 'partner:checkin_updated', { entryDate });
      }

      res.json({ checkin: { ...saved, symptoms: insertedSymptoms } });
    } catch (error) {
      console.error('PUT /api/checkins/:date failed:', error);
      res.status(500).json({ error: 'Failed to save check-in.' });
    }
  });

  app.patch('/api/checkins/:date/visibility', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const entryDate = String(req.params['date'] ?? '');
      const { isHiddenFromPartner } = req.body as { isHiddenFromPartner?: boolean };

      const [updated] = await db
        .update(dailyCheckins)
        .set({
          isHiddenFromPartner: Boolean(isHiddenFromPartner),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(dailyCheckins.userId, userId),
            eq(dailyCheckins.entryDate, entryDate),
          ),
        )
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Check-in not found for this date.' });
        return;
      }

      const partnerId = await getApprovedPartnerIdForGirl(userId);
      if (partnerId) {
        notifyUsers([partnerId], 'partner:checkin_updated', { entryDate });
      }

      res.json({ checkin: updated });
    } catch (error) {
      console.error('PATCH /api/checkins/:date/visibility failed:', error);
      res.status(500).json({ error: 'Failed to update day privacy.' });
    }
  });

  app.delete('/api/checkins/:date', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const entryDate = String(req.params['date'] ?? '');

      const deleted = await db
        .delete(dailyCheckins)
        .where(
          and(
            eq(dailyCheckins.userId, userId),
            eq(dailyCheckins.entryDate, entryDate),
          ),
        )
        .returning();

      if (!deleted[0]) {
        res.status(404).json({ error: 'Check-in not found.' });
        return;
      }

      const partnerId = await getApprovedPartnerIdForGirl(userId);
      if (partnerId) {
        notifyUsers([partnerId], 'partner:checkin_updated', { entryDate });
      }

      res.json({ ok: true });
    } catch (error) {
      console.error('DELETE /api/checkins/:date failed:', error);
      res.status(500).json({ error: 'Failed to delete check-in.' });
    }
  });

  // ---------------------------------------------------------------------------
  // INSIGHTS (GIRL)
  // ---------------------------------------------------------------------------
  app.get('/api/insights', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const insights = await buildGirlInsights(userId);
      res.json(insights);
    } catch (error) {
      console.error('GET /api/insights failed:', error);
      res.status(500).json({ error: 'Failed to load cycle insights.' });
    }
  });

  // ---------------------------------------------------------------------------
  // PARTNER CONNECTION & SHARING PERMISSIONS
  // ---------------------------------------------------------------------------
  app.get('/api/partner/status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);

      if (profile?.role === 'partner') {
        const rels = await db
          .select()
          .from(partnerRelationships)
          .where(eq(partnerRelationships.partnerUserId, userId))
          .orderBy(desc(partnerRelationships.updatedAt))
          .limit(1);

        const rel = rels[0] ?? null;
        let girlName: string | null = null;
        if (rel) {
          const [gp] = await db
            .select({ displayName: profiles.displayName })
            .from(profiles)
            .where(eq(profiles.userId, rel.girlUserId))
            .limit(1);
          girlName = gp?.displayName ?? null;
        }
        res.json({ role: 'partner', relationship: rel, girlName });
        return;
      }

      // Girl status: active invite, pending/approved relationships, sharingPermissions
      const activeInvites = await db
        .select()
        .from(partnerInvitations)
        .where(
          and(
            eq(partnerInvitations.girlUserId, userId),
            eq(partnerInvitations.status, 'active'),
          ),
        )
        .orderBy(desc(partnerInvitations.createdAt))
        .limit(1);

      const rels = await db
        .select()
        .from(partnerRelationships)
        .where(eq(partnerRelationships.girlUserId, userId))
        .orderBy(desc(partnerRelationships.updatedAt));

      const activeRel = rels.find((r) => r.status === 'approved') ?? null;
      const pendingRels = rels.filter((r) => r.status === 'pending');

      const enrichedPending = await Promise.all(
        pendingRels.map(async (r) => {
          const [pp] = await db
            .select({ displayName: profiles.displayName })
            .from(profiles)
            .where(eq(profiles.userId, r.partnerUserId))
            .limit(1);
          return {
            ...r,
            partnerName: pp?.displayName ?? 'Partner',
          };
        }),
      );

      let partnerInfo: { displayName: string } | null = null;
      let perms: typeof sharingPermissions.$inferSelect | null = null;
      if (activeRel) {
        const [pp] = await db
          .select({ displayName: profiles.displayName })
          .from(profiles)
          .where(eq(profiles.userId, activeRel.partnerUserId))
          .limit(1);
        partnerInfo = {
          displayName: pp?.displayName ?? 'Partner',
        };
        const [pRow] = await db
          .select()
          .from(sharingPermissions)
          .where(eq(sharingPermissions.relationshipId, activeRel.id))
          .limit(1);
        perms = pRow ?? null;
      }

      const validInvite =
        activeInvites[0] && activeInvites[0].expiresAt > new Date()
          ? activeInvites[0]
          : null;

      res.json({
        role: 'girl',
        activeInvite: validInvite,
        activeRelationship: activeRel ? { ...activeRel, partner: partnerInfo } : null,
        pendingRequests: enrichedPending,
        sharingPermissions: perms,
      });
    } catch (error) {
      console.error('GET /api/partner/status failed:', error);
      res.status(500).json({ error: 'Failed to load partner status.' });
    }
  });

  app.post('/api/partner/invite', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;

      // Revoke previous active codes
      await db
        .update(partnerInvitations)
        .set({ status: 'revoked' })
        .where(
          and(
            eq(partnerInvitations.girlUserId, userId),
            eq(partnerInvitations.status, 'active'),
          ),
        );

      const code = generateInviteCode();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

      const [invite] = await db
        .insert(partnerInvitations)
        .values({
          girlUserId: userId,
          code,
          status: 'active',
          expiresAt,
        })
        .returning();

      res.status(201).json({ invite });
    } catch (error) {
      console.error('POST /api/partner/invite failed:', error);
      res.status(500).json({ error: 'Failed to generate partner code.' });
    }
  });

  app.post('/api/partner/connect', requireAuth, requirePartner, async (req: AuthRequest, res) => {
    try {
      const { code } = req.body as { code?: string };
      const cleanCode = (code ?? '').trim().toUpperCase();

      if (!cleanCode) {
        res.status(400).json({ error: 'Please enter the partner code she gave you.' });
        return;
      }

      const girl = await getCoupleGirlRecord();
      if (!girl) {
        res.status(404).json({ error: 'Her diary space is not set up yet.' });
        return;
      }

      const result = await connectPartnerWithCode(girl.id, cleanCode);
      if (result.error) {
        res.status(result.status ?? 400).json({ error: result.error });
        return;
      }

      res.status(200).json({ ok: true });
    } catch (error) {
      console.error('POST /api/partner/connect failed:', error);
      res.status(500).json({ error: 'Failed to connect with partner code.' });
    }
  });

  app.post('/api/partner/respond', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const girlUserId = req.authUser!.id;
      const { relationshipId, action } = req.body as {
        relationshipId?: number;
        action?: 'approve' | 'reject';
      };

      if (!relationshipId || (action !== 'approve' && action !== 'reject')) {
        res.status(400).json({ error: 'Valid relationshipId and action are required.' });
        return;
      }

      const [rel] = await db
        .select()
        .from(partnerRelationships)
        .where(
          and(
            eq(partnerRelationships.id, relationshipId),
            eq(partnerRelationships.girlUserId, girlUserId),
            eq(partnerRelationships.status, 'pending'),
          ),
        )
        .limit(1);

      if (!rel) {
        res.status(404).json({ error: 'Pending connection request not found.' });
        return;
      }

      if (action === 'approve') {
        // Disconnect any previous approved partner for this girl
        await db
          .update(partnerRelationships)
          .set({
            status: 'disconnected',
            disconnectedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(partnerRelationships.girlUserId, girlUserId),
              eq(partnerRelationships.status, 'approved'),
            ),
          );

        const [approved] = await db
          .update(partnerRelationships)
          .set({
            status: 'approved',
            approvedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(partnerRelationships.id, rel.id))
          .returning();

        await db
          .update(partnerInvitations)
          .set({ status: 'used', usedAt: new Date() })
          .where(
            and(
              eq(partnerInvitations.girlUserId, girlUserId),
              eq(partnerInvitations.partnerUserId, rel.partnerUserId),
              eq(partnerInvitations.status, 'pending_approval'),
            ),
          );

        await db
          .insert(sharingPermissions)
          .values({
            relationshipId: approved.id,
            girlUserId,
          })
          .onConflictDoNothing();

        await createInAppNotification(
          rel.partnerUserId,
          'partner_approved',
          'Connection Approved',
          'Your partner approved your connection request! You can now view her shared cycle updates.',
        );

        notifyUsers([rel.partnerUserId, girlUserId], 'partner:status_changed', {
          status: 'approved',
        });

        res.json({ relationship: approved });
        return;
      }

      const [rejected] = await db
        .update(partnerRelationships)
        .set({
          status: 'rejected',
          updatedAt: new Date(),
        })
        .where(eq(partnerRelationships.id, rel.id))
        .returning();

      await db
        .update(partnerInvitations)
        .set({ status: 'revoked' })
        .where(
          and(
            eq(partnerInvitations.girlUserId, girlUserId),
            eq(partnerInvitations.partnerUserId, rel.partnerUserId),
            eq(partnerInvitations.status, 'pending_approval'),
          ),
        );

      notifyUsers([rel.partnerUserId, girlUserId], 'partner:status_changed', {
        status: 'rejected',
      });

      res.json({ relationship: rejected });
    } catch (error) {
      console.error('POST /api/partner/respond failed:', error);
      res.status(500).json({ error: 'Failed to respond to connection request.' });
    }
  });

  app.put('/api/partner/permissions', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const girlUserId = req.authUser!.id;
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

      if (!rel) {
        res.status(404).json({ error: 'No active partner connection found.' });
        return;
      }

      const body = req.body as Partial<typeof sharingPermissions.$inferInsert>;
      const allowedModes = ['none', 'all', 'physical_only', 'emotional_only', 'selected'];

      const updateSet: Partial<typeof sharingPermissions.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (typeof body.sharingPaused === 'boolean') updateSet.sharingPaused = body.sharingPaused;
      if (typeof body.shareCyclePhase === 'boolean') updateSet.shareCyclePhase = body.shareCyclePhase;
      if (typeof body.shareCycleDay === 'boolean') updateSet.shareCycleDay = body.shareCycleDay;
      if (typeof body.shareUpcomingPeriod === 'boolean') updateSet.shareUpcomingPeriod = body.shareUpcomingPeriod;
      if (typeof body.shareOvulation === 'boolean') updateSet.shareOvulation = body.shareOvulation;
      if (typeof body.shareFlowLevel === 'boolean') updateSet.shareFlowLevel = body.shareFlowLevel;
      if (typeof body.shareGeneralSummary === 'boolean') updateSet.shareGeneralSummary = body.shareGeneralSummary;
      if (typeof body.shareMood === 'boolean') updateSet.shareMood = body.shareMood;
      if (typeof body.keepCheckinsPrivate === 'boolean') updateSet.keepCheckinsPrivate = body.keepCheckinsPrivate;
      if (body.symptomShareMode && allowedModes.includes(body.symptomShareMode)) {
        updateSet.symptomShareMode = body.symptomShareMode;
      }
      if (Array.isArray(body.selectedSymptomKeys)) {
        updateSet.selectedSymptomKeys = body.selectedSymptomKeys.filter(
          (k): k is string => typeof k === 'string',
        );
      }

      const [updated] = await db
        .update(sharingPermissions)
        .set(updateSet)
        .where(eq(sharingPermissions.relationshipId, rel.id))
        .returning();

      notifyUsers([rel.partnerUserId], 'partner:permissions_updated', {});

      res.json({ sharingPermissions: updated });
    } catch (error) {
      console.error('PUT /api/partner/permissions failed:', error);
      res.status(500).json({ error: 'Failed to update sharing permissions.' });
    }
  });

  app.post('/api/partner/disconnect', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const activeRels = await db
        .select()
        .from(partnerRelationships)
        .where(eq(partnerRelationships.status, 'approved'));

      const mine = activeRels.filter(
        (r) => r.girlUserId === userId || r.partnerUserId === userId,
      );

      if (mine.length === 0) {
        res.status(404).json({ error: 'No active partner connection to disconnect.' });
        return;
      }

      for (const rel of mine) {
        await db
          .update(partnerRelationships)
          .set({
            status: 'disconnected',
            disconnectedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(partnerRelationships.id, rel.id));

        const otherId = rel.girlUserId === userId ? rel.partnerUserId : rel.girlUserId;
        await createInAppNotification(
          otherId,
          'partner_disconnected',
          'Partner Connection Ended',
          'Your partner connection has been disconnected.',
        );
        notifyUsers([otherId, userId], 'partner:status_changed', {
          status: 'disconnected',
        });
      }

      res.json({ ok: true });
    } catch (error) {
      console.error('POST /api/partner/disconnect failed:', error);
      res.status(500).json({ error: 'Failed to disconnect partner.' });
    }
  });

  // ---------------------------------------------------------------------------
  // PARTNER AUTHORIZED VIEWS
  // ---------------------------------------------------------------------------
  app.get('/api/partner/dashboard', requireAuth, requirePartner, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const data = await getAuthorizedPartnerDashboard(userId);
      res.json(data);
    } catch (error) {
      console.error('GET /api/partner/dashboard failed:', error);
      res.status(500).json({ error: 'Failed to load partner dashboard.' });
    }
  });

  app.get('/api/partner/updates', requireAuth, requirePartner, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const data = await getAuthorizedPartnerUpdates(userId);
      res.json(data);
    } catch (error) {
      console.error('GET /api/partner/updates failed:', error);
      res.status(500).json({ error: 'Failed to load daily updates.' });
    }
  });

  // ---------------------------------------------------------------------------
  // NOTIFICATIONS, REMINDERS & LOVE NOTES
  // ---------------------------------------------------------------------------
  app.get('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const rows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, userId))
        .orderBy(desc(notifications.createdAt))
        .limit(30);

      res.json({ notifications: rows });
    } catch (error) {
      console.error('GET /api/notifications failed:', error);
      res.status(500).json({ error: 'Failed to load notifications.' });
    }
  });

  app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(eq(notifications.userId, userId));
      res.json({ ok: true });
    } catch (error) {
      console.error('POST /api/notifications/read-all failed:', error);
      res.status(500).json({ error: 'Failed to mark notifications read.' });
    }
  });

  app.get('/api/reminders', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);

      const role: UserRole = profile?.role === 'partner' ? 'partner' : 'girl';
      const prefs = await ensureReminderDefaults(userId, role);
      res.json({ reminders: prefs, today: getTodayISO(profile?.timezone || 'UTC') });
    } catch (error) {
      console.error('GET /api/reminders failed:', error);
      res.status(500).json({ error: 'Failed to load reminder preferences.' });
    }
  });

  app.put('/api/reminders/:category', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const category = String(req.params['category'] ?? '');
      const { enabled, reminderTime, frequency } = req.body as {
        enabled?: boolean;
        reminderTime?: string;
        frequency?: string;
      };

      const validFreq = ['daily', 'cycle_based', 'weekdays', 'weekly'].includes(
        frequency ?? '',
      )
        ? frequency!
        : 'daily';

      const [updated] = await db
        .insert(reminderPreferences)
        .values({
          userId,
          category,
          enabled: enabled ?? true,
          reminderTime: reminderTime || '09:00',
          frequency: validFreq,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [reminderPreferences.userId, reminderPreferences.category],
          set: {
            ...(typeof enabled === 'boolean' ? { enabled } : {}),
            ...(reminderTime ? { reminderTime } : {}),
            ...(frequency ? { frequency: validFreq } : {}),
            updatedAt: new Date(),
          },
        })
        .returning();

      res.json({ reminder: updated });
    } catch (error) {
      console.error('PUT /api/reminders/:category failed:', error);
      res.status(500).json({ error: 'Failed to update reminder preference.' });
    }
  });

  app.post('/api/reminders/:category/complete', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const category = String(req.params['category'] ?? '');
      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);

      const today = getTodayISO(profile?.timezone || 'UTC');
      const [updated] = await db
        .update(reminderPreferences)
        .set({ lastCompletedDate: today, updatedAt: new Date() })
        .where(
          and(
            eq(reminderPreferences.userId, userId),
            eq(reminderPreferences.category, category),
          ),
        )
        .returning();

      res.json({ reminder: updated });
    } catch (error) {
      console.error('POST /api/reminders/:category/complete failed:', error);
      res.status(500).json({ error: 'Failed to mark reminder complete.' });
    }
  });

  app.get('/api/love-notes', requireAuth, requirePartner, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const notes = await db
        .select()
        .from(partnerLoveNotes)
        .where(eq(partnerLoveNotes.userId, userId))
        .orderBy(desc(partnerLoveNotes.createdAt));
      res.json({ notes });
    } catch (error) {
      console.error('GET /api/love-notes failed:', error);
      res.status(500).json({ error: 'Failed to load saved love notes.' });
    }
  });

  app.post('/api/love-notes', requireAuth, requirePartner, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const { category, content } = req.body as { category?: string; content?: string };
      if (!content || !content.trim()) {
        res.status(400).json({ error: 'Love note text is required.' });
        return;
      }

      const [note] = await db
        .insert(partnerLoveNotes)
        .values({
          userId,
          category: (category || 'sweet').slice(0, 40),
          content: content.trim().slice(0, 500),
          isFavorite: true,
        })
        .returning();
      res.status(201).json({ note });
    } catch (error) {
      console.error('POST /api/love-notes failed:', error);
      res.status(500).json({ error: 'Failed to save love note.' });
    }
  });

  app.delete('/api/love-notes/:id', requireAuth, requirePartner, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const id = Number(req.params['id']);
      await db
        .delete(partnerLoveNotes)
        .where(and(eq(partnerLoveNotes.id, id), eq(partnerLoveNotes.userId, userId)));
      res.json({ ok: true });
    } catch (error) {
      console.error('DELETE /api/love-notes/:id failed:', error);
      res.status(500).json({ error: 'Failed to remove love note.' });
    }
  });

  // ---------------------------------------------------------------------------
  // DATA EXPORT & DELETION
  // ---------------------------------------------------------------------------
  app.get('/api/export', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);
      const [settings] = await db
        .select()
        .from(cycleSettings)
        .where(eq(cycleSettings.userId, userId))
        .limit(1);
      const periods = await db
        .select()
        .from(periodRecords)
        .where(eq(periodRecords.userId, userId))
        .orderBy(desc(periodRecords.startDate));
      const checkins = await db
        .select()
        .from(dailyCheckins)
        .where(eq(dailyCheckins.userId, userId))
        .orderBy(desc(dailyCheckins.entryDate));
      const symptoms = await db
        .select()
        .from(checkinSymptoms)
        .where(eq(checkinSymptoms.userId, userId));

      res.json({
        exportedAt: new Date().toISOString(),
        app: 'PURRiod',
        profile,
        cycleSettings: settings,
        periodRecords: periods,
        dailyCheckins: checkins,
        symptoms,
      });
    } catch (error) {
      console.error('GET /api/export failed:', error);
      res.status(500).json({ error: 'Failed to export personal data.' });
    }
  });

  app.delete('/api/records', requireAuth, requireGirl, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      await db.delete(periodRecords).where(eq(periodRecords.userId, userId));
      await db.delete(dailyCheckins).where(eq(dailyCheckins.userId, userId));
      await db
        .update(cycleSettings)
        .set({
          lastPeriodStartDate: null,
          lastPeriodEndDate: null,
          updatedAt: new Date(),
        })
        .where(eq(cycleSettings.userId, userId));

      await recomputeAndStorePredictions(userId);
      const partnerId = await getApprovedPartnerIdForGirl(userId);
      if (partnerId) {
        notifyUsers([partnerId], 'partner:cycle_updated', {});
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('DELETE /api/records failed:', error);
      res.status(500).json({ error: 'Failed to delete records.' });
    }
  });

  app.delete('/api/account', requireAuth, async (req: AuthRequest, res) => {
    try {
      const authUser = req.authUser!;
      if (authUser.role === 'girl') {
        const partnerId = await getApprovedPartnerIdForGirl(authUser.id);
        await db
          .delete(users)
          .where(inArray(users.uid, [COUPLE_GIRL_UID, COUPLE_PARTNER_UID]));
        clearSessionCookie(req, res);
        if (partnerId) {
          notifyUsers([partnerId], 'partner:status_changed', { status: 'disconnected' });
        }
      } else {
        await db
          .update(partnerRelationships)
          .set({
            status: 'disconnected',
            disconnectedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(partnerRelationships.partnerUserId, authUser.id));
        clearSessionCookie(req, res);
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('DELETE /api/account failed:', error);
      res.status(500).json({ error: 'Failed to reset space.' });
    }
  });

  // JSON 404 fallback for unmatched /api/* routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}

