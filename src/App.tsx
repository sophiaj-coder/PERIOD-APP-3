import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Calendar,
  Heart,
  Home,
  Mail,
  Moon,
  NotebookPen,
  Settings,
  UserRound,
} from 'lucide-react';
import {
  apiFetch,
  getActiveAuthToken,
  sendBrowserNotification,
  setInMemoryToken,
} from './lib/api.ts';
import { auth, logOutFirebase } from './lib/firebase.ts';
import { AuthScreen, OnboardingFlow } from './components/AuthOnboarding.tsx';
import { CalendarView, InsightsView } from './components/CalendarInsightsView.tsx';
import { CatLogoMark } from './components/CatAssets.tsx';
import { DailyCheckinView } from './components/DailyCheckinView.tsx';
import { GirlDashboard, type CheckinItem } from './components/GirlDashboard.tsx';
import { GirlProfileAndPartnerMode } from './components/GirlProfileAndPartnerMode.tsx';
import { PartnerExperience, type PartnerTab } from './components/PartnerExperience.tsx';
import {
  getTodayISO,
  type CalculatedCycleState,
  type CycleSettingsInput,
  type PeriodRecordInput,
  type UserRole,
} from './shared/cycleEngine.ts';

type GirlTab = 'home' | 'calendar' | 'checkin' | 'insights' | 'profile';

interface MeResponse {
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
  cycleSettings: CycleSettingsInput | null;
  unreadNotifications: number;
}

interface CycleResponse {
  settings: CycleSettingsInput | null;
  periodRecords: PeriodRecordInput[];
  cycleState: CalculatedCycleState;
}

interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [cycleData, setCycleData] = useState<CycleResponse | null>(null);
  const [checkins, setCheckins] = useState<CheckinItem[]>([]);

  const [girlTab, setGirlTab] = useState<GirlTab>('home');
  const [checkinDate, setCheckinDate] = useState<string | undefined>(undefined);
  const [partnerTab, setPartnerTab] = useState<PartnerTab>('home');

  const [wsSignal, setWsSignal] = useState(0);
  const [showNotifs, setShowNotifs] = useState(false);
  const [notifList, setNotifList] = useState<NotificationItem[]>([]);

  const loadSessionAndData = useCallback(async () => {
    try {
      const meRes = await apiFetch<MeResponse>('/api/me');
      setMe(meRes);

      if (meRes.profile.onboardingCompleted && meRes.profile.role === 'girl') {
        const [cRes, ciRes] = await Promise.all([
          apiFetch<CycleResponse>('/api/cycle'),
          apiFetch<{ checkins: CheckinItem[] }>('/api/checkins'),
        ]);
        setCycleData(cRes);
        setCheckins(ciRes.checkins);
      }
    } catch {
      setMe(null);
      setCycleData(null);
      setCheckins([]);
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const unsub = auth.onAuthStateChanged(async () => {
      if (mounted) {
        await loadSessionAndData();
      }
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, [loadSessionAndData]);

  // Real-time WebSocket connection when authenticated
  useEffect(() => {
    if (!me) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    async function connectWs() {
      const token = await getActiveAuthToken();
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      ws.onopen = () => {
        if (token) {
          ws?.send(JSON.stringify({ type: 'auth', token }));
        }
        pingTimer = setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as { type?: string };
          if (msg.type && msg.type.startsWith('partner:')) {
            setWsSignal((s) => s + 1);
            if (msg.type === 'partner:request_received') {
              sendBrowserNotification(
                'PURRiod Partner Request',
                'Someone entered your invitation code and is waiting for your approval.',
              );
            } else if (msg.type === 'partner:checkin_updated') {
              sendBrowserNotification(
                'PURRiod Daily Update',
                'Your partner updated her shared check-in.',
              );
            } else if (msg.type === 'partner:status_changed') {
              sendBrowserNotification(
                'PURRiod Connection Update',
                'Your partner connection status has changed.',
              );
            }
          }
        } catch {
          // ignore malformed messages
        }
      };
    }

    connectWs();

    return () => {
      closed = true;
      if (pingTimer) clearInterval(pingTimer);
      ws?.close();
    };
  }, [me?.user.id]);

  // Refresh Girl data when wsSignal bumps
  useEffect(() => {
    if (wsSignal > 0 && me?.profile.role === 'girl') {
      loadSessionAndData();
    }
  }, [wsSignal, me?.profile.role, loadSessionAndData]);

  async function openNotifications() {
    const next = !showNotifs;
    setShowNotifs(next);
    if (next) {
      const res = await apiFetch<{ notifications: NotificationItem[] }>('/api/notifications');
      setNotifList(res.notifications);
    }
  }

  async function markAllNotifsRead() {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    setNotifList((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setMe((prev) => (prev ? { ...prev, unreadNotifications: 0 } : prev));
  }

  async function handleLogout() {
    setInMemoryToken(null);
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    await logOutFirebase().catch(() => undefined);
    setMe(null);
    setCycleData(null);
    setCheckins([]);
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#FFFDFB] flex flex-col items-center justify-center gap-3">
        <CatLogoMark className="w-12 h-12" />
        <p className="font-display text-lg font-semibold text-[#2E262B]">
          Warming up PURRiod...
        </p>
      </div>
    );
  }

  if (!me) {
    return <AuthScreen onAuthenticated={loadSessionAndData} />;
  }

  if (!me.profile.onboardingCompleted || !me.profile.role) {
    return (
      <OnboardingFlow
        initialName={me.profile.displayName}
        initialRole={me.profile.role}
        onComplete={loadSessionAndData}
      />
    );
  }

  const isPartner = me.profile.role === 'partner';
  const todayISO = getTodayISO(me.profile.timezone);
  const todayCheckin = checkins.find((c) => c.entryDate === todayISO) ?? null;

  const girlNavItems: Array<{ id: GirlTab; label: string; icon: typeof Home }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'calendar', label: 'Calendar', icon: Calendar },
    { id: 'checkin', label: 'Check-in', icon: NotebookPen },
    { id: 'insights', label: 'Insights', icon: BarChart3 },
    { id: 'profile', label: 'Profile', icon: UserRound },
  ];

  const partnerNavItems: Array<{ id: PartnerTab; label: string; icon: typeof Home }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'cycle', label: 'Her Cycle', icon: Moon },
    { id: 'updates', label: 'Daily Updates', icon: Heart },
    { id: 'lovenotes', label: 'Love Notes', icon: Mail },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const accentBg = isPartner ? 'bg-[#E8F3FC]' : 'bg-[#FDE8EF]';
  const accentText = isPartner ? 'text-[#355E82]' : 'text-[#8F3954]';
  const shellBg = isPartner ? 'bg-[#FAFCFF]' : 'bg-[#FFFDFB]';
  const borderCol = isPartner ? 'border-[#DCE7F2]' : 'border-[#EFE1E6]';

  return (
    <div className={`min-h-screen ${shellBg} text-[#2E262B] flex flex-col lg:flex-row`}>
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r ${borderCol} bg-white px-5 py-6 justify-between`}
      >
        <div>
          <div className="flex items-center gap-2.5 px-2">
            <CatLogoMark className="w-9 h-9" />
            <span className="font-display text-2xl font-bold tracking-tight text-[#2E262B]">
              PURRiod
            </span>
          </div>

          <nav className="mt-8 space-y-1.5" aria-label="Primary navigation">
            {isPartner
              ? partnerNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = partnerTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPartnerTab(item.id)}
                      className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? `${accentBg} ${accentText}`
                          : 'text-[#5A6877] hover:bg-[#F5F9FD] hover:text-[#242F3B]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {item.label}
                    </button>
                  );
                })
              : girlNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = girlTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.id === 'checkin') setCheckinDate(undefined);
                        setGirlTab(item.id);
                      }}
                      className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? `${accentBg} ${accentText}`
                          : 'text-[#6E5F67] hover:bg-[#FFF5F8] hover:text-[#2E262B]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {item.label}
                    </button>
                  );
                })}
          </nav>
        </div>

        <div className="pt-4 border-t border-[#F4EAEE] px-2">
          <p className="text-xs font-semibold text-[#2E262B] truncate">
            {me.profile.displayName}
          </p>
          <p className="text-[11px] text-[#7A6A72] truncate">
            {isPartner ? 'Partner Account' : 'Girl Account'} · {me.user.email}
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* Top Bar (3-zone contract: Brand/Context | Spacer | Notification action) */}
        <header
          className={`sticky top-0 z-30 h-14 px-4 sm:px-8 border-b ${borderCol} bg-white/90 backdrop-blur-md flex items-center justify-between gap-8`}
        >
          <div className="flex items-center gap-2.5 lg:hidden">
            <CatLogoMark className="w-7 h-7" />
            <span className="font-display text-lg font-bold text-[#2E262B] whitespace-nowrap">
              PURRiod
            </span>
          </div>

          <span className="hidden lg:inline text-xs font-medium text-[#7A6A72] whitespace-nowrap">
            Understand your cycle. Feel understood. Stay loved.
          </span>

          <div className="relative flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={openNotifications}
              aria-label="Notifications"
              className="min-h-[40px] px-3 rounded-xl border border-[#EDE1E6] bg-white hover:bg-[#FFF8FA] text-xs font-semibold text-[#2E262B] flex items-center gap-2 whitespace-nowrap"
            >
              <Bell className="w-4 h-4" />
              <span>Alerts</span>
              {me.unreadNotifications > 0 && (
                <span className="font-mono text-[11px] text-[#B84967] tabular-nums">
                  ({me.unreadNotifications})
                </span>
              )}
            </button>

            {showNotifs && (
              <div className="absolute right-0 top-12 w-80 max-w-[90vw] rounded-2xl border border-[#EFE1E6] bg-white shadow-xl p-4 z-50 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#2E262B]">
                    Notifications
                  </span>
                  <button
                    type="button"
                    onClick={markAllNotifsRead}
                    className="text-xs font-semibold text-[#B84967] hover:underline"
                  >
                    Mark all read
                  </button>
                </div>
                {notifList.length === 0 ? (
                  <p className="text-xs text-[#7A6A72] py-3">
                    No notifications yet.
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-64 overflow-y-auto">
                    {notifList.map((n) => (
                      <div
                        key={n.id}
                        className={`p-2.5 rounded-xl text-xs ${
                          n.isRead ? 'bg-[#FFFDFB]' : 'bg-[#FFF5F8]'
                        }`}
                      >
                        <p className="font-semibold text-[#2E262B]">{n.title}</p>
                        <p className="mt-0.5 text-[#6E5F67]">{n.message}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8 pb-24 lg:pb-10">
          {isPartner ? (
            <PartnerExperience
              activeTab={partnerTab}
              userEmail={me.user.email}
              displayName={me.profile.displayName}
              authProvider={me.user.authProvider}
              wsSignal={wsSignal}
              onNavigate={setPartnerTab}
              onProfileUpdated={loadSessionAndData}
              onLogout={handleLogout}
            />
          ) : (
            <>
              {girlTab === 'home' && cycleData && (
                <GirlDashboard
                  displayName={me.profile.displayName}
                  timezone={me.profile.timezone}
                  cycleSettings={cycleData.settings}
                  periodRecords={cycleData.periodRecords}
                  cycleState={cycleData.cycleState}
                  todayCheckin={todayCheckin}
                  recentCheckins={checkins}
                  onRefresh={loadSessionAndData}
                  onNavigate={(tab) => {
                    if (tab === 'checkin') setCheckinDate(undefined);
                    setGirlTab(tab);
                  }}
                  onOpenPartnerMode={() => setGirlTab('profile')}
                />
              )}

              {girlTab === 'calendar' && cycleData && (
                <CalendarView
                  timezone={me.profile.timezone}
                  cycleSettings={cycleData.settings}
                  periodRecords={cycleData.periodRecords}
                  checkins={checkins}
                  onSelectDateForCheckin={(date) => {
                    setCheckinDate(date);
                    setGirlTab('checkin');
                  }}
                  onRefresh={loadSessionAndData}
                />
              )}

              {girlTab === 'checkin' && (
                <DailyCheckinView
                  timezone={me.profile.timezone}
                  initialDate={checkinDate}
                  onSaved={loadSessionAndData}
                />
              )}

              {girlTab === 'insights' && <InsightsView checkins={checkins} />}

              {girlTab === 'profile' && (
                <GirlProfileAndPartnerMode
                  userEmail={me.user.email}
                  displayName={me.profile.displayName}
                  timezone={me.profile.timezone}
                  authProvider={me.user.authProvider}
                  wsSignal={wsSignal}
                  onProfileUpdated={loadSessionAndData}
                  onLogout={handleLogout}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (5 tabs, compact height <= 15% cap) */}
      <nav
        aria-label="Mobile navigation"
        className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 border-t ${borderCol} bg-white/95 backdrop-blur-md grid grid-cols-5 items-center`}
      >
        {isPartner
          ? partnerNavItems.map((item) => {
              const Icon = item.icon;
              const active = partnerTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPartnerTab(item.id)}
                  className={`h-full flex flex-col items-center justify-center gap-0.5 px-1 ${
                    active ? 'text-[#4E7EA6] font-semibold' : 'text-[#6D7A88]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] leading-tight truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              );
            })
          : girlNavItems.map((item) => {
              const Icon = item.icon;
              const active = girlTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'checkin') setCheckinDate(undefined);
                    setGirlTab(item.id);
                  }}
                  className={`h-full flex flex-col items-center justify-center gap-0.5 px-1 ${
                    active ? 'text-[#B84967] font-semibold' : 'text-[#7A6A72]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] leading-tight truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              );
            })}
      </nav>
    </div>
  );
}
