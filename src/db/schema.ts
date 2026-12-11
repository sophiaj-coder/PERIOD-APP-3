import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  authProvider: text('auth_provider').notNull().default('password'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const profiles = pgTable('profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  role: text('role'), // 'girl' | 'partner'
  displayName: text('display_name').notNull(),
  avatarCat: text('avatar_cat').notNull().default('peach'),
  onboardingCompleted: boolean('onboarding_completed').notNull().default(false),
  timezone: text('timezone').notNull().default('UTC'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const cycleSettings = pgTable('cycle_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  lastPeriodStartDate: text('last_period_start_date'), // YYYY-MM-DD
  lastPeriodEndDate: text('last_period_end_date'), // YYYY-MM-DD
  averageCycleLength: integer('average_cycle_length').notNull().default(28),
  averagePeriodDuration: integer('average_period_duration').notNull().default(5),
  cycleRegularity: text('cycle_regularity').notNull().default('regular'), // 'regular' | 'somewhat_irregular' | 'irregular'
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const periodRecords = pgTable(
  'period_records',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    startDate: text('start_date').notNull(), // YYYY-MM-DD
    endDate: text('end_date'), // YYYY-MM-DD
    flowSummary: text('flow_summary'), // 'spotting' | 'light' | 'medium' | 'heavy'
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('period_records_user_start_idx').on(table.userId, table.startDate),
  ],
);

export const dailyCheckins = pgTable(
  'daily_checkins',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    entryDate: text('entry_date').notNull(), // YYYY-MM-DD
    bleedingIntensity: text('bleeding_intensity'), // 'none' | 'spotting' | 'light' | 'medium' | 'heavy'
    flowLevel: text('flow_level'), // 'spotting' | 'light' | 'medium' | 'heavy'
    painIntensity: integer('pain_intensity'), // 0 - 10
    sleepQuality: text('sleep_quality'), // 'poor' | 'fair' | 'good' | 'great'
    waterIntake: integer('water_intake'), // glasses 0 - 16
    energyLevel: text('energy_level'), // 'low' | 'moderate' | 'high'
    physicalActivity: text('physical_activity'), // 'rest' | 'light' | 'moderate' | 'intense'
    appetite: text('appetite'), // 'low' | 'normal' | 'high' | 'cravings'
    overallMood: text('overall_mood'),
    personalNotes: text('personal_notes'), // Strictly private, never shared automatically
    isHiddenFromPartner: boolean('is_hidden_from_partner').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('daily_checkins_user_date_uidx').on(table.userId, table.entryDate),
  ],
);

export const checkinSymptoms = pgTable(
  'checkin_symptoms',
  {
    id: serial('id').primaryKey(),
    checkinId: integer('checkin_id')
      .references(() => dailyCheckins.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    category: text('category').notNull(), // 'physical' | 'emotional' | 'menstrual'
    symptomKey: text('symptom_key').notNull(),
    symptomLabel: text('symptom_label').notNull(),
    severity: text('severity').notNull().default('mild'), // 'mild' | 'moderate' | 'severe'
  },
  (table) => [
    index('checkin_symptoms_checkin_idx').on(table.checkinId),
    index('checkin_symptoms_user_key_idx').on(table.userId, table.symptomKey),
  ],
);

export const cyclePredictions = pgTable('cycle_predictions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  predictedNextPeriodStart: text('predicted_next_period_start'),
  predictedNextPeriodEnd: text('predicted_next_period_end'),
  estimatedOvulationDate: text('estimated_ovulation_date'),
  fertileWindowStart: text('fertile_window_start'),
  fertileWindowEnd: text('fertile_window_end'),
  computedAt: timestamp('computed_at').defaultNow().notNull(),
});

export const partnerInvitations = pgTable(
  'partner_invitations',
  {
    id: serial('id').primaryKey(),
    girlUserId: integer('girl_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    code: text('code').notNull().unique(),
    partnerUserId: integer('partner_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull().default('active'), // 'active' | 'pending_approval' | 'used' | 'revoked' | 'expired'
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('partner_invitations_girl_idx').on(table.girlUserId)],
);

export const partnerRelationships = pgTable(
  'partner_relationships',
  {
    id: serial('id').primaryKey(),
    girlUserId: integer('girl_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    partnerUserId: integer('partner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected' | 'disconnected'
    partnerNickname: text('partner_nickname'),
    approvedAt: timestamp('approved_at'),
    disconnectedAt: timestamp('disconnected_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('partner_rel_girl_idx').on(table.girlUserId),
    index('partner_rel_partner_idx').on(table.partnerUserId),
  ],
);

export const sharingPermissions = pgTable('sharing_permissions', {
  id: serial('id').primaryKey(),
  relationshipId: integer('relationship_id')
    .references(() => partnerRelationships.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  girlUserId: integer('girl_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  sharingPaused: boolean('sharing_paused').notNull().default(false),
  shareCyclePhase: boolean('share_cycle_phase').notNull().default(true),
  shareCycleDay: boolean('share_cycle_day').notNull().default(true),
  shareUpcomingPeriod: boolean('share_upcoming_period').notNull().default(true),
  shareOvulation: boolean('share_ovulation').notNull().default(false),
  shareFlowLevel: boolean('share_flow_level').notNull().default(true),
  shareGeneralSummary: boolean('share_general_summary').notNull().default(true),
  shareMood: boolean('share_mood').notNull().default(true),
  symptomShareMode: text('symptom_share_mode').notNull().default('all'), // 'none' | 'all' | 'physical_only' | 'emotional_only' | 'selected'
  selectedSymptomKeys: jsonb('selected_symptom_keys').$type<string[]>().notNull().default([]),
  keepCheckinsPrivate: boolean('keep_checkins_private').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    scheduledFor: timestamp('scheduled_for'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_user_idx').on(table.userId)],
);

export const reminderPreferences = pgTable(
  'reminder_preferences',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    category: text('category').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    reminderTime: text('reminder_time').notNull().default('09:00'),
    frequency: text('frequency').notNull().default('daily'), // 'daily' | 'cycle_based' | 'weekdays' | 'weekly'
    lastCompletedDate: text('last_completed_date'), // YYYY-MM-DD
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('reminder_prefs_user_cat_uidx').on(table.userId, table.category),
  ],
);

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const partnerLoveNotes = pgTable(
  'partner_love_notes',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    category: text('category').notNull(),
    content: text('content').notNull(),
    isFavorite: boolean('is_favorite').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('partner_love_notes_user_idx').on(table.userId)],
);

export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(profiles, { fields: [users.id], references: [profiles.userId] }),
  cycleSettings: one(cycleSettings, {
    fields: [users.id],
    references: [cycleSettings.userId],
  }),
  cyclePrediction: one(cyclePredictions, {
    fields: [users.id],
    references: [cyclePredictions.userId],
  }),
  periodRecords: many(periodRecords),
  dailyCheckins: many(dailyCheckins),
  notifications: many(notifications),
  reminderPreferences: many(reminderPreferences),
}));

export const dailyCheckinsRelations = relations(dailyCheckins, ({ one, many }) => ({
  user: one(users, { fields: [dailyCheckins.userId], references: [users.id] }),
  symptoms: many(checkinSymptoms),
}));

export const checkinSymptomsRelations = relations(checkinSymptoms, ({ one }) => ({
  checkin: one(dailyCheckins, {
    fields: [checkinSymptoms.checkinId],
    references: [dailyCheckins.id],
  }),
}));

export const partnerRelationshipsRelations = relations(
  partnerRelationships,
  ({ one }) => ({
    girl: one(users, {
      fields: [partnerRelationships.girlUserId],
      references: [users.id],
    }),
    partner: one(users, {
      fields: [partnerRelationships.partnerUserId],
      references: [users.id],
    }),
    permissions: one(sharingPermissions, {
      fields: [partnerRelationships.id],
      references: [sharingPermissions.relationshipId],
    }),
  }),
);
