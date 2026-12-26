import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as MapIcon,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  ZoomIn,
  X,
  CheckCircle2,
  XCircle,
  AlertCircle,
  AlertTriangle,
  Plus,
  Check,
  ExternalLink,
  ArrowRight,
} from 'lucide-react';
import { VocabWord } from '../types';
import { CAMBRIDGE_MAP_TESTS, CambridgeMapTest } from '../data/cambridgeMapTests';
import { playSoundEffect } from '../utils/speech';

interface CambridgeMapLabellingPanelProps {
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

const MAP_SCORES_KEY = 'echovocab_map_scores_v1';
const PLAYBACK_RATES = [0.75, 1.0, 1.25] as const;

function readBestScores(): Record<string, number> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(MAP_SCORES_KEY);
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
      localStorage.setItem(MAP_SCORES_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

function formatAudioTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const CambridgeMapLabellingPanel: React.FC<CambridgeMapLabellingPanelProps> = ({
  words,
  onAddSuggestedWord,
  onCompleteSession,
  pauseSignal = 0,
}) => {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [bestScores, setBestScores] = useState<Record<string, number>>(() => readBestScores());
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [savedTerms, setSavedTerms] = useState<string[]>([]);
  const [savingTerm, setSavingTerm] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [audioError, setAudioError] = useState(false);
  const [playingClipQNum, setPlayingClipQNum] = useState<number | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const clipTimerRef = useRef<number | null>(null);

  const activeMap: CambridgeMapTest = CAMBRIDGE_MAP_TESTS[selectedIdx] || CAMBRIDGE_MAP_TESTS[0];

  const clearClipTimer = useCallback(() => {
    if (clipTimerRef.current !== null) {
      window.clearInterval(clipTimerRef.current);
      clipTimerRef.current = null;
    }
    setPlayingClipQNum(null);
  }, []);

  const stopAudio = useCallback(() => {
    clearClipTimer();
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
  }, [clearClipTimer]);

  useEffect(() => {
    return () => {
      clearClipTimer();
      audioRef.current?.pause();
    };
  }, [clearClipTimer]);

  useEffect(() => {
    if (pauseSignal > 0) stopAudio();
  }, [pauseSignal, stopAudio]);

  const existingTerms = useMemo(
    () => new Set(words.map((w) => w.term.trim().toLowerCase())),
    [words]
  );

  // Track letters already used on other questions (visual cue only)
  const usedLettersByOther = useCallback(
    (qNum: number): Set<string> => {
      const s = new Set<string>();
      Object.entries(answers).forEach(([k, v]) => {
        if (Number(k) !== qNum && v) s.add(v);
      });
      return s;
    },
    [answers]
  );

  const resetTestState = useCallback(() => {
    stopAudio();
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
    }
    setCurrentTime(0);
    setDuration(0);
    setAudioError(false);
    setAnswers({});
    setSubmitted(false);
    setZoomOpen(false);
  }, [stopAudio]);

  const handleSelectMap = (idx: number) => {
    if (idx === selectedIdx) return;
    resetTestState();
    setSelectedIdx(idx);
  };

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    clearClipTimer();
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
    clearClipTimer();
    const next = Math.max(0, Math.min(el.duration || 9999, el.currentTime + deltaSec));
    el.currentTime = next;
    setCurrentTime(next);
  };

  const applyRate = (rate: number) => {
    setPlaybackRate(rate);
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  };

  const jumpToMapStart = async () => {
    const el = audioRef.current;
    if (!el) return;
    clearClipTimer();
    const target = Math.max(0, activeMap.mapStartSec - 0.5);
    try {
      el.playbackRate = playbackRate;
      el.currentTime = target;
      setCurrentTime(target);
      await el.play();
      setAudioError(false);
    } catch {
      setAudioError(true);
    }
  };

  const playEvidenceClip = async (qNum: number, startSec: number, endSec: number) => {
    const el = audioRef.current;
    if (!el) return;
    clearClipTimer();
    try {
      el.playbackRate = playbackRate;
      const startAt = Math.max(0, startSec - 0.15);
      el.currentTime = startAt;
      setCurrentTime(startAt);
      setPlayingClipQNum(qNum);
      await el.play();
      setAudioError(false);

      const stopAt = endSec + 0.25;
      clipTimerRef.current = window.setInterval(() => {
        const curEl = audioRef.current;
        if (!curEl || curEl.paused) {
          clearClipTimer();
          return;
        }
        if (curEl.currentTime >= stopAt) {
          curEl.pause();
          clearClipTimer();
        }
      }, 60);
    } catch {
      clearClipTimer();
      setAudioError(true);
    }
  };

  const handleSubmit = () => {
    if (submitted) return;
    const total = Math.max(1, activeMap.questions.length);
    const correctCount = activeMap.questions.filter(
      (q) => (answers[q.qNum] || '').toUpperCase() === q.answer.toUpperCase()
    ).length;
    const pctScore = Math.round((correctCount / total) * 100);

    setSubmitted(true);
    setBestScores(saveBestScore(activeMap.id, correctCount));
    playSoundEffect(correctCount >= Math.ceil(total * 0.67) ? 'correct' : 'wrong');

    if (onCompleteSession) {
      onCompleteSession({
        score: pctScore,
        avgResponseTimeMs: 0,
        wordIds: words.slice(0, 1).map((w) => w.id),
        totalQuestions: total,
      });
    }
  };

  const handleSaveTerm = async (term: string, exampleSentence?: string) => {
    if (!onAddSuggestedWord || savingTerm) return;
    const safeTerm = term.trim().slice(0, 100);
    if (!safeTerm) return;
    setSavingTerm(safeTerm);
    try {
      const now = Date.now();
      const newWord: VocabWord = {
        id: `map-${now}-${Math.random().toString(36).slice(2, 6)}`,
        term: safeTerm,
        collocation: safeTerm.slice(0, 160),
        meaningVi: `Địa điểm / từ vựng Map (${activeMap.title})`.slice(0, 240),
        exampleEn: (exampleSentence || '').slice(0, 320),
        memoryTip: `Cambridge ${activeMap.book} Test ${activeMap.test} · Part 2 Map`.slice(0, 300),
        topic: activeMap.topicTag || 'Travel',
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

  const answeredCount = activeMap.questions.filter((q) => Boolean(answers[q.qNum])).length;
  const correctCount = submitted
    ? activeMap.questions.filter(
        (q) => (answers[q.qNum] || '').toUpperCase() === q.answer.toUpperCase()
      ).length
    : 0;

  return (
    <div className="space-y-4">
      {/* Test Picker Strip */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {CAMBRIDGE_MAP_TESTS.map((m, idx) => {
          const active = idx === selectedIdx;
          const best = bestScores[m.id];
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => handleSelectMap(idx)}
              className={`shrink-0 w-[205px] p-3 rounded-xl border text-left transition ${
                active
                  ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                  : 'bg-white text-slate-800 border-slate-200 hover:border-amber-300'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-xs font-extrabold">
                <span className="inline-flex items-center gap-1">
                  <MapIcon className="w-3.5 h-3.5 shrink-0" />
                  Cam {m.book} · Test {m.test}
                </span>
                {typeof best === 'number' && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                      active ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {best}/{m.questions.length}
                  </span>
                )}
              </div>
              <p
                className={`text-[11px] font-semibold mt-1 truncate ${
                  active ? 'text-white' : 'text-slate-700'
                }`}
              >
                {m.title}
              </p>
              <p
                className={`text-[10px] mt-0.5 truncate ${
                  active ? 'text-amber-100' : 'text-slate-500'
                }`}
              >
                {m.questions.length} câu ({m.letterOptions[0]}–
                {m.letterOptions[m.letterOptions.length - 1]})
              </p>
            </button>
          );
        })}
      </div>

      {/* Audio Player + Map Cue Jump */}
      <div className="surface-card border border-amber-200/80 bg-gradient-to-br from-amber-50/60 via-white to-orange-50/40 p-4 sm:p-5 space-y-3">
        <audio
          ref={audioRef}
          src={activeMap.audioUrl}
          preload="metadata"
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            clearClipTimer();
            setIsPlaying(false);
          }}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            setDuration(el.duration || 0);
            el.playbackRate = playbackRate;
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onError={() => {
            clearClipTimer();
            setAudioError(true);
          }}
        />

        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-slate-900 text-sm sm:text-base">
              Cambridge {activeMap.book} · Test {activeMap.test} — {activeMap.title}
            </h3>
            <p className="text-xs text-slate-600">{activeMap.titleVi}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void jumpToMapStart()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold shadow-sm transition"
            >
              <MapIcon className="w-3.5 h-3.5" />
              Tua tới đoạn Map ({formatAudioTime(activeMap.mapStartSec)})
            </button>
            <a
              href={activeMap.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
            >
              Nguồn
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {audioError ? (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              Không phát trực tiếp được file MP3 trên mạng này.
            </span>
            <a
              href={activeMap.audioUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1 rounded-lg bg-amber-600 text-white font-bold hover:bg-amber-700"
            >
              Mở MP3 gốc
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
                className="w-11 h-11 rounded-full bg-amber-600 hover:bg-amber-700 text-white flex items-center justify-center shadow-sm transition shrink-0"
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
                  clearClipTimer();
                  const val = Number(e.target.value);
                  if (audioRef.current) audioRef.current.currentTime = val;
                  setCurrentTime(val);
                }}
                className="flex-1 accent-amber-600"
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
                      ? 'bg-amber-600 text-white'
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

      {/* Split-View Exam Workspace: Map Image (left) + Letter Selectors (right) */}
      <div className="grid lg:grid-cols-[1.12fr_1fr] gap-5 items-start">
        {/* Left: Map Diagram Card */}
        <div className="surface-card border border-slate-200/70 p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-2">
            <div>
              <h4 className="font-extrabold text-slate-900 text-sm">
                {activeMap.questionRange}
              </h4>
              <p className="text-xs text-slate-500 italic mt-0.5">{activeMap.instructions}</p>
            </div>
            <button
              type="button"
              onClick={() => setZoomOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition shrink-0"
            >
              <ZoomIn className="w-3.5 h-3.5" />
              Phóng to
            </button>
          </div>

          <button
            type="button"
            onClick={() => setZoomOpen(true)}
            className="block w-full rounded-xl overflow-hidden border border-slate-200 bg-white hover:border-amber-300 transition cursor-zoom-in"
            aria-label="Phóng to bản đồ"
          >
            <img
              src={activeMap.imageUrl}
              alt={activeMap.title}
              className="w-full h-auto object-contain bg-white"
            />
          </button>
          <p className="text-[11px] text-slate-400 text-center">
            Chạm vào ảnh bản đồ để phóng to toàn màn hình khi làm trên điện thoại / tablet.
          </p>
        </div>

        {/* Right: Interactive Letter Selector Questions */}
        <div className="surface-card border border-slate-200/70 p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h4 className="font-extrabold text-slate-900 text-sm">Chọn chữ cái vị trí</h4>
            <span className="text-[11px] font-mono font-bold text-slate-500">
              Đã chọn {answeredCount}/{activeMap.questions.length}
            </span>
          </div>

          <div className="space-y-3">
            {activeMap.questions.map((q) => {
              const selectedLetter = (answers[q.qNum] || '').toUpperCase();
              const isCorrect = submitted && selectedLetter === q.answer.toUpperCase();
              const usedElsewhere = usedLettersByOther(q.qNum);

              return (
                <div
                  key={q.qNum}
                  className={`p-3 rounded-xl border transition space-y-2.5 ${
                    submitted
                      ? isCorrect
                        ? 'bg-emerald-50/70 border-emerald-200'
                        : 'bg-rose-50/70 border-rose-200'
                      : 'bg-slate-50/60 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      <span className="font-mono text-indigo-700 mr-1.5">({q.qNum})</span>
                      {q.label}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-lg font-mono text-xs font-black ${
                        submitted
                          ? isCorrect
                            ? 'bg-emerald-600 text-white'
                            : 'bg-rose-600 text-white'
                          : selectedLetter
                            ? 'bg-indigo-600 text-white'
                            : 'bg-white border border-dashed border-slate-300 text-slate-400'
                      }`}
                    >
                      {selectedLetter || '?'}
                      {submitted && !isCorrect ? ` → ${q.answer}` : ''}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {activeMap.letterOptions.map((letter) => {
                      const isPicked = selectedLetter === letter;
                      const isOfficial = letter === q.answer.toUpperCase();
                      const isUsedOther = !isPicked && usedElsewhere.has(letter);

                      let cls =
                        'bg-white border-slate-200 text-slate-700 hover:border-indigo-400 hover:text-indigo-700';
                      if (submitted) {
                        if (isOfficial) {
                          cls = 'bg-emerald-600 border-emerald-600 text-white font-black';
                        } else if (isPicked) {
                          cls = 'bg-rose-500 border-rose-500 text-white line-through';
                        } else {
                          cls = 'bg-white/60 border-slate-200 text-slate-300';
                        }
                      } else if (isPicked) {
                        cls = 'bg-indigo-600 border-indigo-600 text-white shadow-sm';
                      } else if (isUsedOther) {
                        cls =
                          'bg-slate-100/80 border-slate-200 text-slate-400 opacity-65 hover:opacity-100';
                      }

                      return (
                        <button
                          key={letter}
                          type="button"
                          disabled={submitted}
                          onClick={() =>
                            setAnswers((prev) => ({
                              ...prev,
                              [q.qNum]: prev[q.qNum] === letter ? '' : letter,
                            }))
                          }
                          className={`relative w-8 h-8 rounded-lg border font-mono text-xs font-bold transition ${cls}`}
                        >
                          {letter}
                          {!submitted && isUsedOther && (
                            <span
                              className="w-1 h-1 rounded-full bg-slate-400 absolute top-1 right-1"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {!submitted ? (
            <button
              type="button"
              onClick={handleSubmit}
              className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-extrabold shadow-sm transition"
            >
              Nộp bài Map ({answeredCount}/{activeMap.questions.length} câu đã chọn)
            </button>
          ) : (
            <div className="p-4 rounded-xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] text-amber-200 font-semibold">
                  Kết quả Map · Cam {activeMap.book} Test {activeMap.test}
                </p>
                <div className="text-xl font-black font-mono tabular-nums mt-0.5">
                  {correctCount} / {activeMap.questions.length} câu đúng (
                  {Math.round((correctCount / activeMap.questions.length) * 100)}%)
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetTestState}
                  className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition"
                >
                  Làm lại
                </button>
                {selectedIdx + 1 < CAMBRIDGE_MAP_TESTS.length && (
                  <button
                    type="button"
                    onClick={() => handleSelectMap(selectedIdx + 1)}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-white text-xs font-bold transition"
                  >
                    Map tiếp theo <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Detailed Route Review After Submit */}
      {submitted && (
        <div className="surface-card border border-slate-200/70 p-4 sm:p-5 space-y-3 animate-fade-up">
          <h4 className="text-xs font-extrabold text-slate-700 uppercase tracking-wide">
            Giải thích chỉ đường từng vị trí &amp; bẫy đề thi
          </h4>
          <div className="grid md:grid-cols-2 gap-3">
            {activeMap.questions.map((q) => {
              const userChoice = (answers[q.qNum] || '').toUpperCase();
              const isCorrect = userChoice === q.answer.toUpperCase();
              const saveTerm = q.saveableTerm;
              const alreadySaved =
                Boolean(saveTerm) &&
                (existingTerms.has(saveTerm!.toLowerCase()) ||
                  savedTerms.includes(saveTerm!.toLowerCase()));
              const quoteMatch = q.explanation.match(/'([^']{12,})'/);

              return (
                <div
                  key={q.qNum}
                  className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                    isCorrect
                      ? 'bg-emerald-50/50 border-emerald-200'
                      : 'bg-rose-50/50 border-rose-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                      {isCorrect ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      )}
                      <span>
                        ({q.qNum}) {q.label}:{' '}
                        <strong className="font-mono text-emerald-800">{q.answer}</strong>
                        {!isCorrect && (
                          <span className="text-rose-700 font-normal ml-1">
                            (bạn chọn {userChoice || 'trống'})
                          </span>
                        )}
                      </span>
                    </span>

                    <div className="flex items-center gap-1.5">
                      {q.audioStart !== undefined && q.audioEnd !== undefined && (
                        <button
                          type="button"
                          onClick={() =>
                            void playEvidenceClip(q.qNum, q.audioStart!, q.audioEnd!)
                          }
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition ${
                            playingClipQNum === q.qNum
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50'
                          }`}
                        >
                          <Volume2 className="w-3 h-3" />
                          Nghe ({formatAudioTime(q.audioStart)})
                        </button>
                      )}
                      {saveTerm && onAddSuggestedWord && (
                        <button
                          type="button"
                          disabled={alreadySaved || savingTerm === saveTerm}
                          onClick={() => void handleSaveTerm(saveTerm, quoteMatch?.[1])}
                          className={`inline-flex items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-bold transition ${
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

                  {q.explanation && (
                    <p className="text-slate-700 leading-relaxed">{q.explanation}</p>
                  )}

                  {q.commonTrap && (
                    <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        <strong>Bẫy thường gặp:</strong> {q.commonTrap}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Fullscreen Zoom Lightbox */}
      {zoomOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Bản đồ phóng to: ${activeMap.title}`}
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex flex-col items-center justify-center p-3 sm:p-6"
          onClick={() => setZoomOpen(false)}
        >
          <div
            className="w-full max-w-5xl max-h-[92vh] bg-white rounded-2xl overflow-hidden flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="font-extrabold text-slate-900 text-sm truncate">
                  Cam {activeMap.book} Test {activeMap.test} — {activeMap.title}
                </h4>
                <p className="text-[11px] text-slate-500 truncate">{activeMap.instructions}</p>
              </div>
              <button
                type="button"
                onClick={() => setZoomOpen(false)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold shrink-0"
              >
                <X className="w-4 h-4" />
                Đóng
              </button>
            </div>
            <div className="overflow-auto p-3 bg-slate-50 flex-1 flex items-center justify-center">
              <img
                src={activeMap.imageUrl}
                alt={activeMap.title}
                className="max-w-none sm:max-w-full w-[900px] sm:w-full h-auto rounded-lg bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
