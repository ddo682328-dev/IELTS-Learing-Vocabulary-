import { ReviewRating, VocabWord, WordStatus } from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;

export function getTodayDateString(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isWordDue(word: VocabWord, now = Date.now()): boolean {
  return word.srs.nextReviewAt <= now;
}

/**
 * SM-2 Simplified Spaced Repetition Algorithm
 */
export function calculateNextSRS(word: VocabWord, rating: ReviewRating): VocabWord {
  const now = Date.now();
  let { intervalDays, easeFactor, repetitions } = word.srs;

  switch (rating) {
    case 'again':
      repetitions = 0;
      intervalDays = 1;
      easeFactor = Math.max(1.3, Number((easeFactor - 0.2).toFixed(2)));
      break;
    case 'hard':
      intervalDays = Math.max(1, Math.round(intervalDays * 1.2));
      easeFactor = Math.max(1.3, Number((easeFactor - 0.15).toFixed(2)));
      break;
    case 'good':
      if (repetitions === 0) {
        intervalDays = 1;
      } else if (repetitions === 1) {
        intervalDays = 3;
      } else {
        intervalDays = Math.round(intervalDays * easeFactor);
      }
      repetitions += 1;
      break;
    case 'easy':
      intervalDays = Math.max(4, Math.round(intervalDays * easeFactor * 1.3));
      easeFactor = Number((easeFactor + 0.15).toFixed(2));
      repetitions += 1;
      break;
  }

  const nextStatus: WordStatus = word.status === 'new' ? 'learning' : word.status;

  return {
    ...word,
    status: nextStatus,
    srs: {
      intervalDays,
      easeFactor,
      repetitions,
      nextReviewAt: now + intervalDays * DAY_MS,
    },
    updatedAt: now,
  };
}

export function previewIntervalLabel(word: VocabWord, rating: ReviewRating): string {
  const simulated = calculateNextSRS(word, rating);
  const d = simulated.srs.intervalDays;
  return d === 1 ? '1 day' : `${d} days`;
}

/**
 * Reflex Drill Scoring & Status Promotion
 * - <= 3000ms: 100 pts (Fast Reflex bonus)
 * - 3001ms - 5000ms: 70 pts
 * - Wrong or timeout: 0 pts
 * - Promote learning -> reflex_ready when reflexCorrect >= 3 && avgResponseTimeMs <= 3500
 */
export function scoreReflexAnswer(isCorrect: boolean, responseTimeMs: number): number {
  if (!isCorrect || responseTimeMs > 5000) return 0;
  if (responseTimeMs <= 3000) return 100;
  return 70;
}

export function applyReflexResult(
  word: VocabWord,
  isCorrect: boolean,
  responseTimeMs: number
): VocabWord {
  const now = Date.now();
  const prev = word.stats;
  const reflexAttempts = prev.reflexAttempts + 1;
  let reflexCorrect = prev.reflexCorrect;
  let avgResponseTimeMs = prev.avgResponseTimeMs;

  if (isCorrect) {
    const prevSum = prev.avgResponseTimeMs * prev.reflexCorrect;
    reflexCorrect += 1;
    avgResponseTimeMs = Math.round((prevSum + responseTimeMs) / reflexCorrect);
  }

  let status: WordStatus = word.status === 'new' ? 'learning' : word.status;
  if (
    status === 'learning' &&
    reflexCorrect >= 3 &&
    avgResponseTimeMs > 0 &&
    avgResponseTimeMs <= 3500
  ) {
    status = 'reflex_ready';
  }

  return {
    ...word,
    status,
    stats: {
      ...prev,
      reflexAttempts,
      reflexCorrect,
      avgResponseTimeMs,
    },
    updatedAt: now,
  };
}

/**
 * Roleplay Mastery Promotion
 * Only mark as mastered_in_speech once usedInRoleplayCount >= 2
 */
export function applyRoleplayUsage(word: VocabWord): VocabWord {
  const usedInRoleplayCount = word.stats.usedInRoleplayCount + 1;
  const status: WordStatus =
    usedInRoleplayCount >= 2
      ? 'mastered_in_speech'
      : word.status === 'new'
        ? 'learning'
        : word.status;

  return {
    ...word,
    status,
    stats: {
      ...word.stats,
      usedInRoleplayCount,
    },
    updatedAt: Date.now(),
  };
}

export function computeUpdatedStreak(
  currentStreak: number,
  lastStudyDate: string
): { streakCount: number; lastStudyDate: string } {
  const today = getTodayDateString();
  if (lastStudyDate === today) {
    return { streakCount: Math.max(1, currentStreak), lastStudyDate: today };
  }
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = getTodayDateString(yesterdayDate);

  if (lastStudyDate === yesterday) {
    return { streakCount: currentStreak + 1, lastStudyDate: today };
  }
  return { streakCount: 1, lastStudyDate: today };
}

export const STATUS_META: Record<
  WordStatus,
  { label: string; labelVi: string; textClass: string; barClass: string }
> = {
  new: {
    label: 'New',
    labelVi: 'Mới',
    textClass: 'text-slate-500',
    barClass: 'bg-slate-300',
  },
  learning: {
    label: 'Learning',
    labelVi: 'Đang học',
    textClass: 'text-amber-700',
    barClass: 'bg-amber-400',
  },
  reflex_ready: {
    label: 'Reflex Ready',
    labelVi: 'Phản xạ nhanh',
    textClass: 'text-sky-700',
    barClass: 'bg-sky-400',
  },
  mastered_in_speech: {
    label: 'Mastered in Speech',
    labelVi: 'Thành thạo giao tiếp',
    textClass: 'text-emerald-700',
    barClass: 'bg-emerald-500',
  },
};
