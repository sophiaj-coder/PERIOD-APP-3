import { useState, type FormEvent } from 'react';
import {
  CalendarDays,
  ChevronRight,
  Edit3,
  HeartHandshake,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  buildCalendarMonth,
  getTodayISO,
  PHASE_INFO,
  type CalculatedCycleState,
  type CycleSettingsInput,
  type FlowLevel,
  type PeriodRecordInput,
} from '../shared/cycleEngine.ts';
import { AnimatedFlowIndicator } from './AnimatedFlowIndicator.tsx';
import { CatArtwork, PawAccent, PHASE_CAT_IMAGES } from './CatAssets.tsx';

export interface CheckinItem {
  id: number;
  entryDate: string;
  bleedingIntensity: string | null;
  flowLevel: string | null;
  painIntensity: number | null;
  sleepQuality: string | null;
  waterIntake: number | null;
  energyLevel: string | null;
  physicalActivity: string | null;
  appetite: string | null;
  overallMood: string | null;
  personalNotes: string | null;
  isHiddenFromPartner: boolean;
  symptoms: Array<{
    id: number;
    category: string;
    symptomKey: string;
    symptomLabel: string;
    severity: string;
  }>;
}

interface GirlDashboardProps {
  displayName: string;
  timezone: string;
  cycleSettings: CycleSettingsInput | null;
  periodRecords: PeriodRecordInput[];
  cycleState: CalculatedCycleState;
  todayCheckin: CheckinItem | null;
  recentCheckins: CheckinItem[];
  onRefresh: () => Promise<void>;
  onNavigate: (tab: 'home' | 'calendar' | 'checkin' | 'insights' | 'profile') => void;
  onOpenPartnerMode: () => void;
}

function formatReadableDate(iso: string | null): string {
  if (!iso) return 'Not set yet';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function GirlDashboard({
  displayName,
  timezone,
  cycleSettings,
  periodRecords,
  cycleState,
  todayCheckin,
  recentCheckins,
  onRefresh,
  onNavigate,
  onOpenPartnerMode,
}: GirlDashboardProps) {
  const todayISO = getTodayISO(timezone);
  const todayReadable = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const [showTrackerForm, setShowTrackerForm] = useState(false);
  const [showAddPeriod, setShowAddPeriod] = useState(false);
  const [editingPeriodId, setEditingPeriodId] = useState<number | null>(null);

  const [startDate, setStartDate] = useState(
    cycleSettings?.lastPeriodStartDate ?? todayISO,
  );
  const [endDate, setEndDate] = useState(cycleSettings?.lastPeriodEndDate ?? '');
  const [avgLength, setAvgLength] = useState(cycleSettings?.averageCycleLength ?? 28);
  const [avgDuration, setAvgDuration] = useState(
    cycleSettings?.averagePeriodDuration ?? 5,
  );
  const [regularity, setRegularity] = useState(
    cycleSettings?.cycleRegularity ?? 'regular',
  );

  const [pStart, setPStart] = useState(todayISO);
  const [pEnd, setPEnd] = useState('');
  const [pFlow, setPFlow] = useState<string>('medium');
  const [pNotes, setPNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activePhase = cycleState.phase ?? 'follicular';
  const phaseMeta = PHASE_INFO[activePhase];

  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const dashOffset =
    circumference - (cycleState.cycleProgressPercent / 100) * circumference;

  const now = new Date();
  const monthDays = buildCalendarMonth(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    cycleSettings,
    periodRecords,
    recentCheckins,
    todayISO,
  );
  const todayIndex = monthDays.findIndex((d) => d.date === todayISO);
  const weekSlice =
    todayIndex >= 0
      ? monthDays.slice(Math.max(0, todayIndex - 3), Math.max(7, todayIndex + 4)).slice(0, 7)
      : monthDays.slice(0, 7);

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/api/cycle/settings', {
        method: 'PUT',
        body: JSON.stringify({
          lastPeriodStartDate: startDate || null,
          lastPeriodEndDate: endDate || null,
          averageCycleLength: avgLength,
          averagePeriodDuration: avgDuration,
          cycleRegularity: regularity,
        }),
      });
      await onRefresh();
      setShowTrackerForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save cycle settings.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSavePeriodRecord(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (editingPeriodId) {
        await apiFetch(`/api/cycle/periods/${editingPeriodId}`, {
          method: 'PUT',
          body: JSON.stringify({
            startDate: pStart,
            endDate: pEnd || null,
            flowSummary: pFlow || null,
            notes: pNotes || null,
          }),
        });
      } else {
        await apiFetch('/api/cycle/periods', {
          method: 'POST',
          body: JSON.stringify({
            startDate: pStart,
            endDate: pEnd || null,
            flowSummary: pFlow || null,
            notes: pNotes || null,
          }),
        });
      }
      await onRefresh();
      setShowAddPeriod(false);
      setEditingPeriodId(null);
      setPNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save period record.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePeriod(id: number) {
    setSaving(true);
    try {
      await apiFetch(`/api/cycle/periods/${id}`, { method: 'DELETE' });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete record.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Greeting & Quick Actions */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-sm text-[#A894A0]">{todayReadable}</p>
          <h1 className="mt-1 font-display text-3xl md:text-4xl font-semibold text-[#F7EEF2]">
            Hello, {displayName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenPartnerMode}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-[#3B2D3D] bg-[#241B26] hover:bg-[#2F2332] text-sm font-semibold text-[#F7EEF2] transition-colors flex items-center gap-2 whitespace-nowrap"
          >
            <HeartHandshake className="w-4 h-4 text-[#F7B8CC]" />
            Partner Mode
          </button>
          <button
            type="button"
            onClick={() => onNavigate('checkin')}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white text-sm font-semibold transition-colors flex items-center gap-2 whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" />
            {todayCheckin ? "Edit Today's Check-in" : 'Daily Check-in'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Dominant Hero Cycle Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 rounded-[24px] border border-[#352936] bg-[#201922] p-6 md:p-8 flex flex-col justify-between">
          {cycleState.hasBaseline ? (
            <>
              <div className="flex flex-col sm:flex-row items-center gap-6 md:gap-8">
                <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
                  <svg className="w-full h-full -rotate-90" viewBox="0 0 140 140">
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke="#312433"
                      strokeWidth="10"
                    />
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke={phaseMeta.accentHex}
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={dashOffset}
                      className="transition-all duration-700 ease-out"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-xs font-medium text-[#A894A0]">Cycle day</span>
                    <span className="font-display text-3xl font-bold text-[#F7EEF2] tabular-nums">
                      {cycleState.cycleDay}
                    </span>
                    <span className="text-[11px] text-[#A894A0] tabular-nums">
                      of {cycleState.effectiveCycleLength}
                    </span>
                  </div>
                </div>

                <div className="flex-1 text-center sm:text-left">
                  <div className="flex items-center justify-center sm:justify-start gap-2 text-xs font-medium text-[#CBBAC3]">
                    <PawAccent className="w-3.5 h-3.5 text-[#F7B8CC]" />
                    <span>Estimated current phase</span>
                    <span aria-hidden="true">·</span>
                    <span>{phaseMeta.catTitle}</span>
                  </div>
                  <h2 className="mt-1.5 font-display text-2xl md:text-3xl font-semibold text-[#F7EEF2]">
                    {phaseMeta.name}
                  </h2>
                  <p className="mt-2 text-sm text-[#CBBAC3] leading-relaxed max-w-xl">
                    {phaseMeta.girlSummary}
                  </p>
                </div>
              </div>

              <div className="mt-8 pt-6 border-t border-[#322634] grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <p className="text-xs text-[#A894A0]">Next period (est.)</p>
                  <p className="mt-1 text-base font-semibold text-[#F7B8CC] tabular-nums">
                    {formatReadableDate(cycleState.predictedNextPeriodStart)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#A894A0]">Days until period (est.)</p>
                  <p className="mt-1 text-base font-semibold text-[#F7EEF2] tabular-nums">
                    {cycleState.daysUntilNextPeriod !== null
                      ? cycleState.daysUntilNextPeriod <= 0
                        ? 'Due now'
                        : `${cycleState.daysUntilNextPeriod} days`
                      : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#A894A0]">Ovulation (est.)</p>
                  <p className="mt-1 text-base font-semibold text-[#F5DF96] tabular-nums">
                    {formatReadableDate(cycleState.estimatedOvulationDate)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#A894A0]">Fertile window (est.)</p>
                  <p className="mt-1 text-sm font-semibold text-[#CBBDF5] tabular-nums">
                    {cycleState.fertileWindowStart && cycleState.fertileWindowEnd
                      ? `${formatReadableDate(cycleState.fertileWindowStart).replace(/, \d{4}$/, '')} – ${formatReadableDate(cycleState.fertileWindowEnd).replace(/, \d{4}$/, '')}`
                      : '—'}
                  </p>
                </div>
              </div>
              <p className="mt-4 text-xs text-[#8D7B85]">{cycleState.disclaimer}</p>
            </>
          ) : (
            <div className="py-6 flex flex-col items-start justify-center">
              <h2 className="font-display text-2xl font-semibold text-[#F7EEF2]">
                Log your last period to begin predictions
              </h2>
              <p className="mt-2 text-sm text-[#CBBAC3] max-w-lg leading-relaxed">
                Enter your last period start date and cycle preferences to unlock phase
                estimates, your circular progress ring, and calendar previews.
              </p>
              <button
                type="button"
                onClick={() => setShowTrackerForm(true)}
                className="mt-5 min-h-[44px] px-5 rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white text-sm font-semibold transition-colors"
              >
                Set cycle baseline
              </button>
            </div>
          )}
        </div>

        {/* Phase Companion Card (compact) */}
        <div className="lg:col-span-4 rounded-[24px] border border-[#352936] bg-gradient-to-b from-[#281E2B] to-[#201922] p-6 flex flex-col justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl overflow-hidden bg-[#1A141C] border border-[#3B2D3D] shrink-0">
              <CatArtwork
                src={PHASE_CAT_IMAGES[activePhase]}
                alt={`${phaseMeta.catTitle} icon for ${phaseMeta.name}`}
                fallbackTitle={phaseMeta.catTitle}
              />
            </div>
            <div>
              <p className="text-xs text-[#A894A0]">Phase companion</p>
              <p className="font-display text-xl font-semibold text-[#F7EEF2]">
                {phaseMeta.catTitle}
              </p>
            </div>
          </div>

          <div className="space-y-2 text-xs text-[#CBBAC3]">
            <p className="font-semibold text-[#F7EEF2]">Cycle baseline</p>
            <p className="tabular-nums">
              Average cycle: {cycleState.effectiveCycleLength} days · Period:{' '}
              {cycleState.effectivePeriodDuration} days
            </p>
            <p className="capitalize">
              Regularity: {(cycleSettings?.cycleRegularity ?? 'regular').replace('_', ' ')}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowTrackerForm((v) => !v)}
            className="w-full min-h-[42px] px-4 rounded-xl border border-[#3B2E3D] bg-[#281F2A] hover:bg-[#342837] text-xs font-semibold text-[#F7EEF2] whitespace-nowrap"
          >
            {showTrackerForm ? 'Hide cycle settings' : 'Adjust cycle baseline'}
          </button>
        </div>
      </div>

      {/* Inline Cycle Settings Editor */}
      {showTrackerForm && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-[24px] border border-[#352936] bg-[#201922] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xl font-semibold text-[#F7EEF2]">
              Cycle Tracker Settings &amp; Corrections
            </h3>
            <button
              type="button"
              onClick={() => setShowTrackerForm(false)}
              className="text-xs font-medium text-[#A894A0] hover:text-[#F7EEF2]"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#CBBAC3] mb-1">
                Last period start
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#CBBAC3] mb-1">
                Last period end
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#CBBAC3] mb-1">
                Cycle length (days)
              </label>
              <input
                type="number"
                min={18}
                max={55}
                value={avgLength}
                onChange={(e) => setAvgLength(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#CBBAC3] mb-1">
                Period duration (days)
              </label>
              <input
                type="number"
                min={1}
                max={14}
                value={avgDuration}
                onChange={(e) => setAvgDuration(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#CBBAC3] mb-1">
                Regularity
              </label>
              <select
                value={regularity}
                onChange={(e) => setRegularity(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2]"
              >
                <option value="regular">Regular</option>
                <option value="somewhat_irregular">Somewhat irregular</option>
                <option value="irregular">Irregular</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white text-sm font-semibold"
            >
              {saving ? 'Saving...' : 'Save cycle baseline'}
            </button>
          </div>
        </form>
      )}

      {/* Middle Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 rounded-[24px] border border-[#352936] bg-[#201922] p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-lg font-semibold text-[#F7EEF2]">
              Today&apos;s Flow
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('checkin')}
              className="text-xs font-semibold text-[#F7B8CC] hover:underline"
            >
              Update
            </button>
          </div>
          <AnimatedFlowIndicator
            flowLevel={(todayCheckin?.flowLevel as FlowLevel | null) ?? null}
          />
        </div>

        <div className="lg:col-span-4 rounded-[24px] border border-[#352936] bg-[#201922] p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-lg font-semibold text-[#F7EEF2]">
              Week Preview
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('calendar')}
              className="text-xs font-semibold text-[#F7B8CC] hover:underline flex items-center gap-1"
            >
              Full calendar
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center">
            {weekSlice.map((day) => {
              const dt = new Date(`${day.date}T00:00:00Z`);
              const weekday = dt.toLocaleDateString('en-US', {
                weekday: 'narrow',
                timeZone: 'UTC',
              });
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => onNavigate('calendar')}
                  className={`py-2.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors ${
                    day.isToday
                      ? 'bg-[#D96885] text-white font-semibold'
                      : day.isActualPeriod
                        ? 'bg-[#3D222E] text-[#F7B8CC]'
                        : day.isPredictedPeriod
                          ? 'bg-[#2C1D25] text-[#F7B8CC] border border-dashed border-[#A8556F]'
                          : day.isFertileWindow
                            ? 'bg-[#2A233D] text-[#CBBDF5]'
                            : 'hover:bg-[#2A202D] text-[#E6DAE0]'
                  }`}
                >
                  <span className="text-[11px] opacity-80">{weekday}</span>
                  <span className="text-sm tabular-nums">{day.dayOfMonth}</span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      day.hasCheckin
                        ? day.isToday
                          ? 'bg-white'
                          : 'bg-[#F7B8CC]'
                        : 'bg-transparent'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#A894A0]">
            <span>Pink: Logged period</span>
            <span aria-hidden="true">·</span>
            <span>Lavender: Fertile est.</span>
            <span aria-hidden="true">·</span>
            <span>Dot: Check-in</span>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-[24px] border border-[#352936] bg-[#201922] p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-lg font-semibold text-[#F7EEF2]">
                Recent Symptoms
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('insights')}
                className="text-xs font-semibold text-[#F7B8CC] hover:underline flex items-center gap-1"
              >
                Insights
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {recentCheckins.length === 0 ? (
              <p className="text-sm text-[#CBBAC3] leading-relaxed">
                No check-ins logged yet. Your logged physical and emotional symptoms will appear
                here.
              </p>
            ) : (
              <div className="space-y-3">
                {recentCheckins.slice(0, 3).map((ci) => (
                  <div
                    key={ci.id}
                    className="pb-2.5 border-b border-[#322634] last:border-b-0 last:pb-0"
                  >
                    <div className="flex items-center justify-between text-xs text-[#A894A0] tabular-nums">
                      <span>{formatReadableDate(ci.entryDate)}</span>
                      {ci.overallMood && <span>{ci.overallMood}</span>}
                    </div>
                    <p className="mt-1 text-sm text-[#F7EEF2] truncate">
                      {ci.symptoms.length > 0
                        ? ci.symptoms
                            .slice(0, 4)
                            .map((s) => `${s.symptomLabel} (${s.severity})`)
                            .join(', ')
                        : 'Wellness check-in logged'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('checkin')}
            className="mt-4 w-full min-h-[44px] rounded-xl bg-[#2E222E] hover:bg-[#3A2B3A] text-sm font-semibold text-[#F7B8CC] transition-colors"
          >
            Log or edit daily check-in
          </button>
        </div>
      </div>

      {/* Period Records History */}
      <div className="rounded-[24px] border border-[#352936] bg-[#201922] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display text-xl font-semibold text-[#F7EEF2]">
              Period History
            </h3>
            <p className="text-xs text-[#A894A0]">
              Add previous or current periods to refine your cycle length calculations.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingPeriodId(null);
              setPStart(todayISO);
              setPEnd('');
              setPFlow('medium');
              setPNotes('');
              setShowAddPeriod((v) => !v);
            }}
            className="min-h-[42px] px-4 rounded-xl bg-[#2E222E] hover:bg-[#3A2B3A] text-sm font-semibold text-[#F7B8CC] flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Log period dates
          </button>
        </div>

        {showAddPeriod && (
          <form
            onSubmit={handleSavePeriodRecord}
            className="mb-5 p-4 rounded-2xl bg-[#19131B] border border-[#3A2B3A] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-semibold text-[#CBBAC3] mb-1">
                Start date
              </label>
              <input
                type="date"
                required
                value={pStart}
                onChange={(e) => setPStart(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#CBBAC3] mb-1">
                End date (optional)
              </label>
              <input
                type="date"
                value={pEnd}
                onChange={(e) => setPEnd(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#CBBAC3] mb-1">
                Overall flow
              </label>
              <select
                value={pFlow}
                onChange={(e) => setPFlow(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2]"
              >
                <option value="spotting">Spotting</option>
                <option value="light">Light</option>
                <option value="medium">Medium</option>
                <option value="heavy">Heavy</option>
              </select>
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={saving}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white text-sm font-semibold"
              >
                {editingPeriodId ? 'Update' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => setShowAddPeriod(false)}
                className="min-h-[42px] px-3 rounded-xl border border-[#3B2E3D] bg-[#201922] text-xs font-medium text-[#CBBAC3]"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {periodRecords.length === 0 ? (
          <div className="py-6 text-center text-sm text-[#A894A0]">
            No period records logged yet. Click &ldquo;Log period dates&rdquo; to record your first cycle.
          </div>
        ) : (
          <div className="divide-y divide-[#322634]">
            {periodRecords.map((rec) => (
              <div
                key={rec.id}
                className="py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <CalendarDays className="w-4 h-4 text-[#F7B8CC] shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-[#F7EEF2] tabular-nums">
                      {formatReadableDate(rec.startDate)}
                      {rec.endDate ? ` – ${formatReadableDate(rec.endDate)}` : ' (Ongoing)'}
                    </p>
                    <p className="text-xs text-[#A894A0]">
                      {rec.flowSummary ? `Flow: ${rec.flowSummary}` : 'Flow not specified'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Edit period record"
                    onClick={() => {
                      setEditingPeriodId(rec.id);
                      setPStart(rec.startDate);
                      setPEnd(rec.endDate ?? '');
                      setPFlow(rec.flowSummary ?? 'medium');
                      setPNotes(rec.notes ?? '');
                      setShowAddPeriod(true);
                    }}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#A894A0] hover:bg-[#2E222E] hover:text-[#F7EEF2]"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete period record"
                    onClick={() => handleDeletePeriod(rec.id)}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#A894A0] hover:bg-rose-950/60 hover:text-rose-300"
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
  );
}
