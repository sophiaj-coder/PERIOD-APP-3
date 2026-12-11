import { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, Lock, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  EMOTIONAL_SYMPTOMS,
  getTodayISO,
  MOOD_OPTIONS,
  PHYSICAL_SYMPTOMS,
  type FlowLevel,
  type Severity,
  type SymptomCatalogItem,
} from '../shared/cycleEngine.ts';
import { AnimatedFlowIndicator } from './AnimatedFlowIndicator.tsx';
import type { CheckinItem } from './GirlDashboard.tsx';

interface DailyCheckinViewProps {
  timezone: string;
  initialDate?: string;
  onSaved: () => Promise<void>;
}

export function DailyCheckinView({
  timezone,
  initialDate,
  onSaved,
}: DailyCheckinViewProps) {
  const todayISO = getTodayISO(timezone);
  const [selectedDate, setSelectedDate] = useState(initialDate ?? todayISO);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [selectedSymptoms, setSelectedSymptoms] = useState<
    Record<string, { item: SymptomCatalogItem; severity: Severity }>
  >({});
  const [bleedingIntensity, setBleedingIntensity] = useState<string>('');
  const [flowLevel, setFlowLevel] = useState<FlowLevel | ''>('');
  const [painIntensity, setPainIntensity] = useState<number | null>(null);
  const [sleepQuality, setSleepQuality] = useState<string>('');
  const [waterIntake, setWaterIntake] = useState<number>(0);
  const [energyLevel, setEnergyLevel] = useState<string>('');
  const [physicalActivity, setPhysicalActivity] = useState<string>('');
  const [appetite, setAppetite] = useState<string>('');
  const [overallMood, setOverallMood] = useState<string>('');
  const [personalNotes, setPersonalNotes] = useState<string>('');
  const [isHiddenFromPartner, setIsHiddenFromPartner] = useState<boolean>(false);
  const [hasExistingRecord, setHasExistingRecord] = useState<boolean>(false);

  useEffect(() => {
    if (initialDate) setSelectedDate(initialDate);
  }, [initialDate]);

  useEffect(() => {
    let active = true;
    async function loadDay() {
      setLoading(true);
      setError(null);
      setStatusMessage(null);
      try {
        const res = await apiFetch<{ checkin: CheckinItem | null }>(
          `/api/checkins/${selectedDate}`,
        );
        if (!active) return;
        const ci = res.checkin;
        if (ci) {
          setHasExistingRecord(true);
          const map: Record<string, { item: SymptomCatalogItem; severity: Severity }> = {};
          for (const s of ci.symptoms) {
            const catItem = [...PHYSICAL_SYMPTOMS, ...EMOTIONAL_SYMPTOMS].find(
              (item) => item.key === s.symptomKey,
            );
            if (catItem) {
              map[s.symptomKey] = {
                item: catItem,
                severity: s.severity as Severity,
              };
            }
          }
          setSelectedSymptoms(map);
          setBleedingIntensity(ci.bleedingIntensity ?? '');
          setFlowLevel((ci.flowLevel as FlowLevel | null) ?? '');
          setPainIntensity(ci.painIntensity ?? null);
          setSleepQuality(ci.sleepQuality ?? '');
          setWaterIntake(ci.waterIntake ?? 0);
          setEnergyLevel(ci.energyLevel ?? '');
          setPhysicalActivity(ci.physicalActivity ?? '');
          setAppetite(ci.appetite ?? '');
          setOverallMood(ci.overallMood ?? '');
          setPersonalNotes(ci.personalNotes ?? '');
          setIsHiddenFromPartner(ci.isHiddenFromPartner);
        } else {
          setHasExistingRecord(false);
          setSelectedSymptoms({});
          setBleedingIntensity('');
          setFlowLevel('');
          setPainIntensity(null);
          setSleepQuality('');
          setWaterIntake(0);
          setEnergyLevel('');
          setPhysicalActivity('');
          setAppetite('');
          setOverallMood('');
          setPersonalNotes('');
          setIsHiddenFromPartner(false);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load check-in.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    loadDay();
    return () => {
      active = false;
    };
  }, [selectedDate]);

  function toggleSymptom(item: SymptomCatalogItem) {
    setSelectedSymptoms((prev) => {
      const next = { ...prev };
      if (next[item.key]) {
        delete next[item.key];
      } else {
        next[item.key] = { item, severity: 'mild' };
      }
      return next;
    });
  }

  function setSymptomSeverity(key: string, severity: Severity) {
    setSelectedSymptoms((prev) => {
      const existing = prev[key];
      if (!existing) return prev;
      return { ...prev, [key]: { ...existing, severity } };
    });
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    setStatusMessage(null);
    try {
      const symptomsPayload = Object.values(selectedSymptoms).map((entry) => ({
        category: entry.item.category,
        symptomKey: entry.item.key,
        symptomLabel: entry.item.label,
        severity: entry.severity,
      }));

      await apiFetch(`/api/checkins/${selectedDate}`, {
        method: 'PUT',
        body: JSON.stringify({
          bleedingIntensity: bleedingIntensity || null,
          flowLevel: flowLevel || null,
          painIntensity,
          sleepQuality: sleepQuality || null,
          waterIntake: waterIntake > 0 ? waterIntake : null,
          energyLevel: energyLevel || null,
          physicalActivity: physicalActivity || null,
          appetite: appetite || null,
          overallMood: overallMood || null,
          personalNotes: personalNotes.trim() || null,
          isHiddenFromPartner,
          symptoms: symptomsPayload,
        }),
      });
      setHasExistingRecord(true);
      setStatusMessage('Check-in saved for ' + selectedDate);
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save check-in.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/api/checkins/${selectedDate}`, { method: 'DELETE' });
      setHasExistingRecord(false);
      setSelectedSymptoms({});
      setBleedingIntensity('');
      setFlowLevel('');
      setPainIntensity(null);
      setSleepQuality('');
      setWaterIntake(0);
      setEnergyLevel('');
      setPhysicalActivity('');
      setAppetite('');
      setOverallMood('');
      setPersonalNotes('');
      setIsHiddenFromPartner(false);
      setStatusMessage('Check-in deleted for ' + selectedDate);
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete check-in.');
    } finally {
      setSaving(false);
    }
  }

  function renderSymptomGroup(title: string, items: SymptomCatalogItem[]) {
    return (
      <div className="rounded-[24px] border border-[#352936] bg-[#201922] p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-xl font-semibold text-[#F7EEF2]">{title}</h2>
          <span className="text-xs text-[#A894A0]">Optional · tap to select severity</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {items.map((item) => {
            const active = selectedSymptoms[item.key];
            return (
              <div
                key={item.key}
                className={`rounded-2xl border p-3 transition-colors ${
                  active
                    ? 'border-[#F7B8CC] bg-[#31212E]'
                    : 'border-[#352936] bg-[#19131B] hover:border-[#F7B8CC]/45'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleSymptom(item)}
                  className="w-full flex items-center justify-between text-left min-h-[36px]"
                >
                  <span className="text-sm font-medium text-[#F7EEF2]">{item.label}</span>
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                      active
                        ? 'bg-[#D96885] border-[#D96885] text-white'
                        : 'border-[#4B3A4D] bg-[#241B26]'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5" />}
                  </span>
                </button>
                {active && (
                  <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                    {(['mild', 'moderate', 'severe'] as Severity[]).map((sev) => (
                      <button
                        key={sev}
                        type="button"
                        onClick={() => setSymptomSeverity(item.key, sev)}
                        className={`py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                          active.severity === sev
                            ? sev === 'severe'
                              ? 'bg-[#C84E72] text-white'
                              : sev === 'moderate'
                                ? 'bg-[#E58AA3] text-[#1A0F14]'
                                : 'bg-[#F7B8CC] text-[#1A0F14]'
                            : 'bg-[#201922] border border-[#3B2E3D] text-[#CBBAC3]'
                        }`}
                      >
                        {sev}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#F7EEF2]">
            Daily Symptom Check-in
          </h1>
          <p className="mt-1 text-sm text-[#CBBAC3]">
            Skip anything you want—every field is optional and saved only to your chosen date.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="date"
            aria-label="Check-in date"
            value={selectedDate}
            max={todayISO}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="min-h-[44px] px-3.5 rounded-xl border border-[#3B2E3D] bg-[#201922] text-sm text-[#F7EEF2] tabular-nums"
          />
          <button
            type="button"
            onClick={() => setIsHiddenFromPartner((v) => !v)}
            className={`min-h-[44px] px-4 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
              isHiddenFromPartner
                ? 'border-[#CBBDF5] bg-[#2A233D] text-[#E5DDFB]'
                : 'border-[#3B2E3D] bg-[#201922] text-[#CBBAC3]'
            }`}
          >
            {isHiddenFromPartner ? (
              <>
                <EyeOff className="w-4 h-4" />
                Day hidden from partner
              </>
            ) : (
              <>
                <Eye className="w-4 h-4" />
                Follows sharing settings
              </>
            )}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}
      {statusMessage && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/50 px-4 py-3 text-sm text-emerald-200">
          {statusMessage}
        </div>
      )}

      {loading ? (
        <div className="rounded-[24px] border border-[#352936] bg-[#201922] p-10 text-center text-sm text-[#A894A0]">
          Loading check-in for {selectedDate}...
        </div>
      ) : (
        <>
          <div className="rounded-[24px] border border-[#352936] bg-[#201922] p-6 space-y-6">
            <h2 className="font-display text-xl font-semibold text-[#F7EEF2]">
              Menstrual Flow &amp; Comfort
            </h2>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div className="lg:col-span-5">
                <AnimatedFlowIndicator flowLevel={flowLevel || null} />
              </div>

              <div className="lg:col-span-7 space-y-4">
                <div>
                  <p className="text-xs font-semibold text-[#CBBAC3] mb-2">
                    Flow level (updates abstract liquid wave)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: '', label: 'None / Skip' },
                      { id: 'spotting', label: 'Spotting' },
                      { id: 'light', label: 'Light' },
                      { id: 'medium', label: 'Medium' },
                      { id: 'heavy', label: 'Heavy' },
                    ].map((opt) => (
                      <button
                        key={opt.id || 'none'}
                        type="button"
                        onClick={() => {
                          setFlowLevel(opt.id as FlowLevel | '');
                          if (opt.id && !bleedingIntensity) {
                            setBleedingIntensity(opt.id);
                          }
                        }}
                        className={`min-h-[40px] px-4 rounded-xl border text-xs font-semibold transition-colors ${
                          flowLevel === opt.id
                            ? 'border-[#D96885] bg-[#D96885] text-white'
                            : 'border-[#3B2E3D] bg-[#19131B] text-[#CBBAC3] hover:bg-[#2A202D]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold text-[#CBBAC3] mb-2">
                    Bleeding intensity &amp; spotting
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {['none', 'spotting', 'light', 'medium', 'heavy'].map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() =>
                          setBleedingIntensity(bleedingIntensity === lvl ? '' : lvl)
                        }
                        className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-medium capitalize ${
                          bleedingIntensity === lvl
                            ? 'border-[#F7B8CC] bg-[#36222E] text-[#F7B8CC]'
                            : 'border-[#3B2E3D] bg-[#19131B] text-[#A894A0]'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-semibold text-[#CBBAC3]">
                      Pain intensity (0–10)
                    </span>
                    <span className="text-xs font-mono font-semibold text-[#F7B8CC] tabular-nums">
                      {painIntensity === null ? 'Skipped' : `${painIntensity} / 10`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    value={painIntensity ?? 0}
                    onChange={(e) => setPainIntensity(Number(e.target.value))}
                    className="w-full accent-[#F7B8CC]"
                  />
                </div>
              </div>
            </div>
          </div>

          {renderSymptomGroup('Physical Symptoms', PHYSICAL_SYMPTOMS)}
          {renderSymptomGroup('Emotional Symptoms', EMOTIONAL_SYMPTOMS)}

          <div className="rounded-[24px] border border-[#352936] bg-[#201922] p-6 space-y-5">
            <h2 className="font-display text-xl font-semibold text-[#F7EEF2]">
              Daily Wellness &amp; Mood
            </h2>

            <div>
              <p className="text-xs font-semibold text-[#CBBAC3] mb-2">Overall mood</p>
              <div className="flex flex-wrap gap-2">
                {MOOD_OPTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setOverallMood(overallMood === m ? '' : m)}
                    className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold transition-colors ${
                      overallMood === m
                        ? 'border-[#F7B8CC] bg-[#36222E] text-[#F7B8CC]'
                        : 'border-[#3B2E3D] bg-[#19131B] text-[#CBBAC3]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#CBBAC3] mb-1.5">
                  Sleep quality
                </label>
                <select
                  value={sleepQuality}
                  onChange={(e) => setSleepQuality(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2]"
                >
                  <option value="">Skip</option>
                  <option value="poor">Poor</option>
                  <option value="fair">Fair</option>
                  <option value="good">Good</option>
                  <option value="great">Great</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#CBBAC3] mb-1.5">
                  Water intake (glasses)
                </label>
                <div className="flex items-center gap-2 min-h-[44px]">
                  <button
                    type="button"
                    onClick={() => setWaterIntake((v) => Math.max(0, v - 1))}
                    className="w-11 h-11 rounded-xl border border-[#3B2E3D] bg-[#19131B] text-base font-semibold text-[#F7EEF2]"
                  >
                    -
                  </button>
                  <span className="flex-1 text-center font-mono text-sm font-semibold tabular-nums text-[#A3CCF0]">
                    {waterIntake} glasses
                  </span>
                  <button
                    type="button"
                    onClick={() => setWaterIntake((v) => Math.min(16, v + 1))}
                    className="w-11 h-11 rounded-xl border border-[#3B2E3D] bg-[#19131B] text-base font-semibold text-[#F7EEF2]"
                  >
                    +
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#CBBAC3] mb-1.5">
                  Energy level
                </label>
                <select
                  value={energyLevel}
                  onChange={(e) => setEnergyLevel(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2]"
                >
                  <option value="">Skip</option>
                  <option value="low">Low</option>
                  <option value="moderate">Moderate</option>
                  <option value="high">High</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#CBBAC3] mb-1.5">
                  Physical activity
                </label>
                <select
                  value={physicalActivity}
                  onChange={(e) => setPhysicalActivity(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2]"
                >
                  <option value="">Skip</option>
                  <option value="rest">Rest day</option>
                  <option value="light">Light walk / stretch</option>
                  <option value="moderate">Moderate workout</option>
                  <option value="intense">Intense workout</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#CBBAC3] mb-1.5">
                Appetite
              </label>
              <div className="flex flex-wrap gap-2">
                {[
                  { id: '', label: 'Skip' },
                  { id: 'low', label: 'Low' },
                  { id: 'normal', label: 'Normal' },
                  { id: 'high', label: 'Hungrier than usual' },
                  { id: 'cravings', label: 'Strong cravings' },
                ].map((opt) => (
                  <button
                    key={opt.id || 'skip'}
                    type="button"
                    onClick={() => setAppetite(opt.id)}
                    className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold ${
                      appetite === opt.id
                        ? 'border-[#F7B8CC] bg-[#36222E] text-[#F7B8CC]'
                        : 'border-[#3B2E3D] bg-[#19131B] text-[#A894A0]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="personal-notes"
                  className="text-xs font-semibold text-[#CBBAC3]"
                >
                  Personal diary notes
                </label>
                <span className="flex items-center gap-1 text-xs text-[#A894A0]">
                  <Lock className="w-3.5 h-3.5" />
                  Private — never shared automatically
                </span>
              </div>
              <textarea
                id="personal-notes"
                rows={3}
                value={personalNotes}
                onChange={(e) => setPersonalNotes(e.target.value)}
                placeholder="Write anything on your mind today..."
                className="w-full p-3.5 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] placeholder:text-[#75646E] focus:outline-none focus:ring-2 focus:ring-[#F7B8CC]/40"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            {hasExistingRecord ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleDelete}
                className="min-h-[44px] px-4 rounded-xl border border-rose-500/30 bg-rose-950/40 hover:bg-rose-950/70 text-sm font-semibold text-rose-200 flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                Delete this day&apos;s record
              </button>
            ) : (
              <span />
            )}

            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="min-h-[46px] px-7 rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save check-in'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
