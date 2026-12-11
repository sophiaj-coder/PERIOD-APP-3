import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { and, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import {
  checkinSymptoms,
  cycleSettings,
  dailyCheckins,
  notifications,
  partnerInvitations,
  partnerLoveNotes,
  partnerRelationships,
  passwordResetTokens,
  periodRecords,
  profiles,
  reminderPreferences,
  sharingPermissions,
  users,
} from './src/db/schema.ts';
import {
  clearSessionCookie,
  generateInviteCode,
  hashPassword,
  hashToken,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from './src/lib/auth-tokens.ts';
import {
  buildGirlInsights,
  createInAppNotification,
  ensureReminderDefaults,
  ensureUserDefaults,
  generatePasswordResetToken,
  getApprovedPartnerIdForGirl,
  getAuthorizedPartnerDashboard,
  getAuthorizedPartnerUpdates,
  recomputeAndStorePredictions,
} from './src/lib/purriod-service.ts';
import { attachWebSocketHub, notifyUsers } from './src/lib/ws-hub.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { getTodayISO, type UserRole } from './src/shared/cycleEngine.ts';

const PORT = 3000;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // AUTHENTICATION ROUTES
  // ---------------------------------------------------------------------------
  app.post('/api/auth/signup', async (req, res) => {
    try {
      const { email, password, displayName, role } = req.body as {
        email?: string;
        password?: string;
        displayName?: string;
        role?: string;
      };

      const cleanEmail = (email ?? '').trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (!password || password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters.' });
        return;
      }

      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, cleanEmail))
        .limit(1);

      if (existing[0]) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const uid = `local:${crypto.randomUUID()}`;
      const passwordHash = hashPassword(password);
      const validRole: UserRole | null =
        role === 'girl' || role === 'partner' ? role : null;

      const [created] = await db
        .insert(users)
        .values({
          uid,
          email: cleanEmail,
          passwordHash,
          authProvider: 'password',
        })
        .returning();

      const profile = await ensureUserDefaults(
        created.id,
        (displayName ?? '').trim() || cleanEmail.split('@')[0],
        validRole,
      );

      if (validRole) {
        await ensureReminderDefaults(created.id, validRole);
      }

      const token = signSessionToken({
        userId: created.id,
        uid: created.uid,
        email: created.email,
      });
      setSessionCookie(req, res, token);

      res.status(201).json({
        sessionToken: token,
        user: { id: created.id, uid: created.uid, email: created.email, authProvider: 'password' },
        profile,
      });
    } catch (error) {
      console.error('Signup failed:', error);
      res.status(500).json({ error: 'Could not create account. Please try again.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      const cleanEmail = (email ?? '').trim().toLowerCase();

      if (!cleanEmail || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.email, cleanEmail))
        .limit(1);

      if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const profile = await ensureUserDefaults(user.id, cleanEmail.split('@')[0]);
      const token = signSessionToken({
        userId: user.id,
        uid: user.uid,
        email: user.email,
      });
      setSessionCookie(req, res, token);

      res.json({
        sessionToken: token,
        user: {
          id: user.id,
          uid: user.uid,
          email: user.email,
          authProvider: user.authProvider,
        },
        profile,
      });
    } catch (error) {
      console.error('Login failed:', error);
      res.status(500).json({ error: 'Could not sign in. Please try again.' });
    }
  });

  app.post('/api/auth/firebase', requireAuth, async (req: AuthRequest, res) => {
    try {
      const authUser = req.authUser!;
      const body = req.body as { displayName?: string };
      const profile = await ensureUserDefaults(
        authUser.id,
        body.displayName || authUser.email.split('@')[0],
      );
      res.json({ user: authUser, profile });
    } catch (error) {
      console.error('Firebase sync failed:', error);
      res.status(500).json({ error: 'Could not synchronize account.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    try {
      const { email } = req.body as { email?: string };
      const cleanEmail = (email ?? '').trim().toLowerCase();
      if (!cleanEmail) {
        res.status(400).json({ error: 'Email address is required.' });
        return;
      }

      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.email, cleanEmail))
        .limit(1);

      if (!user || user.authProvider === 'google') {
        res.json({
          ok: true,
          message:
            'If a password-based account exists for that email, a password reset code has been generated.',
        });
        return;
      }

      const { raw, hash } = generatePasswordResetToken();
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

      await db.insert(passwordResetTokens).values({
        userId: user.id,
        tokenHash: hash,
        expiresAt,
      });

      // No SMTP relay configured by default in sandbox; return reset code clearly for direct reset
      res.json({
        ok: true,
        message: 'A 30-minute password reset code has been created for your account.',
        resetToken: raw,
      });
    } catch (error) {
      console.error('Forgot password failed:', error);
      res.status(500).json({ error: 'Could not initiate password reset.' });
    }
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    try {
      const { token, newPassword } = req.body as { token?: string; newPassword?: string };
      if (!token || !newPassword || newPassword.length < 8) {
        res.status(400).json({
          error: 'Valid reset code and a new password (at least 8 characters) are required.',
        });
        return;
      }

      const tokenHash = hashToken(token.trim());
      const [record] = await db
        .select()
        .from(passwordResetTokens)
        .where(eq(passwordResetTokens.tokenHash, tokenHash))
        .limit(1);

      if (!record || record.usedAt || record.expiresAt < new Date()) {
        res.status(400).json({ error: 'Reset code is invalid or expired.' });
        return;
      }

      await db
        .update(users)
        .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
        .where(eq(users.id, record.userId));

      await db
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(eq(passwordResetTokens.id, record.id));

      res.json({ ok: true, message: 'Password updated! You can now sign in.' });
    } catch (error) {
      console.error('Reset password failed:', error);
      res.status(500).json({ error: 'Could not reset password.' });
    }
  });

  app.post('/api/auth/change-password', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const { currentPassword, newPassword } = req.body as {
        currentPassword?: string;
        newPassword?: string;
      };

      if (!newPassword || newPassword.length < 8) {
        res.status(400).json({ error: 'New password must be at least 8 characters.' });
        return;
      }

      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      if (user.passwordHash) {
        if (!currentPassword || !verifyPassword(currentPassword, user.passwordHash)) {
          res.status(401).json({ error: 'Current password is incorrect.' });
          return;
        }
      }

      await db
        .update(users)
        .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
        .where(eq(users.id, userId));

      res.json({ ok: true, message: 'Password changed successfully.' });
    } catch (error) {
      console.error('Change password failed:', error);
      res.status(500).json({ error: 'Could not update password.' });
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
        authUser.email.split('@')[0],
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
        user: authUser,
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
      const { displayName, role, avatarCat, onboardingCompleted, timezone } = req.body as {
        displayName?: string;
        role?: string;
        avatarCat?: string;
        onboardingCompleted?: boolean;
        timezone?: string;
      };

      const updateFields: Partial<typeof profiles.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (typeof displayName === 'string' && displayName.trim()) {
        updateFields.displayName = displayName.trim().slice(0, 60);
      }
      if (role === 'girl' || role === 'partner') {
        updateFields.role = role;
      }
      if (typeof avatarCat === 'string' && avatarCat.trim()) {
        updateFields.avatarCat = avatarCat.trim().slice(0, 30);
      }
      if (typeof onboardingCompleted === 'boolean') {
        updateFields.onboardingCompleted = onboardingCompleted;
      }
      if (typeof timezone === 'string' && timezone.trim()) {
        updateFields.timezone = timezone.trim().slice(0, 60);
      }

      const [updated] = await db
        .update(profiles)
        .set(updateFields)
        .where(eq(profiles.userId, userId))
        .returning();

      if (updated?.role === 'girl' || updated?.role === 'partner') {
        await ensureReminderDefaults(userId, updated.role);
      }

      const partnerId = await getApprovedPartnerIdForGirl(userId);
      if (partnerId) {
        notifyUsers([partnerId], 'partner:profile_updated', {});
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
  app.get('/api/cycle', requireAuth, async (req: AuthRequest, res) => {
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

  app.put('/api/cycle/settings', requireAuth, async (req: AuthRequest, res) => {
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

  app.post('/api/cycle/periods', requireAuth, async (req: AuthRequest, res) => {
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

  app.put('/api/cycle/periods/:id', requireAuth, async (req: AuthRequest, res) => {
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

  app.delete('/api/cycle/periods/:id', requireAuth, async (req: AuthRequest, res) => {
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
  app.get('/api/checkins', requireAuth, async (req: AuthRequest, res) => {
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

  app.get('/api/checkins/:date', requireAuth, async (req: AuthRequest, res) => {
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

  app.put('/api/checkins/:date', requireAuth, async (req: AuthRequest, res) => {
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

  app.patch('/api/checkins/:date/visibility', requireAuth, async (req: AuthRequest, res) => {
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

  app.delete('/api/checkins/:date', requireAuth, async (req: AuthRequest, res) => {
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
  app.get('/api/insights', requireAuth, async (req: AuthRequest, res) => {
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
          const [pu] = await db
            .select({ email: users.email })
            .from(users)
            .where(eq(users.id, r.partnerUserId))
            .limit(1);
          return {
            ...r,
            partnerName: pp?.displayName ?? 'Partner',
            partnerEmail: pu?.email ?? '',
          };
        }),
      );

      let partnerInfo: { displayName: string; email: string } | null = null;
      let perms: typeof sharingPermissions.$inferSelect | null = null;
      if (activeRel) {
        const [pp] = await db
          .select({ displayName: profiles.displayName })
          .from(profiles)
          .where(eq(profiles.userId, activeRel.partnerUserId))
          .limit(1);
        const [pu] = await db
          .select({ email: users.email })
          .from(users)
          .where(eq(users.id, activeRel.partnerUserId))
          .limit(1);
        partnerInfo = {
          displayName: pp?.displayName ?? 'Partner',
          email: pu?.email ?? '',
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

  app.post('/api/partner/invite', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);

      if (profile?.role !== 'girl') {
        res.status(403).json({ error: 'Only Girl accounts can generate partner invite codes.' });
        return;
      }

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
      const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48 hours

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
      res.status(500).json({ error: 'Failed to generate invitation code.' });
    }
  });

  app.post('/api/partner/connect', requireAuth, async (req: AuthRequest, res) => {
    try {
      const partnerUserId = req.authUser!.id;
      const { code } = req.body as { code?: string };
      const cleanCode = (code ?? '').trim().toUpperCase();

      if (!cleanCode) {
        res.status(400).json({ error: 'Please enter an invitation code.' });
        return;
      }

      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, partnerUserId))
        .limit(1);

      if (profile?.role !== 'partner') {
        res.status(403).json({ error: 'Only Partner accounts can redeem an invitation code.' });
        return;
      }

      const [invite] = await db
        .select()
        .from(partnerInvitations)
        .where(eq(partnerInvitations.code, cleanCode))
        .limit(1);

      if (!invite) {
        res.status(404).json({ error: 'Invitation code not found.' });
        return;
      }
      if (invite.girlUserId === partnerUserId) {
        res.status(400).json({ error: 'You cannot connect with your own invitation code.' });
        return;
      }
      if (invite.status !== 'active') {
        res.status(400).json({ error: 'This invitation code has already been used or revoked.' });
        return;
      }
      if (invite.expiresAt < new Date()) {
        await db
          .update(partnerInvitations)
          .set({ status: 'expired' })
          .where(eq(partnerInvitations.id, invite.id));
        res.status(400).json({ error: 'This invitation code has expired.' });
        return;
      }

      // Check existing pending or approved relationship
      const existingApproved = await db
        .select()
        .from(partnerRelationships)
        .where(
          and(
            eq(partnerRelationships.partnerUserId, partnerUserId),
            eq(partnerRelationships.status, 'approved'),
          ),
        )
        .limit(1);

      if (existingApproved[0]) {
        res.status(409).json({ error: 'You are already connected to a partner.' });
        return;
      }

      // Mark invite pending_approval (single use lock)
      const [lockedInvite] = await db
        .update(partnerInvitations)
        .set({
          status: 'pending_approval',
          partnerUserId,
        })
        .where(
          and(
            eq(partnerInvitations.id, invite.id),
            eq(partnerInvitations.status, 'active'),
          ),
        )
        .returning();

      if (!lockedInvite) {
        res.status(409).json({ error: 'Invitation code was already claimed.' });
        return;
      }

      const [relationship] = await db
        .insert(partnerRelationships)
        .values({
          girlUserId: invite.girlUserId,
          partnerUserId,
          status: 'pending',
        })
        .returning();

      await createInAppNotification(
        invite.girlUserId,
        'partner_request',
        'New Partner Connection Request',
        `${profile.displayName} entered your invitation code and is waiting for your approval.`,
      );

      notifyUsers([invite.girlUserId], 'partner:request_received', {
        relationshipId: relationship.id,
      });

      res.status(201).json({ relationship });
    } catch (error) {
      console.error('POST /api/partner/connect failed:', error);
      res.status(500).json({ error: 'Failed to submit connection request.' });
    }
  });

  app.post('/api/partner/respond', requireAuth, async (req: AuthRequest, res) => {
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

  app.put('/api/partner/permissions', requireAuth, async (req: AuthRequest, res) => {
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
  app.get('/api/partner/dashboard', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const data = await getAuthorizedPartnerDashboard(userId);
      res.json(data);
    } catch (error) {
      console.error('GET /api/partner/dashboard failed:', error);
      res.status(500).json({ error: 'Failed to load partner dashboard.' });
    }
  });

  app.get('/api/partner/updates', requireAuth, async (req: AuthRequest, res) => {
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

  app.get('/api/love-notes', requireAuth, async (req: AuthRequest, res) => {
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

  app.post('/api/love-notes', requireAuth, async (req: AuthRequest, res) => {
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

  app.delete('/api/love-notes/:id', requireAuth, async (req: AuthRequest, res) => {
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
  app.get('/api/export', requireAuth, async (req: AuthRequest, res) => {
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

  app.delete('/api/records', requireAuth, async (req: AuthRequest, res) => {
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
      const userId = req.authUser!.id;
      const partnerId = await getApprovedPartnerIdForGirl(userId);
      await db.delete(users).where(eq(users.id, userId));
      clearSessionCookie(req, res);
      if (partnerId) {
        notifyUsers([partnerId], 'partner:status_changed', { status: 'disconnected' });
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('DELETE /api/account failed:', error);
      res.status(500).json({ error: 'Failed to delete account.' });
    }
  });

  // ---------------------------------------------------------------------------
  // VITE DEV MIDDLEWARE OR PRODUCTION STATIC SERVING
  // ---------------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  attachWebSocketHub(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`PURRiod server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PURRiod server:', err);
  process.exit(1);
});
