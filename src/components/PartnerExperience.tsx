import { useEffect, useState, type FormEvent } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  Copy,
  Heart,
  KeyRound,
  LogOut,
  MessageSquare,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiFetch, requestBrowserNotifications } from '../lib/api.ts';
import {
  PHASE_INFO,
  type CyclePhase,
  type FlowLevel,
  type Severity,
} from '../shared/cycleEngine.ts';
import { AnimatedFlowIndicator } from './AnimatedFlowIndicator.tsx';
import {
  CatArtwork,
  PARTNER_LOVE_CAT_IMAGE,
  PHASE_CAT_IMAGES,
} from './CatAssets.tsx';

export type PartnerTab = 'home' | 'cycle' | 'updates' | 'lovenotes' | 'settings';

interface SharedUpdatePayload {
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

interface PartnerDashboardData {
  connected: boolean;
  relationshipStatus: string;
  girlName: string | null;
  sharingPaused: boolean;
  permissions: {
    shareCyclePhase: boolean;
    shareCycleDay: boolean;
    shareUpcomingPeriod: boolean;
    shareOvulation: boolean;
    shareFlowLevel: boolean;
    shareGeneralSummary: boolean;
    shareMood: boolean;
    symptomShareMode: string;
  } | null;
  cycle: {
    hasBaseline: boolean;
    phase: CyclePhase | null;
    phaseDetails: (typeof PHASE_INFO)[CyclePhase] | null;
    cycleDay: number | null;
    cycleLength: number | null;
    predictedNextPeriodStart: string | null;
    daysUntilNextPeriod: number | null;
    estimatedOvulationDate: string | null;
    fertileWindowStart: string | null;
    fertileWindowEnd: string | null;
    disclaimer: string;
  } | null;
  todayUpdate: SharedUpdatePayload | null;
}

interface ReminderPref {
  id: number;
  category: string;
  enabled: boolean;
  reminderTime: string;
  frequency: string;
  lastCompletedDate: string | null;
}

const PARTNER_REMINDER_META: Record<string, { title: string; desc: string }> = {
  period_approaching: {
    title: 'Upcoming period care prep',
    desc: 'Only notifies when upcoming period sharing is enabled.',
  },
  support_check: {
    title: 'Daily support check-in',
    desc: 'Remember to read her shared update and check in gently.',
  },
  love_note: {
    title: 'Send a sweet love note',
    desc: 'Midday prompt to send a reassuring or affectionate message.',
  },
  hydration_care: {
    title: 'Hydration & tea gesture',
    desc: 'Bring her water or warm tea.',
  },
  comfort_prep: {
    title: 'Cozy comfort reminder',
    desc: 'Offer quiet comfort based on her shared cycle phase.',
  },
};

const LOVE_NOTE_CATEGORIES: Array<{
  id: string;
  label: string;
  items: string[];
}> = [
  {
    id: 'sweet',
    label: 'Sweet messages',
    items: [
      'Just wanted to remind you how much I adore you today. Tell me if you need anything at all.',
      'Thinking of you and sending you the biggest, warmest hug right now.',
      'You make my everyday life softer and brighter just by being in it.',
    ],
  },
  {
    id: 'reassuring',
    label: 'Reassuring texts',
    items: [
      'You do not have to push through today at full speed. Take all the rest you need, I have got your back.',
      'Whatever you are feeling today is completely okay. I am right here with you.',
      'No pressure to be upbeat or productive—just breathe and let me take care of dinner tonight.',
    ],
  },
  {
    id: 'compliments',
    label: 'Cute compliments',
    items: [
      'You are genuinely my favorite person to come home to, even on quiet tired days.',
      'Your warmth and kindness never fail to amaze me.',
      'Even on low-energy days, you still have the cutest smile in the world to me.',
    ],
  },
  {
    id: 'dates',
    label: 'Date ideas',
    items: [
      'Cozy blanket fort + your favorite comfort movie + warm tea or hot chocolate.',
      'Slow sunset walk together with zero rush and your favorite playlist.',
      'Surprise takeout picnic in the living room so neither of us has to cook or clean.',
    ],
  },
  {
    id: 'gestures',
    label: 'Thoughtful gestures',
    items: [
      'Prepare a warm heating pad and refill her water bottle before she asks.',
      'Quietly pick up her favorite snack or sweet treat on your way back.',
      'Handle the evening dishes and laundry so she can curl up early.',
    ],
  },
  {
    id: 'support',
    label: 'Support suggestions',
    items: [
      'Ask softly: "Do you want comfort, solutions, or just a quiet hug right now?"',
      'Lower evening noise and plans if her shared update shows fatigue or cramps.',
      'Check in mid-afternoon without expecting a long reply.',
    ],
  },
  {
    id: 'questions',
    label: 'Questions to ask her',
    items: [
      'What is one small thing I can take off your plate tonight?',
      'Are you craving anything cozy, sweet, or warm today?',
      'Would you prefer quiet company or some peaceful alone time right now?',
    ],
  },
];

export function PartnerExperience({
  activeTab,
  userEmail,
  displayName,
  authProvider,
  wsSignal,
  onNavigate,
  onProfileUpdated,
  onLogout,
}: {
  activeTab: PartnerTab;
  userEmail: string;
  displayName: string;
  authProvider: string;
  wsSignal: number;
  onNavigate: (tab: PartnerTab) => void;
  onProfileUpdated: () => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  const [dashboard, setDashboard] = useState<PartnerDashboardData | null>(null);
  const [updatesFeed, setUpdatesFeed] = useState<SharedUpdatePayload[]>([]);
  const [reminders, setReminders] = useState<ReminderPref[]>([]);
  const [todayISO, setTodayISO] = useState<string>('');
  const [customNotes, setCustomNotes] = useState<
    Array<{ id: number; category: string; content: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [inviteCode, setInviteCode] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [noteCategory, setNoteCategory] = useState('sweet');
  const [newNoteText, setNewNoteText] = useState('');
  const [editName, setEditName] = useState(displayName);
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [notifPerm, setNotifPerm] = useState<string>(
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported',
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadAll() {
    setLoading(true);
    try {
      const [dash, upd, rem, notesRes] = await Promise.all([
        apiFetch<PartnerDashboardData>('/api/partner/dashboard'),
        apiFetch<{ updates: SharedUpdatePayload[] }>('/api/partner/updates'),
        apiFetch<{ reminders: ReminderPref[]; today: string }>('/api/reminders'),
        apiFetch<{ notes: Array<{ id: number; category: string; content: string }> }>(
          '/api/love-notes',
        ),
      ]);
      setDashboard(dash);
      setUpdatesFeed(upd.updates);
      setReminders(rem.reminders);
      setTodayISO(rem.today);
      setCustomNotes(notesRes.notes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load partner data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [wsSignal]);

  async function handleConnectCode(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/partner/connect', {
        method: 'POST',
        body: JSON.stringify({ code: inviteCode }),
      });
      setInviteCode('');
      await loadAll();
      setStatusMsg('Connection request sent! Waiting for her approval.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not redeem invitation code.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    try {
      await apiFetch('/api/partner/disconnect', { method: 'POST' });
      await loadAll();
      setStatusMsg('Disconnected from partner.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not disconnect.');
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

  async function completeReminder(cat: string) {
    const res = await apiFetch<{ reminder: ReminderPref }>(
      `/api/reminders/${cat}/complete`,
      { method: 'POST' },
    );
    setReminders((prev) =>
      prev.map((r) => (r.category === cat ? res.reminder : r)),
    );
  }

  async function handleSaveCustomNote(e: FormEvent) {
    e.preventDefault();
    if (!newNoteText.trim()) return;
    const res = await apiFetch<{ note: { id: number; category: string; content: string } }>(
      '/api/love-notes',
      {
        method: 'POST',
        body: JSON.stringify({ category: noteCategory, content: newNoteText }),
      },
    );
    setCustomNotes((prev) => [res.note, ...prev]);
    setNewNoteText('');
  }

  function copyMessage(id: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  if (loading && !dashboard) {
    return (
      <div className="rounded-[24px] border border-[#293545] bg-[#18202B] p-10 text-center text-sm text-[#8699AE]">
        Loading your partner care dashboard...
      </div>
    );
  }

  if (
    dashboard &&
    !dashboard.connected &&
    activeTab !== 'lovenotes' &&
    activeTab !== 'settings'
  ) {
    return (
      <div className="max-w-2xl mx-auto rounded-[28px] border border-[#293545] bg-[#18202B] p-8 md:p-10 space-y-6">
        <div className="w-16 h-16 rounded-2xl overflow-hidden mx-auto border border-[#2D3B4D]">
          <CatArtwork
            src={PARTNER_LOVE_CAT_IMAGE}
            alt="Partner connection icon"
            fallbackTitle="Partner Connection"
          />
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}
        {statusMsg && (
          <div className="rounded-xl border border-[#A3CCF0]/30 bg-[#1B2B3D] px-4 py-3 text-sm text-[#D6EAFA]">
            {statusMsg}
          </div>
        )}

        {dashboard.relationshipStatus === 'pending' ? (
          <div className="text-center space-y-2">
            <h1 className="font-display text-2xl font-semibold text-[#EEF4FA]">
              Waiting for her approval
            </h1>
            <p className="text-sm text-[#B5C4D4]">
              Your invitation code was submitted! As soon as she approves your request from her
              Partner Mode tab, this dashboard will update automatically.
            </p>
          </div>
        ) : (
          <>
            <div className="text-center space-y-2">
              <h1 className="font-display text-3xl font-semibold text-[#EEF4FA]">
                Connect with your partner
              </h1>
              <p className="text-sm text-[#B5C4D4]">
                Ask her to generate a single-use invitation code from her PURRiod Profile &rarr;
                Partner Mode, then enter it below.
              </p>
            </div>
            <form onSubmit={handleConnectCode} className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <KeyRound className="w-4 h-4 text-[#8699AE] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="PURR-XXXX-XXXX"
                  className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-[#2D3B4D] bg-[#10151D] font-mono text-sm text-[#EEF4FA] uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[#A3CCF0]/40"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[46px] px-6 rounded-xl bg-[#4E7EA6] hover:bg-[#3E6A8F] text-white text-sm font-semibold whitespace-nowrap"
              >
                {busy ? 'Sending...' : 'Request connection'}
              </button>
            </form>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl border border-[#A3CCF0]/30 bg-[#1B2B3D] px-4 py-3 text-sm text-[#D6EAFA]">
          {statusMsg}
        </div>
      )}

      {activeTab === 'home' && dashboard && (
        <>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#8699AE]">
                Connected to {dashboard.girlName} · Authorized Care View
              </p>
              <h1 className="mt-1 font-display text-3xl md:text-4xl font-semibold text-[#EEF4FA]">
                How&apos;s my girl doing today? 💗
              </h1>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('lovenotes')}
              className="min-h-[44px] px-5 rounded-xl bg-[#4E7EA6] hover:bg-[#3E6A8F] text-white text-sm font-semibold flex items-center gap-2 self-start sm:self-auto whitespace-nowrap"
            >
              <Heart className="w-4 h-4" />
              Little Ways to Make Her Smile
            </button>
          </div>

          {dashboard.sharingPaused ? (
            <div className="rounded-[24px] border border-[#293545] bg-[#18202B] p-8 text-center space-y-2">
              <ShieldCheck className="w-8 h-8 text-[#A3CCF0] mx-auto" />
              <h2 className="font-display text-xl font-semibold text-[#EEF4FA]">
                Sharing is currently paused
              </h2>
              <p className="text-sm text-[#B5C4D4] max-w-md mx-auto">
                {dashboard.girlName} has temporarily paused cycle &amp; symptom sharing. You
                can still browse phase education or send a sweet note anytime.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                <div className="lg:col-span-8 rounded-[24px] border border-[#293545] bg-[#18202B] p-6 md:p-8 flex flex-col justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#A3CCF0]">
                      <span>
                        {dashboard.cycle?.phaseDetails
                          ? dashboard.cycle.phaseDetails.name
                          : 'Cycle phase hidden by privacy settings'}
                      </span>
                      {dashboard.cycle?.cycleDay !== null &&
                        dashboard.cycle?.cycleDay !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              Day {dashboard.cycle.cycleDay} of {dashboard.cycle.cycleLength}
                            </span>
                          </>
                        )}
                    </div>

                    <h2 className="mt-2 font-display text-2xl font-semibold text-[#EEF4FA]">
                      {dashboard.cycle?.phaseDetails
                        ? dashboard.cycle.phaseDetails.catTitle
                        : 'Care & Support Overview'}
                    </h2>

                    <p className="mt-2 text-sm text-[#B5C4D4] leading-relaxed">
                      {dashboard.cycle?.phaseDetails
                        ? dashboard.cycle.phaseDetails.partnerExplanation
                        : 'She has chosen to keep detailed phase notes private right now. Focus on warm support and check-ins.'}
                    </p>
                  </div>

                  <div className="mt-6 pt-5 border-t border-[#253140] grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <p className="text-xs text-[#8699AE]">Upcoming period (est.)</p>
                      <p className="mt-1 text-sm font-semibold text-[#F7B8CC] tabular-nums">
                        {dashboard.permissions?.shareUpcomingPeriod
                          ? dashboard.cycle?.predictedNextPeriodStart
                            ? `${dashboard.cycle.predictedNextPeriodStart} (${dashboard.cycle.daysUntilNextPeriod}d)`
                            : 'Not set yet'
                          : 'Private'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#8699AE]">Estimated ovulation</p>
                      <p className="mt-1 text-sm font-semibold text-[#F5DF96] tabular-nums">
                        {dashboard.permissions?.shareOvulation
                          ? dashboard.cycle?.estimatedOvulationDate || 'Not set yet'
                          : 'Private'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#8699AE]">Shared mood</p>
                      <p className="mt-1 text-sm font-semibold text-[#CBBDF5]">
                        {dashboard.permissions?.shareMood
                          ? dashboard.todayUpdate?.overallMood || 'Not updated yet'
                          : 'Private'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-4 rounded-[24px] border border-[#293545] bg-gradient-to-b from-[#1E2836] to-[#18202B] p-6 flex flex-col justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-14 h-14 rounded-2xl overflow-hidden border border-[#2D3B4D] shrink-0">
                      <CatArtwork
                        src={
                          dashboard.cycle?.phase
                            ? PHASE_CAT_IMAGES[dashboard.cycle.phase]
                            : PARTNER_LOVE_CAT_IMAGE
                        }
                        alt="Cycle companion kitty"
                        fallbackTitle="PURRiod Kitty"
                      />
                    </div>
                    <div>
                      <p className="text-xs text-[#8699AE]">How to support her</p>
                      <p className="font-display text-lg font-semibold text-[#EEF4FA]">
                        Care Ideas
                      </p>
                    </div>
                  </div>
                  <ul className="space-y-2 text-xs text-[#B5C4D4] list-disc pl-4 leading-relaxed">
                    {(dashboard.cycle?.phaseDetails?.partnerSupport ?? [
                      'Small thoughtful gestures always brighten her day.',
                      'Check in gently without putting pressure on her.',
                    ]).map((tip) => (
                      <li key={tip}>{tip}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 rounded-[24px] border border-[#293545] bg-[#18202B] p-6 space-y-4">
                  <h2 className="font-display text-xl font-semibold text-[#EEF4FA]">
                    Today&apos;s update about your girl 🐱💗
                  </h2>

                  {!dashboard.todayUpdate?.hasUpdate ? (
                    <p className="text-sm text-[#B5C4D4] py-4">
                      {dashboard.todayUpdate?.message ||
                        "She hasn't updated today's check-in yet."}
                    </p>
                  ) : (
                    <div className="space-y-4 text-sm">
                      {dashboard.todayUpdate.physicalSymptoms.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold text-[#8699AE] mb-1.5">
                            Physical symptoms
                          </p>
                          <ul className="space-y-1 text-[#EEF4FA]">
                            {dashboard.todayUpdate.physicalSymptoms.map((s) => (
                              <li key={s.key} className="flex justify-between">
                                <span>{s.label}</span>
                                <span className="capitalize font-medium text-[#F7B8CC]">
                                  {s.severity}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {dashboard.todayUpdate.emotionalSymptoms.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold text-[#8699AE] mb-1.5">
                            Emotional
                          </p>
                          <ul className="space-y-1 text-[#EEF4FA]">
                            {dashboard.todayUpdate.emotionalSymptoms.map((s) => (
                              <li key={s.key} className="flex justify-between">
                                <span>{s.label}</span>
                                <span className="capitalize font-medium text-[#A3CCF0]">
                                  {s.severity}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {dashboard.todayUpdate.supportiveSuggestion && (
                        <div className="p-4 rounded-2xl bg-[#1F2A38] border border-[#2F3F54]">
                          <p className="text-xs font-semibold text-[#A3CCF0]">
                            Supportive suggestion
                          </p>
                          <p className="mt-1 text-sm text-[#EEF4FA]">
                            {dashboard.todayUpdate.supportiveSuggestion}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {dashboard.permissions?.shareFlowLevel ? (
                  <div className="lg:col-span-5 rounded-[24px] border border-[#293545] bg-[#18202B] p-6 flex flex-col justify-center">
                    <h2 className="font-display text-lg font-semibold text-[#EEF4FA] mb-4">
                      Today&apos;s Shared Flow
                    </h2>
                    <AnimatedFlowIndicator
                      flowLevel={dashboard.todayUpdate?.flowLevel ?? null}
                      subtitle={
                        dashboard.todayUpdate?.flowLevel
                          ? undefined
                          : 'Not updated yet for today.'
                      }
                    />
                  </div>
                ) : (
                  <div className="lg:col-span-5 rounded-[24px] border border-[#293545] bg-[#18202B] p-6 flex flex-col justify-center">
                    <h2 className="font-display text-lg font-semibold text-[#EEF4FA] mb-2">
                      Care Reminders Today
                    </h2>
                    <p className="text-xs text-[#8699AE] mb-4">
                      Stay thoughtful with small daily care check-ins.
                    </p>
                    <div className="space-y-2.5">
                      {reminders.slice(0, 3).map((r) => {
                        const done = r.lastCompletedDate === todayISO;
                        const meta = PARTNER_REMINDER_META[r.category];
                        return (
                          <div
                            key={r.category}
                            className="flex items-center justify-between gap-2 py-2 border-b border-[#253140] last:border-b-0"
                          >
                            <span className="text-xs font-medium text-[#EEF4FA]">
                              {meta?.title ?? r.category}
                            </span>
                            <button
                              type="button"
                              onClick={() => completeReminder(r.category)}
                              className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                                done
                                  ? 'bg-emerald-950/60 text-emerald-300'
                                  : 'bg-[#223449] text-[#A3CCF0]'
                              }`}
                            >
                              {done ? 'Done today' : 'Mark done'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}

      {activeTab === 'cycle' && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-3xl font-semibold text-[#EEF4FA]">
              Understanding Her Cycle
            </h1>
            <p className="mt-1 text-sm text-[#B5C4D4]">
              Simple, compassionate guides to each of the four menstrual phases and how you can
              support her.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {(['menstrual', 'follicular', 'ovulation', 'luteal'] as CyclePhase[]).map(
              (phase) => {
                const info = PHASE_INFO[phase];
                const isCurrent =
                  dashboard?.permissions?.shareCyclePhase &&
                  !dashboard.sharingPaused &&
                  dashboard.cycle?.phase === phase;

                return (
                  <div
                    key={phase}
                    className={`rounded-[24px] border bg-[#18202B] p-6 space-y-4 ${
                      isCurrent
                        ? 'border-[#A3CCF0] ring-2 ring-[#A3CCF0]/25'
                        : 'border-[#293545]'
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="w-14 h-14 rounded-2xl overflow-hidden border border-[#2D3B4D] shrink-0">
                        <CatArtwork
                          src={PHASE_CAT_IMAGES[phase]}
                          alt={info.catTitle}
                          fallbackTitle={info.catTitle}
                        />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-[#A3CCF0]">
                          {isCurrent ? 'Her current estimated phase' : info.catTitle}
                        </p>
                        <h2 className="font-display text-xl font-semibold text-[#EEF4FA]">
                          {info.name}
                        </h2>
                      </div>
                    </div>

                    <p className="text-sm text-[#B5C4D4] leading-relaxed">
                      {info.partnerExplanation}
                    </p>

                    <div className="pt-3 border-t border-[#253140]">
                      <p className="text-xs font-semibold text-[#EEF4FA] mb-1.5">
                        Ways to support her
                      </p>
                      <ul className="space-y-1.5 text-xs text-[#B5C4D4] list-disc pl-4">
                        {info.partnerSupport.map((tip) => (
                          <li key={tip}>{tip}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                );
              },
            )}
          </div>
        </div>
      )}

      {activeTab === 'updates' && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-3xl font-semibold text-[#EEF4FA]">
              Daily Updates
            </h1>
            <p className="mt-1 text-sm text-[#B5C4D4]">
              Only check-ins and symptoms she has explicitly chosen to share appear here.
            </p>
          </div>

          {updatesFeed.length === 0 ? (
            <div className="rounded-[24px] border border-[#293545] bg-[#18202B] p-8 text-center text-sm text-[#B5C4D4]">
              No shared check-in updates are available right now.
            </div>
          ) : (
            <div className="space-y-4">
              {updatesFeed.map((upd) => (
                <div
                  key={upd.entryDate}
                  className="rounded-[24px] border border-[#293545] bg-[#18202B] p-6 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-display text-lg font-semibold text-[#EEF4FA] tabular-nums">
                      {upd.entryDate}
                    </span>
                    <span className="text-xs text-[#8699AE]">
                      {upd.overallMood ? `Mood: ${upd.overallMood}` : ''}
                      {upd.flowLevel ? ` · Flow: ${upd.flowLevel}` : ''}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    {upd.physicalSymptoms.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-[#8699AE] mb-1">
                          Physical
                        </p>
                        <ul className="space-y-1 text-xs text-[#EEF4FA]">
                          {upd.physicalSymptoms.map((s) => (
                            <li key={s.key}>
                              {s.label}: <span className="capitalize text-[#F7B8CC]">{s.severity}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {upd.emotionalSymptoms.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-[#8699AE] mb-1">
                          Emotional
                        </p>
                        <ul className="space-y-1 text-xs text-[#EEF4FA]">
                          {upd.emotionalSymptoms.map((s) => (
                            <li key={s.key}>
                              {s.label}: <span className="capitalize text-[#A3CCF0]">{s.severity}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {upd.supportiveSuggestion && (
                    <p className="text-xs text-[#A3CCF0] pt-2 border-t border-[#253140]">
                      Suggestion: {upd.supportiveSuggestion}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'lovenotes' && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-3xl font-semibold text-[#EEF4FA]">
              Little Ways to Make Her Smile 💌
            </h1>
            <p className="mt-1 text-sm text-[#B5C4D4]">
              Copy a thoughtful note or open your messaging app with it ready to send.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {LOVE_NOTE_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setNoteCategory(cat.id)}
                className={`min-h-[40px] px-4 rounded-xl border text-xs font-semibold transition-colors ${
                  noteCategory === cat.id
                    ? 'border-[#A3CCF0] bg-[#223449] text-[#A3CCF0]'
                    : 'border-[#293545] bg-[#18202B] text-[#B5C4D4] hover:bg-[#1F2A38]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {LOVE_NOTE_CATEGORIES.find((c) => c.id === noteCategory)?.items.map(
              (text, idx) => {
                const key = `${noteCategory}-${idx}`;
                return (
                  <div
                    key={key}
                    className="rounded-[24px] border border-[#293545] bg-[#18202B] p-6 flex flex-col justify-between gap-4"
                  >
                    <p className="text-sm text-[#EEF4FA] leading-relaxed">&ldquo;{text}&rdquo;</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => copyMessage(key, text)}
                        className="min-h-[40px] px-3.5 rounded-xl border border-[#2D3B4D] bg-[#141B25] hover:bg-[#1F2A38] text-xs font-semibold text-[#EEF4FA] flex items-center gap-1.5"
                      >
                        {copiedId === key ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copy note
                          </>
                        )}
                      </button>
                      <a
                        href={`sms:?&body=${encodeURIComponent(text)}`}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#4E7EA6] hover:bg-[#3E6A8F] text-white text-xs font-semibold flex items-center gap-1.5"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Open in Messages
                      </a>
                    </div>
                  </div>
                );
              },
            )}
          </div>

          <div className="rounded-[24px] border border-[#293545] bg-[#18202B] p-6 space-y-4">
            <h2 className="font-display text-xl font-semibold text-[#EEF4FA]">
              Your Saved Notes
            </h2>
            <form onSubmit={handleSaveCustomNote} className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={newNoteText}
                onChange={(e) => setNewNoteText(e.target.value)}
                placeholder="Write a personal sweet note to save for later..."
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#2D3B4D] bg-[#10151D] text-sm text-[#EEF4FA] placeholder:text-[#6B7D91]"
              />
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-[#4E7EA6] hover:bg-[#3E6A8F] text-white text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Save note
              </button>
            </form>

            {customNotes.length > 0 && (
              <div className="divide-y divide-[#253140]">
                {customNotes.map((n) => (
                  <div
                    key={n.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <p className="text-sm text-[#EEF4FA]">{n.content}</p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => copyMessage(`custom-${n.id}`, n.content)}
                        className="min-h-[36px] px-3 rounded-lg border border-[#2D3B4D] text-xs font-semibold text-[#EEF4FA]"
                      >
                        {copiedId === `custom-${n.id}` ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        aria-label="Delete saved note"
                        onClick={async () => {
                          await apiFetch(`/api/love-notes/${n.id}`, { method: 'DELETE' });
                          setCustomNotes((prev) => prev.filter((x) => x.id !== n.id));
                        }}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#8699AE] hover:bg-rose-950/60 hover:text-rose-300"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'settings' && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-3xl font-semibold text-[#EEF4FA]">
              Partner Settings &amp; Reminders
            </h1>
            <p className="mt-1 text-sm text-[#B5C4D4]">
              Customize care reminders, browser notifications, and account preferences.
            </p>
          </div>

          <div className="rounded-[24px] border border-[#293545] bg-[#18202B] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#EEF4FA] flex items-center gap-2">
                  <Bell className="w-5 h-5 text-[#A3CCF0]" />
                  Care Reminders
                </h2>
                <p className="text-xs text-[#8699AE] mt-1">
                  Reminders only reference cycle data she has authorized. Browser alerts require
                  permission in your browser settings.
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const res = await requestBrowserNotifications();
                  setNotifPerm(res);
                }}
                className="min-h-[40px] px-4 rounded-xl border border-[#2D3B4D] bg-[#1F2A38] text-xs font-semibold text-[#EEF4FA] self-start sm:self-auto whitespace-nowrap"
              >
                {notifPerm === 'granted'
                  ? 'Browser alerts enabled'
                  : 'Enable browser alerts'}
              </button>
            </div>

            <div className="divide-y divide-[#253140]">
              {reminders.map((rem) => {
                const meta = PARTNER_REMINDER_META[rem.category] ?? {
                  title: rem.category,
                  desc: '',
                };
                const completedToday = rem.lastCompletedDate === todayISO;
                return (
                  <div
                    key={rem.category}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#EEF4FA]">{meta.title}</p>
                      <p className="text-xs text-[#8699AE]">{meta.desc}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <select
                        value={rem.frequency}
                        onChange={(e) =>
                          updateReminder(rem.category, { frequency: e.target.value })
                        }
                        className="min-h-[38px] px-2.5 rounded-lg border border-[#2D3B4D] bg-[#10151D] text-xs text-[#EEF4FA]"
                      >
                        <option value="daily">Daily</option>
                        <option value="cycle_based">Cycle-based</option>
                        <option value="weekdays">Weekdays</option>
                        <option value="weekly">Weekly</option>
                      </select>
                      <input
                        type="time"
                        value={rem.reminderTime}
                        onChange={(e) =>
                          updateReminder(rem.category, { reminderTime: e.target.value })
                        }
                        className="min-h-[38px] px-2.5 rounded-lg border border-[#2D3B4D] bg-[#10151D] text-xs text-[#EEF4FA] tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => completeReminder(rem.category)}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1 ${
                          completedToday
                            ? 'bg-emerald-950/60 text-emerald-300'
                            : 'bg-[#223449] text-[#A3CCF0]'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {completedToday ? 'Completed' : 'Complete'}
                      </button>
                      <label className="flex items-center gap-1.5 text-xs font-medium text-[#B5C4D4]">
                        <input
                          type="checkbox"
                          checked={rem.enabled}
                          onChange={(e) =>
                            updateReminder(rem.category, { enabled: e.target.checked })
                          }
                          className="w-4 h-4 accent-[#A3CCF0]"
                        />
                        On
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch('/api/profile', {
                  method: 'PUT',
                  body: JSON.stringify({ displayName: editName }),
                });
                await onProfileUpdated();
                setStatusMsg('Profile updated.');
              }}
              className="rounded-[24px] border border-[#293545] bg-[#18202B] p-6 space-y-3"
            >
              <h2 className="font-display text-xl font-semibold text-[#EEF4FA]">
                Edit Profile
              </h2>
              <input
                type="text"
                disabled
                value={userEmail}
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#253140] bg-[#141B25] text-sm text-[#8699AE]"
              />
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#2D3B4D] bg-[#10151D] text-sm text-[#EEF4FA]"
              />
              <button
                type="submit"
                className="min-h-[42px] px-5 rounded-xl bg-[#4E7EA6] hover:bg-[#3E6A8F] text-white text-sm font-semibold"
              >
                Save profile
              </button>
            </form>

            <div className="rounded-[24px] border border-[#293545] bg-[#18202B] p-6 space-y-4">
              {authProvider === 'password' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch('/api/auth/change-password', {
                        method: 'POST',
                        body: JSON.stringify({ currentPassword: curPass, newPassword: newPass }),
                      });
                      setCurPass('');
                      setNewPass('');
                      setStatusMsg('Password updated.');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Failed.');
                    }
                  }}
                  className="space-y-2.5 pb-4 border-b border-[#253140]"
                >
                  <h2 className="font-display text-lg font-semibold text-[#EEF4FA]">
                    Change Password
                  </h2>
                  <input
                    type="password"
                    required
                    placeholder="Current password"
                    value={curPass}
                    onChange={(e) => setCurPass(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-[#2D3B4D] bg-[#10151D] text-sm text-[#EEF4FA]"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    placeholder="New password"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-[#2D3B4D] bg-[#10151D] text-sm text-[#EEF4FA]"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] px-4 rounded-xl border border-[#2D3B4D] bg-[#1F2A38] text-xs font-semibold text-[#EEF4FA]"
                  >
                    Update password
                  </button>
                </form>
              )}

              <div className="flex flex-wrap gap-3">
                {dashboard?.connected && (
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    className="min-h-[42px] px-4 rounded-xl border border-rose-500/30 bg-rose-950/40 text-xs font-semibold text-rose-200"
                  >
                    Disconnect partner
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch('/api/account', { method: 'DELETE' });
                    await onLogout();
                  }}
                  className="min-h-[42px] px-4 rounded-xl border border-rose-500/30 bg-[#141B25] text-xs font-semibold text-rose-200"
                >
                  Delete account
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="min-h-[42px] px-4 rounded-xl border border-[#2D3B4D] bg-[#141B25] text-xs font-semibold text-[#B5C4D4] flex items-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  Log out
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
