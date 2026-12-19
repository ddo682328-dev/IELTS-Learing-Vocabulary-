import {
  GoogleAuthProvider,
  signInWithPopup,
  signOut as fbSignOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
  writeBatch,
  Timestamp,
  serverTimestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  isFirebaseConfigured,
  OperationType,
  handleFirestoreError,
  testFirestoreConnection,
} from '../lib/firebase';
import { StudySession, UserProfile, VocabWord } from '../types';
import { createSeedWords } from '../data/seedWords';

export { isFirebaseConfigured, testFirestoreConnection };

const LOCAL_KEYS = {
  profile: 'echovocab_profile_v1',
  words: 'echovocab_words_v1',
  sessions: 'echovocab_sessions_v1',
};

const DATE_PATTERN = /^(|[0-9]{4}-[0-9]{2}-[0-9]{2})$/;

function clampString(val: string | undefined, max: number): string {
  return (val || '').trim().slice(0, max);
}

function sanitizeWordPayload(word: VocabWord) {
  const safeStatus = (
    ['new', 'learning', 'reflex_ready', 'mastered_in_speech'] as const
  ).includes(word.status)
    ? word.status
    : 'new';

  return {
    term: clampString(word.term, 100) || 'chunk',
    collocation: clampString(word.collocation || word.term, 160) || 'chunk',
    meaningVi: clampString(word.meaningVi, 240) || 'nghĩa tiếng Việt',
    exampleEn: clampString(word.exampleEn, 320),
    memoryTip: clampString(word.memoryTip, 320),
    topic: clampString(word.topic, 40) || 'Daily',
    status: safeStatus,
    srs: {
      intervalDays: Math.max(0, Math.min(3650, Math.round(word.srs.intervalDays || 0))),
      easeFactor: Math.max(1.3, Math.min(5.0, Number(word.srs.easeFactor || 2.5))),
      repetitions: Math.max(0, Math.min(10000, Math.round(word.srs.repetitions || 0))),
      nextReviewAt: Timestamp.fromMillis(word.srs.nextReviewAt || Date.now()),
    },
    stats: {
      reflexAttempts: Math.max(0, Math.min(100000, Math.round(word.stats.reflexAttempts || 0))),
      reflexCorrect: Math.max(0, Math.min(100000, Math.round(word.stats.reflexCorrect || 0))),
      avgResponseTimeMs: Math.max(0, Math.min(60000, Math.round(word.stats.avgResponseTimeMs || 0))),
      usedInRoleplayCount: Math.max(
        0,
        Math.min(10000, Math.round(word.stats.usedInRoleplayCount || 0))
      ),
    },
  };
}

function toMillis(val: unknown): number {
  if (typeof val === 'number') return val;
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as Timestamp).toMillis === 'function'
  ) {
    return (val as Timestamp).toMillis();
  }
  return Date.now();
}

export function createGuestProfile(): UserProfile {
  return {
    uid: 'local-guest',
    displayName: 'Guest Learner',
    email: 'guest@ieltsvocab.local',
    streakCount: 1,
    lastStudyDate: '',
    dailyGoal: 5,
    createdAt: Date.now(),
  };
}

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  const res = await signInWithPopup(auth, provider);
  return res.user;
}

export async function signOutUser(): Promise<void> {
  await fbSignOut(auth);
}

/**
 * Load local guest data from localStorage.
 */
export function loadLocalData(): {
  profile: UserProfile;
  words: VocabWord[];
  sessions: StudySession[];
} {
  const rawProfile = localStorage.getItem(LOCAL_KEYS.profile);
  const rawWords = localStorage.getItem(LOCAL_KEYS.words);
  const rawSessions = localStorage.getItem(LOCAL_KEYS.sessions);

  const profile: UserProfile = rawProfile ? JSON.parse(rawProfile) : createGuestProfile();
  let words: VocabWord[] = rawWords ? JSON.parse(rawWords) : [];
  if (!rawWords) {
    words = createSeedWords();
    localStorage.setItem(LOCAL_KEYS.words, JSON.stringify(words));
  }
  const sessions: StudySession[] = rawSessions ? JSON.parse(rawSessions) : [];
  localStorage.setItem(LOCAL_KEYS.profile, JSON.stringify(profile));

  return { profile, words, sessions };
}

/**
 * On first Google Sign-In, atomically seed `users/{uid}` and the 8 starter vocabulary
 * chunks into `users/{uid}/words` using a single Firestore writeBatch.
 */
export async function ensureCloudUserSeeded(firebaseUser: User): Promise<boolean> {
  const uid = firebaseUser.uid;
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  let userSnap;
  try {
    userSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (userSnap.exists()) {
    return false;
  }

  const safeName =
    clampString(firebaseUser.displayName || 'IELTS Learner', 80) || 'IELTS Learner';
  const safeEmail = clampString(firebaseUser.email || '', 160);
  const safePhoto = clampString(firebaseUser.photoURL || '', 500);

  const batch = writeBatch(db);
  batch.set(userRef, {
    displayName: safeName,
    email: safeEmail,
    ...(safePhoto ? { photoURL: safePhoto } : {}),
    streakCount: 0,
    lastStudyDate: '',
    dailyGoal: 5,
    seeded: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const seedWords = createSeedWords();
  for (const word of seedWords) {
    const wordRef = doc(db, 'users', uid, 'words', word.id);
    batch.set(wordRef, {
      ...sanitizeWordPayload(word),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

/**
 * Subscribe in real time (onSnapshot) to profile, words, and sessions for the authenticated user.
 */
export function subscribeCloudUserData(
  firebaseUser: User,
  handlers: {
    onProfile: (profile: UserProfile) => void;
    onWords: (words: VocabWord[]) => void;
    onSessions: (sessions: StudySession[]) => void;
    onError: (err: unknown, path: string) => void;
  }
): () => void {
  const uid = firebaseUser.uid;
  const userPath = `users/${uid}`;
  const wordsPath = `users/${uid}/words`;
  const sessionsPath = `users/${uid}/sessions`;

  const unsubProfile = onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      handlers.onProfile({
        uid,
        displayName: d.displayName || firebaseUser.displayName || 'IELTS Learner',
        email: d.email || firebaseUser.email || '',
        photoURL: d.photoURL || firebaseUser.photoURL || undefined,
        streakCount: d.streakCount ?? 0,
        lastStudyDate: d.lastStudyDate ?? '',
        dailyGoal: d.dailyGoal ?? 5,
        createdAt: toMillis(d.createdAt),
      });
    },
    (error) => {
      handlers.onError(error, userPath);
      try {
        handleFirestoreError(error, OperationType.GET, userPath);
      } catch {
        // Already logged cleanly via handleFirestoreError
      }
    }
  );

  const wordsQuery = query(
    collection(db, 'users', uid, 'words'),
    orderBy('updatedAt', 'desc'),
    limit(200)
  );
  const unsubWords = onSnapshot(
    wordsQuery,
    (snap) => {
      const list: VocabWord[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          term: d.term,
          collocation: d.collocation,
          meaningVi: d.meaningVi,
          exampleEn: d.exampleEn || '',
          memoryTip: d.memoryTip || '',
          topic: d.topic || 'Daily',
          status: d.status || 'new',
          srs: {
            intervalDays: d.srs?.intervalDays ?? 0,
            easeFactor: d.srs?.easeFactor ?? 2.5,
            repetitions: d.srs?.repetitions ?? 0,
            nextReviewAt: toMillis(d.srs?.nextReviewAt),
          },
          stats: {
            reflexAttempts: d.stats?.reflexAttempts ?? 0,
            reflexCorrect: d.stats?.reflexCorrect ?? 0,
            avgResponseTimeMs: d.stats?.avgResponseTimeMs ?? 0,
            usedInRoleplayCount: d.stats?.usedInRoleplayCount ?? 0,
          },
          createdAt: toMillis(d.createdAt),
          updatedAt: toMillis(d.updatedAt),
        };
      });
      handlers.onWords(list);
    },
    (error) => {
      handlers.onError(error, wordsPath);
      try {
        handleFirestoreError(error, OperationType.LIST, wordsPath);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );

  const sessionsQuery = query(
    collection(db, 'users', uid, 'sessions'),
    orderBy('completedAt', 'desc'),
    limit(60)
  );
  const unsubSessions = onSnapshot(
    sessionsQuery,
    (snap) => {
      const list: StudySession[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          type: d.type,
          completedAt: toMillis(d.completedAt),
          score: d.score ?? 0,
          avgResponseTimeMs: typeof d.avgResponseTimeMs === 'number' ? d.avgResponseTimeMs : undefined,
          wordsPracticed: d.wordsPracticed ?? [],
          missionsCompleted: d.missionsCompleted ?? [],
          feedbackSummary: d.feedbackSummary,
        };
      });
      handlers.onSessions(list);
    },
    (error) => {
      handlers.onError(error, sessionsPath);
      try {
        handleFirestoreError(error, OperationType.LIST, sessionsPath);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );

  return () => {
    unsubProfile();
    unsubWords();
    unsubSessions();
  };
}

export async function saveProfile(
  profile: UserProfile,
  mode: 'firebase' | 'local'
): Promise<void> {
  const safeDate = DATE_PATTERN.test(profile.lastStudyDate) ? profile.lastStudyDate : '';
  const safeGoal = Math.max(1, Math.min(50, Math.round(profile.dailyGoal || 5)));
  const safeStreak = Math.max(0, Math.min(36500, Math.round(profile.streakCount || 0)));
  const safeName = clampString(profile.displayName, 80) || 'IELTS Learner';

  if (mode === 'firebase') {
    const userPath = `users/${profile.uid}`;
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        displayName: safeName,
        streakCount: safeStreak,
        lastStudyDate: safeDate,
        dailyGoal: safeGoal,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  } else {
    localStorage.setItem(
      LOCAL_KEYS.profile,
      JSON.stringify({
        ...profile,
        displayName: safeName,
        streakCount: safeStreak,
        lastStudyDate: safeDate,
        dailyGoal: safeGoal,
      })
    );
  }
}

export async function saveWord(
  uid: string,
  word: VocabWord,
  mode: 'firebase' | 'local',
  isNew = false
): Promise<void> {
  if (mode === 'firebase') {
    const wordPath = `users/${uid}/words/${word.id}`;
    const payload = sanitizeWordPayload(word);
    try {
      if (isNew) {
        await setDoc(doc(db, 'users', uid, 'words', word.id), {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(doc(db, 'users', uid, 'words', word.id), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        isNew ? OperationType.CREATE : OperationType.UPDATE,
        wordPath
      );
    }
  } else {
    const raw = localStorage.getItem(LOCAL_KEYS.words);
    const list: VocabWord[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex((w) => w.id === word.id);
    if (idx >= 0) list[idx] = word;
    else list.unshift(word);
    localStorage.setItem(LOCAL_KEYS.words, JSON.stringify(list));
  }
}

export async function deleteWord(
  uid: string,
  wordId: string,
  mode: 'firebase' | 'local'
): Promise<void> {
  if (mode === 'firebase') {
    const wordPath = `users/${uid}/words/${wordId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'words', wordId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, wordPath);
    }
  } else {
    const raw = localStorage.getItem(LOCAL_KEYS.words);
    const list: VocabWord[] = raw ? JSON.parse(raw) : [];
    localStorage.setItem(
      LOCAL_KEYS.words,
      JSON.stringify(list.filter((w) => w.id !== wordId))
    );
  }
}

export async function saveSession(
  uid: string,
  session: StudySession,
  mode: 'firebase' | 'local'
): Promise<void> {
  const safeWords = session.wordsPracticed.slice(0, 50).map((id) => clampString(id, 128));
  const safeMissions = session.missionsCompleted.slice(0, 20).map((id) => clampString(id, 128));
  const safeScore = Math.max(0, Math.min(100, Math.round(session.score || 0)));
  const safeAvgMs =
    typeof session.avgResponseTimeMs === 'number' && session.avgResponseTimeMs > 0
      ? Math.max(100, Math.min(60000, Math.round(session.avgResponseTimeMs)))
      : undefined;

  if (mode === 'firebase') {
    const sessionPath = `users/${uid}/sessions/${session.id}`;
    try {
      const sanitizedFeedback = session.feedbackSummary
        ? {
            scenarioTitle: clampString(session.feedbackSummary.scenarioTitle, 120),
            ...(session.feedbackSummary.scenarioTopic
              ? { scenarioTopic: clampString(session.feedbackSummary.scenarioTopic, 40) }
              : {}),
            usedWords: session.feedbackSummary.usedWords
              .slice(0, 10)
              .map((w) => clampString(w, 100)),
            missedWords: session.feedbackSummary.missedWords
              .slice(0, 10)
              .map((w) => clampString(w, 100)),
            corrections: session.feedbackSummary.corrections.slice(0, 5).map((c) => ({
              original: clampString(c.original, 250),
              natural: clampString(c.natural, 250),
              reasonVi: clampString(c.reasonVi, 300),
            })),
            ...(session.feedbackSummary.ieltsFeedback
              ? {
                  ieltsFeedback: {
                    bandEstimate: clampString(
                      session.feedbackSummary.ieltsFeedback.bandEstimate,
                      40
                    ),
                    fluencyNote: clampString(
                      session.feedbackSummary.ieltsFeedback.fluencyNote,
                      300
                    ),
                    lexicalNote: clampString(
                      session.feedbackSummary.ieltsFeedback.lexicalNote,
                      300
                    ),
                  },
                }
              : {}),
          }
        : undefined;

      await setDoc(doc(db, 'users', uid, 'sessions', session.id), {
        type: session.type,
        completedAt: serverTimestamp(),
        score: safeScore,
        ...(safeAvgMs !== undefined ? { avgResponseTimeMs: safeAvgMs } : {}),
        wordsPracticed: safeWords,
        missionsCompleted: safeMissions,
        ...(sanitizedFeedback ? { feedbackSummary: sanitizedFeedback } : {}),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, sessionPath);
    }
  } else {
    const raw = localStorage.getItem(LOCAL_KEYS.sessions);
    const list: StudySession[] = raw ? JSON.parse(raw) : [];
    list.unshift({
      ...session,
      score: safeScore,
      avgResponseTimeMs: safeAvgMs,
      wordsPracticed: safeWords,
      missionsCompleted: safeMissions,
    });
    localStorage.setItem(LOCAL_KEYS.sessions, JSON.stringify(list.slice(0, 60)));
  }
}
