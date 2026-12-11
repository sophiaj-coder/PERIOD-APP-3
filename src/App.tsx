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
import { SpaceEntryScreen } from './components/AuthOnboarding.tsx';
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

interface SpaceStatus {
  initialized: boolean;
  hasGirlPin: boolean;
}

interface MeResponse {
  user: { id: number; uid: string; role: UserRole; hasPin: boolean };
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
  const [spaceStatus, setSpaceStatus] = useState<SpaceStatus>({
    initialized: false,
    hasGirlPin: false,
  });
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

      if (meRes.user.role === 'girl') {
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
      try {
        const status = await apiFetch<SpaceStatus>('/api/space/status');
        setSpaceStatus(status);
      } catch {
        setSpaceStatus({ initialized: false, hasGirlPin: false });
      }
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    loadSessionAndData();
  }, [loadSessionAndData]);

  useEffect(() => {
    if (!me) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    function startPolling() {
      if (pollTimer || closed) return;
      pollTimer = setInterval(() => {
        if (document.visibilityState === 'visible') {
          setWsSignal((s) => s + 1);
        }
      }, 25000);
    }

    async function connectRealtime() {
      try {
        const health = await apiFetch<{ ok: boolean; realtime?: boolean }>('/api/health');
        if (closed) return;
        if (health.realtime === false) {
          startPolling();
          return;
        }
      } catch {
        if (!closed) startPolling();
        return;
      }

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
      ws.onerror = () => {
        startPolling();
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as { type?: string };
          if (msg.type && msg.type.startsWith('partner:')) {
            setWsSignal((s) => s + 1);
            if (msg.type === 'partner:checkin_updated') {
              sendBrowserNotification(
                'PURRiod Daily Update',
                'Your partner updated her shared check-in.',
              );
            } else if (msg.type === 'partner:status_changed') {
              sendBrowserNotification(
                'PURRiod Partner Update',
                'Your partner connection status has updated.',
              );
            }
          }
        } catch {
          // ignore malformed messages
        }
      };
    }

    connectRealtime();

    return () => {
      closed = true;
      if (pingTimer) clearInterval(pingTimer);
      if (pollTimer) clearInterval(pollTimer);
      ws?.close();
    };
  }, [me?.user.id]);

  useEffect(() => {
    if (wsSignal > 0 && me?.user.role === 'girl') {
      loadSessionAndData();
    }
  }, [wsSignal, me?.user.role, loadSessionAndData]);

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
    setMe(null);
    setCycleData(null);
    setCheckins([]);
    const status = await apiFetch<SpaceStatus>('/api/space/status').catch(() => ({
      initialized: false,
      hasGirlPin: false,
    }));
    setSpaceStatus(status);
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#161117] flex flex-col items-center justify-center gap-3">
        <CatLogoMark className="w-12 h-12" />
        <p className="font-display text-lg font-semibold text-[#F7EEF2]">
          Warming up PURRiod...
        </p>
      </div>
    );
  }

  if (!me) {
    return <SpaceEntryScreen spaceStatus={spaceStatus} onEntered={loadSessionAndData} />;
  }

  const isPartner = me.user.role === 'partner';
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

  const shellBg = isPartner ? 'bg-[#10151D]' : 'bg-[#161117]';
  const surfaceBg = isPartner ? 'bg-[#161D27]' : 'bg-[#1D161F]';
  const borderCol = isPartner ? 'border-[#273344]' : 'border-[#332735]';
  const accentBg = isPartner ? 'bg-[#1F3145]' : 'bg-[#36222E]';
  const accentText = isPartner ? 'text-[#A3CCF0]' : 'text-[#F7B8CC]';

  return (
    <div
      className={`min-h-screen ${shellBg} ${
        isPartner ? 'text-[#EEF4FA]' : 'text-[#F7EEF2]'
      } flex flex-col lg:flex-row`}
    >
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r ${borderCol} ${surfaceBg} px-5 py-6 justify-between`}
      >
        <div>
          <div className="flex items-center gap-2.5 px-2">
            <CatLogoMark className="w-9 h-9" />
            <span className="font-display text-2xl font-bold tracking-tight">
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
                          : 'text-[#9FB0C3] hover:bg-[#1C2533] hover:text-[#EEF4FA]'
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
                          : 'text-[#B5A1AC] hover:bg-[#281F2B] hover:text-[#F7EEF2]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {item.label}
                    </button>
                  );
                })}
          </nav>
        </div>

        <div className={`pt-4 border-t ${borderCol} px-2`}>
          <p className="text-xs font-semibold truncate">{me.profile.displayName}</p>
          <p
            className={`text-[11px] truncate ${
              isPartner ? 'text-[#8699AE]' : 'text-[#9D8A94]'
            }`}
          >
            {isPartner ? 'Partner Space' : 'Personal Diary'}
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        <header
          className={`sticky top-0 z-30 h-14 px-4 sm:px-8 border-b ${borderCol} ${surfaceBg}/90 backdrop-blur-md flex items-center justify-between gap-8`}
        >
          <div className="flex items-center gap-2.5 lg:hidden">
            <CatLogoMark className="w-7 h-7" />
            <span className="font-display text-lg font-bold whitespace-nowrap">
              PURRiod
            </span>
          </div>

          <span
            className={`hidden lg:inline text-xs font-medium whitespace-nowrap ${
              isPartner ? 'text-[#8699AE]' : 'text-[#9D8A94]'
            }`}
          >
            Understand your cycle. Feel understood. Stay loved.
          </span>

          <div className="relative flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={openNotifications}
              aria-label="Notifications"
              className={`min-h-[40px] px-3 rounded-xl border ${borderCol} ${
                isPartner
                  ? 'bg-[#1D2634] hover:bg-[#243042] text-[#EEF4FA]'
                  : 'bg-[#261D28] hover:bg-[#312534] text-[#F7EEF2]'
              } text-xs font-semibold flex items-center gap-2 whitespace-nowrap`}
            >
              <Bell className="w-4 h-4" />
              <span>Alerts</span>
              {me.unreadNotifications > 0 && (
                <span className={`font-mono text-[11px] tabular-nums ${accentText}`}>
                  ({me.unreadNotifications})
                </span>
              )}
            </button>

            {showNotifs && (
              <div
                className={`absolute right-0 top-12 w-80 max-w-[90vw] rounded-2xl border ${borderCol} ${
                  isPartner ? 'bg-[#18202B]' : 'bg-[#201922]'
                } shadow-2xl p-4 z-50 space-y-3`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Notifications</span>
                  <button
                    type="button"
                    onClick={markAllNotifsRead}
                    className={`text-xs font-semibold hover:underline ${accentText}`}
                  >
                    Mark all read
                  </button>
                </div>
                {notifList.length === 0 ? (
                  <p className="text-xs text-[#9D8A94] py-3">No notifications yet.</p>
                ) : (
                  <div className="space-y-2.5 max-h-64 overflow-y-auto">
                    {notifList.map((n) => (
                      <div
                        key={n.id}
                        className={`p-2.5 rounded-xl text-xs ${
                          n.isRead
                            ? isPartner
                              ? 'bg-[#141B25]'
                              : 'bg-[#19131B]'
                            : isPartner
                              ? 'bg-[#1F2F42]'
                              : 'bg-[#31212E]'
                        }`}
                      >
                        <p className="font-semibold">{n.title}</p>
                        <p className="mt-0.5 text-[#B5A1AC]">{n.message}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8 pb-24 lg:pb-10">
          {isPartner ? (
            <PartnerExperience
              activeTab={partnerTab}
              displayName={me.profile.displayName}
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
                  displayName={me.profile.displayName}
                  timezone={me.profile.timezone}
                  hasPin={me.user.hasPin}
                  wsSignal={wsSignal}
                  onProfileUpdated={loadSessionAndData}
                  onLogout={handleLogout}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 border-t ${borderCol} ${surfaceBg}/95 backdrop-blur-md grid grid-cols-5 items-center`}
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
                    active ? 'text-[#A3CCF0] font-semibold' : 'text-[#8699AE]'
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
                    active ? 'text-[#F7B8CC] font-semibold' : 'text-[#9D8A94]'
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
