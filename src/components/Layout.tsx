import React, { useState } from 'react';
import {
  Sparkles,
  BookOpen,
  Zap,
  MessageCircle,
  BarChart3,
  Flame,
  Settings,
  LogIn,
  LogOut,
  X,
  Check,
  Cloud,
  CloudOff,
  HardDrive,
  Volume2,
  Target,
  Bell,
} from 'lucide-react';
import { TabId, UserProfile } from '../types';
import { isFirebaseConfigured } from '../services/storage';
import { getSpeechRate, setSpeechRate, speakText } from '../utils/speech';
import { PWAInstallButton } from './PWAInstallButton';

interface LayoutProps {
  activeTab: TabId;
  onChangeTab: (tab: TabId) => void;
  profile: UserProfile;
  storageMode: 'firebase' | 'local';
  connectionState: 'connected' | 'offline';
  onGoogleSignIn: () => void;
  onSignOut: () => void;
  onUpdateDailyGoal: (goal: number) => Promise<void>;
  urgentReminderCount?: number;
  onOpenReminders?: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: TabId; label: string; subLabel: string; icon: React.ElementType }> = [
  { id: 'today', label: 'Today', subLabel: 'Học hôm nay', icon: Sparkles },
  { id: 'vocab', label: 'Vocab Bank', subLabel: 'Kho từ', icon: BookOpen },
  { id: 'reflex', label: 'Reflex', subLabel: 'Phản xạ', icon: Zap },
  { id: 'roleplay', label: 'Roleplay', subLabel: 'Thực chiến', icon: MessageCircle },
  { id: 'stats', label: 'Stats', subLabel: 'Thống kê', icon: BarChart3 },
];

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onChangeTab,
  profile,
  storageMode,
  connectionState,
  onGoogleSignIn,
  onSignOut,
  onUpdateDailyGoal,
  urgentReminderCount = 0,
  onOpenReminders,
  children,
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [speechRateInput, setSpeechRateInput] = useState<number>(() => getSpeechRate());
  const [dailyGoalInput, setDailyGoalInput] = useState<number>(profile.dailyGoal);
  const [savedNotice, setSavedNotice] = useState(false);

  const openSettings = () => {
    setDailyGoalInput(profile.dailyGoal);
    setSpeechRateInput(getSpeechRate());
    setSettingsOpen(true);
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSpeechRate(speechRateInput);
    if (dailyGoalInput !== profile.dailyGoal) {
      await onUpdateDailyGoal(dailyGoalInput);
    }
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1600);
  };

  return (
    <div className="min-h-screen bg-pastel-mesh flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-64 md:fixed md:inset-y-0 p-4 z-30">
        <div className="surface-card flex-1 flex flex-col justify-between p-4">
          <div>
            {/* Brand */}
            <div className="flex items-center gap-3 px-2 py-2 mb-6">
              <img
                src="/pwa-192x192.png"
                alt="IELTS Learning Vocabulary"
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-xl shadow-sm shrink-0"
              />
              <div className="min-w-0">
                <span className="block font-extrabold text-[15px] leading-tight tracking-tight text-slate-900">
                  IELTS Learning
                </span>
                <span className="block text-xs font-bold tracking-tight text-indigo-600 mt-0.5">
                  Vocabulary
                </span>
              </div>
            </div>

            {/* Navigation */}
            <nav className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => onChangeTab(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-colors duration-150 text-left ${
                      active
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                    }`}
                  >
                    <Icon
                      className={`w-4.5 h-4.5 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold leading-tight whitespace-nowrap">
                        {item.label}
                      </div>
                      <div
                        className={`text-xs leading-tight mt-0.5 ${
                          active ? 'text-indigo-100' : 'text-slate-400'
                        }`}
                      >
                        {item.subLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Bottom Profile & Sync */}
          <div className="space-y-3 pt-4 border-t border-slate-100">
            <PWAInstallButton variant="sidebar" />
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-amber-50/90 text-amber-800">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Flame className="w-4 h-4 fill-amber-500 text-amber-500" />
                <span>Streak</span>
              </div>
              <span className="text-sm font-bold font-mono tabular-nums">
                {profile.streakCount} {profile.streakCount === 1 ? 'day' : 'days'}
              </span>
            </div>

            <div className="flex items-center justify-between px-2 py-1">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800 truncate">
                  {profile.displayName}
                </p>
                <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                  {connectionState === 'offline' ? (
                    <>
                      <CloudOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>Offline</span>
                    </>
                  ) : storageMode === 'firebase' ? (
                    <>
                      <Cloud className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Live Cloud Sync</span>
                    </>
                  ) : (
                    <>
                      <HardDrive className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>Local Guest</span>
                    </>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {onOpenReminders && (
                  <button
                    onClick={onOpenReminders}
                    title="Lịch nhắc học & Thông báo"
                    aria-label="Lịch nhắc học và Thông báo"
                    className="relative p-2 rounded-xl text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition"
                  >
                    <Bell className="w-4 h-4" />
                    {urgentReminderCount > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center leading-none">
                        {urgentReminderCount > 9 ? '9+' : urgentReminderCount}
                      </span>
                    )}
                  </button>
                )}
                <button
                  onClick={openSettings}
                  title="Preferences & Account"
                  aria-label="Preferences and Account"
                  className="p-2 rounded-xl text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition"
                >
                  <Settings className="w-4 h-4" />
                </button>
                {isFirebaseConfigured &&
                  (storageMode === 'firebase' ? (
                    <button
                      onClick={onSignOut}
                      title="Sign out"
                      aria-label="Sign out"
                      className="p-2 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition"
                    >
                      <LogOut className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      onClick={onGoogleSignIn}
                      title="Sign in with Google"
                      aria-label="Sign in with Google"
                      className="p-2 rounded-xl text-indigo-600 hover:bg-indigo-50 transition"
                    >
                      <LogIn className="w-4 h-4" />
                    </button>
                  ))}
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Header */}
      <header className="md:hidden sticky top-0 z-20 px-4 py-3 bg-slate-50/85 backdrop-blur-md flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/pwa-192x192.png"
            alt="IELTS Learning Vocabulary"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-lg shadow-xs shrink-0"
          />
          <span className="font-extrabold text-sm text-slate-900 tracking-tight truncate">
            IELTS Learning Vocabulary
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton variant="compact" />
          <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 font-mono tabular-nums">
            <Flame className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
            {profile.streakCount}d
          </span>
          {onOpenReminders && (
            <button
              onClick={onOpenReminders}
              aria-label="Lịch nhắc học và Thông báo"
              className="relative p-2 rounded-xl text-slate-600 hover:text-indigo-600 hover:bg-white transition"
            >
              <Bell className="w-4 h-4" />
              {urgentReminderCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center leading-none">
                  {urgentReminderCount > 9 ? '9+' : urgentReminderCount}
                </span>
              )}
            </button>
          )}
          <button
            onClick={openSettings}
            aria-label="Open preferences"
            className="p-2 rounded-xl text-slate-600 hover:text-indigo-600 hover:bg-white transition"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 md:pl-64 pb-24 md:pb-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 py-6 md:py-9">
          {connectionState === 'offline' && (
            <div className="mb-5 px-4 py-3 rounded-2xl bg-amber-50/90 text-amber-900 text-xs flex items-center gap-2 font-medium">
              <CloudOff className="w-4 h-4 text-amber-600 shrink-0" />
              You appear to be offline. Changes are queued locally and will sync automatically when
              reconnected.
            </div>
          )}

          {children}
        </div>
      </main>

      {/* Mobile Bottom Nav (5 Tabs) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 px-2.5 pb-2.5 pt-1">
        <div className="surface-card px-1.5 py-1 grid grid-cols-5 gap-1 shadow-lg shadow-slate-900/5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onChangeTab(item.id)}
                className={`flex flex-col items-center justify-center py-2 rounded-xl transition-colors min-h-[44px] ${
                  active ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-500'
                }`}
              >
                <Icon className="w-4.5 h-4.5 mb-0.5" />
                <span className="text-[10px] leading-none whitespace-nowrap">
                  {item.id === 'vocab' ? 'Vocab' : item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Preferences & Cloud Sync Modal */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
        >
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 animate-fade-up">
            <div className="flex items-center justify-between mb-5">
              <h2 id="settings-modal-title" className="text-lg font-bold text-slate-900">
                Preferences &amp; Cloud Sync
              </h2>
              <button
                onClick={() => setSettingsOpen(false)}
                aria-label="Close modal"
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePrefs} className="space-y-5">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label
                    htmlFor="daily-goal-range"
                    className="flex items-center gap-1.5 text-sm font-semibold text-slate-700"
                  >
                    <Target className="w-4 h-4 text-indigo-600" />
                    Daily Review Target
                  </label>
                  <span className="text-sm font-bold font-mono tabular-nums text-indigo-700">
                    {dailyGoalInput} chunks/day
                  </span>
                </div>
                <input
                  id="daily-goal-range"
                  type="range"
                  min={3}
                  max={25}
                  step={1}
                  value={dailyGoalInput}
                  onChange={(e) => setDailyGoalInput(Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label
                    htmlFor="speech-rate-range"
                    className="flex items-center gap-1.5 text-sm font-semibold text-slate-700"
                  >
                    <Volume2 className="w-4 h-4 text-indigo-600" />
                    Pronunciation Speed
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold font-mono tabular-nums text-indigo-700">
                      {speechRateInput.toFixed(2)}x
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        speakText('Let us figure out a solution together.', speechRateInput)
                      }
                      className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 underline"
                    >
                      Test voice
                    </button>
                  </div>
                </div>
                <input
                  id="speech-rate-range"
                  type="range"
                  min={0.75}
                  max={1.25}
                  step={0.05}
                  value={speechRateInput}
                  onChange={(e) => setSpeechRateInput(Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm transition flex items-center justify-center gap-2"
              >
                {savedNotice ? (
                  <>
                    <Check className="w-4 h-4" /> Saved preferences
                  </>
                ) : (
                  'Save Preferences'
                )}
              </button>
            </form>

            <div className="mt-6 pt-5 border-t border-slate-100">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-800">Firebase Cloud Sync</p>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {storageMode === 'firebase'
                      ? `Real-time sync active (${profile.email})`
                      : isFirebaseConfigured
                        ? 'Sign in with Google for real-time cross-device sync'
                        : 'Running in Local Storage mode'}
                  </p>
                </div>
                {isFirebaseConfigured &&
                  (storageMode === 'firebase' ? (
                    <button
                      onClick={onSignOut}
                      className="px-3.5 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 transition whitespace-nowrap shrink-0"
                    >
                      Sign Out
                    </button>
                  ) : (
                    <button
                      onClick={onGoogleSignIn}
                      className="px-3.5 py-2 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-semibold hover:bg-indigo-100 transition whitespace-nowrap shrink-0"
                    >
                      Sign in with Google
                    </button>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
