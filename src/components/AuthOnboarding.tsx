import { useState, type FormEvent } from 'react';
import { Calendar, Heart, KeyRound, Lock, Sparkles, UserRound } from 'lucide-react';
import { apiFetch, setInMemoryToken } from '../lib/api.ts';
import { CatArtwork, CatLogoMark, PARTNER_LOVE_CAT_IMAGE } from './CatAssets.tsx';

interface SpaceStatus {
  initialized: boolean;
  hasGirlPin: boolean;
}

export function SpaceEntryScreen({
  spaceStatus,
  onEntered,
}: {
  spaceStatus: SpaceStatus;
  onEntered: () => Promise<void>;
}) {
  const params =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  const initialPartnerMode =
    spaceStatus.initialized && (params.get('partner') === '1' || Boolean(params.get('code')));
  const initialCode = (params.get('code') ?? '').trim().toUpperCase();

  const [tab, setTab] = useState<'girl' | 'partner'>(initialPartnerMode ? 'partner' : 'girl');
  const [girlName, setGirlName] = useState('');
  const [girlPin, setGirlPin] = useState('');
  const [lastPeriodStart, setLastPeriodStart] = useState('');
  const [partnerCode, setPartnerCode] = useState(initialCode);
  const [partnerName, setPartnerName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFirstSetup(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const res = await apiFetch<{ sessionToken?: string }>('/api/space/setup-girl', {
        method: 'POST',
        body: JSON.stringify({
          displayName: girlName.trim(),
          lastPeriodStartDate: lastPeriodStart || null,
          timezone: tz,
        }),
      });
      if (res.sessionToken) setInMemoryToken(res.sessionToken);
      await onEntered();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open PURRiod.');
    } finally {
      setLoading(false);
    }
  }

  async function handleEnterGirl(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ sessionToken?: string }>('/api/space/enter-girl', {
        method: 'POST',
        body: JSON.stringify({
          name: girlName.trim(),
          ...(spaceStatus.hasGirlPin ? { pin: girlPin } : {}),
        }),
      });
      if (res.sessionToken) setInMemoryToken(res.sessionToken);
      await onEntered();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open diary.');
    } finally {
      setLoading(false);
    }
  }

  async function handleEnterPartner(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ sessionToken?: string }>('/api/space/enter-partner', {
        method: 'POST',
        body: JSON.stringify({
          code: partnerCode.trim().toUpperCase(),
          displayName: partnerName.trim() || undefined,
        }),
      });
      if (res.sessionToken) setInMemoryToken(res.sessionToken);
      // Remove query params from address bar cleanly after entering
      if (typeof window !== 'undefined' && window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }
      await onEntered();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify partner code.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#161117] flex items-center justify-center p-4 md:p-8">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-[28px] overflow-hidden border border-[#352936] bg-[#201922] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.65)]">
        {/* Left Welcome Panel */}
        <div className="lg:col-span-5 bg-gradient-to-br from-[#2B1D28] via-[#221A26] to-[#1C2230] p-8 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#352936]">
          <div>
            <div className="flex items-center gap-3">
              <CatLogoMark className="w-10 h-10" />
              <span className="font-display text-2xl font-bold tracking-tight text-[#F7EEF2]">
                PURRiod
              </span>
            </div>
            <h1 className="mt-7 font-display text-3xl font-semibold text-[#F7EEF2] leading-tight">
              Understand your cycle. Feel understood. Stay loved.
            </h1>
            <p className="mt-3 text-sm text-[#CBBAC3] leading-relaxed">
              A private menstrual wellness &amp; partner care space made exclusively for the
              two of you. No emails, no signups.
            </p>
          </div>

          <div className="mt-8 rounded-2xl border border-[#3D2E3F] bg-[#1A141C]/80 p-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl overflow-hidden border border-[#49374B] shrink-0">
                <CatArtwork
                  src={PARTNER_LOVE_CAT_IMAGE}
                  alt="PURRiod pastel kittens"
                  fallbackTitle="PURRiod"
                />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#F7EEF2]">Just for you two</p>
                <p className="text-xs text-[#A894A0]">Her diary + his partner code view</p>
              </div>
            </div>
            <ul className="space-y-1.5 text-xs text-[#CBBAC3] pt-2 border-t border-[#322634]">
              <li>Four-phase cycle tracking &amp; daily symptom check-ins</li>
              <li>Boyfriend joins only with her single-use partner code</li>
              <li>Instant privacy controls over every shared detail</li>
            </ul>
          </div>
        </div>

        {/* Right Entry Panel */}
        <div className="lg:col-span-7 p-8 md:p-10 flex flex-col justify-center bg-[#201922]">
          {!spaceStatus.initialized ? (
            <>
              <p className="text-xs font-semibold text-[#F7B8CC] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                First-time setup · For her
              </p>
              <h2 className="mt-2 font-display text-2xl md:text-3xl font-semibold text-[#F7EEF2]">
                What&apos;s your name?
              </h2>
              <p className="mt-1.5 text-sm text-[#CBBAC3]">
                Enter your name to open your private cycle diary. You&apos;ll get a secret
                partner code inside to share with him.
              </p>

              {error && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-rose-500/30 bg-rose-950/50 px-4 py-3 text-sm text-rose-200"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleFirstSetup} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="setup-girl-name"
                    className="block text-xs font-semibold text-[#CBBAC3] mb-1.5"
                  >
                    Your name
                  </label>
                  <div className="relative">
                    <UserRound className="w-4 h-4 text-[#9D8A94] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="setup-girl-name"
                      type="text"
                      required
                      autoFocus
                      value={girlName}
                      onChange={(e) => setGirlName(e.target.value)}
                      placeholder="e.g. Maya"
                      className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] placeholder:text-[#75646E] focus:outline-none focus:ring-2 focus:ring-[#F7B8CC]/40 focus:border-[#F7B8CC]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="setup-last-period"
                    className="block text-xs font-semibold text-[#CBBAC3] mb-1.5"
                  >
                    Last period start date <span className="font-normal text-[#8D7B85]">(optional)</span>
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-[#9D8A94] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="setup-last-period"
                      type="date"
                      value={lastPeriodStart}
                      onChange={(e) => setLastPeriodStart(e.target.value)}
                      className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#F7B8CC]/40 focus:border-[#F7B8CC]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[46px] rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white font-semibold text-sm transition-colors disabled:opacity-60"
                >
                  {loading ? 'Opening your diary...' : 'Open my PURRiod diary'}
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1 p-1 bg-[#161117] rounded-xl mb-6 border border-[#322634]">
                <button
                  type="button"
                  onClick={() => {
                    setTab('girl');
                    setError(null);
                  }}
                  className={`flex-1 py-2.5 px-3 rounded-lg text-sm font-semibold transition-colors flex items-center justify-center gap-2 whitespace-nowrap ${
                    tab === 'girl'
                      ? 'bg-[#36222E] text-[#F7B8CC]'
                      : 'text-[#A894A0] hover:text-[#F7EEF2]'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  Her Diary
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('partner');
                    setError(null);
                  }}
                  className={`flex-1 py-2.5 px-3 rounded-lg text-sm font-semibold transition-colors flex items-center justify-center gap-2 whitespace-nowrap ${
                    tab === 'partner'
                      ? 'bg-[#1F3145] text-[#A3CCF0]'
                      : 'text-[#A894A0] hover:text-[#F7EEF2]'
                  }`}
                >
                  <Heart className="w-4 h-4" />
                  Partner Access
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl border border-rose-500/30 bg-rose-950/50 px-4 py-3 text-sm text-rose-200"
                >
                  {error}
                </div>
              )}

              {tab === 'girl' ? (
                <>
                  <h2 className="font-display text-2xl font-semibold text-[#F7EEF2]">
                    Open your diary
                  </h2>
                  <p className="mt-1 text-sm text-[#CBBAC3]">
                    Enter your name to pick up right where you left off.
                  </p>

                  <form onSubmit={handleEnterGirl} className="mt-5 space-y-4">
                    <div>
                      <label
                        htmlFor="enter-girl-name"
                        className="block text-xs font-semibold text-[#CBBAC3] mb-1.5"
                      >
                        Your name
                      </label>
                      <div className="relative">
                        <UserRound className="w-4 h-4 text-[#9D8A94] absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="enter-girl-name"
                          type="text"
                          required
                          autoFocus
                          value={girlName}
                          onChange={(e) => setGirlName(e.target.value)}
                          placeholder="Enter your name"
                          className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] placeholder:text-[#75646E] focus:outline-none focus:ring-2 focus:ring-[#F7B8CC]/40 focus:border-[#F7B8CC]"
                        />
                      </div>
                    </div>

                    {spaceStatus.hasGirlPin && (
                      <div>
                        <label
                          htmlFor="enter-girl-pin"
                          className="block text-xs font-semibold text-[#CBBAC3] mb-1.5"
                        >
                          Diary PIN
                        </label>
                        <div className="relative">
                          <Lock className="w-4 h-4 text-[#9D8A94] absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            id="enter-girl-pin"
                            type="password"
                            required
                            value={girlPin}
                            onChange={(e) => setGirlPin(e.target.value)}
                            placeholder="Enter your diary PIN"
                            className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] placeholder:text-[#75646E] focus:outline-none focus:ring-2 focus:ring-[#F7B8CC]/40 focus:border-[#F7B8CC]"
                          />
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[46px] rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white font-semibold text-sm transition-colors disabled:opacity-60"
                    >
                      {loading ? 'Opening...' : 'Enter my diary'}
                    </button>
                  </form>
                </>
              ) : (
                <>
                  <h2 className="font-display text-2xl font-semibold text-[#EEF4FA]">
                    Enter her partner code 💗
                  </h2>
                  <p className="mt-1 text-sm text-[#B5C4D4]">
                    Ask her for the partner code from her PURRiod Profile &rarr; Partner Mode.
                  </p>

                  <form onSubmit={handleEnterPartner} className="mt-5 space-y-4">
                    <div>
                      <label
                        htmlFor="enter-partner-code"
                        className="block text-xs font-semibold text-[#B5C4D4] mb-1.5"
                      >
                        Partner code
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-[#8699AE] absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="enter-partner-code"
                          type="text"
                          required
                          autoFocus
                          value={partnerCode}
                          onChange={(e) => setPartnerCode(e.target.value.toUpperCase())}
                          placeholder="PURR-XXXX-XXXX"
                          className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-[#2D3B4D] bg-[#10151D] font-mono text-sm text-[#EEF4FA] uppercase tracking-wider placeholder:text-[#607387] focus:outline-none focus:ring-2 focus:ring-[#A3CCF0]/40 focus:border-[#A3CCF0]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="enter-partner-name"
                        className="block text-xs font-semibold text-[#B5C4D4] mb-1.5"
                      >
                        Your name <span className="font-normal text-[#6B7D91]">(optional)</span>
                      </label>
                      <div className="relative">
                        <UserRound className="w-4 h-4 text-[#8699AE] absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="enter-partner-name"
                          type="text"
                          value={partnerName}
                          onChange={(e) => setPartnerName(e.target.value)}
                          placeholder="e.g. Leo"
                          className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-[#2D3B4D] bg-[#10151D] text-sm text-[#EEF4FA] placeholder:text-[#607387] focus:outline-none focus:ring-2 focus:ring-[#A3CCF0]/40 focus:border-[#A3CCF0]"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[46px] rounded-xl bg-[#4E7EA6] hover:bg-[#3E6A8F] text-white font-semibold text-sm transition-colors disabled:opacity-60"
                    >
                      {loading ? 'Connecting...' : 'Open Partner Dashboard'}
                    </button>
                  </form>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
