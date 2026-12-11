import { useEffect, useState, type FormEvent } from 'react';
import {
  Bell,
  Check,
  Copy,
  Download,
  KeyRound,
  Link2,
  Lock,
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
    partner: { displayName: string } | null;
  } | null;
  pendingRequests: Array<{
    id: number;
    partnerName: string;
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
  displayName,
  timezone,
  hasPin,
  wsSignal,
  onProfileUpdated,
  onLogout,
}: {
  displayName: string;
  timezone: string;
  hasPin: boolean;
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
  const [newPin, setNewPin] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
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
      setStatusMsg('Fresh single-use partner code generated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate partner code.');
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

  async function handleSavePin(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/profile/pin', {
        method: 'POST',
        body: JSON.stringify({ pin: newPin.trim() }),
      });
      setNewPin('');
      await onProfileUpdated();
      setStatusMsg('Optional diary PIN saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save diary PIN.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemovePin() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/profile/pin', {
        method: 'POST',
        body: JSON.stringify({ pin: null }),
      });
      await onProfileUpdated();
      setStatusMsg('Diary PIN removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove diary PIN.');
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

  async function handleResetSpace() {
    setBusy(true);
    try {
      await apiFetch('/api/account', { method: 'DELETE' });
      await onLogout();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset PURRiod space.');
      setBusy(false);
    }
  }

  const perms = partnerStatus?.sharingPermissions;

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#F7EEF2]">
          Profile, Partner Mode &amp; Privacy
        </h1>
        <p className="mt-1 text-sm text-[#CBBAC3]">
          Share your partner code with him, choose exactly what he can see, and manage reminders.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/50 px-4 py-3 text-sm text-emerald-200">
          {statusMsg}
        </div>
      )}

      {/* PARTNER MODE CARD */}
      <div className="rounded-[24px] border border-[#352936] bg-[#201922] p-6 md:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl overflow-hidden border border-[#3B2E3D] shrink-0">
              <CatArtwork
                src={PARTNER_LOVE_CAT_IMAGE}
                alt="Partner Mode kittens"
                fallbackTitle="Partner Mode"
              />
            </div>
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#F7EEF2]">
                Partner Mode
              </h2>
              <p className="text-sm text-[#CBBAC3]">
                Give him your partner code so he can open his care view on his device.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleGenerateCode}
            className="min-h-[44px] px-5 rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap self-start md:self-auto"
          >
            <KeyRound className="w-4 h-4" />
            {partnerStatus?.activeInvite ? 'Generate new code' : 'Generate partner code'}
          </button>
        </div>

        {partnerStatus?.activeInvite && (
          <div className="p-4 rounded-2xl bg-[#2A1E29] border border-[#4D3247] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#CBBAC3]">
                Single-use partner code (valid 7 days)
              </p>
              <p className="mt-1 font-mono text-xl font-bold tracking-wider text-[#F7B8CC]">
                {partnerStatus.activeInvite.code}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(partnerStatus.activeInvite!.code);
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 2000);
                }}
                className="min-h-[42px] px-4 rounded-xl bg-[#201922] border border-[#3B2E3D] text-sm font-semibold text-[#F7EEF2] flex items-center gap-2"
              >
                {copiedCode ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                {copiedCode ? 'Copied' : 'Copy code'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const link = `${window.location.origin}/?partner=1`;
                  navigator.clipboard.writeText(link);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2000);
                }}
                className="min-h-[42px] px-4 rounded-xl bg-[#19131B] border border-[#3B2E3D] text-sm font-semibold text-[#CBBAC3] hover:text-[#F7EEF2] flex items-center gap-2"
              >
                {copiedLink ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Link2 className="w-4 h-4" />
                )}
                {copiedLink ? 'Link copied' : 'Copy partner link'}
              </button>
            </div>
          </div>
        )}

        {partnerStatus?.pendingRequests && partnerStatus.pendingRequests.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-[#F7EEF2]">
              Pending Connection Requests
            </h3>
            {partnerStatus.pendingRequests.map((req) => (
              <div
                key={req.id}
                className="p-4 rounded-2xl bg-[#1A2431] border border-[#2D3D52] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <p className="text-sm font-semibold text-[#EEF4FA]">{req.partnerName}</p>
                  <p className="text-xs text-[#B5C4D4]">
                    Entered your partner code and wants to connect.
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
                    className="min-h-[40px] px-4 rounded-xl border border-[#3B2E3D] bg-[#201922] text-xs font-semibold text-[#CBBAC3] flex items-center gap-1.5"
                  >
                    <UserX className="w-4 h-4" />
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {partnerStatus?.activeRelationship && perms && (
          <div className="space-y-6 pt-2 border-t border-[#322634]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-xs text-[#A894A0]">Connected partner</p>
                <p className="text-base font-semibold text-[#F7EEF2]">
                  {partnerStatus.activeRelationship.partner?.displayName || 'Partner'}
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
                      ? 'border-amber-400/50 bg-amber-950/50 text-amber-200'
                      : 'border-[#3B2E3D] bg-[#19131B] text-[#F7EEF2]'
                  }`}
                >
                  <PauseCircle className="w-4 h-4" />
                  {perms.sharingPaused ? 'Resume sharing' : 'Pause all sharing'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDisconnectPartner}
                  className="min-h-[40px] px-4 rounded-xl border border-rose-500/30 bg-rose-950/40 hover:bg-rose-950/70 text-xs font-semibold text-rose-200"
                >
                  Disconnect partner
                </button>
              </div>
            </div>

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
                    className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[#352936] bg-[#19131B] cursor-pointer"
                  >
                    <span className="text-xs font-medium text-[#F7EEF2]">{item.label}</span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        updatePermissions({ [item.key]: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#F7B8CC]"
                    />
                  </label>
                );
              })}
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#F7B8CC]" />
                <span className="text-sm font-semibold text-[#F7EEF2]">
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
                        ? 'border-[#F7B8CC] bg-[#36222E] text-[#F7B8CC]'
                        : 'border-[#3B2E3D] bg-[#19131B] text-[#CBBAC3]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {perms.symptomShareMode === 'selected' && (
                <div className="p-4 rounded-2xl bg-[#19131B] border border-[#3B2E3D]">
                  <p className="text-xs font-semibold text-[#CBBAC3] mb-2.5">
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
                              : 'border-[#3B2E3D] bg-[#201922] text-[#CBBAC3]'
                          }`}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <p className="text-xs text-[#A894A0]">
                Personal diary notes are always strictly private and never shared automatically.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* NOTIFICATIONS & REMINDERS */}
      <div className="rounded-[24px] border border-[#352936] bg-[#201922] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#F7EEF2] flex items-center gap-2">
              <Bell className="w-5 h-5 text-[#F7B8CC]" />
              Reminders &amp; Notifications
            </h2>
            <p className="text-xs text-[#A894A0] mt-1">
              Browser notifications require device permission and work when PURRiod is open in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              const res = await requestBrowserNotifications();
              setNotifPerm(res);
            }}
            className="min-h-[40px] px-4 rounded-xl border border-[#3B2E3D] bg-[#281F2A] text-xs font-semibold text-[#F7EEF2] self-start sm:self-auto whitespace-nowrap"
          >
            {notifPerm === 'granted'
              ? 'Browser alerts enabled'
              : notifPerm === 'denied'
                ? 'Browser alerts blocked in settings'
                : 'Enable browser alerts'}
          </button>
        </div>

        <div className="divide-y divide-[#322634]">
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
                  <p className="text-sm font-semibold text-[#F7EEF2]">{meta.title}</p>
                  <p className="text-xs text-[#A894A0]">{meta.desc}</p>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="time"
                    value={rem.reminderTime}
                    onChange={(e) =>
                      updateReminder(rem.category, { reminderTime: e.target.value })
                    }
                    className="min-h-[38px] px-2.5 rounded-lg border border-[#3B2E3D] bg-[#161117] text-xs text-[#F7EEF2] tabular-nums"
                  />
                  <label className="flex items-center gap-2 text-xs font-medium text-[#CBBAC3] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rem.enabled}
                      onChange={(e) =>
                        updateReminder(rem.category, { enabled: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#F7B8CC]"
                    />
                    On
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* PROFILE, OPTIONAL PIN & DATA CONTROLS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSaveProfile}
          className="rounded-[24px] border border-[#352936] bg-[#201922] p-6 space-y-4"
        >
          <h2 className="font-display text-xl font-semibold text-[#F7EEF2]">
            Edit Name &amp; Timezone
          </h2>
          <div>
            <label className="block text-xs font-semibold text-[#CBBAC3] mb-1">
              Your name
            </label>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#CBBAC3] mb-1">
              Timezone
            </label>
            <input
              type="text"
              value={editTz}
              onChange={(e) => setEditTz(e.target.value)}
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2]"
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
          <form
            onSubmit={handleSavePin}
            className="rounded-[24px] border border-[#352936] bg-[#201922] p-6 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold text-[#F7EEF2] flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#F7B8CC]" />
                Optional Diary PIN
              </h2>
              {hasPin && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRemovePin}
                  className="text-xs font-semibold text-rose-300 hover:underline"
                >
                  Remove PIN
                </button>
              )}
            </div>
            <p className="text-xs text-[#A894A0]">
              {hasPin
                ? 'A privacy PIN is currently required alongside your name when opening your diary on a new device.'
                : 'Leave blank to open with just your name, or set a quick 4+ character PIN for extra privacy.'}
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                minLength={4}
                maxLength={12}
                required
                placeholder={hasPin ? 'Enter new PIN' : 'Set a 4+ char PIN'}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2]"
              />
              <button
                type="submit"
                disabled={busy}
                className="min-h-[42px] px-4 rounded-xl border border-[#3B2E3D] bg-[#281F2A] hover:bg-[#342837] text-xs font-semibold text-[#F7EEF2] whitespace-nowrap"
              >
                {hasPin ? 'Update PIN' : 'Set PIN'}
              </button>
            </div>
          </form>

          <div className="rounded-[24px] border border-[#352936] bg-[#201922] p-6 space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#F7EEF2]">
              Data &amp; Space Controls
            </h2>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleExportData}
                className="min-h-[42px] px-4 rounded-xl border border-[#3B2E3D] bg-[#19131B] hover:bg-[#281F2A] text-xs font-semibold text-[#F7EEF2] flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                Export personal data (JSON)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDeleteRecords}
                className="min-h-[42px] px-4 rounded-xl border border-amber-500/30 bg-amber-950/40 text-xs font-semibold text-amber-200 flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                Delete cycle records
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleResetSpace}
                className="min-h-[42px] px-4 rounded-xl border border-rose-500/30 bg-rose-950/40 text-xs font-semibold text-rose-200 flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                Reset couple space
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="min-h-[42px] px-4 rounded-xl border border-[#3B2E3D] bg-[#19131B] text-xs font-semibold text-[#CBBAC3] flex items-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                Lock / switch view
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
