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

  recordWordHit(word.id, 2);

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

const LEECH_STORAGE_KEY = 'echovocab_leech_v1';

export function getLeechMap(): Record<string, number> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(LEECH_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        clean[k] = Math.floor(v);
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveLeechMap(map: Record<string, number>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LEECH_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function getLeechCount(wordId: string): number {
  const map = getLeechMap();
  return map[wordId] || 0;
}

export function isLeechWord(wordId: string): boolean {
  return getLeechCount(wordId) >= 2;
}

export function recordWordMiss(wordId: string): number {
  const map = getLeechMap();
  const next = (map[wordId] || 0) + 1;
  map[wordId] = next;
  saveLeechMap(map);
  return next;
}

export function recordWordHit(wordId: string, decrement = 1): number {
  const map = getLeechMap();
  const current = map[wordId] || 0;
  const next = Math.max(0, current - Math.max(1, decrement));
  if (next === 0) {
    delete map[wordId];
  } else {
    map[wordId] = next;
  }
  saveLeechMap(map);
  return next;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeRecallText(str: string): string {
  return str
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function maskTermInExample(
  exampleEn: string,
  term: string,
  collocation?: string
): string {
  if (!exampleEn.trim()) return '';
  const candidates = [term, collocation || '']
    .map((s) => s.replace(/\([^)]*\)/g, '').trim())
    .filter((s) => s.length >= 2)
    .sort((a, b) => b.length - a.length);

  for (const cand of candidates) {
    const exactRegex = new RegExp(`\\b${escapeRegExp(cand)}\\b`, 'gi');
    if (exactRegex.test(exampleEn)) {
      return exampleEn.replace(exactRegex, '_____');
    }
    const tokens = cand.split(/\s+/).filter(Boolean);
    if (tokens.length === 1 && tokens[0].length >= 4) {
      const stem = tokens[0].slice(0, Math.max(3, tokens[0].length - 2));
      const stemRegex = new RegExp(`\\b${escapeRegExp(stem)}[a-z]*\\b`, 'gi');
      if (stemRegex.test(exampleEn)) {
        return exampleEn.replace(stemRegex, '_____');
      }
    } else if (tokens.length >= 2) {
      const first = tokens[0];
      const rest = tokens.slice(1).map(escapeRegExp).join('\\s+');
      const stem = first.length >= 4 ? `${escapeRegExp(first.slice(0, first.length - 1))}[a-z]*` : escapeRegExp(first);
      const phraseRegex = new RegExp(`\\b${stem}\\s+${rest}\\b`, 'gi');
      if (phraseRegex.test(exampleEn)) {
        return exampleEn.replace(phraseRegex, '_____');
      }
    }
  }
  return exampleEn;
}

export function buildRecallHint(term: string, revealMore = false): string {
  const clean = term.replace(/\([^)]*\)/g, '').trim();
  if (!clean) return '_____';
  const words = clean.split(/\s+/).filter(Boolean);
  const masked = words.map((w) => {
    const lettersOnly = w.replace(/[^a-zA-Z]/g, '');
    if (lettersOnly.length <= 2) return w[0] + '_'.repeat(Math.max(0, w.length - 1));
    const show = revealMore ? Math.min(3, Math.max(2, Math.ceil(lettersOnly.length / 3))) : 1;
    return w.slice(0, show) + '_'.repeat(Math.max(1, w.length - show));
  });
  const totalLetters = clean.replace(/[^a-zA-Z]/g, '').length;
  return `${masked.join(' ')} (${totalLetters} chữ cái)`;
}

function isSimpleInflectionMatch(input: string, target: string): boolean {
  if (!input || !target) return false;
  if (input === target) return true;
  if (input.split(' ').length !== target.split(' ').length) return false;
  const iWords = input.split(' ');
  const tWords = target.split(' ');
  return iWords.every((iw, idx) => {
    const tw = tWords[idx];
    if (iw === tw) return true;
    if (tw.length < 3) return false;
    const suffixes = ['s', 'es', 'd', 'ed', 'ing'];
    return suffixes.some((sf) => iw === tw + sf || tw === iw + sf);
  });
}

export function isRecallAnswerMatch(
  userInput: string,
  term: string,
  collocation?: string
): boolean {
  const normInput = normalizeRecallText(userInput);
  if (!normInput) return false;
  const normTerm = normalizeRecallText(term);
  const normColloc = normalizeRecallText(collocation || '');

  if (isSimpleInflectionMatch(normInput, normTerm)) return true;
  if (normColloc && isSimpleInflectionMatch(normInput, normColloc)) return true;
  return false;
}
