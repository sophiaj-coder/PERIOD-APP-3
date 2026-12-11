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
    <div className="min-h-screen bg-[#FFFDFB] flex items-center justify-center p-4 md:p-8">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 rounded-[28px] overflow-hidden border border-[#F0E1E6] bg-white shadow-[0_24px_60px_-24px_rgba(160,94,114,0.18)]">
        {/* Editorial Welcome Panel */}
        <div className="lg:col-span-6 bg-gradient-to-br from-[#FDE8EF] via-[#FFF9F2] to-[#EFEAFF] p-8 md:p-10 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3">
              <CatLogoMark className="w-10 h-10" />
              <span className="font-display text-2xl font-bold tracking-tight text-[#2E262B]">
                PURRiod
              </span>
            </div>
            <h1 className="mt-8 font-display text-3xl md:text-4xl font-semibold text-[#2E262B] leading-tight">
              Understand your cycle. Feel understood. Stay loved.
            </h1>
            <p className="mt-4 text-base text-[#5D4E56] leading-relaxed">
              A gentle cat-themed menstrual wellness diary with thoughtful cycle tracking,
              daily symptom check-ins, and privacy-first partner care.
            </p>
          </div>

          <div className="mt-8 rounded-2xl overflow-hidden border border-white/80 bg-white/90 aspect-[4/3]">
            <CatArtwork
              src={PARTNER_LOVE_CAT_IMAGE}
              alt="Two affectionate pastel kittens sitting together with tiny love notes"
              fallbackTitle="PURRiod Companions"
            />
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6E5F67]">
            <span>Private personal diary</span>
            <span aria-hidden="true">·</span>
            <span>Consent-first partner sharing</span>
            <span aria-hidden="true">·</span>
            <span>Real-time updates</span>
          </div>
        </div>

        {/* Auth Form Panel */}
        <div className="lg:col-span-6 p-8 md:p-10 flex flex-col justify-center">
          <div className="flex items-center gap-1 p-1 bg-[#F9F1F4] rounded-xl mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 py-2.5 px-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-white text-[#2E262B] shadow-sm'
                  : 'text-[#6E5F67] hover:text-[#2E262B]'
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
                  ? 'bg-white text-[#2E262B] shadow-sm'
                  : 'text-[#6E5F67] hover:text-[#2E262B]'
              }`}
            >
              Create account
            </button>
          </div>

          <h2 className="font-display text-2xl font-semibold text-[#2E262B]">
            {mode === 'login' && 'Welcome back'}
            {mode === 'signup' && 'Start your wellness diary'}
            {mode === 'forgot' && 'Reset your password'}
            {mode === 'reset' && 'Choose a new password'}
          </h2>
          <p className="mt-1 text-sm text-[#6E5F67]">
            {mode === 'login' && 'Sign in to access your cycle tracker or partner dashboard.'}
            {mode === 'signup' && 'Choose whether you are tracking your cycle or joining as a partner.'}
            {mode === 'forgot' && 'Enter your email address to receive a password reset code.'}
            {mode === 'reset' && 'Enter your reset code and a new password (8+ characters).'}
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              {error}
            </div>
          )}

          {infoMessage && (
            <div className="mt-4 rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900">
              <p>{infoMessage}</p>
              {generatedResetCode && (
                <p className="mt-2 font-mono text-xs bg-white/80 rounded-lg px-2.5 py-1.5 border border-violet-200 break-all">
                  Reset code: {generatedResetCode}
                </p>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {mode === 'signup' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#5D4E56] mb-1.5">
                    Account experience
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setRole('girl')}
                      className={`flex flex-col items-start p-3 rounded-xl border text-left transition-colors ${
                        role === 'girl'
                          ? 'border-[#D96885] bg-[#FDE8EF]/60 text-[#2E262B]'
                          : 'border-[#EDE1E6] bg-white text-[#6E5F67] hover:border-[#D96885]/50'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-sm font-semibold">
                        <Sparkles className="w-4 h-4 text-[#D96885]" />
                        Girl account
                      </span>
                      <span className="mt-0.5 text-xs text-[#6E5F67]">
                        Cycle tracker & diary
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRole('partner')}
                      className={`flex flex-col items-start p-3 rounded-xl border text-left transition-colors ${
                        role === 'partner'
                          ? 'border-[#5D8BB5] bg-[#E8F3FC]/70 text-[#2E262B]'
                          : 'border-[#EDE1E6] bg-white text-[#6E5F67] hover:border-[#5D8BB5]/50'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-sm font-semibold">
                        <Heart className="w-4 h-4 text-[#5D8BB5]" />
                        Partner account
                      </span>
                      <span className="mt-0.5 text-xs text-[#6E5F67]">
                        Care & shared updates
                      </span>
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="auth-name"
                    className="block text-xs font-semibold text-[#5D4E56] mb-1.5"
                  >
                    Your name
                  </label>
                  <div className="relative">
                    <UserRound className="w-4 h-4 text-[#9B8A93] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-name"
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder={role === 'girl' ? 'e.g. Maya' : 'e.g. Leo'}
                      className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-[#E6D9DE] bg-[#FFFDFB] text-sm text-[#2E262B] focus:outline-none focus:ring-2 focus:ring-[#D96885]/40 focus:border-[#D96885]"
                    />
                  </div>
                </div>
              </>
            )}

            {mode !== 'reset' && (
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-semibold text-[#5D4E56] mb-1.5"
                >
                  Email address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#9B8A93] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-[#E6D9DE] bg-[#FFFDFB] text-sm text-[#2E262B] focus:outline-none focus:ring-2 focus:ring-[#D96885]/40 focus:border-[#D96885]"
                  />
                </div>
              </div>
            )}

            {mode === 'reset' && (
              <div>
                <label
                  htmlFor="auth-reset-code"
                  className="block text-xs font-semibold text-[#5D4E56] mb-1.5"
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
                  className="w-full min-h-[44px] px-4 rounded-xl border border-[#E6D9DE] bg-[#FFFDFB] font-mono text-xs text-[#2E262B] focus:outline-none focus:ring-2 focus:ring-[#D96885]/40 focus:border-[#D96885]"
                />
              </div>
            )}

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-semibold text-[#5D4E56]"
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
                      className="text-xs font-medium text-[#B84967] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#9B8A93] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-[#E6D9DE] bg-[#FFFDFB] text-sm text-[#2E262B] focus:outline-none focus:ring-2 focus:ring-[#D96885]/40 focus:border-[#D96885]"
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
                className="w-full py-2 text-xs font-medium text-[#6E5F67] hover:text-[#2E262B]"
              >
                Back to sign in
              </button>
            )}
          </form>

          {(mode === 'login' || mode === 'signup') && (
            <>
              <div className="my-5 flex items-center gap-3 text-xs text-[#9B8A93]">
                <div className="h-px flex-1 bg-[#EFE3E6]" />
                <span>or continue with</span>
                <div className="h-px flex-1 bg-[#EFE3E6]" />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleGoogle}
                className="w-full min-h-[44px] rounded-xl border border-[#E6D9DE] bg-white hover:bg-[#FFF8FA] text-sm font-semibold text-[#2E262B] transition-colors flex items-center justify-center gap-2.5"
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
    <div className="min-h-screen bg-[#FFFDFB] flex items-center justify-center p-4 md:p-8">
      <div className="w-full max-w-2xl rounded-[28px] border border-[#F0E1E6] bg-white p-8 md:p-10 shadow-[0_24px_60px_-24px_rgba(160,94,114,0.16)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <CatLogoMark className="w-8 h-8" />
            <span className="font-display text-xl font-bold text-[#2E262B]">PURRiod</span>
          </div>
          <span className="text-xs font-medium text-[#7A6A72] tabular-nums">
            Step {step} of 2
          </span>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {error}
          </div>
        )}

        {step === 1 ? (
          <div className="mt-6">
            <h1 className="font-display text-3xl font-semibold text-[#2E262B]">
              Welcome! How will you use PURRiod?
            </h1>
            <p className="mt-2 text-sm text-[#6E5F67]">
              Each experience is tailored for privacy, comfort, and thoughtful care.
            </p>

            <div className="mt-6">
              <label
                htmlFor="onboard-name"
                className="block text-xs font-semibold text-[#5D4E56] mb-1.5"
              >
                Preferred name
              </label>
              <input
                id="onboard-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full min-h-[44px] px-4 rounded-xl border border-[#E6D9DE] bg-[#FFFDFB] text-sm text-[#2E262B] focus:outline-none focus:ring-2 focus:ring-[#D96885]/40"
              />
            </div>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setRole('girl')}
                className={`p-5 rounded-2xl border text-left transition-all ${
                  role === 'girl'
                    ? 'border-[#D96885] bg-[#FDE8EF]/60'
                    : 'border-[#EDE1E6] bg-white hover:border-[#D96885]/40'
                }`}
              >
                <p className="font-display text-lg font-semibold text-[#2E262B]">
                  Girl Account
                </p>
                <p className="mt-1.5 text-sm text-[#6E5F67] leading-relaxed">
                  Track your menstrual phases, log daily symptoms, explore insights, and decide
                  exactly what to share.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setRole('partner')}
                className={`p-5 rounded-2xl border text-left transition-all ${
                  role === 'partner'
                    ? 'border-[#5D8BB5] bg-[#E8F3FC]/70'
                    : 'border-[#EDE1E6] bg-white hover:border-[#5D8BB5]/40'
                }`}
              >
                <p className="font-display text-lg font-semibold text-[#2E262B]">
                  Partner Account
                </p>
                <p className="mt-1.5 text-sm text-[#6E5F67] leading-relaxed">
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
                <h1 className="font-display text-3xl font-semibold text-[#2E262B]">
                  Tell us about your recent cycle
                </h1>
                <p className="mt-2 text-sm text-[#6E5F67]">
                  You can skip any date or adjust these estimates anytime later.
                </p>

                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="onboard-start"
                      className="block text-xs font-semibold text-[#5D4E56] mb-1.5"
                    >
                      Last period start date
                    </label>
                    <input
                      id="onboard-start"
                      type="date"
                      value={lastStart}
                      onChange={(e) => setLastStart(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E6D9DE] bg-[#FFFDFB] text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="onboard-end"
                      className="block text-xs font-semibold text-[#5D4E56] mb-1.5"
                    >
                      Last period end date (optional)
                    </label>
                    <input
                      id="onboard-end"
                      type="date"
                      value={lastEnd}
                      onChange={(e) => setLastEnd(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E6D9DE] bg-[#FFFDFB] text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="onboard-clen"
                      className="block text-xs font-semibold text-[#5D4E56] mb-1.5"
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
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E6D9DE] bg-[#FFFDFB] text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="onboard-pdur"
                      className="block text-xs font-semibold text-[#5D4E56] mb-1.5"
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
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E6D9DE] bg-[#FFFDFB] text-sm tabular-nums"
                    />
                  </div>
                </div>

                <div className="mt-4">
                  <label className="block text-xs font-semibold text-[#5D4E56] mb-1.5">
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
                            ? 'border-[#D96885] bg-[#FDE8EF] text-[#2E262B]'
                            : 'border-[#EDE1E6] bg-white text-[#6E5F67]'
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
                <h1 className="font-display text-3xl font-semibold text-[#2E262B]">
                  Ready to connect with care
                </h1>
                <p className="mt-2 text-sm text-[#6E5F67] leading-relaxed">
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
                className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-[#6E5F67] hover:text-[#2E262B]"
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
