import { pool, isDatabaseConfigured } from './index.ts';

let schemaReadyPromise: Promise<void> | null = null;

const INIT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  auth_provider TEXT NOT NULL DEFAULT 'password',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS profiles (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  role TEXT,
  display_name TEXT NOT NULL,
  avatar_cat TEXT NOT NULL DEFAULT 'peach',
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cycle_settings (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  last_period_start_date TEXT,
  last_period_end_date TEXT,
  average_cycle_length INTEGER NOT NULL DEFAULT 28,
  average_period_duration INTEGER NOT NULL DEFAULT 5,
  cycle_regularity TEXT NOT NULL DEFAULT 'regular',
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS period_records (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,
  end_date TEXT,
  flow_summary TEXT,
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS period_records_user_start_idx ON period_records(user_id, start_date);

CREATE TABLE IF NOT EXISTS daily_checkins (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_date TEXT NOT NULL,
  bleeding_intensity TEXT,
  flow_level TEXT,
  pain_intensity INTEGER,
  sleep_quality TEXT,
  water_intake INTEGER,
  energy_level TEXT,
  physical_activity TEXT,
  appetite TEXT,
  overall_mood TEXT,
  personal_notes TEXT,
  is_hidden_from_partner BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS daily_checkins_user_date_uidx ON daily_checkins(user_id, entry_date);

CREATE TABLE IF NOT EXISTS checkin_symptoms (
  id SERIAL PRIMARY KEY,
  checkin_id INTEGER NOT NULL REFERENCES daily_checkins(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  symptom_key TEXT NOT NULL,
  symptom_label TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'mild'
);
CREATE INDEX IF NOT EXISTS checkin_symptoms_checkin_idx ON checkin_symptoms(checkin_id);
CREATE INDEX IF NOT EXISTS checkin_symptoms_user_key_idx ON checkin_symptoms(user_id, symptom_key);

CREATE TABLE IF NOT EXISTS cycle_predictions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  predicted_next_period_start TEXT,
  predicted_next_period_end TEXT,
  estimated_ovulation_date TEXT,
  fertile_window_start TEXT,
  fertile_window_end TEXT,
  computed_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS partner_invitations (
  id SERIAL PRIMARY KEY,
  girl_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  partner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active',
  expires_at TIMESTAMP NOT NULL,
  used_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS partner_invitations_girl_idx ON partner_invitations(girl_user_id);

CREATE TABLE IF NOT EXISTS partner_relationships (
  id SERIAL PRIMARY KEY,
  girl_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  partner_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  partner_nickname TEXT,
  approved_at TIMESTAMP,
  disconnected_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS partner_rel_girl_idx ON partner_relationships(girl_user_id);
CREATE INDEX IF NOT EXISTS partner_rel_partner_idx ON partner_relationships(partner_user_id);

CREATE TABLE IF NOT EXISTS sharing_permissions (
  id SERIAL PRIMARY KEY,
  relationship_id INTEGER NOT NULL UNIQUE REFERENCES partner_relationships(id) ON DELETE CASCADE,
  girl_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sharing_paused BOOLEAN NOT NULL DEFAULT FALSE,
  share_cycle_phase BOOLEAN NOT NULL DEFAULT TRUE,
  share_cycle_day BOOLEAN NOT NULL DEFAULT TRUE,
  share_upcoming_period BOOLEAN NOT NULL DEFAULT TRUE,
  share_ovulation BOOLEAN NOT NULL DEFAULT FALSE,
  share_flow_level BOOLEAN NOT NULL DEFAULT TRUE,
  share_general_summary BOOLEAN NOT NULL DEFAULT TRUE,
  share_mood BOOLEAN NOT NULL DEFAULT TRUE,
  symptom_share_mode TEXT NOT NULL DEFAULT 'all',
  selected_symptom_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
  keep_checkins_private BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  scheduled_for TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications(user_id);

CREATE TABLE IF NOT EXISTS reminder_preferences (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  reminder_time TEXT NOT NULL DEFAULT '09:00',
  frequency TEXT NOT NULL DEFAULT 'daily',
  last_completed_date TEXT,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS reminder_prefs_user_cat_uidx ON reminder_preferences(user_id, category);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMP NOT NULL,
  used_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS partner_love_notes (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  content TEXT NOT NULL,
  is_favorite BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS partner_love_notes_user_idx ON partner_love_notes(user_id);
`;

export async function ensureDatabaseSchema(): Promise<void> {
  if (!isDatabaseConfigured()) {
    throw new Error('DATABASE_NOT_CONFIGURED');
  }
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      const check = await pool.query<{ tbl: string | null }>(
        "SELECT to_regclass('public.users') AS tbl",
      );
      if (check.rows[0]?.tbl) {
        return;
      }
      await pool.query(INIT_SCHEMA_SQL);
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}
