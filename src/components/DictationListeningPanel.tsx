import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Headphones,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Plus,
  Check,
  ExternalLink,
  AlertCircle,
  Eye,
  EyeOff,
  Sparkles,
  BookOpen,
  AlertTriangle,
  Loader2,
  Map as MapIcon,
} from 'lucide-react';
import { VocabWord } from '../types';
import {
  IELTS_LISTENING_PART1_TESTS,
  ListeningAnswerSpec,
  ListeningPart1Test,
  ListeningSegment,
} from '../data/ieltsListeningPart1';
import { getSprintWordsFromBank, IDV_ACTIVE_SPRINT } from '../data/idvSprint';
import {
  applyReflexResult,
  buildRecallHint,
  getLeechCount,
  isLeechWord,
  isRecallAnswerMatch,
  maskTermInExample,
  recordWordHit,
  recordWordMiss,
} from '../utils/srs';
import {
  computeSpellDiff,
  isListeningAnswerCorrect,
  SpellDiffToken,
} from '../utils/spellDiff';
import { playSoundEffect, speakText } from '../utils/speech';
import { CambridgeSentenceDictation } from './CambridgeSentenceDictation';

const CambridgeMapLabellingPanel = React.lazy(() =>
  import('./CambridgeMapLabellingPanel').then((m) => ({ default: m.CambridgeMapLabellingPanel }))
);

interface DictationListeningPanelProps {
  words: VocabWord[];
  onWordUpdated: (word: VocabWord) => Promise<void>;
  onAddSuggestedWord?: (word: VocabWord) => Promise<void>;
  onCompleteSession?: (result: {
    score: number;
    avgResponseTimeMs: number;
    wordIds: string[];
    totalQuestions?: number;
  }) => void;
  onBack?: () => void;
}

type SubMode = 'part1' | 'map' | 'cambridge' | 'vocab';
type Part1Pack = 'cambridge' | 'ieltsup';
type VocabDeck = 'sprint' | 'leech' | 'random';

const PART1_BOOKS = [21, 20, 19, 18, 17, 16] as const;

const PART1_SCORES_KEY = 'echovocab_part1_scores_v1';
const PLAYBACK_RATES = [0.75, 1.0, 1.25] as const;

function readBestScores(): Record<string, number> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(PART1_SCORES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, number>)
      : {};
  } catch {
    return {};
  }
}

function saveBestScore(testId: string, correct: number): Record<string, number> {
  const prev = readBestScores();
  const next = { ...prev, [testId]: Math.max(prev[testId] || 0, correct) };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PART1_SCORES_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage errors
  }
  return next;
}

function formatAudioTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

const SpellDiffView: React.FC<{ tokens: SpellDiffToken[] }> = ({ tokens }) => (
  <div className="inline-flex flex-wrap items-center gap-0.5 font-mono text-xs font-bold tracking-wide">
    {tokens.map((tok, i) => {
      if (tok.char === ' ') {
        return (
          <span key={i} className="inline-block w-2">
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

export const DictationListeningPanel: React.FC<DictationListeningPanelProps> = ({
  words,
  onWordUpdated,
  onAddSuggestedWord,
  onCompleteSession,
  onBack,
}) => {
  const [subMode, setSubMode] = useState<SubMode>('part1');
  const [camPauseSignal, setCamPauseSignal] = useState(0);
  const [mapPauseSignal, setMapPauseSignal] = useState(0);

  // ---------- Part 1 Real Audio Tests State ----------
  const [part1Pack, setPart1Pack] = useState<Part1Pack>('cambridge');
  const [part1BookFilter, setPart1BookFilter] = useState<number | 'all'>('all');
  const [camPart1Tests, setCamPart1Tests] = useState<ListeningPart1Test[] | null>(null);
  const [camPart1Error, setCamPart1Error] = useState<string | null>(null);
  const [selectedTestIdx, setSelectedTestIdx] = useState(0);
  const [bestScores, setBestScores] = useState<Record<string, number>>(() => readBestScores());
  const [part1Inputs, setPart1Inputs] = useState<Record<number, string>>({});
  const [multiSelections, setMultiSelections] = useState<Record<number, string[]>>({});
  const [submitted, setSubmitted] = useState(false);
  const [savedTerms, setSavedTerms] = useState<string[]>([]);
  const [savingTerm, setSavingTerm] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [audioError, setAudioError] = useState(false);
  const [playingEvidenceQNum, setPlayingEvidenceQNum] = useState<number | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const evidenceTimerRef = useRef<number | null>(null);
  const inputRefs = useRef<Record<number, HTMLInputElement | null>>({});

  // Lazy-load 24 Cambridge 16-21 Part 1 exam sheets
  useEffect(() => {
    let active = true;
    import('../data/cambridgePart1ExamData')
      .then((mod) => {
        if (active) setCamPart1Tests(mod.CAMBRIDGE_PART1_EXAM_TESTS);
      })
      .catch(() => {
        if (active) {
          setCamPart1Error('Không tải được bộ đề Cambridge 16–21 Part 1. Bạn có thể chuyển sang IELTS-Up.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const visiblePart1Tests: ListeningPart1Test[] = useMemo(() => {
    if (part1Pack === 'ieltsup') return IELTS_LISTENING_PART1_TESTS;
    if (!camPart1Tests) return [];
    if (part1BookFilter === 'all') return camPart1Tests;
    return camPart1Tests.filter((t) => t.book === part1BookFilter);
  }, [part1Pack, camPart1Tests, part1BookFilter]);

  const safeTestIdx = Math.min(selectedTestIdx, Math.max(0, visiblePart1Tests.length - 1));
  const activeTest: ListeningPart1Test | null = visiblePart1Tests[safeTestIdx] || null;

  const clearEvidenceTimer = useCallback(() => {
    if (evidenceTimerRef.current !== null) {
      window.clearInterval(evidenceTimerRef.current);
      evidenceTimerRef.current = null;
    }
    setPlayingEvidenceQNum(null);
  }, []);

  const existingTerms = useMemo(
    () => new Set(words.map((w) => w.term.trim().toLowerCase())),
    [words]
  );

  // Stop audio on unmount or switching tabs
  useEffect(() => {
    const el = audioRef.current;
    return () => {
      clearEvidenceTimer();
      el?.pause();
    };
  }, [clearEvidenceTimer]);

  useEffect(() => {
    if (subMode !== 'part1' && audioRef.current) {
      clearEvidenceTimer();
      audioRef.current.pause();
      setIsPlaying(false);
    }
    if (subMode !== 'cambridge') {
      setCamPauseSignal((n) => n + 1);
    }
    if (subMode !== 'map') {
      setMapPauseSignal((n) => n + 1);
    }
  }, [subMode, clearEvidenceTimer]);

  const resetTestState = useCallback(() => {
    clearEvidenceTimer();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setAudioError(false);
    setPart1Inputs({});
    setMultiSelections({});
    setSubmitted(false);
  }, [clearEvidenceTimer]);

  const handleSelectTest = (idx: number) => {
    if (idx === safeTestIdx) return;
    resetTestState();
    setSelectedTestIdx(idx);
  };

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    clearEvidenceTimer();
    if (el.paused) {
      try {
        el.playbackRate = playbackRate;
        await el.play();
        setAudioError(false);
      } catch {
        setAudioError(true);
      }
    } else {
      el.pause();
    }
  };

  const seekBy = (deltaSec: number) => {
    const el = audioRef.current;
    if (!el) return;
    clearEvidenceTimer();
    const next = Math.max(0, Math.min(el.duration || 9999, el.currentTime + deltaSec));
    el.currentTime = next;
    setCurrentTime(next);
  };

  const playPart1Evidence = async (qNum: number, startSec: number, endSec: number) => {
    const el = audioRef.current;
    if (!el) return;
    clearEvidenceTimer();
    try {
      el.playbackRate = playbackRate;
      const startAt = Math.max(0, startSec - 0.15);
      el.currentTime = startAt;
      setCurrentTime(startAt);
      setPlayingEvidenceQNum(qNum);
      await el.play();
      setAudioError(false);

      const stopAt = endSec + 0.25;
      evidenceTimerRef.current = window.setInterval(() => {
        const curEl = audioRef.current;
        if (!curEl || curEl.paused) {
          clearEvidenceTimer();
          return;
        }
        if (curEl.currentTime >= stopAt) {
          curEl.pause();
          clearEvidenceTimer();
        }
      }, 60);
    } catch {
      clearEvidenceTimer();
      setAudioError(true);
    }
  };

  const applyRate = (rate: number) => {
    setPlaybackRate(rate);
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  };

  const answerByQNum = useMemo(() => {
    const map = new Map<number, ListeningAnswerSpec>();
    activeTest?.answers.forEach((a) => map.set(a.qNum, a));
    return map;
  }, [activeTest]);

  const checkSingleQ = useCallback(
    (qNum: number): { correct: boolean; bestTarget: string; userVal: string } => {
      const spec = answerByQNum.get(qNum);
      if (!spec) return { correct: false, bestTarget: '', userVal: '' };
      if (spec.isMultiSelect) {
        const chosen = [...(multiSelections[qNum] || [])].sort().join(',');
        const expected = 'B,D';
        const correct = chosen === expected;
        return { correct, bestTarget: spec.displayAnswer, userVal: chosen };
      }
      const userVal = (part1Inputs[qNum] || '').trim();
      const res = isListeningAnswerCorrect(userVal, spec.accepted);
      return { ...res, userVal };
    },
    [answerByQNum, multiSelections, part1Inputs]
  );

  const part1Result = useMemo(() => {
    if (!submitted || !activeTest) return null;
    const items = activeTest.answers.map((a) => ({
      spec: a,
      ...checkSingleQ(a.qNum),
    }));
    const correctCount = items.filter((i) => i.correct).length;
    return {
      items,
      correctCount,
      total: activeTest.answers.length,
    };
  }, [submitted, activeTest, checkSingleQ]);

  const handleSubmitPart1 = () => {
    if (submitted || !activeTest) return;
    clearEvidenceTimer();
    const items = activeTest.answers.map((a) => checkSingleQ(a.qNum));
    const correctCount = items.filter((i) => i.correct).length;
    const total = Math.max(1, activeTest.answers.length);
    const pctScore = Math.round((correctCount / total) * 100);

    setSubmitted(true);
    setBestScores(saveBestScore(activeTest.id, correctCount));
    playSoundEffect(correctCount >= Math.ceil(total * 0.7) ? 'correct' : 'wrong');

    if (onCompleteSession) {
      onCompleteSession({
        score: pctScore,
        avgResponseTimeMs: 0,
        wordIds: words.slice(0, 1).map((w) => w.id),
        totalQuestions: total,
      });
    }
  };

  const handleSaveListeningTerm = async (term: string, exampleSentence?: string) => {
    if (!onAddSuggestedWord || savingTerm || !activeTest) return;
    const safeTerm = term.trim().slice(0, 100);
    if (!safeTerm) return;
    setSavingTerm(safeTerm);
    try {
      const now = Date.now();
      const labelPrefix = activeTest.sourceLabel || `Đề ${activeTest.testNumber}`;
      const newWord: VocabWord = {
        id: `listen-${now}-${Math.random().toString(36).slice(2, 6)}`,
        term: safeTerm,
        collocation: safeTerm.slice(0, 160),
        meaningVi: `Từ IELTS Listening Part 1 (${activeTest.title})`.slice(0, 240),
        exampleEn: (exampleSentence || '').slice(0, 320),
        memoryTip: `Gặp trong ${labelPrefix} - ${activeTest.title}`.slice(0, 300),
        topic: activeTest.topicTag || 'General',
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

  const handleToggleMulti = (qNum: number, val: string, maxSelect: number) => {
    if (submitted) return;
    setMultiSelections((prev) => {
      const cur = prev[qNum] || [];
      if (cur.includes(val)) {
        return { ...prev, [qNum]: cur.filter((x) => x !== val) };
      }
      if (cur.length >= maxSelect) {
        return { ...prev, [qNum]: [...cur.slice(1), val] };
      }
      return { ...prev, [qNum]: [...cur, val] };
    });
  };

  const renderSegments = (segments: ListeningSegment[]) =>
    segments.map((seg, idx) => {
      if (seg.type === 'text') {
        return <span key={idx}>{seg.text}</span>;
      }
      const qNum = seg.qNum;
      const val = part1Inputs[qNum] || '';
      const evalRes = submitted ? checkSingleQ(qNum) : null;
      const spec = answerByQNum.get(qNum);

      return (
        <span
          key={idx}
          className="inline-flex flex-wrap items-center gap-1 align-baseline mx-0.5 my-0.5"
        >
          <span className="text-[11px] font-mono font-bold text-indigo-700">({qNum})</span>
          <input
            ref={(el) => {
              inputRefs.current[qNum] = el;
            }}
            type="text"
            disabled={submitted}
            value={val}
            onChange={(e) =>
              setPart1Inputs((prev) => ({ ...prev, [qNum]: e.target.value }))
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                const nextEl = inputRefs.current[qNum + 1] || inputRefs.current[qNum + 2];
                nextEl?.focus();
              }
            }}
            placeholder={seg.placeholder || `Đáp án ${qNum}`}
            className={`w-36 sm:w-40 px-2.5 py-1 rounded-lg border text-xs sm:text-sm font-semibold focus:outline-none transition ${
              submitted
                ? evalRes?.correct
                  ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                  : 'bg-rose-50 border-rose-300 text-rose-900'
                : 'bg-white border-slate-300 focus:border-indigo-500 text-slate-900'
            }`}
            aria-label={`Câu ${qNum}`}
          />
          {submitted && evalRes?.correct && (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          {submitted && evalRes && !evalRes.correct && spec && (
            <span className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
              {spec.displayAnswer}
            </span>
          )}
        </span>
      );
    });

  // ---------- Vocab Dictation State ----------
  const sprintPool = useMemo(() => getSprintWordsFromBank(words), [words]);
  const leechPool = useMemo(() => words.filter((w) => isLeechWord(w.id)), [words]);

  const [vocabDeck, setVocabDeck] = useState<VocabDeck>(() =>
    sprintPool.length > 0 ? 'sprint' : 'random'
  );
  const [dictQueue, setDictQueue] = useState<VocabWord[]>([]);
  const [dictIdx, setDictIdx] = useState(0);
  const [dictInput, setDictInput] = useState('');
  const [showMeaningHint, setShowMeaningHint] = useState(true);
  const [dictResult, setDictResult] = useState<{
    correct: boolean;
    diff: SpellDiffToken[];
    target: string;
  } | null>(null);
  const [dictCorrectCount, setDictCorrectCount] = useState(0);
  const [dictDone, setDictDone] = useState(false);
  const reinforceAddedRef = useRef(0);

  const buildVocabQueue = useCallback(
    (deck: VocabDeck): VocabWord[] => {
      if (deck === 'sprint' && sprintPool.length > 0) {
        return [...sprintPool].sort((a, b) => getLeechCount(b.id) - getLeechCount(a.id));
      }
      if (deck === 'leech' && leechPool.length > 0) {
        return [...leechPool].sort((a, b) => getLeechCount(b.id) - getLeechCount(a.id));
      }
      return [...words].sort(() => Math.random() - 0.5).slice(0, 10);
    },
    [sprintPool, leechPool, words]
  );

  const startVocabDictation = useCallback(
    (deck: VocabDeck) => {
      setVocabDeck(deck);
      const q = buildVocabQueue(deck);
      setDictQueue(q);
      setDictIdx(0);
      setDictInput('');
      setDictResult(null);
      setDictCorrectCount(0);
      setDictDone(false);
      reinforceAddedRef.current = 0;
      if (q[0]) {
        speakText(q[0].exampleEn || q[0].collocation, 1.0);
      }
    },
    [buildVocabQueue]
  );

  useEffect(() => {
    if (subMode === 'vocab' && dictQueue.length === 0 && words.length > 0) {
      startVocabDictation(vocabDeck);
    }
  }, [subMode, dictQueue.length, words.length, vocabDeck, startVocabDictation]);

  const currentDictWord = dictQueue[dictIdx];

  const handleCheckDictation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentDictWord || dictResult || !dictInput.trim()) return;

    const correct = isRecallAnswerMatch(
      dictInput,
      currentDictWord.term,
      currentDictWord.collocation
    );
    const diff = computeSpellDiff(dictInput, currentDictWord.term);
    setDictResult({ correct, diff, target: currentDictWord.term });
    playSoundEffect(correct ? 'correct' : 'wrong');

    if (correct) {
      recordWordHit(currentDictWord.id, 1);
      setDictCorrectCount((c) => c + 1);
      await onWordUpdated(applyReflexResult(currentDictWord, true, 2500));
    } else {
      recordWordMiss(currentDictWord.id);
      await onWordUpdated(applyReflexResult(currentDictWord, false, 5000));
      if (reinforceAddedRef.current < 8) {
        reinforceAddedRef.current += 1;
        setDictQueue((prev) => [...prev, currentDictWord]);
      }
    }
    speakText(currentDictWord.term, 0.9);
  };

  const handleNextDictation = () => {
    if (dictIdx + 1 >= dictQueue.length) {
      setDictDone(true);
      if (onCompleteSession && dictQueue.length > 0) {
        onCompleteSession({
          score: Math.round((dictCorrectCount / dictQueue.length) * 100),
          avgResponseTimeMs: 0,
          wordIds: Array.from(new Set(dictQueue.map((w) => w.id))).slice(0, 50),
          totalQuestions: dictQueue.length,
        });
      }
      return;
    }
    const nextIdx = dictIdx + 1;
    setDictIdx(nextIdx);
    setDictInput('');
    setDictResult(null);
    const nextWord = dictQueue[nextIdx];
    if (nextWord) {
      speakText(nextWord.exampleEn || nextWord.collocation, 1.0);
    }
  };

  return (
    <div className="space-y-5 animate-fade-up">
      {/* Top Header & Submode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600">
            <Headphones className="w-3.5 h-3.5" />
            Phòng Luyện Nghe Điền Từ (Dictation)
          </p>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-0.5">
            {subMode === 'part1'
              ? `Phiếu đề IELTS Listening Part 1 (${IELTS_LISTENING_PART1_TESTS.length + 24} đề)`
              : subMode === 'map'
                ? 'Nhìn Bản Đồ điền đáp án (Cambridge 16–21 Map)'
                : subMode === 'cambridge'
                  ? 'Chép từng câu Cambridge 16–21 (Part 1 & Map)'
                  : 'Nghe & gõ chính tả từ vựng IDV'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap p-1 rounded-xl bg-slate-100 text-xs font-semibold gap-0.5">
            <button
              type="button"
              onClick={() => setSubMode('part1')}
              className={`px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                subMode === 'part1' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              Phiếu đề Part 1 (33)
            </button>
            <button
              type="button"
              onClick={() => setSubMode('map')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                subMode === 'map' ? 'bg-white text-amber-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              Nhìn Map Part 2 (6)
            </button>
            <button
              type="button"
              onClick={() => setSubMode('cambridge')}
              className={`px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                subMode === 'cambridge' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              Chép từng câu (31)
            </button>
            <button
              type="button"
              onClick={() => setSubMode('vocab')}
              className={`px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                subMode === 'vocab' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              Từ vựng IDV
            </button>
          </div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600 transition"
            >
              Quay lại
            </button>
          )}
        </div>
      </div>

      {/* ================= SUBMODE MAP: 6 VISUAL MAP LABELLING TESTS ================= */}
      {subMode === 'map' && (
        <React.Suspense
          fallback={
            <div className="surface-card border border-slate-200/70 p-10 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
              <span className="text-xs font-semibold">Đang tải bộ đề bản đồ Cambridge 16–21...</span>
            </div>
          }
        >
          <CambridgeMapLabellingPanel
            words={words}
            onAddSuggestedWord={onAddSuggestedWord}
            onCompleteSession={onCompleteSession}
            pauseSignal={mapPauseSignal}
          />
        </React.Suspense>
      )}

      {/* ================= SUBMODE 0: CAMBRIDGE 16-21 SENTENCE DICTATION ================= */}
      {subMode === 'cambridge' && (
        <CambridgeSentenceDictation
          words={words}
          onAddSuggestedWord={onAddSuggestedWord}
          onCompleteSession={onCompleteSession}
          pauseSignal={camPauseSignal}
        />
      )}

      {/* ================= SUBMODE 1: 33 REAL IELTS PART 1 TESTS ================= */}
      {subMode === 'part1' && (
        <div className="space-y-4">
          {/* Source Pack Filter + Book Chips */}
          <div className="surface-card border border-slate-200/70 p-3 sm:p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap p-1 rounded-xl bg-slate-100 text-xs font-bold gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    resetTestState();
                    setPart1Pack('cambridge');
                    setSelectedTestIdx(0);
                  }}
                  className={`px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                    part1Pack === 'cambridge'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  Cambridge 16–21 (24 đề thi thật)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetTestState();
                    setPart1Pack('ieltsup');
                    setSelectedTestIdx(0);
                  }}
                  className={`px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                    part1Pack === 'ieltsup'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  IELTS-Up bổ trợ (9 đề)
                </button>
              </div>
              {part1Pack === 'cambridge' && (
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      resetTestState();
                      setPart1BookFilter('all');
                      setSelectedTestIdx(0);
                    }}
                    className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      part1BookFilter === 'all'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    Tất cả
                  </button>
                  {PART1_BOOKS.map((book) => (
                    <button
                      key={book}
                      type="button"
                      onClick={() => {
                        resetTestState();
                        setPart1BookFilter(book);
                        setSelectedTestIdx(0);
                      }}
                      className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                        part1BookFilter === book
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Cam {book}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {part1Pack === 'cambridge' && camPart1Error ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                {camPart1Error}
              </div>
            ) : part1Pack === 'cambridge' && !camPart1Tests ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500 font-semibold">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                Đang tải 24 phiếu đề Cambridge 16–21 Part 1...
              </div>
            ) : (
              /* Test Picker Chips */
              <div className="flex gap-2 overflow-x-auto pb-1">
                {visiblePart1Tests.map((t, idx) => {
                  const active = idx === safeTestIdx;
                  const best = bestScores[t.id];
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSelectTest(idx)}
                      className={`shrink-0 px-3 py-2 rounded-xl border text-left transition ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold whitespace-nowrap">
                        <span>{t.sourceLabel || `Đề ${t.testNumber}`}</span>
                        {typeof best === 'number' && (
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                              active
                                ? 'bg-white/20 text-white'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {best}/{t.questionCount}
                          </span>
                        )}
                      </div>
                      <div
                        className={`text-[10px] mt-0.5 max-w-[155px] truncate ${
                          active ? 'text-indigo-100' : 'text-slate-500'
                        }`}
                      >
                        {t.title}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {activeTest && (
            <>
              {/* Real Audio Player */}
              <div className="surface-card border border-indigo-200/80 bg-gradient-to-br from-indigo-50/60 via-white to-sky-50/40 p-4 sm:p-5 space-y-3">
                <audio
                  ref={audioRef}
                  src={activeTest.audioUrl}
                  preload="metadata"
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onEnded={() => {
                    clearEvidenceTimer();
                    setIsPlaying(false);
                  }}
                  onLoadedMetadata={(e) => {
                    const el = e.currentTarget;
                    setDuration(el.duration || 0);
                    el.playbackRate = playbackRate;
                  }}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  onError={() => {
                    clearEvidenceTimer();
                    setAudioError(true);
                  }}
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-extrabold text-slate-900 text-sm sm:text-base">
                      {activeTest.sourceLabel || `Đề ${activeTest.testNumber}`}: {activeTest.title}
                    </h3>
                    <p className="text-xs text-slate-600">{activeTest.titleVi}</p>
                  </div>
                  <a
                    href={activeTest.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
                  >
                    {activeTest.book
                      ? 'Nguồn: dailydictation.com / ieltsvault.com'
                      : 'Nguồn: ielts-up.com'}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

            {audioError ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  Không phát trực tiếp được file MP3 trên mạng này.
                </span>
                <a
                  href={activeTest.audioUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1 rounded-lg bg-amber-600 text-white font-bold hover:bg-amber-700"
                >
                  Mở file MP3 gốc
                </a>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => seekBy(-5)}
                    aria-label="Tua lùi 5 giây"
                    className="p-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-0.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="font-mono text-[10px]">5s</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void togglePlay()}
                    aria-label={isPlaying ? 'Tạm dừng' : 'Phát audio'}
                    className="w-11 h-11 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center shadow-sm transition shrink-0"
                  >
                    {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => seekBy(5)}
                    aria-label="Tua tới 5 giây"
                    className="p-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-0.5"
                  >
                    <span className="font-mono text-[10px]">5s</span>
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex-1 flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 w-9 text-right shrink-0">
                    {formatAudioTime(currentTime)}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={duration || 1}
                    step={0.5}
                    value={Math.min(currentTime, duration || 1)}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (audioRef.current) audioRef.current.currentTime = val;
                      setCurrentTime(val);
                    }}
                    className="flex-1 accent-indigo-600"
                    aria-label="Thanh thời gian audio"
                  />
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 w-9 shrink-0">
                    {formatAudioTime(duration)}
                  </span>
                </div>

                <div className="inline-flex p-0.5 rounded-xl bg-white border border-slate-200 shrink-0 self-start sm:self-auto">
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
            )}
          </div>

          {/* Authentic Form / Note Completion Sheet */}
          <div className="surface-card border border-slate-200/70 p-4 sm:p-6 space-y-6">
            {activeTest.sections.map((sec, sIdx) => (
              <div key={sIdx} className="space-y-3">
                <div className="border-b border-slate-100 pb-2">
                  <h4 className="font-extrabold text-slate-900 text-sm sm:text-base">
                    {sec.heading}
                  </h4>
                  <p className="text-xs text-slate-500 italic mt-0.5">{sec.instructions}</p>
                </div>

                {sec.tableHeaders ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs sm:text-sm border-collapse">
                      <thead>
                        <tr className="bg-slate-50 text-slate-700">
                          {sec.tableHeaders.map((h, hIdx) => (
                            <th
                              key={hIdx}
                              className="border border-slate-200 px-3 py-2 text-left font-bold"
                            >
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sec.rows.map((row, rIdx) =>
                          row.cells ? (
                            <tr key={rIdx} className="hover:bg-slate-50/50">
                              {row.cells.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className={`border border-slate-200 px-3 py-2.5 align-top whitespace-pre-line text-slate-800 ${
                                    cIdx === 0 ? 'font-semibold bg-slate-50/40' : ''
                                  }`}
                                >
                                  {renderSegments(cell)}
                                </td>
                              ))}
                            </tr>
                          ) : (
                            <tr key={rIdx}>
                              <td
                                colSpan={sec.tableHeaders!.length}
                                className="border border-slate-200 px-3 py-2.5 bg-slate-50/40 text-slate-800"
                              >
                                {row.label && (
                                  <strong className="mr-2 text-slate-700">{row.label}:</strong>
                                )}
                                {row.segments && renderSegments(row.segments)}
                              </td>
                            </tr>
                          )
                        )}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {sec.rows.map((row, rIdx) => {
                      if (row.multiChoice) {
                        const mc = row.multiChoice;
                        const chosen = multiSelections[mc.qNum] || [];
                        const evalRes = submitted ? checkSingleQ(mc.qNum) : null;
                        return (
                          <div key={rIdx} className="p-4 space-y-2.5 bg-white">
                            <p className="text-xs sm:text-sm font-bold text-slate-900">
                              ({mc.qNum}) {mc.prompt}
                            </p>
                            <div className="grid sm:grid-cols-2 gap-2">
                              {mc.options.map((opt) => {
                                const selected = chosen.includes(opt.value);
                                const isRightOpt = opt.value === 'B' || opt.value === 'D';
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    disabled={submitted}
                                    onClick={() =>
                                      handleToggleMulti(mc.qNum, opt.value, mc.maxSelect)
                                    }
                                    className={`p-2.5 rounded-xl border text-left text-xs font-medium transition ${
                                      submitted
                                        ? isRightOpt
                                          ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-bold'
                                          : selected
                                            ? 'bg-rose-50 border-rose-300 text-rose-800'
                                            : 'bg-slate-50 border-slate-200 text-slate-500'
                                        : selected
                                          ? 'bg-indigo-50 border-indigo-500 text-indigo-900 font-bold'
                                          : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-700'
                                    }`}
                                  >
                                    <span className="font-mono font-bold mr-1.5">
                                      {opt.value}.
                                    </span>
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>
                            {submitted && evalRes && !evalRes.correct && (
                              <p className="text-xs font-bold text-amber-800">
                                Đáp án đúng: {evalRes.bestTarget}
                              </p>
                            )}
                          </div>
                        );
                      }

                      if (row.isHeader) {
                        return (
                          <div
                            key={rIdx}
                            className="px-3.5 py-2 bg-slate-50/90 font-extrabold text-xs sm:text-sm text-slate-800"
                          >
                            {row.segments && renderSegments(row.segments)}
                          </div>
                        );
                      }

                      return (
                        <div
                          key={rIdx}
                          className={`px-3.5 py-2.5 grid gap-2 text-xs sm:text-sm whitespace-pre-line ${
                            row.label ? 'sm:grid-cols-[200px_1fr] sm:items-center' : ''
                          } ${row.isExample ? 'bg-slate-50/80 italic text-slate-500' : 'bg-white text-slate-800'}`}
                        >
                          {row.label && (
                            <div className="font-semibold text-slate-600">{row.label}</div>
                          )}
                          <div className="leading-relaxed">
                            {row.segments && renderSegments(row.segments)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}

            {/* Submit / Result Bar */}
            {!submitted ? (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <span className="text-xs text-slate-500">
                  Mẹo: nhấn <kbd className="px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[11px]">Enter</kbd> để nhảy nhanh sang câu tiếp theo.
                </span>
                <button
                  type="button"
                  onClick={handleSubmitPart1}
                  className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-sm transition"
                >
                  Nộp bài &amp; Soi chính tả
                </button>
              </div>
            ) : (
              part1Result && (
                <div className="space-y-4 pt-4 border-t border-slate-200 animate-fade-up">
                  <div className="p-4 rounded-xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs text-indigo-200 font-semibold">
                        Kết quả {activeTest.sourceLabel || `Đề ${activeTest.testNumber}`} · {activeTest.title}
                      </p>
                      <div className="text-2xl font-black font-mono tabular-nums mt-0.5">
                        {part1Result.correctCount} / {part1Result.total} câu đúng (
                        {Math.round((part1Result.correctCount / part1Result.total) * 100)}%)
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={resetTestState}
                        className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition"
                      >
                        Làm lại đề này
                      </button>
                      {safeTestIdx + 1 < visiblePart1Tests.length && (
                        <button
                          type="button"
                          onClick={() => handleSelectTest(safeTestIdx + 1)}
                          className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold transition"
                        >
                          Đề tiếp theo <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Detailed Spell Diff & Explanation Breakdown */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-extrabold text-slate-700 uppercase tracking-wide">
                      Soi lỗi chính tả, giải thích &amp; nghe lại đúng câu đáp án
                    </h4>
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      {part1Result.items.map(({ spec, correct, bestTarget, userVal }) => {
                        const saveTerm = spec.saveableTerm;
                        const canSave =
                          Boolean(onAddSuggestedWord) &&
                          Boolean(saveTerm) &&
                          !existingTerms.has(saveTerm!.toLowerCase()) &&
                          !savedTerms.includes(saveTerm!.toLowerCase());
                        const alreadySaved =
                          Boolean(saveTerm) &&
                          (existingTerms.has(saveTerm!.toLowerCase()) ||
                            savedTerms.includes(saveTerm!.toLowerCase()));
                        const quoteMatch = spec.explanation?.match(/'([^']{12,})'/);

                        return (
                          <div
                            key={spec.qNum}
                            className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                              correct
                                ? 'bg-emerald-50/60 border-emerald-200'
                                : 'bg-rose-50/60 border-rose-200'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="font-mono font-bold text-slate-800 inline-flex items-center gap-1">
                                {correct ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                )}
                                Câu {spec.qNum}
                              </span>
                              <div className="flex items-center gap-1">
                                {spec.audioStart !== undefined && spec.audioEnd !== undefined && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void playPart1Evidence(
                                        spec.qNum,
                                        spec.audioStart!,
                                        spec.audioEnd!
                                      )
                                    }
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                                      playingEvidenceQNum === spec.qNum
                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                        : 'bg-white border-indigo-200 text-indigo-700 hover:bg-indigo-50'
                                    }`}
                                  >
                                    <Volume2 className="w-3 h-3" />
                                    Nghe ({formatAudioTime(spec.audioStart)})
                                  </button>
                                )}
                                {saveTerm && onAddSuggestedWord && (
                                  <button
                                    type="button"
                                    disabled={!canSave || savingTerm === saveTerm}
                                    onClick={() =>
                                      void handleSaveListeningTerm(saveTerm, quoteMatch?.[1])
                                    }
                                    className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg text-[10px] font-bold transition ${
                                      alreadySaved
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-50'
                                    }`}
                                  >
                                    {alreadySaved ? (
                                      <>
                                        <Check className="w-3 h-3" /> Đã lưu
                                      </>
                                    ) : (
                                      <>
                                        <Plus className="w-3 h-3" /> Lưu từ
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="text-slate-700">
                              Đáp án chuẩn:{' '}
                              <strong className="text-slate-900">{spec.displayAnswer}</strong>
                            </div>
                            {!correct && !spec.isMultiSelect && (
                              <div className="pt-0.5 flex flex-wrap items-center gap-1.5">
                                <span className="text-slate-500">Soi chữ:</span>
                                <SpellDiffView
                                  tokens={computeSpellDiff(userVal, bestTarget)}
                                />
                              </div>
                            )}
                            {spec.explanation && (
                              <p className="text-[11px] text-slate-600 leading-relaxed pt-0.5">
                                {spec.explanation}
                              </p>
                            )}
                            {spec.commonTrap && (
                              <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                                <span>
                                  <strong>Bẫy đề thi:</strong> {spec.commonTrap}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )
            )}
          </div>
            </>
          )}
        </div>
      )}

      {/* ================= SUBMODE 2: IDV VOCABULARY DICTATION ================= */}
      {subMode === 'vocab' && (
        <div className="space-y-4">
          {/* Deck Selector */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => startVocabDictation('sprint')}
                disabled={sprintPool.length === 0}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  vocabDeck === 'sprint'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                } disabled:opacity-50`}
              >
                Thi 3 ngày IDV Buổi {IDV_ACTIVE_SPRINT.sessionNumber} ({sprintPool.length})
              </button>
              <button
                type="button"
                onClick={() => startVocabDictation('leech')}
                disabled={leechPool.length === 0}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  vocabDeck === 'leech'
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                } disabled:opacity-50`}
              >
                Hay quên ({leechPool.length})
              </button>
              <button
                type="button"
                onClick={() => startVocabDictation('random')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  vocabDeck === 'random'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                10 từ ngẫu nhiên
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowMeaningHint((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
            >
              {showMeaningHint ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showMeaningHint ? 'Ẩn nghĩa Việt' : 'Hiện nghĩa Việt'}
            </button>
          </div>

          {dictDone ? (
            <div className="surface-card border border-slate-200/70 p-8 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                <Sparkles className="w-7 h-7" />
              </div>
              <h3 className="text-2xl font-extrabold text-slate-900">
                Hoàn thành phiên Nghe chính tả!
              </h3>
              <p className="text-sm text-slate-600">
                Bạn gõ đúng chính tả{' '}
                <strong className="font-mono text-emerald-700">
                  {dictCorrectCount}/{dictQueue.length}
                </strong>{' '}
                câu.
              </p>
              <button
                type="button"
                onClick={() => startVocabDictation(vocabDeck)}
                className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold transition"
              >
                Luyện lại lượt mới
              </button>
            </div>
          ) : currentDictWord ? (
            <div className="surface-card border border-slate-200/70 p-6 sm:p-8 space-y-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span className="font-mono tabular-nums">
                  Câu {dictIdx + 1} / {dictQueue.length}
                </span>
                <span>{currentDictWord.topic}</span>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 py-2">
                <button
                  type="button"
                  onClick={() =>
                    speakText(currentDictWord.exampleEn || currentDictWord.collocation, 1.0)
                  }
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-sm transition"
                >
                  <Volume2 className="w-5 h-5" />
                  Nghe câu (1.0x)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    speakText(currentDictWord.exampleEn || currentDictWord.collocation, 0.75)
                  }
                  className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-sm font-bold transition"
                >
                  <Headphones className="w-4 h-4" />
                  Nghe chậm (0.75x)
                </button>
                <button
                  type="button"
                  onClick={() => speakText(currentDictWord.term, 0.8)}
                  className="inline-flex items-center gap-1.5 px-4 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
                >
                  Nghe riêng từ
                </button>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 text-center space-y-2">
                <p className="text-sm sm:text-base font-medium text-slate-800 leading-relaxed">
                  &ldquo;
                  {maskTermInExample(
                    currentDictWord.exampleEn || currentDictWord.collocation,
                    currentDictWord.term,
                    currentDictWord.collocation
                  )}
                  &rdquo;
                </p>
                <p className="text-xs font-mono text-indigo-700">
                  {buildRecallHint(currentDictWord.term, Boolean(dictResult))}
                </p>
                {showMeaningHint && (
                  <p className="text-xs font-semibold text-slate-500 inline-flex items-center gap-1">
                    <BookOpen className="w-3.5 h-3.5" />
                    {currentDictWord.meaningVi}
                  </p>
                )}
              </div>

              <form onSubmit={(e) => void handleCheckDictation(e)} className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    disabled={Boolean(dictResult)}
                    value={dictInput}
                    onChange={(e) => setDictInput(e.target.value)}
                    placeholder="Gõ chính xác từ bạn vừa nghe được..."
                    autoFocus
                    className="flex-1 px-4 py-3 rounded-xl bg-slate-50 border border-slate-300 focus:border-indigo-500 focus:bg-white focus:outline-none text-sm font-bold text-slate-900"
                  />
                  {!dictResult ? (
                    <button
                      type="submit"
                      disabled={!dictInput.trim()}
                      className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-bold transition whitespace-nowrap"
                    >
                      Kiểm tra chính tả
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleNextDictation}
                      className="inline-flex items-center justify-center gap-1.5 px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition whitespace-nowrap"
                    >
                      {dictIdx + 1 >= dictQueue.length ? 'Xem kết quả' : 'Câu tiếp theo'}
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {dictResult && (
                  <div
                    className={`p-4 rounded-xl border space-y-2 animate-fade-up ${
                      dictResult.correct
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-sm font-extrabold">
                      {dictResult.correct ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          Chính xác tuyệt đối!
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4 text-rose-600" />
                          Chưa đúng chính tả — sẽ lặp lại cuối lượt để bạn nhớ chắc!
                        </>
                      )}
                    </div>
                    <div className="text-xs">
                      Đáp án: <strong className="text-slate-900">{dictResult.target}</strong> ·{' '}
                      <span>{currentDictWord.meaningVi}</span>
                    </div>
                    {!dictResult.correct && (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs pt-0.5">
                        <span className="text-slate-600">Soi chữ:</span>
                        <SpellDiffView tokens={dictResult.diff} />
                      </div>
                    )}
                  </div>
                )}
              </form>
            </div>
          ) : (
            <div className="surface-card border border-slate-200/70 p-8 text-center text-sm text-slate-500">
              Không có từ nào trong bộ lọc này. Hãy chọn bộ từ khác.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
