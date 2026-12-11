import { useEffect, useState, type FormEvent } from 'react';
import {
  Bell,
  Check,
  Copy,
  Download,
  HeartHandshake,
  KeyRound,
  LogOut,
  PauseCircle,
  Shield,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { apiFetch, requestBrowserNotifications } from '../lib/api.ts';
import {
  ALL_SYMPTOMS,
  type SymptomShareMode,
} from '../shared/cycleEngine.ts';
import { CatArtwork, PARTNER_LOVE_CAT_IMAGE } from './CatAssets.tsx';

interface GirlPartnerStatus {
  activeInvite: {
    id: number;
    code: string;
    expiresAt: string;
  } | null;
  activeRelationship: {
    id: number;
    partner: { displayName: string; email: string } | null;
  } | null;
  pendingRequests: Array<{
    id: number;
    partnerName: string;
    partnerEmail: string;
    createdAt: string;
  }>;
  sharingPermissions: {
    sharingPaused: boolean;
    shareCyclePhase: boolean;
    shareCycleDay: boolean;
    shareUpcomingPeriod: boolean;
    shareOvulation: boolean;
    shareFlowLevel: boolean;
    shareGeneralSummary: boolean;
    shareMood: boolean;
    symptomShareMode: SymptomShareMode;
    selectedSymptomKeys: string[];
    keepCheckinsPrivate: boolean;
  } | null;
}

interface ReminderPref {
  id: number;
  category: string;
  enabled: boolean;
  reminderTime: string;
  frequency: string;
}

const GIRL_REMINDER_LABELS: Record<string, { title: string; desc: string }> = {
  daily_checkin: {
    title: 'Daily symptom check-in',
    desc: 'Gentle evening nudge to log mood, flow, and wellness.',
  },
  upcoming_period: {
    title: 'Estimated upcoming period',
    desc: 'Heads-up a couple days before your estimated start date.',
  },
  period_logging: {
    title: 'Period start & end logging',
    desc: 'Reminder to confirm actual period start and end dates.',
  },
  ovulation: {
    title: 'Estimated ovulation window',
    desc: 'Optional informational note for estimated mid-cycle days.',
  },
  hydration: {
    title: 'Hydration reminder',
    desc: 'Stay hydrated throughout your cycle.',
  },
  general_wellness: {
    title: 'General wellness check',
    desc: 'Rest, stretching, and gentle self-care reminder.',
  },
};

export function GirlProfileAndPartnerMode({
  userEmail,
  displayName,
  timezone,
  authProvider,
  wsSignal,
  onProfileUpdated,
  onLogout,
}: {
  userEmail: string;
  displayName: string;
  timezone: string;
  authProvider: string;
  wsSignal: number;
  onProfileUpdated: () => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  const [partnerStatus, setPartnerStatus] = useState<GirlPartnerStatus | null>(null);
  const [reminders, setReminders] = useState<ReminderPref[]>([]);
  const [notifPerm, setNotifPerm] = useState<string>(
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported',
  );

  const [editName, setEditName] = useState(displayName);
  const [editTz, setEditTz] = useState(timezone);
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadPartnerAndReminders() {
    try {
      const [ps, rem] = await Promise.all([
        apiFetch<GirlPartnerStatus>('/api/partner/status'),
        apiFetch<{ reminders: ReminderPref[] }>('/api/reminders'),
      ]);
      setPartnerStatus(ps);
      setReminders(rem.reminders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings.');
    }
  }

  useEffect(() => {
    loadPartnerAndReminders();
  }, [wsSignal]);

  async function handleGenerateCode() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/partner/invite', { method: 'POST' });
      await loadPartnerAndReminders();
      setStatusMsg('New 48-hour single-use invitation code generated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate invite code.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRespond(relationshipId: number, action: 'approve' | 'reject') {
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/partner/respond', {
        method: 'POST',
        body: JSON.stringify({ relationshipId, action }),
      });
      await loadPartnerAndReminders();
      setStatusMsg(
        action === 'approve'
          ? 'Partner approved! You control every detail shared below.'
          : 'Connection request declined.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not respond to request.');
    } finally {
      setBusy(false);
    }
  }

  async function updatePermissions(
    patch: Partial<NonNullable<GirlPartnerStatus['sharingPermissions']>>,
  ) {
    if (!partnerStatus?.sharingPermissions) return;
    const optimistic = { ...partnerStatus.sharingPermissions, ...patch };
    setPartnerStatus({ ...partnerStatus, sharingPermissions: optimistic });
    try {
      const res = await apiFetch<{
        sharingPermissions: GirlPartnerStatus['sharingPermissions'];
      }>('/api/partner/permissions', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      setPartnerStatus((prev) =>
        prev ? { ...prev, sharingPermissions: res.sharingPermissions } : prev,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update privacy controls.');
      await loadPartnerAndReminders();
    }
  }

  async function handleDisconnectPartner() {
    setBusy(true);
    try {
      await apiFetch('/api/partner/disconnect', { method: 'POST' });
      await loadPartnerAndReminders();
      setStatusMsg('Partner disconnected immediately.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disconnect.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({ displayName: editName, timezone: editTz }),
      });
      await onProfileUpdated();
      setStatusMsg('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPass, newPassword: newPass }),
      });
      setCurPass('');
      setNewPass('');
      setStatusMsg('Password updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change password.');
    } finally {
      setBusy(false);
    }
  }

  async function updateReminder(cat: string, patch: Partial<ReminderPref>) {
    setReminders((prev) =>
      prev.map((r) => (r.category === cat ? { ...r, ...patch } : r)),
    );
    await apiFetch(`/api/reminders/${cat}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  }

  async function handleExportData() {
    const data = await apiFetch('/api/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `purriod-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleDeleteRecords() {
    setBusy(true);
    try {
      await apiFetch('/api/records', { method: 'DELETE' });
      await onProfileUpdated();
      setStatusMsg('All period records and daily check-ins deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete records.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAccount() {
    setBusy(true);
    try {
      await apiFetch('/api/account', { method: 'DELETE' });
      await onLogout();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete account.');
      setBusy(false);
    }
  }

  const perms = partnerStatus?.sharingPermissions;

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#2E262B]">
          Profile, Partner Mode &amp; Privacy
        </h1>
        <p className="mt-1 text-sm text-[#6E5F67]">
          Manage partner invitations, granular sharing permissions, reminders, and your account.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {statusMsg}
        </div>
      )}

      {/* PARTNER MODE CARD */}
      <div className="rounded-[24px] border border-[#EFE1E6] bg-white p-6 md:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl overflow-hidden border border-[#EFE1E6] shrink-0">
              <CatArtwork
                src={PARTNER_LOVE_CAT_IMAGE}
                alt="Partner Mode kittens"
                fallbackTitle="Partner Mode"
              />
            </div>
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#2E262B]">
                Partner Mode
              </h2>
              <p className="text-sm text-[#6E5F67]">
                Invite your partner with a single-use code and control every detail shared.
              </p>
            </div>
          </div>

          {!partnerStatus?.activeRelationship && (
            <button
              type="button"
              disabled={busy}
              onClick={handleGenerateCode}
              className="min-h-[44px] px-5 rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap self-start md:self-auto"
            >
              <KeyRound className="w-4 h-4" />
              Generate invite code
            </button>
          )}
        </div>

        {/* Active Invite Code */}
        {partnerStatus?.activeInvite && !partnerStatus.activeRelationship && (
          <div className="p-4 rounded-2xl bg-[#FFF7FA] border border-[#F2D5DF] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#7A6A72]">
                Single-use invitation code (expires in 48 hours)
              </p>
              <p className="mt-1 font-mono text-xl font-bold tracking-wider text-[#2E262B]">
                {partnerStatus.activeInvite.code}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(partnerStatus.activeInvite!.code);
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 2000);
              }}
              className="min-h-[42px] px-4 rounded-xl bg-white border border-[#E6D9DE] text-sm font-semibold text-[#2E262B] flex items-center gap-2 self-start sm:self-auto"
            >
              {copiedCode ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              {copiedCode ? 'Copied' : 'Copy code'}
            </button>
          </div>
        )}

        {/* Pending Partner Approval Requests */}
        {partnerStatus?.pendingRequests && partnerStatus.pendingRequests.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-[#2E262B]">
              Pending Connection Requests
            </h3>
            {partnerStatus.pendingRequests.map((req) => (
              <div
                key={req.id}
                className="p-4 rounded-2xl bg-[#F4F8FD] border border-[#D4E4F4] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <p className="text-sm font-semibold text-[#2E262B]">
                    {req.partnerName} ({req.partnerEmail})
                  </p>
                  <p className="text-xs text-[#6E5F67]">
                    Redeemed your invitation code and wants to connect.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRespond(req.id, 'approve')}
                    className="min-h-[40px] px-4 rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <UserCheck className="w-4 h-4" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRespond(req.id, 'reject')}
                    className="min-h-[40px] px-4 rounded-xl border border-[#E6D9DE] bg-white text-xs font-semibold text-[#5D4E56] flex items-center gap-1.5"
                  >
                    <UserX className="w-4 h-4" />
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Connected Partner + Granular Sharing Permissions */}
        {partnerStatus?.activeRelationship && perms && (
          <div className="space-y-6 pt-2 border-t border-[#F4EAEE]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-xs text-[#7A6A72]">Connected partner</p>
                <p className="text-base font-semibold text-[#2E262B]">
                  {partnerStatus.activeRelationship.partner?.displayName} ·{' '}
                  <span className="font-normal text-[#6E5F67]">
                    {partnerStatus.activeRelationship.partner?.email}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    updatePermissions({ sharingPaused: !perms.sharingPaused })
                  }
                  className={`min-h-[40px] px-4 rounded-xl border text-xs font-semibold flex items-center gap-1.5 ${
                    perms.sharingPaused
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-[#E6D9DE] bg-white text-[#2E262B]'
                  }`}
                >
                  <PauseCircle className="w-4 h-4" />
                  {perms.sharingPaused ? 'Resume sharing' : 'Pause all sharing'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDisconnectPartner}
                  className="min-h-[40px] px-4 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-xs font-semibold text-rose-700"
                >
                  Disconnect partner
                </button>
              </div>
            </div>

            {/* Granular Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { key: 'shareCyclePhase', label: 'Share current cycle phase' },
                { key: 'shareCycleDay', label: 'Share cycle day' },
                { key: 'shareUpcomingPeriod', label: 'Share upcoming period est.' },
                { key: 'shareOvulation', label: 'Share ovulation estimate' },
                { key: 'shareFlowLevel', label: 'Share menstrual flow wave' },
                { key: 'shareMood', label: 'Share overall mood' },
                { key: 'shareGeneralSummary', label: 'Share supportive summary' },
                { key: 'keepCheckinsPrivate', label: 'Keep all check-ins private' },
              ].map((item) => {
                const checked = Boolean(perms[item.key as keyof typeof perms]);
                return (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[#EDE1E6] bg-[#FFFDFB] cursor-pointer"
                  >
                    <span className="text-xs font-medium text-[#2E262B]">{item.label}</span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        updatePermissions({ [item.key]: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#D96885]"
                    />
                  </label>
                );
              })}
            </div>

            {/* Symptom Share Mode */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#D96885]" />
                <span className="text-sm font-semibold text-[#2E262B]">
                  Symptom Sharing Level
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'all', label: 'Share all symptoms' },
                  { id: 'physical_only', label: 'Physical symptoms only' },
                  { id: 'emotional_only', label: 'Emotional symptoms only' },
                  { id: 'selected', label: 'Selected symptoms only' },
                  { id: 'none', label: 'Hide all symptoms' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updatePermissions({
                        symptomShareMode: opt.id as SymptomShareMode,
                      })
                    }
                    className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold ${
                      perms.symptomShareMode === opt.id
                        ? 'border-[#D96885] bg-[#FDE8EF] text-[#8F3954]'
                        : 'border-[#E6D9DE] bg-white text-[#5D4E56]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {perms.symptomShareMode === 'selected' && (
                <div className="p-4 rounded-2xl bg-[#FFF9FB] border border-[#F2D5DF]">
                  <p className="text-xs font-semibold text-[#5D4E56] mb-2.5">
                    Select which symptoms your partner may see when logged:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {ALL_SYMPTOMS.map((s) => {
                      const active = perms.selectedSymptomKeys.includes(s.key);
                      return (
                        <button
                          key={s.key}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? perms.selectedSymptomKeys.filter((k) => k !== s.key)
                              : [...perms.selectedSymptomKeys, s.key];
                            updatePermissions({ selectedSymptomKeys: next });
                          }}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${
                            active
                              ? 'border-[#D96885] bg-[#D96885] text-white'
                              : 'border-[#E6D9DE] bg-white text-[#5D4E56]'
                          }`}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <p className="text-xs text-[#7A6A72]">
                Personal diary notes are always strictly private and never shared automatically.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* NOTIFICATIONS & REMINDERS */}
      <div className="rounded-[24px] border border-[#EFE1E6] bg-white p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#2E262B] flex items-center gap-2">
              <Bell className="w-5 h-5 text-[#D96885]" />
              Reminders &amp; Notifications
            </h2>
            <p className="text-xs text-[#6E5F67] mt-1">
              Browser notifications require device permission and work when PURRiod is open in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              const res = await requestBrowserNotifications();
              setNotifPerm(res);
            }}
            className="min-h-[40px] px-4 rounded-xl border border-[#E6D9DE] bg-[#FFF8FA] text-xs font-semibold text-[#2E262B] self-start sm:self-auto whitespace-nowrap"
          >
            {notifPerm === 'granted'
              ? 'Browser alerts enabled'
              : notifPerm === 'denied'
                ? 'Browser alerts blocked in settings'
                : 'Enable browser alerts'}
          </button>
        </div>

        <div className="divide-y divide-[#F4EAEE]">
          {reminders.map((rem) => {
            const meta = GIRL_REMINDER_LABELS[rem.category] ?? {
              title: rem.category,
              desc: '',
            };
            return (
              <div
                key={rem.category}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-semibold text-[#2E262B]">{meta.title}</p>
                  <p className="text-xs text-[#7A6A72]">{meta.desc}</p>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="time"
                    value={rem.reminderTime}
                    onChange={(e) =>
                      updateReminder(rem.category, { reminderTime: e.target.value })
                    }
                    className="min-h-[38px] px-2.5 rounded-lg border border-[#E6D9DE] text-xs tabular-nums"
                  />
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rem.enabled}
                      onChange={(e) =>
                        updateReminder(rem.category, { enabled: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#D96885]"
                    />
                    On
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* PROFILE, PASSWORD & DATA CONTROLS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSaveProfile}
          className="rounded-[24px] border border-[#EFE1E6] bg-white p-6 space-y-4"
        >
          <h2 className="font-display text-xl font-semibold text-[#2E262B]">
            Edit Profile
          </h2>
          <div>
            <label className="block text-xs font-semibold text-[#5D4E56] mb-1">
              Email
            </label>
            <input
              type="text"
              disabled
              value={userEmail}
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#EFE1E6] bg-[#FAF6F8] text-sm text-[#7A6A72]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5D4E56] mb-1">
              Display name
            </label>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#E6D9DE] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5D4E56] mb-1">
              Timezone
            </label>
            <input
              type="text"
              value={editTz}
              onChange={(e) => setEditTz(e.target.value)}
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#E6D9DE] text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[42px] px-5 rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white text-sm font-semibold"
          >
            Save profile
          </button>
        </form>

        <div className="space-y-6">
          {authProvider === 'password' && (
            <form
              onSubmit={handleChangePassword}
              className="rounded-[24px] border border-[#EFE1E6] bg-white p-6 space-y-3"
            >
              <h2 className="font-display text-xl font-semibold text-[#2E262B]">
                Change Password
              </h2>
              <input
                type="password"
                required
                placeholder="Current password"
                value={curPass}
                onChange={(e) => setCurPass(e.target.value)}
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#E6D9DE] text-sm"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="New password (8+ chars)"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#E6D9DE] text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="min-h-[42px] px-5 rounded-xl border border-[#E6D9DE] bg-white hover:bg-[#FFF8FA] text-sm font-semibold text-[#2E262B]"
              >
                Update password
              </button>
            </form>
          )}

          <div className="rounded-[24px] border border-[#EFE1E6] bg-white p-6 space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#2E262B]">
              Data &amp; Account
            </h2>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleExportData}
                className="min-h-[42px] px-4 rounded-xl border border-[#E6D9DE] bg-white hover:bg-[#FFF8FA] text-xs font-semibold text-[#2E262B] flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                Export personal data (JSON)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDeleteRecords}
                className="min-h-[42px] px-4 rounded-xl border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-900 flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                Delete cycle records
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDeleteAccount}
                className="min-h-[42px] px-4 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                Delete account
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="min-h-[42px] px-4 rounded-xl border border-[#E6D9DE] bg-white text-xs font-semibold text-[#5D4E56] flex items-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                Log out
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
