import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, Plus } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  buildCalendarMonth,
  getTodayISO,
  PHASE_INFO,
  type CycleSettingsInput,
  type PeriodRecordInput,
} from '../shared/cycleEngine.ts';
import type { CheckinItem } from './GirlDashboard.tsx';

export function CalendarView({
  timezone,
  cycleSettings,
  periodRecords,
  checkins,
  onSelectDateForCheckin,
  onRefresh,
}: {
  timezone: string;
  cycleSettings: CycleSettingsInput | null;
  periodRecords: PeriodRecordInput[];
  checkins: CheckinItem[];
  onSelectDateForCheckin: (date: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const todayISO = getTodayISO(timezone);
  const [cursor, setCursor] = useState(() => {
    const [y, m] = todayISO.split('-').map(Number);
    return { year: y, month: m - 1 };
  });
  const [selectedDay, setSelectedDay] = useState<string>(todayISO);
  const [toggling, setToggling] = useState(false);

  const days = buildCalendarMonth(
    cursor.year,
    cursor.month,
    cycleSettings,
    periodRecords,
    checkins,
    todayISO,
  );

  const monthTitle = new Date(Date.UTC(cursor.year, cursor.month, 1)).toLocaleDateString(
    'en-US',
    { month: 'long', year: 'numeric', timeZone: 'UTC' },
  );

  const selectedDayInfo = days.find((d) => d.date === selectedDay);
  const selectedCheckin = checkins.find((c) => c.entryDate === selectedDay) ?? null;

  function prevMonth() {
    setCursor((prev) =>
      prev.month === 0
        ? { year: prev.year - 1, month: 11 }
        : { year: prev.year, month: prev.month - 1 },
    );
  }

  function nextMonth() {
    setCursor((prev) =>
      prev.month === 11
        ? { year: prev.year + 1, month: 0 }
        : { year: prev.year, month: prev.month + 1 },
    );
  }

  async function toggleDayPrivacy() {
    if (!selectedCheckin) return;
    setToggling(true);
    try {
      await apiFetch(`/api/checkins/${selectedCheckin.entryDate}/visibility`, {
        method: 'PATCH',
        body: JSON.stringify({
          isHiddenFromPartner: !selectedCheckin.isHiddenFromPartner,
        }),
      });
      await onRefresh();
    } finally {
      setToggling(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#2E262B]">
            Cycle Calendar
          </h1>
          <p className="mt-1 text-sm text-[#6E5F67]">
            Logged periods, predicted estimates, fertile window estimates, and daily check-ins.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Previous month"
            onClick={prevMonth}
            className="w-11 h-11 rounded-xl border border-[#E6D9DE] bg-white hover:bg-[#FFF6F8] flex items-center justify-center"
          >
            <ChevronLeft className="w-5 h-5 text-[#2E262B]" />
          </button>
          <span className="min-w-[160px] text-center font-display text-lg font-semibold text-[#2E262B]">
            {monthTitle}
          </span>
          <button
            type="button"
            aria-label="Next month"
            onClick={nextMonth}
            className="w-11 h-11 rounded-xl border border-[#E6D9DE] bg-white hover:bg-[#FFF6F8] flex items-center justify-center"
          >
            <ChevronRight className="w-5 h-5 text-[#2E262B]" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 rounded-[24px] border border-[#EFE1E6] bg-white p-4 sm:p-6">
          <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-semibold text-[#7A6A72] mb-2">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="py-2">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {days.map((day) => {
              const isSelected = day.date === selectedDay;
              let bgClass = 'bg-[#FFFDFB] hover:bg-[#FAF2F5] text-[#2E262B]';
              if (day.isActualPeriod) {
                bgClass = 'bg-[#FDE4EC] text-[#8F3954] font-semibold';
              } else if (day.isPredictedPeriod) {
                bgClass =
                  'bg-[#FFF5F8] text-[#B84967] border border-dashed border-[#E88DA3]';
              } else if (day.isEstimatedOvulation) {
                bgClass = 'bg-[#FFF3CC] text-[#7A5912] font-semibold';
              } else if (day.isFertileWindow) {
                bgClass = 'bg-[#EFEAFF] text-[#5B4B8A]';
              }

              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => setSelectedDay(day.date)}
                  className={`min-h-[54px] sm:min-h-[64px] rounded-xl p-1.5 flex flex-col items-center justify-between transition-all ${bgClass} ${
                    !day.inCurrentMonth ? 'opacity-40' : ''
                  } ${isSelected ? 'ring-2 ring-[#D96885] ring-offset-1' : ''} ${
                    day.isToday ? 'font-bold' : ''
                  }`}
                >
                  <span className="text-xs sm:text-sm tabular-nums">
                    {day.dayOfMonth}
                  </span>
                  <div className="flex items-center gap-1">
                    {day.hasCheckin && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-[#D96885]"
                        title="Check-in logged"
                      />
                    )}
                    {day.isEstimatedOvulation && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-[#D99B26]"
                        title="Estimated ovulation"
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-5 pt-4 border-t border-[#F4EAEE] flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#6E5F67]">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-[#FDE4EC]" /> Logged period
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded border border-dashed border-[#E88DA3] bg-[#FFF5F8]" />{' '}
              Predicted period (est.)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-[#EFEAFF]" /> Fertile window (est.)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-[#FFF3CC]" /> Ovulation (est.)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#D96885]" /> Daily check-in
            </span>
          </div>
        </div>

        {/* Selected Day Details */}
        <div className="lg:col-span-4 rounded-[24px] border border-[#EFE1E6] bg-white p-6 space-y-4">
          <div>
            <p className="text-xs text-[#7A6A72] tabular-nums">{selectedDay}</p>
            <h2 className="mt-1 font-display text-xl font-semibold text-[#2E262B]">
              {selectedDayInfo?.isActualPeriod
                ? 'Logged Period Day'
                : selectedDayInfo?.isPredictedPeriod
                  ? 'Predicted Period (Estimate)'
                  : selectedDayInfo?.isEstimatedOvulation
                    ? 'Estimated Ovulation Day'
                    : selectedDayInfo?.estimatedPhase
                      ? `${PHASE_INFO[selectedDayInfo.estimatedPhase].name} (Est.)`
                      : 'Selected Day'}
            </h2>
          </div>

          {selectedCheckin ? (
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between text-xs text-[#7A6A72]">
                <span>Mood: {selectedCheckin.overallMood || 'Not logged'}</span>
                <span>Flow: {selectedCheckin.flowLevel || 'Not logged'}</span>
              </div>

              {selectedCheckin.symptoms.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#5D4E56]">Symptoms logged</p>
                  <ul className="space-y-1 text-xs text-[#2E262B]">
                    {selectedCheckin.symptoms.map((s) => (
                      <li key={s.id} className="flex justify-between">
                        <span>{s.symptomLabel}</span>
                        <span className="capitalize text-[#7A6A72]">{s.severity}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-xs text-[#6E5F67]">Wellness details logged for this date.</p>
              )}

              {selectedCheckin.personalNotes && (
                <div className="pt-2 border-t border-[#F4EAEE]">
                  <p className="text-xs font-semibold text-[#5D4E56]">Private note</p>
                  <p className="mt-1 text-xs text-[#6E5F67] italic">
                    {selectedCheckin.personalNotes}
                  </p>
                </div>
              )}

              <button
                type="button"
                disabled={toggling}
                onClick={toggleDayPrivacy}
                className="w-full min-h-[40px] px-3 rounded-xl border border-[#E6D9DE] text-xs font-semibold text-[#5D4E56] hover:bg-[#FFF8FA] flex items-center justify-center gap-2"
              >
                {selectedCheckin.isHiddenFromPartner ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    Hidden from partner (tap to unhide)
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    Hide this day from partner
                  </>
                )}
              </button>
            </div>
          ) : (
            <p className="text-sm text-[#6E5F67]">
              No check-in logged for this date yet.
            </p>
          )}

          <button
            type="button"
            onClick={() => onSelectDateForCheckin(selectedDay)}
            className="w-full min-h-[44px] rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white text-sm font-semibold flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" />
            {selectedCheckin ? 'Edit check-in' : 'Log check-in for day'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface InsightsData {
  totalCheckins: number;
  totalPeriods: number;
  frequentSymptoms: Array<{
    key: string;
    label: string;
    category: string;
    count: number;
    mild: number;
    moderate: number;
    severe: number;
  }>;
  moodPatterns: Array<{ mood: string; count: number }>;
  cycleHistory: Array<{
    startDate: string;
    cycleLength: number | null;
    periodDuration: number | null;
  }>;
  symptomTrends: Array<{
    date: string;
    symptomCount: number;
    painIntensity: number;
    waterIntake: number;
  }>;
  monthlySummaries: Array<{
    month: string;
    checkinsCount: number;
    totalSymptoms: number;
    avgWater: number;
  }>;
  disclaimer: string;
}

export function InsightsView({ checkins }: { checkins: CheckinItem[] }) {
  const [data, setData] = useState<InsightsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const res = await apiFetch<InsightsData>('/api/insights');
        if (active) setData(res);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load insights.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [checkins.length]);

  if (loading) {
    return (
      <div className="rounded-[24px] border border-[#EFE1E6] bg-white p-10 text-center text-sm text-[#7A6A72]">
        Analyzing your logged cycle & wellness patterns...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
        {error || 'Unable to load insights.'}
      </div>
    );
  }

  const maxSymCount = Math.max(1, ...data.frequentSymptoms.map((s) => s.count));
  const maxTrendY = Math.max(
    5,
    ...data.symptomTrends.map((t) => Math.max(t.symptomCount, t.painIntensity)),
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#2E262B]">
          Cycle &amp; Symptom Insights
        </h1>
        <p className="mt-1 text-sm text-[#6E5F67]">
          Calculated directly from your {data.totalCheckins} check-ins and{' '}
          {data.totalPeriods} logged period records.
        </p>
      </div>

      {/* Symptom Trends Interactive Chart + Frequent Symptoms */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Frequent Symptoms */}
        <div className="lg:col-span-6 rounded-[24px] border border-[#EFE1E6] bg-white p-6">
          <h2 className="font-display text-xl font-semibold text-[#2E262B] mb-4">
            Frequently Logged Symptoms
          </h2>
          {data.frequentSymptoms.length === 0 ? (
            <p className="text-sm text-[#6E5F67]">
              Log a few daily check-ins to see your most frequent symptoms and severity mix.
            </p>
          ) : (
            <div className="space-y-3.5">
              {data.frequentSymptoms.map((sym) => (
                <div key={sym.key}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-semibold text-[#2E262B]">{sym.label}</span>
                    <span className="text-[#7A6A72] tabular-nums">
                      {sym.count} logs ({sym.mild} mild · {sym.moderate} mod · {sym.severe} sev)
                    </span>
                  </div>
                  <div className="h-3 rounded-full bg-[#FAF2F5] overflow-hidden flex">
                    <div
                      style={{ width: `${(sym.mild / maxSymCount) * 100}%` }}
                      className="bg-[#F8C8D6]"
                      title={`Mild: ${sym.mild}`}
                    />
                    <div
                      style={{ width: `${(sym.moderate / maxSymCount) * 100}%` }}
                      className="bg-[#E58AA3]"
                      title={`Moderate: ${sym.moderate}`}
                    />
                    <div
                      style={{ width: `${(sym.severe / maxSymCount) * 100}%` }}
                      className="bg-[#C84E72]"
                      title={`Severe: ${sym.severe}`}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Symptom & Pain Trend SVG Chart */}
        <div className="lg:col-span-6 rounded-[24px] border border-[#EFE1E6] bg-white p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-xl font-semibold text-[#2E262B]">
                Recent Symptom &amp; Pain Trends
              </h2>
              <span className="text-xs text-[#7A6A72]">
                {hoveredTrendIdx !== null && data.symptomTrends[hoveredTrendIdx]
                  ? `${data.symptomTrends[hoveredTrendIdx].date}: ${data.symptomTrends[hoveredTrendIdx].symptomCount} symptoms · pain ${data.symptomTrends[hoveredTrendIdx].painIntensity}/10`
                  : 'Hover bars for daily details'}
              </span>
            </div>

            {data.symptomTrends.length === 0 ? (
              <p className="text-sm text-[#6E5F67]">
                Log daily check-ins to visualize symptom counts and pain intensity over time.
              </p>
            ) : (
              <div className="w-full overflow-x-auto">
                <svg viewBox="0 0 420 180" className="w-full h-48">
                  {data.symptomTrends.map((pt, idx) => {
                    const barW = Math.max(10, Math.floor(380 / data.symptomTrends.length) - 4);
                    const x = 20 + idx * (barW + 4);
                    const symH = (pt.symptomCount / maxTrendY) * 120;
                    const painH = (pt.painIntensity / maxTrendY) * 120;
                    return (
                      <g
                        key={pt.date}
                        onMouseEnter={() => setHoveredTrendIdx(idx)}
                        onMouseLeave={() => setHoveredTrendIdx(null)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={x}
                          y={145 - symH}
                          width={barW * 0.52}
                          height={Math.max(3, symH)}
                          rx={4}
                          fill="#D96885"
                          opacity={hoveredTrendIdx === idx ? 1 : 0.85}
                        />
                        <rect
                          x={x + barW * 0.54}
                          y={145 - painH}
                          width={barW * 0.46}
                          height={Math.max(3, painH)}
                          rx={4}
                          fill="#B6A6E8"
                          opacity={hoveredTrendIdx === idx ? 1 : 0.85}
                        />
                        <text
                          x={x + barW / 2}
                          y={165}
                          textAnchor="middle"
                          fontSize="8"
                          fill="#7A6A72"
                        >
                          {pt.date.slice(5)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
                <div className="flex items-center gap-4 text-xs text-[#6E5F67] mt-1">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded bg-[#D96885]" /> Symptom count
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded bg-[#B6A6E8]" /> Pain intensity (0–10)
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mood Patterns + Cycle Length & Duration History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-[24px] border border-[#EFE1E6] bg-white p-6">
          <h2 className="font-display text-xl font-semibold text-[#2E262B] mb-4">
            Mood Patterns
          </h2>
          {data.moodPatterns.length === 0 ? (
            <p className="text-sm text-[#6E5F67]">No mood entries logged yet.</p>
          ) : (
            <div className="space-y-3">
              {data.moodPatterns.map((m) => (
                <div
                  key={m.mood}
                  className="flex items-center justify-between py-2 border-b border-[#F4EAEE] last:border-b-0"
                >
                  <span className="text-sm font-medium text-[#2E262B]">{m.mood}</span>
                  <span className="text-xs font-mono font-semibold text-[#8F3954] tabular-nums">
                    {m.count} {m.count === 1 ? 'day' : 'days'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 rounded-[24px] border border-[#EFE1E6] bg-white p-6">
          <h2 className="font-display text-xl font-semibold text-[#2E262B] mb-4">
            Cycle Length &amp; Period Duration History
          </h2>
          {data.cycleHistory.length === 0 ? (
            <p className="text-sm text-[#6E5F67]">
              Add period records on your dashboard to view cycle length &amp; duration trends.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-[#7A6A72] border-b border-[#F4EAEE]">
                    <th className="py-2 font-medium">Cycle start</th>
                    <th className="py-2 font-medium text-right">Cycle length</th>
                    <th className="py-2 font-medium text-right">Period duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4EAEE]">
                  {data.cycleHistory.map((row) => (
                    <tr key={row.startDate}>
                      <td className="py-2.5 tabular-nums font-medium">{row.startDate}</td>
                      <td className="py-2.5 text-right tabular-nums">
                        {row.cycleLength ? `${row.cycleLength} days` : 'Current / —'}
                      </td>
                      <td className="py-2.5 text-right tabular-nums">
                        {row.periodDuration ? `${row.periodDuration} days` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Monthly Summaries & Previous Check-ins */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-[24px] border border-[#EFE1E6] bg-white p-6">
          <h2 className="font-display text-xl font-semibold text-[#2E262B] mb-4">
            Monthly Summaries
          </h2>
          {data.monthlySummaries.length === 0 ? (
            <p className="text-sm text-[#6E5F67]">No monthly summaries yet.</p>
          ) : (
            <div className="divide-y divide-[#F4EAEE]">
              {data.monthlySummaries.map((m) => (
                <div
                  key={m.month}
                  className="py-3 flex items-center justify-between text-sm"
                >
                  <span className="font-semibold tabular-nums">{m.month}</span>
                  <div className="flex items-center gap-4 text-xs text-[#6E5F67] tabular-nums">
                    <span>{m.checkinsCount} check-ins</span>
                    <span>{m.totalSymptoms} symptoms</span>
                    <span>Avg {m.avgWater} glasses</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 rounded-[24px] border border-[#EFE1E6] bg-white p-6">
          <h2 className="font-display text-xl font-semibold text-[#2E262B] mb-4">
            Previous Check-ins
          </h2>
          {checkins.length === 0 ? (
            <p className="text-sm text-[#6E5F67]">No previous check-ins recorded yet.</p>
          ) : (
            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {checkins.slice(0, 10).map((ci) => (
                <div
                  key={ci.id}
                  className="pb-3 border-b border-[#F4EAEE] last:border-b-0"
                >
                  <div className="flex items-center justify-between text-xs text-[#7A6A72] tabular-nums">
                    <span className="font-semibold text-[#2E262B]">{ci.entryDate}</span>
                    <span>
                      {ci.overallMood || 'No mood'} · Flow: {ci.flowLevel || 'None'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#5D4E56]">
                    {ci.symptoms.length > 0
                      ? ci.symptoms
                          .map((s) => `${s.symptomLabel} (${s.severity})`)
                          .join(', ')
                      : 'Wellness metrics logged'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <p className="text-xs text-[#7A6A72]">{data.disclaimer}</p>
    </div>
  );
}
