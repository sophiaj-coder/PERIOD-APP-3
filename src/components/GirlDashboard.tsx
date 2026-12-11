import { useState, type FormEvent } from 'react';
import {
  CalendarDays,
  ChevronRight,
  Droplets,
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

  // Circular progress ring math
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const dashOffset =
    circumference - (cycleState.cycleProgressPercent / 100) * circumference;

  // 7-day mini calendar strip around today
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
          <p className="text-sm text-[#7A6A72]">{todayReadable}</p>
          <h1 className="mt-1 font-display text-3xl md:text-4xl font-semibold text-[#2E262B]">
            Hello, {displayName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenPartnerMode}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-[#EBD5DE] bg-[#FFF8FA] hover:bg-[#FDE8EF] text-sm font-semibold text-[#2E262B] transition-colors flex items-center gap-2 whitespace-nowrap"
          >
            <HeartHandshake className="w-4 h-4 text-[#D96885]" />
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
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Dominant Hero Cycle Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 rounded-[24px] border border-[#EFE1E6] bg-white p-6 md:p-8 shadow-[0_12px_32px_-16px_rgba(140,88,104,0.14)] flex flex-col justify-between">
          {cycleState.hasBaseline ? (
            <>
              <div className="flex flex-col sm:flex-row items-center gap-6 md:gap-8">
                {/* Circular Cycle Progress Ring */}
                <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
                  <svg className="w-full h-full -rotate-90" viewBox="0 0 140 140">
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke="#F8ECEF"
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
                    <span className="text-xs font-medium text-[#7A6A72]">Cycle day</span>
                    <span className="font-display text-3xl font-bold text-[#2E262B] tabular-nums">
                      {cycleState.cycleDay}
                    </span>
                    <span className="text-[11px] text-[#7A6A72] tabular-nums">
                      of {cycleState.effectiveCycleLength}
                    </span>
                  </div>
                </div>

                {/* Phase Details */}
                <div className="flex-1 text-center sm:text-left">
                  <div className="flex items-center justify-center sm:justify-start gap-2 text-xs font-medium text-[#7A6A72]">
                    <PawAccent className="w-3.5 h-3.5 text-[#D96885]" />
                    <span>Estimated current phase</span>
                    <span aria-hidden="true">·</span>
                    <span>{phaseMeta.catTitle}</span>
                  </div>
                  <h2 className="mt-1.5 font-display text-2xl md:text-3xl font-semibold text-[#2E262B]">
                    {phaseMeta.name}
                  </h2>
                  <p className="mt-2 text-sm text-[#5D4E56] leading-relaxed max-w-xl">
                    {phaseMeta.girlSummary}
                  </p>
                </div>
              </div>

              {/* 4-column Cycle Estimate Metrics */}
              <div className="mt-8 pt-6 border-t border-[#F4EAEE] grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <p className="text-xs text-[#7A6A72]">Next period (est.)</p>
                  <p className="mt-1 text-base font-semibold text-[#2E262B] tabular-nums">
                    {formatReadableDate(cycleState.predictedNextPeriodStart)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#7A6A72]">Days until period (est.)</p>
                  <p className="mt-1 text-base font-semibold text-[#2E262B] tabular-nums">
                    {cycleState.daysUntilNextPeriod !== null
                      ? cycleState.daysUntilNextPeriod <= 0
                        ? 'Due now'
                        : `${cycleState.daysUntilNextPeriod} days`
                      : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#7A6A72]">Ovulation (est.)</p>
                  <p className="mt-1 text-base font-semibold text-[#2E262B] tabular-nums">
                    {formatReadableDate(cycleState.estimatedOvulationDate)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#7A6A72]">Fertile window (est.)</p>
                  <p className="mt-1 text-sm font-semibold text-[#2E262B] tabular-nums">
                    {cycleState.fertileWindowStart && cycleState.fertileWindowEnd
                      ? `${formatReadableDate(cycleState.fertileWindowStart).replace(/, \d{4}$/, '')} – ${formatReadableDate(cycleState.fertileWindowEnd).replace(/, \d{4}$/, '')}`
                      : '—'}
                  </p>
                </div>
              </div>
              <p className="mt-4 text-xs text-[#8E7D85]">{cycleState.disclaimer}</p>
            </>
          ) : (
            <div className="py-6 flex flex-col items-start justify-center">
              <h2 className="font-display text-2xl font-semibold text-[#2E262B]">
                Log your last period to begin predictions
              </h2>
              <p className="mt-2 text-sm text-[#6E5F67] max-w-lg leading-relaxed">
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

        {/* Cute Phase-Specific Cat Companion Card */}
        <div className="lg:col-span-4 rounded-[24px] border border-[#EFE1E6] bg-gradient-to-b from-[#FFF9F7] to-white p-5 flex flex-col justify-between shadow-[0_12px_32px_-16px_rgba(140,88,104,0.12)]">
          <div className="rounded-2xl overflow-hidden aspect-square bg-[#FFFDFB] border border-[#F4EAEE]">
            <CatArtwork
              src={PHASE_CAT_IMAGES[activePhase]}
              alt={`${phaseMeta.catTitle} illustration for ${phaseMeta.name}`}
              fallbackTitle={phaseMeta.catTitle}
            />
          </div>
          <div className="mt-4 flex items-center justify-between gap-2">
            <div>
              <p className="text-xs text-[#7A6A72]">Phase companion</p>
              <p className="font-display text-lg font-semibold text-[#2E262B]">
                {phaseMeta.catTitle}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowTrackerForm((v) => !v)}
              className="min-h-[40px] px-3.5 rounded-xl border border-[#E6D9DE] bg-white hover:bg-[#FFF8FA] text-xs font-semibold text-[#2E262B] whitespace-nowrap"
            >
              Adjust cycle
            </button>
          </div>
        </div>
      </div>

      {/* Inline Cycle Settings Editor (collapsible) */}
      {showTrackerForm && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-[24px] border border-[#EFE1E6] bg-white p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xl font-semibold text-[#2E262B]">
              Cycle Tracker Settings & Corrections
            </h3>
            <button
              type="button"
              onClick={() => setShowTrackerForm(false)}
              className="text-xs font-medium text-[#6E5F67] hover:text-[#2E262B]"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5D4E56] mb-1">
                Last period start
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#E6D9DE] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5D4E56] mb-1">
                Last period end
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#E6D9DE] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5D4E56] mb-1">
                Cycle length (days)
              </label>
              <input
                type="number"
                min={18}
                max={55}
                value={avgLength}
                onChange={(e) => setAvgLength(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#E6D9DE] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5D4E56] mb-1">
                Period duration (days)
              </label>
              <input
                type="number"
                min={1}
                max={14}
                value={avgDuration}
                onChange={(e) => setAvgDuration(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#E6D9DE] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5D4E56] mb-1">
                Regularity
              </label>
              <select
                value={regularity}
                onChange={(e) => setRegularity(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#E6D9DE] bg-white text-sm"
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

      {/* Middle Row: Flow Indicator + Calendar Preview + Today's Check-in */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Flow Indicator */}
        <div className="lg:col-span-4 rounded-[24px] border border-[#EFE1E6] bg-white p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-lg font-semibold text-[#2E262B]">
              Today&apos;s Flow
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('checkin')}
              className="text-xs font-semibold text-[#B84967] hover:underline"
            >
              Update
            </button>
          </div>
          <AnimatedFlowIndicator
            flowLevel={(todayCheckin?.flowLevel as FlowLevel | null) ?? null}
          />
        </div>

        {/* 7-Day Calendar Strip Preview */}
        <div className="lg:col-span-4 rounded-[24px] border border-[#EFE1E6] bg-white p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-lg font-semibold text-[#2E262B]">
              Week Preview
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('calendar')}
              className="text-xs font-semibold text-[#B84967] hover:underline flex items-center gap-1"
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
                        ? 'bg-[#FDE8EF] text-[#8F3954]'
                        : day.isPredictedPeriod
                          ? 'bg-[#FFF3F6] text-[#B84967] border border-dashed border-[#E88DA3]'
                          : day.isFertileWindow
                            ? 'bg-[#EFEAFF] text-[#5B4B8A]'
                            : 'hover:bg-[#FAF4F6] text-[#2E262B]'
                  }`}
                >
                  <span className="text-[11px] opacity-80">{weekday}</span>
                  <span className="text-sm tabular-nums">{day.dayOfMonth}</span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      day.hasCheckin
                        ? day.isToday
                          ? 'bg-white'
                          : 'bg-[#D96885]'
                        : 'bg-transparent'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#7A6A72]">
            <span>Pink: Logged period</span>
            <span aria-hidden="true">·</span>
            <span>Lavender: Fertile est.</span>
            <span aria-hidden="true">·</span>
            <span>Dot: Check-in</span>
          </div>
        </div>

        {/* Recent Symptoms & Cycle Insights Shortcut */}
        <div className="lg:col-span-4 rounded-[24px] border border-[#EFE1E6] bg-white p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-lg font-semibold text-[#2E262B]">
                Recent Symptoms
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('insights')}
                className="text-xs font-semibold text-[#B84967] hover:underline flex items-center gap-1"
              >
                Insights
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {recentCheckins.length === 0 ? (
              <p className="text-sm text-[#6E5F67] leading-relaxed">
                No check-ins logged yet. Your logged physical and emotional symptoms will appear
                here.
              </p>
            ) : (
              <div className="space-y-3">
                {recentCheckins.slice(0, 3).map((ci) => (
                  <div
                    key={ci.id}
                    className="pb-2.5 border-b border-[#F4EAEE] last:border-b-0 last:pb-0"
                  >
                    <div className="flex items-center justify-between text-xs text-[#7A6A72] tabular-nums">
                      <span>{formatReadableDate(ci.entryDate)}</span>
                      {ci.overallMood && <span>{ci.overallMood}</span>}
                    </div>
                    <p className="mt-1 text-sm text-[#2E262B] truncate">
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
            className="mt-4 w-full min-h-[44px] rounded-xl bg-[#FFF6F8] hover:bg-[#FDE8EF] text-sm font-semibold text-[#8F3954] transition-colors"
          >
            Log or edit daily check-in
          </button>
        </div>
      </div>

      {/* Period Records History & Manual Entry */}
      <div className="rounded-[24px] border border-[#EFE1E6] bg-white p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display text-xl font-semibold text-[#2E262B]">
              Period History
            </h3>
            <p className="text-xs text-[#7A6A72]">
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
            className="min-h-[42px] px-4 rounded-xl bg-[#FFF6F8] hover:bg-[#FDE8EF] text-sm font-semibold text-[#8F3954] flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Log period dates
          </button>
        </div>

        {showAddPeriod && (
          <form
            onSubmit={handleSavePeriodRecord}
            className="mb-5 p-4 rounded-2xl bg-[#FFF9FB] border border-[#F4DFE6] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-semibold text-[#5D4E56] mb-1">
                Start date
              </label>
              <input
                type="date"
                required
                value={pStart}
                onChange={(e) => setPStart(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E6D9DE] bg-white text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5D4E56] mb-1">
                End date (optional)
              </label>
              <input
                type="date"
                value={pEnd}
                onChange={(e) => setPEnd(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E6D9DE] bg-white text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5D4E56] mb-1">
                Overall flow
              </label>
              <select
                value={pFlow}
                onChange={(e) => setPFlow(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E6D9DE] bg-white text-sm"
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
                className="min-h-[42px] px-3 rounded-xl border border-[#E6D9DE] bg-white text-xs font-medium text-[#6E5F67]"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {periodRecords.length === 0 ? (
          <div className="py-6 text-center text-sm text-[#6E5F67]">
            No period records logged yet. Click &ldquo;Log period dates&rdquo; to record your first cycle.
          </div>
        ) : (
          <div className="divide-y divide-[#F4EAEE]">
            {periodRecords.map((rec) => (
              <div
                key={rec.id}
                className="py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <CalendarDays className="w-4 h-4 text-[#D96885] shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-[#2E262B] tabular-nums">
                      {formatReadableDate(rec.startDate)}
                      {rec.endDate ? ` – ${formatReadableDate(rec.endDate)}` : ' (Ongoing)'}
                    </p>
                    <p className="text-xs text-[#7A6A72]">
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
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#6E5F67] hover:bg-[#FFF5F8] hover:text-[#2E262B]"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete period record"
                    onClick={() => handleDeletePeriod(rec.id)}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#6E5F67] hover:bg-rose-50 hover:text-rose-700"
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
