import { useState, type FormEvent } from 'react';
import { Heart, Lock, Mail, Sparkles, UserRound } from 'lucide-react';
import { apiFetch, setInMemoryToken } from '../lib/api.ts';
import { signInWithGoogle } from '../lib/firebase.ts';
import { CatArtwork, CatLogoMark, PARTNER_LOVE_CAT_IMAGE } from './CatAssets.tsx';
import type { UserRole } from '../shared/cycleEngine.ts';

interface AuthResult {
  sessionToken?: string;
  user: { id: number; uid: string; email: string; authProvider: string };
  profile: {
    id: number;
    userId: number;
    role: UserRole | null;
    displayName: string;
    avatarCat: string;
    onboardingCompleted: boolean;
    timezone: string;
  };
}

export function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: () => Promise<void>;
}) {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('girl');
  const [resetToken, setResetToken] = useState('');
  const [generatedResetCode, setGeneratedResetCode] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<AuthResult>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        if (res.sessionToken) setInMemoryToken(res.sessionToken);
        await onAuthenticated();
      } else if (mode === 'signup') {
        const res = await apiFetch<AuthResult>('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({ email, password, displayName, role }),
        });
        if (res.sessionToken) setInMemoryToken(res.sessionToken);
        await onAuthenticated();
      } else if (mode === 'forgot') {
        const res = await apiFetch<{ message: string; resetToken?: string }>(
          '/api/auth/forgot-password',
          {
            method: 'POST',
            body: JSON.stringify({ email }),
          },
        );
        setInfoMessage(res.message);
        if (res.resetToken) {
          setGeneratedResetCode(res.resetToken);
          setResetToken(res.resetToken);
        }
        setMode('reset');
      } else if (mode === 'reset') {
        const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, newPassword: password }),
        });
        setInfoMessage(res.message);
        setGeneratedResetCode(null);
        setPassword('');
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setError(null);
    setLoading(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      setInMemoryToken(null);
      await apiFetch('/api/auth/firebase', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ displayName: cred.user.displayName ?? undefined }),
      });
      await onAuthenticated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Google sign-in could not be completed.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#161117] flex items-center justify-center p-4 md:p-8">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 rounded-[28px] overflow-hidden border border-[#352936] bg-[#201922] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.65)]">
        {/* Editorial Welcome Panel */}
        <div className="lg:col-span-6 bg-gradient-to-br from-[#2B1D28] via-[#221A26] to-[#1C2230] p-8 md:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#352936]">
          <div>
            <div className="flex items-center gap-3">
              <CatLogoMark className="w-10 h-10" />
              <span className="font-display text-2xl font-bold tracking-tight text-[#F7EEF2]">
                PURRiod
              </span>
            </div>
            <h1 className="mt-8 font-display text-3xl md:text-4xl font-semibold text-[#F7EEF2] leading-tight">
              Understand your cycle. Feel understood. Stay loved.
            </h1>
            <p className="mt-4 text-base text-[#CBBAC3] leading-relaxed">
              A gentle cat-themed menstrual wellness diary with thoughtful cycle tracking,
              daily symptom check-ins, and privacy-first partner care.
            </p>
          </div>

          <div className="mt-8 rounded-2xl border border-[#3D2E3F] bg-[#1A141C]/80 p-5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl overflow-hidden border border-[#49374B] shrink-0">
                <CatArtwork
                  src={PARTNER_LOVE_CAT_IMAGE}
                  alt="PURRiod pastel kittens"
                  fallbackTitle="PURRiod"
                />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#F7EEF2]">
                  Your gentle cycle &amp; care diary
                </p>
                <p className="text-xs text-[#A894A0]">
                  Designed for clarity, calm, and complete privacy
                </p>
              </div>
            </div>
            <ul className="space-y-1.5 text-xs text-[#CBBAC3] pt-2 border-t border-[#322634]">
              <li>Four-phase cycle estimates &amp; period history</li>
              <li>Categorized daily symptom &amp; flow check-ins</li>
              <li>Single-use partner invites with instant privacy toggles</li>
            </ul>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#A894A0]">
            <span>Private personal diary</span>
            <span aria-hidden="true">·</span>
            <span>Consent-first partner sharing</span>
            <span aria-hidden="true">·</span>
            <span>Real-time updates</span>
          </div>
        </div>

        {/* Auth Form Panel */}
        <div className="lg:col-span-6 p-8 md:p-10 flex flex-col justify-center bg-[#201922]">
          <div className="flex items-center gap-1 p-1 bg-[#161117] rounded-xl mb-6 border border-[#322634]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 py-2.5 px-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-[#2C222F] text-[#F7EEF2]'
                  : 'text-[#A894A0] hover:text-[#F7EEF2]'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`flex-1 py-2.5 px-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                mode === 'signup'
                  ? 'bg-[#2C222F] text-[#F7EEF2]'
                  : 'text-[#A894A0] hover:text-[#F7EEF2]'
              }`}
            >
              Create account
            </button>
          </div>

          <h2 className="font-display text-2xl font-semibold text-[#F7EEF2]">
            {mode === 'login' && 'Welcome back'}
            {mode === 'signup' && 'Start your wellness diary'}
            {mode === 'forgot' && 'Reset your password'}
            {mode === 'reset' && 'Choose a new password'}
          </h2>
          <p className="mt-1 text-sm text-[#CBBAC3]">
            {mode === 'login' && 'Sign in to access your cycle tracker or partner dashboard.'}
            {mode === 'signup' && 'Choose whether you are tracking your cycle or joining as a partner.'}
            {mode === 'forgot' && 'Enter your email address to receive a password reset code.'}
            {mode === 'reset' && 'Enter your reset code and a new password (8+ characters).'}
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-500/30 bg-rose-950/50 px-4 py-3 text-sm text-rose-200"
            >
              {error}
            </div>
          )}

          {infoMessage && (
            <div className="mt-4 rounded-xl border border-[#CBBDF5]/30 bg-[#272138] px-4 py-3 text-sm text-[#E2DAFA]">
              <p>{infoMessage}</p>
              {generatedResetCode && (
                <p className="mt-2 font-mono text-xs bg-[#161117] rounded-lg px-2.5 py-1.5 border border-[#44385D] break-all">
                  Reset code: {generatedResetCode}
                </p>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {mode === 'signup' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#CBBAC3] mb-1.5">
                    Account experience
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setRole('girl')}
                      className={`flex flex-col items-start p-3 rounded-xl border text-left transition-colors ${
                        role === 'girl'
                          ? 'border-[#F7B8CC] bg-[#36222E] text-[#F7EEF2]'
                          : 'border-[#372B39] bg-[#1A141C] text-[#A894A0] hover:border-[#F7B8CC]/50'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-sm font-semibold">
                        <Sparkles className="w-4 h-4 text-[#F7B8CC]" />
                        Girl account
                      </span>
                      <span className="mt-0.5 text-xs text-[#A894A0]">
                        Cycle tracker & diary
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRole('partner')}
                      className={`flex flex-col items-start p-3 rounded-xl border text-left transition-colors ${
                        role === 'partner'
                          ? 'border-[#A3CCF0] bg-[#1E2A38] text-[#EEF4FA]'
                          : 'border-[#372B39] bg-[#1A141C] text-[#A894A0] hover:border-[#A3CCF0]/50'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-sm font-semibold">
                        <Heart className="w-4 h-4 text-[#A3CCF0]" />
                        Partner account
                      </span>
                      <span className="mt-0.5 text-xs text-[#A894A0]">
                        Care & shared updates
                      </span>
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="auth-name"
                    className="block text-xs font-semibold text-[#CBBAC3] mb-1.5"
                  >
                    Your name
                  </label>
                  <div className="relative">
                    <UserRound className="w-4 h-4 text-[#9D8A94] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-name"
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder={role === 'girl' ? 'e.g. Maya' : 'e.g. Leo'}
                      className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] placeholder:text-[#75646E] focus:outline-none focus:ring-2 focus:ring-[#F7B8CC]/40 focus:border-[#F7B8CC]"
                    />
                  </div>
                </div>
              </>
            )}

            {mode !== 'reset' && (
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-semibold text-[#CBBAC3] mb-1.5"
                >
                  Email address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#9D8A94] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] placeholder:text-[#75646E] focus:outline-none focus:ring-2 focus:ring-[#F7B8CC]/40 focus:border-[#F7B8CC]"
                  />
                </div>
              </div>
            )}

            {mode === 'reset' && (
              <div>
                <label
                  htmlFor="auth-reset-code"
                  className="block text-xs font-semibold text-[#CBBAC3] mb-1.5"
                >
                  Reset code
                </label>
                <input
                  id="auth-reset-code"
                  type="text"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Paste reset code"
                  className="w-full min-h-[44px] px-4 rounded-xl border border-[#3B2E3D] bg-[#161117] font-mono text-xs text-[#F7EEF2] focus:outline-none focus:ring-2 focus:ring-[#F7B8CC]/40 focus:border-[#F7B8CC]"
                />
              </div>
            )}

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-semibold text-[#CBBAC3]"
                  >
                    {mode === 'reset' ? 'New password' : 'Password'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError(null);
                      }}
                      className="text-xs font-medium text-[#F7B8CC] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#9D8A94] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] placeholder:text-[#75646E] focus:outline-none focus:ring-2 focus:ring-[#F7B8CC]/40 focus:border-[#F7B8CC]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[46px] rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white font-semibold text-sm transition-colors disabled:opacity-60"
            >
              {loading
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Sign in'
                  : mode === 'signup'
                    ? 'Create account'
                    : mode === 'forgot'
                      ? 'Send reset code'
                      : 'Update password'}
            </button>

            {(mode === 'forgot' || mode === 'reset') && (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className="w-full py-2 text-xs font-medium text-[#A894A0] hover:text-[#F7EEF2]"
              >
                Back to sign in
              </button>
            )}
          </form>

          {(mode === 'login' || mode === 'signup') && (
            <>
              <div className="my-5 flex items-center gap-3 text-xs text-[#8D7B85]">
                <div className="h-px flex-1 bg-[#352936]" />
                <span>or continue with</span>
                <div className="h-px flex-1 bg-[#352936]" />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleGoogle}
                className="w-full min-h-[44px] rounded-xl border border-[#3B2E3D] bg-[#1A141C] hover:bg-[#2A212D] text-sm font-semibold text-[#F7EEF2] transition-colors flex items-center justify-center gap-2.5"
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
                  />
                </svg>
                Continue with Google
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function OnboardingFlow({
  initialName,
  initialRole,
  onComplete,
}: {
  initialName: string;
  initialRole: UserRole | null;
  onComplete: () => Promise<void>;
}) {
  const [step, setStep] = useState<1 | 2>(initialRole ? 2 : 1);
  const [role, setRole] = useState<UserRole>(initialRole ?? 'girl');
  const [displayName, setDisplayName] = useState(initialName);
  const [lastStart, setLastStart] = useState('');
  const [lastEnd, setLastEnd] = useState('');
  const [cycleLength, setCycleLength] = useState(28);
  const [periodDuration, setPeriodDuration] = useState(5);
  const [regularity, setRegularity] = useState<'regular' | 'somewhat_irregular' | 'irregular'>('regular');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFinish(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      await apiFetch('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({
          displayName: displayName.trim() || 'Kitty Friend',
          role,
          timezone: tz,
          onboardingCompleted: true,
        }),
      });

      if (role === 'girl') {
        await apiFetch('/api/cycle/settings', {
          method: 'PUT',
          body: JSON.stringify({
            lastPeriodStartDate: lastStart || null,
            lastPeriodEndDate: lastEnd || null,
            averageCycleLength: cycleLength,
            averagePeriodDuration: periodDuration,
            cycleRegularity: regularity,
          }),
        });
      }

      await onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save onboarding.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#161117] flex items-center justify-center p-4 md:p-8">
      <div className="w-full max-w-2xl rounded-[28px] border border-[#352936] bg-[#201922] p-8 md:p-10 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.6)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <CatLogoMark className="w-8 h-8" />
            <span className="font-display text-xl font-bold text-[#F7EEF2]">PURRiod</span>
          </div>
          <span className="text-xs font-medium text-[#A894A0] tabular-nums">
            Step {step} of 2
          </span>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {step === 1 ? (
          <div className="mt-6">
            <h1 className="font-display text-3xl font-semibold text-[#F7EEF2]">
              Welcome! How will you use PURRiod?
            </h1>
            <p className="mt-2 text-sm text-[#CBBAC3]">
              Each experience is tailored for privacy, comfort, and thoughtful care.
            </p>

            <div className="mt-6">
              <label
                htmlFor="onboard-name"
                className="block text-xs font-semibold text-[#CBBAC3] mb-1.5"
              >
                Preferred name
              </label>
              <input
                id="onboard-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full min-h-[44px] px-4 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] focus:outline-none focus:ring-2 focus:ring-[#F7B8CC]/40"
              />
            </div>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setRole('girl')}
                className={`p-5 rounded-2xl border text-left transition-all ${
                  role === 'girl'
                    ? 'border-[#F7B8CC] bg-[#33212D]'
                    : 'border-[#372B39] bg-[#1A141C] hover:border-[#F7B8CC]/40'
                }`}
              >
                <p className="font-display text-lg font-semibold text-[#F7EEF2]">
                  Girl Account
                </p>
                <p className="mt-1.5 text-sm text-[#CBBAC3] leading-relaxed">
                  Track your menstrual phases, log daily symptoms, explore insights, and decide
                  exactly what to share.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setRole('partner')}
                className={`p-5 rounded-2xl border text-left transition-all ${
                  role === 'partner'
                    ? 'border-[#A3CCF0] bg-[#1D2835]'
                    : 'border-[#372B39] bg-[#1A141C] hover:border-[#A3CCF0]/40'
                }`}
              >
                <p className="font-display text-lg font-semibold text-[#EEF4FA]">
                  Partner Account
                </p>
                <p className="mt-1.5 text-sm text-[#B5C4D4] leading-relaxed">
                  Connect using her invitation code to understand her cycle, view shared updates,
                  and send love notes.
                </p>
              </button>
            </div>

            <div className="mt-8 flex justify-end">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="min-h-[44px] px-6 rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white text-sm font-semibold transition-colors"
              >
                Continue
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleFinish} className="mt-6">
            {role === 'girl' ? (
              <>
                <h1 className="font-display text-3xl font-semibold text-[#F7EEF2]">
                  Tell us about your recent cycle
                </h1>
                <p className="mt-2 text-sm text-[#CBBAC3]">
                  You can skip any date or adjust these estimates anytime later.
                </p>

                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="onboard-start"
                      className="block text-xs font-semibold text-[#CBBAC3] mb-1.5"
                    >
                      Last period start date
                    </label>
                    <input
                      id="onboard-start"
                      type="date"
                      value={lastStart}
                      onChange={(e) => setLastStart(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="onboard-end"
                      className="block text-xs font-semibold text-[#CBBAC3] mb-1.5"
                    >
                      Last period end date (optional)
                    </label>
                    <input
                      id="onboard-end"
                      type="date"
                      value={lastEnd}
                      onChange={(e) => setLastEnd(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="onboard-clen"
                      className="block text-xs font-semibold text-[#CBBAC3] mb-1.5"
                    >
                      Average cycle length (days)
                    </label>
                    <input
                      id="onboard-clen"
                      type="number"
                      min={18}
                      max={55}
                      value={cycleLength}
                      onChange={(e) => setCycleLength(Number(e.target.value))}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="onboard-pdur"
                      className="block text-xs font-semibold text-[#CBBAC3] mb-1.5"
                    >
                      Average period duration (days)
                    </label>
                    <input
                      id="onboard-pdur"
                      type="number"
                      min={1}
                      max={14}
                      value={periodDuration}
                      onChange={(e) => setPeriodDuration(Number(e.target.value))}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#3B2E3D] bg-[#161117] text-sm text-[#F7EEF2] tabular-nums"
                    />
                  </div>
                </div>

                <div className="mt-4">
                  <label className="block text-xs font-semibold text-[#CBBAC3] mb-1.5">
                    Cycle regularity
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'regular', label: 'Regular' },
                      { id: 'somewhat_irregular', label: 'Somewhat irregular' },
                      { id: 'irregular', label: 'Irregular' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setRegularity(
                            opt.id as 'regular' | 'somewhat_irregular' | 'irregular',
                          )
                        }
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                          regularity === opt.id
                            ? 'border-[#F7B8CC] bg-[#36222E] text-[#F7EEF2]'
                            : 'border-[#372B39] bg-[#1A141C] text-[#A894A0]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <>
                <h1 className="font-display text-3xl font-semibold text-[#EEF4FA]">
                  Ready to connect with care
                </h1>
                <p className="mt-2 text-sm text-[#B5C4D4] leading-relaxed">
                  Once inside your Partner Dashboard, enter the single-use invitation code
                  she shares with you from her Partner Mode tab. You will only see what she
                  explicitly chooses to share.
                </p>
              </>
            )}

            <div className="mt-8 flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-[#A894A0] hover:text-[#F7EEF2]"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-6 rounded-xl bg-[#D96885] hover:bg-[#B84967] text-white text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Open my dashboard'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
