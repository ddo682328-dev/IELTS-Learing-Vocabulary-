import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Headphones,
  Play,
  Pause,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Map as MapIcon,
  Phone,
  CheckCircle2,
  XCircle,
  Plus,
  Check,
  ExternalLink,
  AlertCircle,
  Repeat,
  Lightbulb,
  Loader2,
  Sparkles,
  SkipForward,
  Save,
} from 'lucide-react';
import { VocabWord } from '../types';
import {
  CAMBRIDGE_DICTATION_CATALOG,
  CambridgeCategory,
  CambridgeExerciseMeta,
  CambridgeSentence,
} from '../data/cambridgeDictationCatalog';
import {
  buildFullSentenceMask,
  buildSmartCloze,
  checkClozeBlank,
  FullSentenceGrade,
  gradeFullSentence,
  isShortFillerSentence,
} from '../utils/smartCloze';
import { computeSpellDiff, SpellDiffToken } from '../utils/spellDiff';
import { playSoundEffect } from '../utils/speech';

interface CambridgeSentenceDictationProps {
  words: VocabWord[];
  onAddSuggestedWord?: (word: VocabWord) => Promise<void>;
  onCompleteSession?: (result: {
    score: number;
    avgResponseTimeMs: number;
    wordIds: string[];
    totalQuestions?: number;
  }) => void;
  pauseSignal?: number;
}

type CategoryFilter = 'all' | CambridgeCategory;
type PracticeMode = 'cloze' | 'full';

interface ExerciseProgress {
  doneIndices: number[];
  correctCount: number;
  lastSentencePos: number;
}

interface StoredState {
  mode: PracticeMode;
  skipFillers: boolean;
  autoLoop: boolean;
  showHints: boolean;
  progress: Record<string, ExerciseProgress>;
}

const STORAGE_KEY = 'echovocab_cam16_21_progress_v1';
const BOOKS = [21, 20, 19, 18, 17, 16] as const;
const PLAYBACK_RATES = [0.75, 0.9, 1.0, 1.25] as const;

const DEFAULT_STORED_STATE: StoredState = {
  mode: 'cloze',
  skipFillers: true,
  autoLoop: false,
  showHints: false,
  progress: {},
};

function loadStoredState(): StoredState {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_STORED_STATE;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STORED_STATE;
    const parsed = JSON.parse(raw) as Partial<StoredState>;
    return {
      mode: parsed.mode === 'full' ? 'full' : 'cloze',
      skipFillers: typeof parsed.skipFillers === 'boolean' ? parsed.skipFillers : true,
      autoLoop: typeof parsed.autoLoop === 'boolean' ? parsed.autoLoop : false,
      showHints: typeof parsed.showHints === 'boolean' ? parsed.showHints : false,
      progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {},
    };
  } catch {
    return DEFAULT_STORED_STATE;
  }
}

function saveStoredState(state: StoredState): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

const InlineSpellDiff: React.FC<{ tokens: SpellDiffToken[] }> = ({ tokens }) => (
  <div className="inline-flex flex-wrap items-center gap-0.5 font-mono text-xs font-bold tracking-wide">
    {tokens.map((tok, i) => {
      if (tok.char === ' ') {
        return (
          <span key={i} className="inline-block w-1.5">
            {' '}
          </span>
        );
      }
      if (tok.status === 'match') {
        return (
          <span key={i} className="px-0.5 rounded bg-emerald-50 text-emerald-800">
            {tok.char}
          </span>
        );
      }
      if (tok.status === 'extra') {
        return (
          <span
            key={i}
            title="Chữ gõ thừa / sai"
            className="px-0.5 rounded bg-rose-100 text-rose-700 line-through"
          >
            {tok.char}
          </span>
        );
      }
      return (
        <span
          key={i}
          title="Chữ bị thiếu"
          className="px-0.5 rounded bg-amber-100 text-amber-900 underline decoration-2"
        >
          {tok.char}
        </span>
      );
    })}
  </div>
);

export const CambridgeSentenceDictation: React.FC<CambridgeSentenceDictationProps> = ({
  words,
  onAddSuggestedWord,
  onCompleteSession,
  pauseSignal = 0,
}) => {
  const [stored, setStored] = useState<StoredState>(() => loadStoredState());
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [bookFilter, setBookFilter] = useState<number | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string>(
    () => CAMBRIDGE_DICTATION_CATALOG[0]?.id || ''
  );

  // Lazy-loaded sentences map
  const [sentencesMap, setSentencesMap] = useState<Record<string, CambridgeSentence[]> | null>(
    null
  );
  const [dataError, setDataError] = useState<string | null>(null);

  // Active sentence position (index inside activeEntries)
  const [cursor, setCursor] = useState<number>(0);

  // Cloze state
  const [clozeInputs, setClozeInputs] = useState<Record<number, string>>({});
  const [clozeChecked, setClozeChecked] = useState(false);
  const [clozeResults, setClozeResults] = useState<Record<number, boolean>>({});

  // Full sentence state
  const [fullInput, setFullInput] = useState('');
  const [fullGrade, setFullGrade] = useState<FullSentenceGrade | null>(null);

  // Session counters (for saving practice session to Firestore stats)
  const [sessionCheckedCount, setSessionCheckedCount] = useState(0);
  const [sessionScoreSum, setSessionScoreSum] = useState(0);
  const [sessionSaved, setSessionSaved] = useState(false);

  // Saved vocab terms feedback
  const [savedTerms, setSavedTerms] = useState<string[]>([]);
  const [savingTerm, setSavingTerm] = useState<string | null>(null);

  // Audio playback state
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioError, setAudioError] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const segmentTimerRef = useRef<number | null>(null);
  const loopTimeoutRef = useRef<number | null>(null);
  const clozeInputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const fullTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastRestoredIdRef = useRef<string>('');

  const updateStored = useCallback((updater: (prev: StoredState) => StoredState) => {
    setStored((prev) => {
      const next = updater(prev);
      saveStoredState(next);
      return next;
    });
  }, []);

  // Dynamically import the lazy sentences chunk
  useEffect(() => {
    let active = true;
    import('../data/cambridgeDictationData')
      .then((mod) => {
        if (active) {
          setSentencesMap(mod.CAMBRIDGE_SENTENCES_BY_ID);
        }
      })
      .catch(() => {
        if (active) {
          setDataError('Không tải được dữ liệu câu thoại Cambridge. Vui lòng tải lại trang.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const clearAudioTimers = useCallback(() => {
    if (segmentTimerRef.current !== null) {
      window.clearInterval(segmentTimerRef.current);
      segmentTimerRef.current = null;
    }
    if (loopTimeoutRef.current !== null) {
      window.clearTimeout(loopTimeoutRef.current);
      loopTimeoutRef.current = null;
    }
  }, []);

  const stopAudio = useCallback(() => {
    clearAudioTimers();
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
  }, [clearAudioTimers]);

  // Stop audio on unmount or external pauseSignal
  useEffect(() => {
    return () => {
      clearAudioTimers();
      audioRef.current?.pause();
    };
  }, [clearAudioTimers]);

  useEffect(() => {
    if (pauseSignal > 0) stopAudio();
  }, [pauseSignal, stopAudio]);

  // Filtered catalog counts & cards
  const part1Count = useMemo(
    () => CAMBRIDGE_DICTATION_CATALOG.filter((x) => x.category === 'part1').length,
    []
  );
  const mapCount = useMemo(
    () => CAMBRIDGE_DICTATION_CATALOG.filter((x) => x.category === 'map').length,
    []
  );

  const filteredExercises = useMemo(() => {
    return CAMBRIDGE_DICTATION_CATALOG.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (bookFilter !== 'all' && item.book !== bookFilter) return false;
      return true;
    });
  }, [categoryFilter, bookFilter]);

  const activeExercise: CambridgeExerciseMeta = useMemo(() => {
    const found = filteredExercises.find((e) => e.id === selectedId);
    if (found) return found;
    return filteredExercises[0] || CAMBRIDGE_DICTATION_CATALOG[0];
  }, [filteredExercises, selectedId]);

  useEffect(() => {
    if (activeExercise && activeExercise.id !== selectedId && filteredExercises.length > 0) {
      setSelectedId(activeExercise.id);
    }
  }, [activeExercise, selectedId, filteredExercises.length]);

  const rawSentences: CambridgeSentence[] = useMemo(() => {
    if (!sentencesMap || !activeExercise) return [];
    return sentencesMap[activeExercise.id] || [];
  }, [sentencesMap, activeExercise]);

  const activeEntries = useMemo(() => {
    return rawSentences
      .map((sentence, originalIdx) => ({ sentence, originalIdx }))
      .filter(({ sentence, originalIdx }) => {
        if (!stored.skipFillers) return true;
        // Always keep the Map anchor sentence visible so Map Jump lands precisely
        if (
          activeExercise.category === 'map' &&
          activeExercise.mapStartIdx !== undefined &&
          originalIdx === activeExercise.mapStartIdx
        ) {
          return true;
        }
        return !isShortFillerSentence(sentence.t);
      });
  }, [rawSentences, stored.skipFillers, activeExercise]);

  const safeCursor = Math.min(Math.max(0, cursor), Math.max(0, activeEntries.length - 1));
  const currentEntry = activeEntries[safeCursor] || null;
  const prevRawSentence =
    currentEntry && currentEntry.originalIdx > 0
      ? rawSentences[currentEntry.originalIdx - 1]
      : null;

  const isCurrentChecked = stored.mode === 'cloze' ? clozeChecked : Boolean(fullGrade);

  // Restore last position when switching exercises
  useEffect(() => {
    if (!activeExercise || activeEntries.length === 0) return;
    if (lastRestoredIdRef.current === activeExercise.id) return;
    lastRestoredIdRef.current = activeExercise.id;

    const savedPos = stored.progress[activeExercise.id]?.lastSentencePos ?? 0;
    const restoredIdx = Math.max(0, Math.min(savedPos, activeEntries.length - 1));
    setCursor(restoredIdx);
    setAudioError(false);
    setClozeInputs({});
    setClozeChecked(false);
    setClozeResults({});
    setFullInput('');
    setFullGrade(null);
  }, [activeExercise, activeEntries.length, stored.progress]);

  // Clamp cursor if skipFillers toggle shrinks activeEntries
  useEffect(() => {
    if (activeEntries.length > 0 && cursor >= activeEntries.length) {
      setCursor(activeEntries.length - 1);
    }
  }, [activeEntries.length, cursor]);

  const existingTerms = useMemo(
    () => new Set(words.map((w) => w.term.trim().toLowerCase())),
    [words]
  );

  // Build smart cloze spec for current sentence
  const clozeSpec = useMemo(() => {
    if (!currentEntry) return null;
    return buildSmartCloze(currentEntry.sentence.t, activeExercise.category);
  }, [currentEntry, activeExercise.category]);

  const fullSentenceMask = useMemo(() => {
    if (!currentEntry) return '';
    return buildFullSentenceMask(currentEntry.sentence.t);
  }, [currentEntry]);

  const playSegment = useCallback(
    async (startSec: number, endSec: number, allowLoop = true) => {
      const el = audioRef.current;
      if (!el) return;
      clearAudioTimers();

      try {
        el.playbackRate = playbackRate;
        el.currentTime = Math.max(0, startSec - 0.08);
        await el.play();
        setIsPlaying(true);
        setAudioError(false);

        const stopAt = endSec + 0.12;
        segmentTimerRef.current = window.setInterval(() => {
          const curEl = audioRef.current;
          if (!curEl || curEl.paused) {
            clearAudioTimers();
            setIsPlaying(false);
            return;
          }
          if (curEl.currentTime >= stopAt) {
            curEl.pause();
            if (segmentTimerRef.current !== null) {
              window.clearInterval(segmentTimerRef.current);
              segmentTimerRef.current = null;
            }
            setIsPlaying(false);

            if (allowLoop && stored.autoLoop && !isCurrentChecked) {
              loopTimeoutRef.current = window.setTimeout(() => {
                void playSegment(startSec, endSec, true);
              }, 1800);
            }
          }
        }, 60);
      } catch {
        setIsPlaying(false);
        setAudioError(true);
      }
    },
    [clearAudioTimers, playbackRate, stored.autoLoop, isCurrentChecked]
  );

  const playCurrentSentence = useCallback(() => {
    if (!currentEntry) return;
    void playSegment(currentEntry.sentence.s, currentEntry.sentence.e, true);
  }, [currentEntry, playSegment]);

  const playWithPrevContext = useCallback(() => {
    if (!currentEntry) return;
    const start = prevRawSentence ? prevRawSentence.s : currentEntry.sentence.s;
    void playSegment(start, currentEntry.sentence.e, false);
  }, [currentEntry, prevRawSentence, playSegment]);

  const resetInputsForSentence = useCallback(() => {
    setClozeInputs({});
    setClozeChecked(false);
    setClozeResults({});
    setFullInput('');
    setFullGrade(null);
  }, []);

  const goToSentence = useCallback(
    (nextPos: number, autoPlay = false) => {
      if (activeEntries.length === 0) return;
      stopAudio();
      const clamped = Math.max(0, Math.min(nextPos, activeEntries.length - 1));
      setCursor(clamped);
      resetInputsForSentence();
      updateStored((prev) => {
        const curProg = prev.progress[activeExercise.id] || {
          doneIndices: [],
          correctCount: 0,
          lastSentencePos: 0,
        };
        return {
          ...prev,
          progress: {
            ...prev.progress,
            [activeExercise.id]: { ...curProg, lastSentencePos: clamped },
          },
        };
      });

      if (autoPlay) {
        const target = activeEntries[clamped];
        if (target) {
          window.setTimeout(() => {
            void playSegment(target.sentence.s, target.sentence.e, true);
          }, 80);
        }
      }
    },
    [activeEntries, activeExercise.id, playSegment, resetInputsForSentence, stopAudio, updateStored]
  );

  const handleSelectExercise = (exId: string) => {
    if (exId === activeExercise.id) return;
    stopAudio();
    lastRestoredIdRef.current = '';
    setSelectedId(exId);
    setAudioError(false);
    resetInputsForSentence();
    setSessionCheckedCount(0);
    setSessionScoreSum(0);
    setSessionSaved(false);
  };

  const handleJumpToMap = () => {
    if (activeExercise.category !== 'map' || activeExercise.mapStartIdx === undefined) return;
    const foundPos = activeEntries.findIndex(
      (entry) => entry.originalIdx >= activeExercise.mapStartIdx!
    );
    if (foundPos >= 0) {
      goToSentence(foundPos, true);
    }
  };

  const recordSentenceResult = useCallback(
    (originalIdx: number, scorePct: number, isPerfect: boolean) => {
      setSessionCheckedCount((c) => c + 1);
      setSessionScoreSum((s) => s + scorePct);
      setSessionSaved(false);

      updateStored((prev) => {
        const existing = prev.progress[activeExercise.id] || {
          doneIndices: [],
          correctCount: 0,
          lastSentencePos: safeCursor,
        };
        const alreadyDone = existing.doneIndices.includes(originalIdx);
        const nextDone = alreadyDone
          ? existing.doneIndices
          : [...existing.doneIndices, originalIdx];
        const nextCorrect =
          !alreadyDone && isPerfect ? existing.correctCount + 1 : existing.correctCount;
        return {
          ...prev,
          progress: {
            ...prev.progress,
            [activeExercise.id]: {
              doneIndices: nextDone,
              correctCount: nextCorrect,
              lastSentencePos: safeCursor,
            },
          },
        };
      });

      // Auto-complete session when finishing the final sentence
      if (
        safeCursor === activeEntries.length - 1 &&
        onCompleteSession &&
        sessionCheckedCount + 1 >= 1
      ) {
        const total = sessionCheckedCount + 1;
        const avg = Math.round((sessionScoreSum + scorePct) / total);
        onCompleteSession({
          score: avg,
          avgResponseTimeMs: 0,
          wordIds: words.slice(0, 1).map((w) => w.id),
          totalQuestions: total,
        });
        setSessionSaved(true);
      }
    },
    [
      activeEntries.length,
      activeExercise.id,
      onCompleteSession,
      safeCursor,
      sessionCheckedCount,
      sessionScoreSum,
      updateStored,
      words,
    ]
  );

  const handleCheckCloze = () => {
    if (!clozeSpec || !currentEntry || clozeChecked) return;
    clearAudioTimers();
    const resMap: Record<number, boolean> = {};
    let rightCount = 0;
    clozeSpec.blanks.forEach((b) => {
      const ok = checkClozeBlank(clozeInputs[b.blankIndex] || '', b.target);
      resMap[b.blankIndex] = ok;
      if (ok) rightCount += 1;
    });
    const total = Math.max(1, clozeSpec.blanks.length);
    const pct = Math.round((rightCount / total) * 100);
    const allRight = rightCount === clozeSpec.blanks.length;

    setClozeResults(resMap);
    setClozeChecked(true);
    playSoundEffect(allRight ? 'correct' : 'wrong');
    recordSentenceResult(currentEntry.originalIdx, pct, allRight);
  };

  const handleCheckFull = () => {
    if (!currentEntry || fullGrade || !fullInput.trim()) return;
    clearAudioTimers();
    const grade = gradeFullSentence(fullInput, currentEntry.sentence.t);
    setFullGrade(grade);
    playSoundEffect(grade.accuracy >= 85 ? 'correct' : 'wrong');
    recordSentenceResult(currentEntry.originalIdx, grade.accuracy, grade.allCorrect);
  };

  const handleRetryFull = () => {
    setFullGrade(null);
    setTimeout(() => fullTextareaRef.current?.focus(), 40);
  };

  const handleSaveSession = () => {
    if (!onCompleteSession || sessionCheckedCount < 5 || sessionSaved) return;
    const avg = Math.round(sessionScoreSum / sessionCheckedCount);
    onCompleteSession({
      score: avg,
      avgResponseTimeMs: 0,
      wordIds: words.slice(0, 1).map((w) => w.id),
      totalQuestions: sessionCheckedCount,
    });
    setSessionSaved(true);
    playSoundEffect('correct');
  };

  const handleSaveKeyword = async (term: string) => {
    if (!onAddSuggestedWord || !currentEntry || savingTerm) return;
    const safeTerm = term.trim().slice(0, 100);
    if (!safeTerm) return;
    setSavingTerm(safeTerm);
    try {
      const now = Date.now();
      const newWord: VocabWord = {
        id: `cam-${now}-${Math.random().toString(36).slice(2, 6)}`,
        term: safeTerm,
        collocation: safeTerm.slice(0, 160),
        meaningVi: `Từ Cambridge ${activeExercise.book} Test ${activeExercise.test} (${
          activeExercise.category === 'map' ? 'Map' : 'Part 1'
        })`.slice(0, 240),
        exampleEn: currentEntry.sentence.t.slice(0, 320),
        memoryTip: `Câu ${currentEntry.originalIdx + 1} · ${activeExercise.title}`.slice(0, 300),
        topic: activeExercise.topicTag || 'General',
        status: 'new',
        srs: {
          intervalDays: 0,
          easeFactor: 2.5,
          repetitions: 0,
          nextReviewAt: now - 1000,
        },
        stats: {
          reflexAttempts: 0,
          reflexCorrect: 0,
          avgResponseTimeMs: 0,
          usedInRoleplayCount: 0,
        },
        createdAt: now,
        updatedAt: now,
      };
      await onAddSuggestedWord(newWord);
      setSavedTerms((prev) => [...prev, safeTerm.toLowerCase()]);
    } finally {
      setSavingTerm(null);
    }
  };

  const applyRate = (rate: number) => {
    setPlaybackRate(rate);
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  };

  const activeProg = stored.progress[activeExercise.id];
  const doneCount = activeProg?.doneIndices.length || 0;
  const clozeCorrectTotal = clozeChecked
    ? Object.values(clozeResults).filter(Boolean).length
    : 0;

  return (
    <div className="space-y-4">
      {/* Category & Book Filters */}
      <div className="surface-card border border-slate-200/70 p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition whitespace-nowrap ${
              categoryFilter === 'all'
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            Tất cả ({CAMBRIDGE_DICTATION_CATALOG.length})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('part1')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition whitespace-nowrap ${
              categoryFilter === 'part1'
                ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                : 'bg-white text-sky-700 border-sky-200 hover:bg-sky-50'
            }`}
          >
            <Phone className="w-3.5 h-3.5" />
            Part 1 · Hội thoại ({part1Count})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('map')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition whitespace-nowrap ${
              categoryFilter === 'map'
                ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                : 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            Part 2 · Map &amp; Chỉ đường ({mapCount})
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setBookFilter('all')}
            className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
              bookFilter === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Tất cả bộ
          </button>
          {BOOKS.map((book) => {
            const countInBook = CAMBRIDGE_DICTATION_CATALOG.filter(
              (item) =>
                item.book === book &&
                (categoryFilter === 'all' || item.category === categoryFilter)
            ).length;
            const active = bookFilter === book;
            return (
              <button
                key={book}
                type="button"
                onClick={() => setBookFilter(book)}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                  active
                    ? 'bg-slate-900 text-white'
                    : countInBook === 0
                      ? 'bg-slate-50 text-slate-400 border border-dashed border-slate-200'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Cam {book} ({countInBook})
              </button>
            );
          })}
        </div>

        {/* Exercise Selector Strip */}
        {filteredExercises.length === 0 ? (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <span>
              Cambridge {bookFilter} không có bài <strong>Map Labelling</strong> trong Part 2. Hãy
              chọn &ldquo;Tất cả bộ&rdquo; hoặc bộ khác (Cam 16, 18, 19, 20, 21).
            </span>
            <button
              type="button"
              onClick={() => setBookFilter('all')}
              className="px-3 py-1 rounded-lg bg-amber-600 text-white font-bold hover:bg-amber-700"
            >
              Xem 7 bài Map
            </button>
          </div>
        ) : (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {filteredExercises.map((item) => {
              const active = item.id === activeExercise.id;
              const prog = stored.progress[item.id];
              const done = prog?.doneIndices.length || 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectExercise(item.id)}
                  className={`shrink-0 w-[196px] p-2.5 rounded-xl border text-left transition ${
                    active
                      ? item.category === 'map'
                        ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                        : 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                      : 'bg-white text-slate-800 border-slate-200 hover:border-indigo-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] font-extrabold">
                    <span className="truncate">
                      Cam {item.book} · T{item.test}
                    </span>
                    <span
                      className={`shrink-0 px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                        active
                          ? 'bg-white/20 text-white'
                          : item.category === 'map'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-sky-100 text-sky-800'
                      }`}
                    >
                      {item.category === 'map' ? 'MAP' : 'P1'}
                    </span>
                  </div>
                  <p
                    className={`text-[11px] mt-1 line-clamp-1 font-medium ${
                      active ? 'text-white/90' : 'text-slate-600'
                    }`}
                  >
                    {item.subtitleVi}
                  </p>
                  <div
                    className={`flex items-center justify-between text-[10px] font-mono mt-1.5 ${
                      active ? 'text-white/80' : 'text-slate-400'
                    }`}
                  >
                    <span>
                      {done}/{item.sentenceCount} câu
                    </span>
                    <span>{formatDuration(item.durationSec)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Loading / Error State for Lazy Dataset */}
      {dataError ? (
        <div className="surface-card border border-rose-200 bg-rose-50 p-6 text-center text-sm font-semibold text-rose-800">
          {dataError}
        </div>
      ) : !sentencesMap ? (
        <div className="surface-card border border-slate-200/70 p-10 flex flex-col items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
          <span className="text-xs font-semibold">
            Đang tải transcript &amp; timestamp Cambridge 16–21...
          </span>
        </div>
      ) : (
        <div className="surface-card border border-slate-200/70 p-4 sm:p-6 space-y-5">
          {/* Audio Element (NO crossOrigin attribute so Cloudflare MP3 streams cleanly) */}
          <audio
            ref={audioRef}
            src={activeExercise.audioUrl}
            preload="auto"
            onEnded={() => {
              clearAudioTimers();
              setIsPlaying(false);
            }}
            onError={() => {
              clearAudioTimers();
              setIsPlaying(false);
              setAudioError(true);
            }}
          />

          {/* Exercise Header */}
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide ${
                    activeExercise.category === 'map'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-sky-100 text-sky-800'
                  }`}
                >
                  {activeExercise.category === 'map' ? 'Part 2 · Map / Plan' : 'Part 1 · Hội thoại'}
                </span>
                <span className="text-[11px] font-mono text-slate-500">
                  Đã luyện {doneCount}/{activeExercise.sentenceCount} câu
                </span>
              </div>
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                {activeExercise.title}
              </h3>
              <p className="text-xs text-slate-600">{activeExercise.subtitleVi}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeExercise.category === 'map' && activeExercise.mapStartIdx !== undefined && (
                <button
                  type="button"
                  onClick={handleJumpToMap}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-extrabold transition"
                >
                  <MapIcon className="w-3.5 h-3.5" />
                  Nhảy tới đoạn chỉ đường Map
                </button>
              )}
              <a
                href={activeExercise.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
              >
                dailydictation.com
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          {/* Mode Switcher & Ergonomic Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-1 rounded-xl bg-slate-100 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  resetInputsForSentence();
                  updateStored((prev) => ({ ...prev, mode: 'cloze' }));
                }}
                className={`px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                  stored.mode === 'cloze'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Điền từ khóa (Smart Cloze)
              </button>
              <button
                type="button"
                onClick={() => {
                  resetInputsForSentence();
                  updateStored((prev) => ({ ...prev, mode: 'full' }));
                }}
                className={`px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                  stored.mode === 'full'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Gõ cả câu (Full Sentence)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() =>
                  updateStored((prev) => ({ ...prev, skipFillers: !prev.skipFillers }))
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border transition ${
                  stored.skipFillers
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                    : 'bg-white border-slate-200 text-slate-500'
                }`}
              >
                <SkipForward className="w-3.5 h-3.5" />
                Bỏ qua câu đệm ngắn
              </button>
              <button
                type="button"
                onClick={() => {
                  const nextLoop = !stored.autoLoop;
                  if (!nextLoop && loopTimeoutRef.current !== null) {
                    window.clearTimeout(loopTimeoutRef.current);
                    loopTimeoutRef.current = null;
                  }
                  updateStored((prev) => ({ ...prev, autoLoop: nextLoop }));
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border transition ${
                  stored.autoLoop
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-white border-slate-200 text-slate-500'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                Lặp câu tự động
              </button>
              <button
                type="button"
                onClick={() => updateStored((prev) => ({ ...prev, showHints: !prev.showHints }))}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border transition ${
                  stored.showHints
                    ? 'bg-amber-50 border-amber-300 text-amber-800'
                    : 'bg-white border-slate-200 text-slate-500'
                }`}
              >
                <Lightbulb className="w-3.5 h-3.5" />
                Gợi ý chữ đầu
              </button>
            </div>
          </div>

          {/* Precision Audio Toolbar */}
          {audioError ? (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                Không phát trực tiếp được file MP3 trên mạng này. Bạn có thể mở bài gốc bên ngoài.
              </span>
              <a
                href={activeExercise.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold hover:bg-amber-700"
              >
                Mở trên DailyDictation
              </a>
            </div>
          ) : (
            <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-br from-indigo-50/70 via-white to-sky-50/50 border border-indigo-200/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (isPlaying) {
                        stopAudio();
                      } else {
                        playCurrentSentence();
                      }
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold shadow-sm transition"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-4 h-4" />
                        Dừng
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4" />
                        Nghe lại câu
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={!prevRawSentence}
                    onClick={playWithPrevContext}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-slate-700 text-xs font-bold transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Nghe kèm câu trước
                  </button>
                </div>

                {/* Speed Pills */}
                <div className="inline-flex p-0.5 rounded-xl bg-white border border-slate-200">
                  {PLAYBACK_RATES.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => applyRate(r)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-mono font-bold transition ${
                        playbackRate === r
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {r}x
                    </button>
                  ))}
                </div>
              </div>

              {/* Navigation & Progress */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeCursor <= 0}
                    onClick={() => goToSentence(safeCursor - 1, true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-xs font-bold text-slate-700"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Trước
                  </button>
                  <select
                    aria-label="Chọn câu"
                    value={safeCursor}
                    onChange={(e) => goToSentence(Number(e.target.value), true)}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:border-indigo-500"
                  >
                    {activeEntries.map((entry, idx) => {
                      const done = activeProg?.doneIndices.includes(entry.originalIdx);
                      return (
                        <option key={entry.originalIdx} value={idx}>
                          Câu {idx + 1}/{activeEntries.length} ({formatDuration(entry.sentence.s)})
                          {done ? ' ✓' : ''}
                        </option>
                      );
                    })}
                  </select>
                  <button
                    type="button"
                    disabled={safeCursor >= activeEntries.length - 1}
                    onClick={() => goToSentence(safeCursor + 1, true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-xs font-bold text-slate-700"
                  >
                    Sau
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500">
                  <Headphones className="w-3.5 h-3.5 text-indigo-500" />
                  {currentEntry && (
                    <span>
                      {formatDuration(currentEntry.sentence.s)} →{' '}
                      {formatDuration(currentEntry.sentence.e)}
                    </span>
                  )}
                </div>
              </div>

              <div className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    activeExercise.category === 'map' ? 'bg-amber-500' : 'bg-indigo-600'
                  }`}
                  style={{
                    width: `${
                      activeEntries.length > 0
                        ? ((safeCursor + 1) / activeEntries.length) * 100
                        : 0
                  }%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Active Dictation Prompt Area */}
          {currentEntry && (
            <div className="space-y-4">
              {stored.mode === 'cloze' && clozeSpec ? (
                <div className="space-y-4">
                  <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200/80 text-base sm:text-lg leading-loose text-slate-900 font-medium">
                    {clozeSpec.segments.map((seg, idx) => {
                      if (seg.type === 'text') {
                        return <span key={idx}>{seg.text}</span>;
                      }
                      const bIdx = seg.blankIndex;
                      const val = clozeInputs[bIdx] || '';
                      const isOk = clozeChecked ? Boolean(clozeResults[bIdx]) : null;
                      const chWidth = Math.min(18, Math.max(6, seg.target.length + 2));

                      return (
                        <span
                          key={idx}
                          className="inline-flex flex-wrap items-center gap-1 align-baseline mx-1 my-0.5"
                        >
                          <span className="text-[11px] font-mono font-bold text-indigo-700">
                            ({bIdx + 1})
                          </span>
                          <input
                            ref={(el) => {
                              clozeInputRefs.current[bIdx] = el;
                            }}
                            type="text"
                            disabled={clozeChecked}
                            value={val}
                            onChange={(e) =>
                              setClozeInputs((prev) => ({ ...prev, [bIdx]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                if (clozeChecked) {
                                  if (safeCursor + 1 < activeEntries.length) {
                                    goToSentence(safeCursor + 1, true);
                                  }
                                  return;
                                }
                                const nextEl = clozeInputRefs.current[bIdx + 1];
                                if (nextEl) {
                                  nextEl.focus();
                                } else {
                                  handleCheckCloze();
                                }
                              }
                            }}
                            style={{ width: `${chWidth}ch` }}
                            placeholder={stored.showHints ? seg.hint : '...'}
                            aria-label={`Chỗ trống ${bIdx + 1}`}
                            className={`px-2 py-0.5 rounded-lg border-2 text-sm sm:text-base font-bold focus:outline-none transition ${
                              clozeChecked
                                ? isOk
                                  ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                                  : 'bg-rose-50 border-rose-400 text-rose-900'
                                : 'bg-white border-indigo-200 focus:border-indigo-500 text-slate-900'
                            }`}
                          />
                          {clozeChecked && isOk && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          )}
                          {clozeChecked && !isOk && (
                            <span className="text-xs font-extrabold text-amber-900 bg-amber-100 px-1.5 py-0.5 rounded">
                              {seg.target}
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-slate-500">
                      Nhấn <kbd className="px-1.5 py-0.5 rounded bg-slate-100 font-mono">Enter</kbd>{' '}
                      để qua ô tiếp / chấm bài / sang câu mới.
                    </span>
                    <div className="flex items-center gap-2">
                      {!clozeChecked ? (
                        <button
                          type="button"
                          onClick={handleCheckCloze}
                          className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-sm transition"
                        >
                          Kiểm tra đáp án
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={resetInputsForSentence}
                            className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-bold transition"
                          >
                            Gõ lại
                          </button>
                          <button
                            type="button"
                            disabled={safeCursor >= activeEntries.length - 1}
                            onClick={() => goToSentence(safeCursor + 1, true)}
                            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-sm font-bold transition"
                          >
                            Câu tiếp theo
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Cloze Feedback Breakdown */}
                  {clozeChecked && (
                    <div
                      className={`p-4 rounded-xl border space-y-2.5 animate-fade-up ${
                        clozeCorrectTotal === clozeSpec.blanks.length
                          ? 'bg-emerald-50/70 border-emerald-200'
                          : 'bg-rose-50/60 border-rose-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-extrabold">
                        <span className="inline-flex items-center gap-1.5 text-slate-900">
                          {clozeCorrectTotal === clozeSpec.blanks.length ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <XCircle className="w-4 h-4 text-rose-600" />
                          )}
                          Đúng {clozeCorrectTotal}/{clozeSpec.blanks.length} từ khóa
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {clozeSpec.blanks.map((b) => {
                          if (clozeResults[b.blankIndex]) return null;
                          return (
                            <div
                              key={b.blankIndex}
                              className="flex flex-wrap items-center gap-2 text-xs"
                            >
                              <span className="font-mono font-bold text-slate-700">
                                ({b.blankIndex + 1}) Đáp án: <strong>{b.target}</strong>
                              </span>
                              <InlineSpellDiff
                                tokens={computeSpellDiff(clozeInputs[b.blankIndex] || '', b.target)}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* FULL SENTENCE MODE */
                <div className="space-y-4">
                  {stored.showHints && (
                    <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 font-mono text-xs sm:text-sm text-amber-900 tracking-wide">
                      <span className="text-[10px] font-sans font-bold uppercase text-amber-700 block mb-1">
                        Khung chữ gợi ý
                      </span>
                      {fullSentenceMask}
                    </div>
                  )}

                  <textarea
                    ref={fullTextareaRef}
                    rows={2}
                    disabled={Boolean(fullGrade)}
                    value={fullInput}
                    onChange={(e) => setFullInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (fullGrade) {
                          if (safeCursor + 1 < activeEntries.length) {
                            goToSentence(safeCursor + 1, true);
                          }
                        } else {
                          handleCheckFull();
                        }
                      }
                    }}
                    placeholder="Nghe câu vừa phát rồi gõ lại đầy đủ chính xác..."
                    className="w-full p-3.5 rounded-2xl bg-slate-50 border-2 border-slate-200 focus:border-indigo-500 focus:bg-white focus:outline-none text-sm sm:text-base font-semibold text-slate-900 resize-y"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-slate-500">
                      Nhấn <kbd className="px-1.5 py-0.5 rounded bg-slate-100 font-mono">Enter</kbd>{' '}
                      để chấm câu (hoặc sang câu tiếp).
                    </span>
                    <div className="flex items-center gap-2">
                      {!fullGrade ? (
                        <button
                          type="button"
                          disabled={!fullInput.trim()}
                          onClick={handleCheckFull}
                          className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-bold shadow-sm transition"
                        >
                          Chấm câu
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={handleRetryFull}
                            className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-bold transition"
                          >
                            Gõ thử lại
                          </button>
                          <button
                            type="button"
                            disabled={safeCursor >= activeEntries.length - 1}
                            onClick={() => goToSentence(safeCursor + 1, true)}
                            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-sm font-bold transition"
                          >
                            Câu tiếp theo
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {fullGrade && (
                    <div
                      className={`p-4 rounded-xl border space-y-3 animate-fade-up ${
                        fullGrade.accuracy >= 85
                          ? 'bg-emerald-50/70 border-emerald-200'
                          : 'bg-rose-50/60 border-rose-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                          {fullGrade.accuracy >= 85 ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <XCircle className="w-4 h-4 text-rose-600" />
                          )}
                          Chính xác {fullGrade.accuracy}% ({fullGrade.matchedCount}/
                          {fullGrade.totalCount} từ)
                        </span>
                      </div>

                      <div className="text-xs sm:text-sm text-slate-800 bg-white/80 rounded-xl p-3 border border-slate-200/60">
                        <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">
                          Transcript chuẩn
                        </span>
                        <span className="font-semibold">{currentEntry.sentence.t}</span>
                      </div>

                      {/* Word-by-word diff */}
                      <div className="flex flex-wrap gap-1.5">
                        {fullGrade.words.map((w, idx) =>
                          w.status === 'match' ? (
                            <span
                              key={idx}
                              className="px-2 py-0.5 rounded-lg bg-emerald-100/80 text-emerald-900 text-xs font-semibold"
                            >
                              {w.targetWord}
                            </span>
                          ) : w.status === 'missing' ? (
                            <span
                              key={idx}
                              title="Từ bị thiếu"
                              className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold underline decoration-2"
                            >
                              {w.targetWord}
                            </span>
                          ) : (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-rose-200 text-xs"
                            >
                              <span className="font-bold text-slate-800">{w.targetWord}:</span>
                              {w.diff && <InlineSpellDiff tokens={w.diff} />}
                            </span>
                          )
                        )}
                      </div>

                      {fullGrade.extraWords.length > 0 && (
                        <p className="text-[11px] text-rose-700 font-semibold">
                          Từ gõ thừa: {fullGrade.extraWords.join(', ')}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Vocabulary Capture Strip (Shown after checking) */}
              {isCurrentChecked && clozeSpec && clozeSpec.saveableKeywords.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-700">
                      <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                      Lưu nhanh từ khóa IELTS từ câu này vào kho SRS:
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {clozeSpec.saveableKeywords.map((kw) => {
                      const already =
                        existingTerms.has(kw.toLowerCase()) ||
                        savedTerms.includes(kw.toLowerCase());
                      return (
                        <button
                          key={kw}
                          type="button"
                          disabled={already || !onAddSuggestedWord || savingTerm === kw}
                          onClick={() => void handleSaveKeyword(kw)}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                            already
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-white border-indigo-200 text-indigo-700 hover:bg-indigo-50'
                          }`}
                        >
                          {already ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Plus className="w-3.5 h-3.5" />
                          )}
                          {kw}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Manual Save Session Bar once >= 5 sentences checked */}
              {onCompleteSession && sessionCheckedCount >= 5 && (
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-600">
                    Phiên hiện tại: <strong>{sessionCheckedCount}</strong> câu · Trung bình{' '}
                    <strong className="font-mono text-indigo-700">
                      {Math.round(sessionScoreSum / sessionCheckedCount)}%
                    </strong>
                  </span>
                  <button
                    type="button"
                    disabled={sessionSaved}
                    onClick={handleSaveSession}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
                      sessionSaved
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                    }`}
                  >
                    {sessionSaved ? (
                      <>
                        <Check className="w-3.5 h-3.5" /> Đã lưu phiên luyện
                      </>
                    ) : (
                      <>
                        <Save className="w-3.5 h-3.5" /> Lưu phiên luyện
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
