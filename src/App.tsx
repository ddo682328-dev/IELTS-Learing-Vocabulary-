import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { StudySession, TabId, ToastMessage, UserProfile, VocabWord } from './types';
import {
  batchImportWords,
  deleteWord,
  ensureCloudUserSeeded,
  isFirebaseConfigured,
  loadLocalData,
  saveProfile,
  saveSession,
  saveWord,
  signInWithGoogle,
  signOutUser,
  subscribeAuth,
  subscribeCloudUserData,
  testFirestoreConnection,
} from './services/storage';
import {
  createIdvSprintWords,
  getSprintWordsFromBank,
  IDV_ACTIVE_SPRINT,
} from './data/idvSprint';
import { computeUpdatedStreak, getTodayDateString } from './utils/srs';
import { Layout } from './components/Layout';
import { TodayView } from './components/TodayView';
import { CelebrationBurst, CelebrationEvent } from './components/CelebrationBurst';
import { ToastStack } from './components/ToastStack';
import { analyzeForgettingRisk, checkAndFireScheduledReminder } from './utils/reminders';

const VocabBankView = lazy(() =>
  import('./components/VocabBankView').then((m) => ({ default: m.VocabBankView }))
);
const ReflexDrillView = lazy(() =>
  import('./components/ReflexDrillView').then((m) => ({ default: m.ReflexDrillView }))
);
const RoleplayView = lazy(() =>
  import('./components/RoleplayView').then((m) => ({ default: m.RoleplayView }))
);
const StatsView = lazy(() =>
  import('./components/StatsView').then((m) => ({ default: m.StatsView }))
);
const DailySessionFlow = lazy(() =>
  import('./components/DailySessionFlow').then((m) => ({ default: m.DailySessionFlow }))
);
const StudyReminderModal = lazy(() =>
  import('./components/StudyReminderModal').then((m) => ({ default: m.StudyReminderModal }))
);

function TabLoadingFallback() {
  return (
    <div className="surface-card border border-slate-200/70 p-12 flex flex-col items-center justify-center gap-3 text-indigo-600">
      <Loader2 className="w-6 h-6 animate-spin" />
      <p className="text-xs font-semibold text-slate-500">Đang tải màn hình...</p>
    </div>
  );
}

export default function App() {
  const [loading, setLoading] = useState(true);
  const [wordsLoaded, setWordsLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('today');
  const [inDailyLoop, setInDailyLoop] = useState(false);
  const [dailyFocusSprint, setDailyFocusSprint] = useState(false);
  const [vocabInitialFilter, setVocabInitialFilter] = useState<'all' | 'sprint' | undefined>(
    undefined
  );
  const [reminderModalOpen, setReminderModalOpen] = useState(false);

  const [storageMode, setStorageMode] = useState<'firebase' | 'local'>('local');
  const [connectionState, setConnectionState] = useState<'connected' | 'offline'>('connected');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [words, setWords] = useState<VocabWord[]>([]);
  const [sessions, setSessions] = useState<StudySession[]>([]);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [celebration, setCelebration] = useState<CelebrationEvent | null>(null);
  const wordsRef = useRef<VocabWord[]>([]);
  wordsRef.current = words;

  const pushToast = useCallback((tone: ToastMessage['tone'], text: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, tone, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Monitor browser online/offline & Firestore connectivity
  useEffect(() => {
    let mounted = true;
    testFirestoreConnection().then((status) => {
      if (!mounted) return;
      setConnectionState(status);
      if (status === 'offline') {
        pushToast('warning', 'Offline mode — changes will sync once reconnected.');
      }
    });

    const handleOffline = () => {
      setConnectionState('offline');
      pushToast('warning', 'Connection lost — practicing offline.');
    };
    const handleOnline = () => {
      setConnectionState('connected');
      pushToast('success', 'Back online — real-time sync active.');
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      mounted = false;
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [pushToast]);

  // Persistent Auth + Real-Time Firestore onSnapshot Sync (with LocalStorage Guest fallback)
  useEffect(() => {
    let unsubCloudData: (() => void) | null = null;
    let loadFallbackTimer: number | null = null;
    let cancelled = false;
    let authSeq = 0;

    const clearLoadFallback = () => {
      if (loadFallbackTimer !== null) {
        window.clearTimeout(loadFallbackTimer);
        loadFallbackTimer = null;
      }
    };

    const unsubscribeAuth = subscribeAuth(async (fbUser) => {
      const currentSeq = ++authSeq;
      clearLoadFallback();
      if (unsubCloudData) {
        unsubCloudData();
        unsubCloudData = null;
      }

      setLoading(true);
      setWordsLoaded(false);

      if (fbUser && isFirebaseConfigured) {
        try {
          const seededNow = await ensureCloudUserSeeded(fbUser);
          if (cancelled || currentSeq !== authSeq) return;

          setStorageMode('firebase');
          setProfile({
            uid: fbUser.uid,
            displayName: fbUser.displayName || 'IELTS Learner',
            email: fbUser.email || '',
            photoURL: fbUser.photoURL || undefined,
            streakCount: 0,
            lastStudyDate: '',
            dailyGoal: 5,
            createdAt: Date.now(),
          });

          let resolvedInitialLoad = false;
          const finishLoading = () => {
            if (!resolvedInitialLoad && !cancelled && currentSeq === authSeq) {
              resolvedInitialLoad = true;
              clearLoadFallback();
              setLoading(false);
            }
          };

          loadFallbackTimer = window.setTimeout(finishLoading, 4000);

          unsubCloudData = subscribeCloudUserData(fbUser, {
            onProfile: (p) => {
              if (cancelled || currentSeq !== authSeq) return;
              setProfile(p);
              finishLoading();
            },
            onWords: (w) => {
              if (cancelled || currentSeq !== authSeq) return;
              setWords(w);
              setWordsLoaded(true);
              finishLoading();
            },
            onSessions: (s) => {
              if (cancelled || currentSeq !== authSeq) return;
              setSessions(s);
            },
            onError: (err) => {
              if (cancelled || currentSeq !== authSeq) return;
              const code = (err as { code?: string })?.code || '';
              const msg = (err instanceof Error ? err.message : '').toLowerCase();
              if (code === 'unavailable' || msg.includes('offline') || msg.includes('network')) {
                setConnectionState('offline');
                pushToast('warning', 'Offline — showing cached data until reconnected.');
              } else if (code === 'resource-exhausted') {
                pushToast('warning', 'Cloud sync quota reached — changes will stay cached locally.');
              } else if (code === 'permission-denied') {
                pushToast('error', 'Cloud sync permission denied. Please verify your account.');
              } else {
                pushToast('error', 'Cloud sync error. Please check your permissions or connection.');
              }
              finishLoading();
            },
          });

          if (seededNow) {
            pushToast('success', 'Welcome! Seeded 8 practical starter chunks to your cloud bank.');
          } else {
            pushToast('success', 'Real-time Cloud Sync connected.');
          }
          return;
        } catch (err) {
          console.error('Cloud initialization failed, falling back to local mode:', err);
          pushToast('warning', 'Could not connect to Cloud Sync — running in Local Guest mode.');
        }
      }

      if (cancelled || currentSeq !== authSeq) return;
      const local = loadLocalData();
      setProfile(local.profile);
      setWords(local.words);
      setSessions(local.sessions);
      setStorageMode('local');
      setWordsLoaded(true);
      setLoading(false);
    });

    return () => {
      cancelled = true;
      clearLoadFallback();
      unsubscribeAuth();
      if (unsubCloudData) unsubCloudData();
    };
  }, [pushToast]);

  const handleSaveWord = useCallback(
    async (word: VocabWord, isNew = false) => {
      if (!profile) return;

      const prevWord = wordsRef.current.find((w) => w.id === word.id);
      const justMastered =
        prevWord &&
        prevWord.status !== 'mastered_in_speech' &&
        word.status === 'mastered_in_speech';

      setWords((prev) => {
        const idx = prev.findIndex((w) => w.id === word.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = word;
          return next;
        }
        return [word, ...prev];
      });

      if (justMastered) {
        setCelebration({
          id: Date.now(),
          title: `Mastered in Speech: "${word.term}"`,
          subtitle: 'You used this chunk naturally across 2 real conversations!',
        });
      }

      try {
        await saveWord(profile.uid, word, storageMode, isNew);
      } catch {
        pushToast('warning', 'Saved locally — cloud sync will retry when online.');
      }
    },
    [profile, storageMode, pushToast]
  );

  const handleUpdateWord = useCallback(
    async (word: VocabWord) => {
      await handleSaveWord(word, false);
    },
    [handleSaveWord]
  );

  const handleAddSuggestedWord = useCallback(
    async (word: VocabWord) => {
      await handleSaveWord(word, true);
      pushToast('success', `Saved "${word.term}" to your Vocab Bank.`);
    },
    [handleSaveWord, pushToast]
  );

  const handleDeleteWord = useCallback(
    async (wordId: string) => {
      if (!profile) return;
      setWords((prev) => prev.filter((w) => w.id !== wordId));
      try {
        await deleteWord(profile.uid, wordId, storageMode);
      } catch {
        pushToast('error', 'Failed to delete chunk from cloud.');
      }
    },
    [profile, storageMode, pushToast]
  );

  const sprintWords = useMemo(() => getSprintWordsFromBank(words), [words]);
  const effectiveSprintWords = useMemo(() => {
    const byTerm = new Map(words.map((w) => [w.term.trim().toLowerCase(), w]));
    const seeds = createIdvSprintWords();
    return seeds.map((seed) => byTerm.get(seed.term.trim().toLowerCase()) || seed);
  }, [words]);
  const forgettingAnalysis = useMemo(
    () => analyzeForgettingRisk(words, effectiveSprintWords, IDV_ACTIVE_SPRINT.deadlineIso),
    [words, effectiveSprintWords]
  );

  // Check scheduled & adaptive forgetting-risk reminders every minute
  useEffect(() => {
    if (loading || !profile || words.length === 0) return;

    const runCheck = () => {
      void checkAndFireScheduledReminder(
        wordsRef.current,
        sprintWords,
        IDV_ACTIVE_SPRINT.deadlineIso
      ).then((res) => {
        if (res?.fired) {
          pushToast('warning', `${res.title}: ${res.body}`);
        }
      });
    };

    runCheck();
    const timer = window.setInterval(runCheck, 60_000);
    return () => window.clearInterval(timer);
  }, [loading, profile, words.length, sprintWords, pushToast]);

  const handleSyncIdvWords = useCallback(
    async (silent = false) => {
      if (!profile) return 0;
      const currentWords = wordsRef.current;
      const existingIds = new Set(currentWords.map((w) => w.id));
      const existingTerms = new Set(currentWords.map((w) => w.term.trim().toLowerCase()));
      const { createIdvL86Words } = await import('./data/idvL86Words');
      const mergedPool = [...createIdvSprintWords(), ...createIdvL86Words()];
      const seenCandidateTerms = new Set<string>();
      const candidates = mergedPool.filter((w) => {
        const key = w.term.trim().toLowerCase();
        if (existingIds.has(w.id) || existingTerms.has(key) || seenCandidateTerms.has(key)) {
          return false;
        }
        seenCandidateTerms.add(key);
        return true;
      });

      if (candidates.length === 0) {
        if (!silent) {
          pushToast('info', 'Kho từ vựng đã có đủ toàn bộ từ của lớp IELTS Dương Vũ (IDV-L86).');
        }
        return 0;
      }

      try {
        const added = await batchImportWords(profile.uid, candidates, storageMode);
        if (storageMode === 'local' && added > 0) {
          setWords((prev) => [...candidates, ...prev]);
        }
        pushToast('success', `Đã đồng bộ ${added} từ vựng từ lớp IELTS Dương Vũ (IDV-L86).`);
        return added;
      } catch {
        if (!silent) {
          pushToast('error', 'Không thể đồng bộ từ vựng IDV-L86 lúc này.');
        }
        return 0;
      }
    },
    [profile, storageMode, pushToast]
  );

  const autoSyncedUidRef = useRef<string | null>(null);
  useEffect(() => {
    if (loading || !wordsLoaded || !profile) return;
    const syncKey = `${storageMode}:${profile.uid}:${IDV_ACTIVE_SPRINT.exerciseId}`;
    if (autoSyncedUidRef.current === syncKey) return;
    autoSyncedUidRef.current = syncKey;

    const currentTerms = new Set(wordsRef.current.map((w) => w.term.trim().toLowerCase()));
    const hasIdvWords = wordsRef.current.some(
      (w) => w.topic === 'IDV-L86' || w.id.startsWith('idv-l86-')
    );
    const missingSprintWords = IDV_ACTIVE_SPRINT.words.some(
      (w) => !currentTerms.has(w.term.trim().toLowerCase())
    );
    if (!hasIdvWords || missingSprintWords) {
      void handleSyncIdvWords(!missingSprintWords);
    }
  }, [loading, wordsLoaded, profile, storageMode, handleSyncIdvWords]);

  const handleStartSprintSession = useCallback(async () => {
    if (sprintWords.length < IDV_ACTIVE_SPRINT.words.length) {
      await handleSyncIdvWords(false);
    }
    setDailyFocusSprint(true);
    setInDailyLoop(true);
  }, [sprintWords.length, handleSyncIdvWords]);

  const handleUpdateDailyGoal = useCallback(
    async (goal: number) => {
      if (!profile) return;
      const updatedProfile: UserProfile = { ...profile, dailyGoal: goal };
      setProfile(updatedProfile);
      try {
        await saveProfile(updatedProfile, storageMode);
        pushToast('success', `Daily target updated to ${goal} chunks.`);
      } catch {
        pushToast('warning', 'Could not sync daily target right now.');
      }
    },
    [profile, storageMode, pushToast]
  );

  const recordSessionAndStreak = useCallback(
    async (session: StudySession) => {
      if (!profile) return;

      const todayKey = getTodayDateString();
      const practicedTodayBefore = new Set(
        sessions
          .filter((s) => getTodayDateString(new Date(s.completedAt)) === todayKey)
          .flatMap((s) => s.wordsPracticed)
      ).size;

      const practicedTodayAfter = new Set([
        ...sessions
          .filter((s) => getTodayDateString(new Date(s.completedAt)) === todayKey)
          .flatMap((s) => s.wordsPracticed),
        ...session.wordsPracticed,
      ]).size;

      setSessions((prev) => [session, ...prev]);

      const streakUpdate = computeUpdatedStreak(profile.streakCount, profile.lastStudyDate);
      const updatedProfile: UserProfile = {
        ...profile,
        streakCount: streakUpdate.streakCount,
        lastStudyDate: streakUpdate.lastStudyDate,
      };
      setProfile(updatedProfile);

      // Celebrate when completing a Daily Session or crossing the daily chunk goal!
      const hitGoalNow =
        session.type === 'daily' ||
        (practicedTodayBefore < profile.dailyGoal && practicedTodayAfter >= profile.dailyGoal);

      if (hitGoalNow) {
        setCelebration({
          id: Date.now(),
          title:
            session.type === 'daily'
              ? `Daily Goal Hit · ${streakUpdate.streakCount}-Day Streak!`
              : `Daily Goal Reached (${practicedTodayAfter}/${profile.dailyGoal} chunks)!`,
          subtitle: 'Keep building automatic spoken reflex every day.',
        });
      }

      try {
        await saveSession(profile.uid, session, storageMode);
        await saveProfile(updatedProfile, storageMode);
      } catch {
        pushToast('warning', 'Session recorded locally — cloud sync pending.');
      }
    },
    [profile, sessions, storageMode, pushToast]
  );

  const handleGoogleSignIn = async () => {
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        pushToast('info', 'Google sign-in closed. Continuing in Local Guest mode.');
      } else if (code === 'auth/popup-blocked') {
        pushToast('warning', 'Sign-in popup was blocked by your browser. Please allow popups and try again.');
      } else if (code === 'auth/unauthorized-domain') {
        pushToast('warning', 'This domain is not authorized for Firebase sign-in yet.');
      } else if (code === 'auth/network-request-failed') {
        pushToast('warning', 'Network error during Google sign-in. Check your connection and try again.');
      } else {
        console.error('Google sign-in failed:', err);
        pushToast('error', `Google sign-in failed${code ? ` (${code})` : ''}. Continuing in Local Guest mode.`);
      }
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
      pushToast('info', 'Signed out — switched to Local Guest mode.');
    } catch (err) {
      console.error('Sign-out failed:', err);
    }
  };

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-pastel-mesh flex flex-col items-center justify-center gap-3 text-indigo-600">
        <Loader2 className="w-8 h-8 animate-spin" />
        <p className="text-sm font-semibold text-slate-600">
          Syncing IELTS Learning Vocabulary...
        </p>
      </div>
    );
  }

  return (
    <>
      <CelebrationBurst event={celebration} onDone={() => setCelebration(null)} />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      <Layout
        activeTab={activeTab}
        onChangeTab={(tab) => {
          setInDailyLoop(false);
          setDailyFocusSprint(false);
          setVocabInitialFilter(undefined);
          setActiveTab(tab);
        }}
        profile={profile}
        storageMode={storageMode}
        connectionState={connectionState}
        onGoogleSignIn={handleGoogleSignIn}
        onSignOut={handleSignOut}
        onUpdateDailyGoal={handleUpdateDailyGoal}
        urgentReminderCount={forgettingAnalysis.criticalWords.length}
        onOpenReminders={() => setReminderModalOpen(true)}
      >
        {inDailyLoop ? (
          <Suspense fallback={<TabLoadingFallback />}>
            <DailySessionFlow
              words={words}
              dailyGoal={profile.dailyGoal}
              focusWords={dailyFocusSprint ? effectiveSprintWords : undefined}
              focusLabel={
                dailyFocusSprint
                  ? `Ôn thi 3 ngày · Buổi ${IDV_ACTIVE_SPRINT.sessionNumber}: ${IDV_ACTIVE_SPRINT.title} (${effectiveSprintWords.length} từ)`
                  : undefined
              }
              onWordUpdated={handleUpdateWord}
              onFinishDailySession={recordSessionAndStreak}
              onClose={() => {
                setInDailyLoop(false);
                setDailyFocusSprint(false);
                setActiveTab('today');
              }}
            />
          </Suspense>
        ) : (
          <>
            {activeTab === 'today' && (
              <TodayView
                profile={profile}
                words={words}
                sessions={sessions}
                storageMode={storageMode}
                onStartDailySession={() => {
                  setDailyFocusSprint(false);
                  setInDailyLoop(true);
                }}
                onStartSprintSession={() => {
                  void handleStartSprintSession();
                }}
                onOpenSprintBank={() => {
                  setVocabInitialFilter('sprint');
                  setActiveTab('vocab');
                }}
                onOpenReminders={() => setReminderModalOpen(true)}
                onNavigate={setActiveTab}
                onGoogleSignIn={handleGoogleSignIn}
              />
            )}

            {activeTab === 'vocab' && (
              <Suspense fallback={<TabLoadingFallback />}>
                <VocabBankView
                  words={words}
                  initialStatusFilter={vocabInitialFilter}
                  onSaveWord={handleSaveWord}
                  onDeleteWord={handleDeleteWord}
                  onSyncIdvWords={() => handleSyncIdvWords(false)}
                />
              </Suspense>
            )}

            {activeTab === 'reflex' && (
              <Suspense fallback={<TabLoadingFallback />}>
                <ReflexDrillView
                  words={words}
                  onWordUpdated={handleUpdateWord}
                  onAddSuggestedWord={handleAddSuggestedWord}
                  onCompleteSession={async (res) => {
                    await recordSessionAndStreak({
                      id: `reflex-${Date.now()}`,
                      type: 'reflex',
                      completedAt: Date.now(),
                      score: res.score,
                      avgResponseTimeMs: res.avgResponseTimeMs,
                      wordsPracticed: res.wordIds,
                      missionsCompleted: res.missionsCompletedIds || [],
                      ...(res.feedbackSummary ? { feedbackSummary: res.feedbackSummary } : {}),
                    });
                  }}
                />
              </Suspense>
            )}

            {activeTab === 'roleplay' && (
              <Suspense fallback={<TabLoadingFallback />}>
                <RoleplayView
                  words={words}
                  onWordUpdated={handleUpdateWord}
                  onAddSuggestedWord={handleAddSuggestedWord}
                  onCompleteSession={async (res) => {
                    await recordSessionAndStreak({
                      id: `roleplay-${Date.now()}`,
                      type: 'roleplay',
                      completedAt: Date.now(),
                      score: res.score,
                      wordsPracticed: res.wordIds,
                      missionsCompleted: res.missionsCompletedIds,
                      feedbackSummary: res.feedbackSummary,
                    });
                  }}
                />
              </Suspense>
            )}

            {activeTab === 'stats' && (
              <Suspense fallback={<TabLoadingFallback />}>
                <StatsView
                  profile={profile}
                  words={words}
                  sessions={sessions}
                  onNavigate={setActiveTab}
                />
              </Suspense>
            )}
          </>
        )}
      </Layout>

      {reminderModalOpen && (
        <Suspense fallback={null}>
          <StudyReminderModal
            isOpen={reminderModalOpen}
            onClose={() => setReminderModalOpen(false)}
            words={words}
            sprintWords={effectiveSprintWords}
            onStartFocusedReview={() => {
              void handleStartSprintSession();
            }}
            onNotifyToast={pushToast}
          />
        </Suspense>
      )}
    </>
  );
}
