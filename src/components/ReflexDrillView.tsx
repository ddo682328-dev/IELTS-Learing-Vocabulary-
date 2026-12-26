import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Zap,
  Keyboard,
  ListChecks,
  Volume2,
  CheckCircle2,
  XCircle,
  RotateCcw,
  ArrowRight,
  Timer,
  Radio,
  Target,
  Award,
  MessageCircle,
  AlertCircle,
  Headphones,
  Loader2,
} from 'lucide-react';
import { FeedbackSummary, IeltsSpeakingFeedback, RoleplayCorrection, VocabWord } from '../types';
import {
  applyReflexResult,
  applyRoleplayUsage,
  getLeechCount,
  recordWordHit,
  recordWordMiss,
  scoreReflexAnswer,
} from '../utils/srs';
import { getSprintWordsFromBank, IDV_ACTIVE_SPRINT } from '../data/idvSprint';
import { playSoundEffect, speakText } from '../utils/speech';
import { generateLiveSessionFeedback } from '../services/gemini';
import { LiveVoicePanel, LiveSessionEndPayload } from './LiveVoicePanel';
import { MissionWordUsedEvent } from '../lib/geminiLive';

const DictationListeningPanel = React.lazy(() =>
  import('./DictationListeningPanel').then((m) => ({ default: m.DictationListeningPanel }))
);

interface ReflexDrillViewProps {
  words: VocabWord[];
  targetWords?: VocabWord[];
  minQuestions?: number;
  autoReinforceWrong?: boolean;
  isDailyStage?: boolean;
  onWordUpdated: (word: VocabWord) => Promise<void>;
  onAddSuggestedWord?: (word: VocabWord) => Promise<void>;
  onCompleteSession?: (result: {
    score: number;
    avgResponseTimeMs: number;
    wordIds: string[];
    totalQuestions?: number;
    missionsCompletedIds?: string[];
    feedbackSummary?: FeedbackSummary;
  }) => void;
}

type DrillMode = 'live' | 'choice' | 'input' | 'dictation';
type PromptKind = 'meaning' | 'blank' | 'collocation' | 'intent';

interface DrillQuestion {
  word: VocabWord;
  kind: PromptKind;
  promptLabel: string;
  promptText: string;
  options: string[];
  isReinforce?: boolean;
}

const TIME_LIMIT_MS = 5000;
const BLANK_TIME_LIMIT_MS = 7000;
const MAX_REINFORCE_QUESTIONS = 10;

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSingleQuestion(
  word: VocabWord,
  allWords: VocabWord[],
  kind: PromptKind,
  isReinforce = false
): DrillQuestion {
  const seenTerms = new Set<string>([word.term.trim().toLowerCase()]);
  const distractors: string[] = [];
  const shuffledAll = [...allWords].sort(() => Math.random() - 0.5);
  for (const w of shuffledAll) {
    if (distractors.length >= 3) break;
    const key = w.term.trim().toLowerCase();
    if (!key || seenTerms.has(key)) continue;
    seenTerms.add(key);
    distractors.push(w.term);
  }

  const options = [...distractors, word.term].sort(() => Math.random() - 0.5);

  let promptLabel = 'Vietnamese Prompt';
  let promptText = word.meaningVi;
  const regex = new RegExp(`\\b${escapeRegex(word.term)}\\b`, 'i');
  const fallbackRegex = new RegExp(escapeRegex(word.term), 'i');

  if (kind === 'blank' && word.exampleEn) {
    if (regex.test(word.exampleEn)) {
      promptLabel = 'Fill in the Blank';
      promptText = word.exampleEn.replace(regex, '______');
    } else if (fallbackRegex.test(word.exampleEn)) {
      promptLabel = 'Fill in the Blank';
      promptText = word.exampleEn.replace(fallbackRegex, '______');
    } else {
      promptLabel = 'Complete the Collocation';
      promptText = `${word.meaningVi} → (${word.collocation.replace(fallbackRegex, '______')})`;
    }
  } else if (kind === 'collocation' && word.collocation && word.collocation !== word.term) {
    promptLabel = 'Complete the Collocation';
    promptText = `${word.meaningVi} → (${word.collocation.replace(fallbackRegex, '______')})`;
  } else if (kind === 'intent') {
    promptLabel = 'Quick Communication Intent';
    promptText = `Bạn muốn diễn đạt ý: "${word.meaningVi}"`;
  }

  return { word, kind, promptLabel, promptText, options, isReinforce };
}

function buildQuestions(pool: VocabWord[], allWords: VocabWord[], count = 5): DrillQuestion[] {
  if (pool.length === 0) return [];
  const kinds: PromptKind[] = ['meaning', 'blank', 'collocation', 'intent'];
  const effectiveTarget = Math.min(Math.max(1, count), Math.max(pool.length * 3, 1));

  const firstPass = [...pool].sort(() => Math.random() - 0.5);
  const pickedWords: VocabWord[] = [];

  for (const w of firstPass) {
    if (pickedWords.length >= effectiveTarget) break;
    pickedWords.push(w);
  }

  // If target count > pool size, top up round-robin prioritizing higher leech words (no adjacent duplicate)
  if (pickedWords.length < effectiveTarget) {
    const priorityExtras = [...pool].sort((a, b) => {
      const leechDiff = getLeechCount(b.id) - getLeechCount(a.id);
      if (leechDiff !== 0) return leechDiff;
      return Math.random() - 0.5;
    });
    let cursor = 0;
    while (pickedWords.length < effectiveTarget) {
      const prevId = pickedWords[pickedWords.length - 1]?.id;
      let chosen = priorityExtras[cursor % priorityExtras.length];
      if (priorityExtras.length > 1 && chosen.id === prevId) {
        cursor += 1;
        chosen = priorityExtras[cursor % priorityExtras.length];
      }
      pickedWords.push(chosen);
      cursor += 1;
    }
  }

  return pickedWords.map((word, idx) => {
    const kind = kinds[idx % kinds.length];
    const isRepeat = idx >= pool.length;
    return buildSingleQuestion(word, allWords, kind, isRepeat);
  });
}

export const ReflexDrillView: React.FC<ReflexDrillViewProps> = ({
  words,
  targetWords,
  minQuestions,
  autoReinforceWrong,
  isDailyStage = false,
  onWordUpdated,
  onAddSuggestedWord,
  onCompleteSession,
}) => {
  const sourcePool = useMemo(
    () => (targetWords && targetWords.length > 0 ? targetWords : words),
    [targetWords, words]
  );
  const sprintPool = useMemo(() => getSprintWordsFromBank(words), [words]);

  const [questionCountPreset, setQuestionCountPreset] = useState<5 | 10 | 25>(() =>
    sprintPool.length >= 2 ? 25 : 5
  );

  const activePool = useMemo(() => {
    if (isDailyStage) return sourcePool;
    if (questionCountPreset >= 25 && sprintPool.length >= 2) return sprintPool;
    return sourcePool;
  }, [isDailyStage, questionCountPreset, sprintPool, sourcePool]);

  const effectiveQuestionCount =
    minQuestions ?? (isDailyStage ? Math.max(5, sourcePool.length) : questionCountPreset);
  const shouldReinforce =
    autoReinforceWrong ?? (!isDailyStage && questionCountPreset >= 25);

  const [mode, setMode] = useState<DrillMode>(() =>
    isDailyStage ? 'choice' : sprintPool.length >= 2 ? 'choice' : 'live'
  );
  const [started, setStarted] = useState(isDailyStage);
  const [questions, setQuestions] = useState<DrillQuestion[]>(() =>
    buildQuestions(activePool, words, effectiveQuestionCount)
  );
  const [qIndex, setQIndex] = useState(0);
  const [remainingMs, setRemainingMs] = useState(TIME_LIMIT_MS);
  const [typedAnswer, setTypedAnswer] = useState('');
  const [feedback, setFeedback] = useState<{
    status: 'correct' | 'wrong' | 'timeout';
    points: number;
    timeMs: number;
    answer: string;
  } | null>(null);
  const [scores, setScores] = useState<number[]>([]);
  const [responseTimes, setResponseTimes] = useState<number[]>([]);
  const [finished, setFinished] = useState(false);

  // Live Voice Reflex state
  const [liveCompletedTerms, setLiveCompletedTerms] = useState<string[]>([]);
  const [liveCorrections, setLiveCorrections] = useState<RoleplayCorrection[]>([]);
  const [liveIeltsFeedback, setLiveIeltsFeedback] = useState<IeltsSpeakingFeedback | null>(null);
  const [liveGeneratingFeedback, setLiveGeneratingFeedback] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const startTimeRef = useRef<number>(Date.now());
  const feedbackRef = useRef(feedback);
  feedbackRef.current = feedback;
  const liveCompletedRef = useRef<string[]>([]);
  liveCompletedRef.current = liveCompletedTerms;
  const reinforceCountRef = useRef(0);

  const currentQ = questions[qIndex];
  const currentTimeLimitMs = currentQ?.kind === 'blank' ? BLANK_TIME_LIMIT_MS : TIME_LIMIT_MS;
  const liveDrillWords = useMemo(() => questions.slice(0, 8).map((q) => q.word), [questions]);

  const handleEvaluate = useCallback(
    async (userText: string, timedOut = false) => {
      if (feedbackRef.current || !currentQ) return;

      const limitMs = currentQ.kind === 'blank' ? BLANK_TIME_LIMIT_MS : TIME_LIMIT_MS;
      const elapsed = timedOut
        ? limitMs
        : Math.min(limitMs, Date.now() - startTimeRef.current);
      const normalizedInput = userText.trim().toLowerCase();
      const normalizedTarget = currentQ.word.term.trim().toLowerCase();
      const normalizedColloc = currentQ.word.collocation.trim().toLowerCase();

      const isCorrect =
        !timedOut &&
        (normalizedInput === normalizedTarget ||
          normalizedInput === normalizedColloc ||
          normalizedInput.includes(normalizedTarget));

      const pts = scoreReflexAnswer(isCorrect, Math.min(TIME_LIMIT_MS, elapsed));
      setFeedback({
        status: timedOut ? 'timeout' : isCorrect ? 'correct' : 'wrong',
        points: pts,
        timeMs: elapsed,
        answer: currentQ.word.term,
      });

      if (isCorrect) {
        recordWordHit(currentQ.word.id, 1);
      } else {
        recordWordMiss(currentQ.word.id);
        if (
          shouldReinforce &&
          mode !== 'live' &&
          reinforceCountRef.current < MAX_REINFORCE_QUESTIONS
        ) {
          reinforceCountRef.current += 1;
          const altKind: PromptKind =
            currentQ.kind === 'meaning' ? 'blank' : currentQ.kind === 'blank' ? 'collocation' : 'meaning';
          const reinforceQ = buildSingleQuestion(currentQ.word, words, altKind, true);
          setQuestions((prev) => {
            const insertAt = Math.min(prev.length, qIndex + 4);
            const next = [...prev];
            next.splice(insertAt, 0, reinforceQ);
            return next;
          });
        }
      }

      setScores((prev) => [...prev, pts]);
      setResponseTimes((prev) => [...prev, elapsed]);
      playSoundEffect(isCorrect ? 'correct' : 'wrong');
      speakText(currentQ.word.collocation);

      const updated = applyReflexResult(currentQ.word, isCorrect, Math.min(TIME_LIMIT_MS, elapsed));
      await onWordUpdated(updated);
    },
    [currentQ, onWordUpdated, shouldReinforce, mode, words, qIndex]
  );

  useEffect(() => {
    if (!started || finished || feedback || !currentQ || mode === 'live' || mode === 'dictation')
      return;

    startTimeRef.current = Date.now();
    setRemainingMs(currentTimeLimitMs);

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - startTimeRef.current;
      const left = Math.max(0, currentTimeLimitMs - elapsed);
      setRemainingMs(left);
      if (left <= 0) {
        window.clearInterval(interval);
        handleEvaluate('', true);
      }
    }, 50);

    return () => window.clearInterval(interval);
  }, [started, finished, feedback, qIndex, currentQ, handleEvaluate, mode, currentTimeLimitMs]);

  const handleLiveReflexWordDetected = (event: MissionWordUsedEvent) => {
    if (!event.isNatural) return;
    const matched = liveDrillWords.find(
      (w) =>
        w.term.toLowerCase() === event.word.toLowerCase() ||
        event.word.toLowerCase().includes(w.term.toLowerCase()) ||
        w.term.toLowerCase().includes(event.word.toLowerCase())
    );
    const canonical = matched ? matched.term : event.word;
    setLiveCompletedTerms((prev) => {
      if (prev.some((t) => t.toLowerCase() === canonical.toLowerCase())) return prev;
      return [...prev, canonical];
    });
  };

  const handleEndLiveReflex = async (payload: LiveSessionEndPayload) => {
    setLiveGeneratingFeedback(true);
    setLiveError(null);

    const naturalDetected = payload.detectedEvents
      .filter((e) => e.isNatural)
      .map((e) => e.word);
    const detectedTerms = Array.from(
      new Set([...liveCompletedRef.current, ...naturalDetected])
    );

    const avgLatency =
      payload.responseTimesMs.length > 0
        ? Math.round(
            payload.responseTimesMs.reduce((a, b) => a + b, 0) / payload.responseTimesMs.length
          )
        : 2800;

    let finalUsed = detectedTerms;
    let finalCorrections: RoleplayCorrection[] = [];
    let finalIelts: IeltsSpeakingFeedback | null = null;

    try {
      const analysis = await generateLiveSessionFeedback({
        sessionTitle: 'Live Voice Reflex Drill',
        mode: 'reflex',
        transcript: payload.transcript.map((t) => ({ sender: t.sender, text: t.text })),
        targetTerms: liveDrillWords.map((w) => w.term),
        detectedUsedTerms: detectedTerms,
      });
      finalUsed = analysis.usedWords;
      finalCorrections = analysis.corrections;
      finalIelts = analysis.ieltsFeedback;
    } catch (err) {
      setLiveError(
        err instanceof Error
          ? err.message
          : 'Could not generate post-session IELTS feedback, saving your reflex results.'
      );
    }

    const usedLower = new Set(finalUsed.map((t) => t.toLowerCase()));
    const completedIds: string[] = [];

    for (const word of liveDrillWords) {
      const latest = words.find((w) => w.id === word.id) || word;
      const wasUsed = usedLower.has(latest.term.toLowerCase());
      let updated = applyReflexResult(latest, wasUsed, wasUsed ? avgLatency : TIME_LIMIT_MS);
      if (wasUsed) {
        updated = applyRoleplayUsage(updated);
        completedIds.push(latest.id);
      }
      await onWordUpdated(updated);
    }

    const hitRatio = liveDrillWords.length > 0 ? completedIds.length / liveDrillWords.length : 0;
    const speedBonus = avgLatency <= 3000 ? 20 : 10;
    const finalScore = Math.min(100, Math.round(hitRatio * 80 + (completedIds.length > 0 ? speedBonus : 0)));

    const missedWords = liveDrillWords
      .filter((w) => !usedLower.has(w.term.toLowerCase()))
      .map((w) => w.term);

    const summary: FeedbackSummary = {
      scenarioTitle: 'Live Voice Reflex Drill',
      scenarioTopic: 'Daily',
      usedWords: finalUsed,
      missedWords,
      corrections: finalCorrections.slice(0, 3),
      ...(finalIelts ? { ieltsFeedback: finalIelts } : {}),
    };

    setLiveCompletedTerms(finalUsed);
    setLiveCorrections(finalCorrections);
    setLiveIeltsFeedback(finalIelts);
    setScores([finalScore]);
    setResponseTimes(payload.responseTimesMs.length > 0 ? payload.responseTimesMs : [avgLatency]);
    setLiveGeneratingFeedback(false);
    setFinished(true);

    if (onCompleteSession) {
      onCompleteSession({
        score: finalScore,
        avgResponseTimeMs: avgLatency,
        wordIds: liveDrillWords.map((w) => w.id),
        missionsCompletedIds: completedIds,
        feedbackSummary: summary,
      });
    }
  };

  const handleNext = () => {
    setFeedback(null);
    setTypedAnswer('');
    if (qIndex + 1 >= questions.length) {
      setFinished(true);
      const avgScore =
        scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
      const avgResponseTimeMs =
        responseTimes.length > 0
          ? Math.round(responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length)
          : TIME_LIMIT_MS;
      if (onCompleteSession) {
        const uniqueIds = Array.from(new Set(questions.map((q) => q.word.id))).slice(0, 50);
        onCompleteSession({
          score: avgScore,
          avgResponseTimeMs,
          wordIds: uniqueIds,
          totalQuestions: questions.length,
        });
      }
    } else {
      setQIndex((i) => i + 1);
    }
  };

  const restartDrill = (nextMode?: DrillMode, overrideCount?: 5 | 10 | 25) => {
    if (nextMode) setMode(nextMode);
    const chosenCount = overrideCount ?? effectiveQuestionCount;
    const pool =
      !isDailyStage && chosenCount >= 25 && sprintPool.length >= 2 ? sprintPool : activePool;
    reinforceCountRef.current = 0;
    setQuestions(buildQuestions(pool, words, chosenCount));
    setQIndex(0);
    setScores([]);
    setResponseTimes([]);
    setFeedback(null);
    setTypedAnswer('');
    setLiveCompletedTerms([]);
    setLiveCorrections([]);
    setLiveIeltsFeedback(null);
    setLiveError(null);
    setLiveGeneratingFeedback(false);
    setFinished(false);
    setStarted(true);
  };

  if (words.length < 2) {
    return (
      <div className="surface-card border border-slate-200/70 p-8 text-center text-slate-600 space-y-4">
        <p>Add at least 2 words in Vocab Bank to start the Reflex Drill.</p>
        {isDailyStage && onCompleteSession && (
          <button
            type="button"
            onClick={() =>
              onCompleteSession({
                score: 100,
                avgResponseTimeMs: 0,
                wordIds: words.map((w) => w.id),
              })
            }
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition"
          >
            Continue to AI Roleplay <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }

  if (!started) {
    return (
      <div className="space-y-6 animate-fade-up">
        <div>
          <p className="text-xs font-semibold text-sky-600">Phản xạ · 5-Second Reflex Drill</p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
            Beat the 5-Second Clock
          </h1>
        </div>

        <div className="surface-card border border-slate-200/70 p-6 sm:p-8 space-y-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
              <Zap className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-bold text-slate-900 text-lg">Fast Reflex Scoring</h2>
              <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                Answer within <strong className="font-mono">3.0s</strong> for a{' '}
                <strong className="font-mono">100 pt</strong> Fast Reflex bonus, or within{' '}
                <strong className="font-mono">5.0s</strong> for{' '}
                <strong className="font-mono">70 pts</strong>. Hit 3+ fast answers to unlock{' '}
                <span className="text-sky-700 font-semibold">Reflex Ready</span>.
              </p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              onClick={() => setMode('live')}
              className={`p-4 rounded-xl text-left transition border ${
                mode === 'live'
                  ? 'bg-indigo-50/90 border-indigo-400'
                  : 'bg-slate-50 border-slate-200/70 hover:bg-slate-100'
              }`}
            >
              <Radio className="w-5 h-5 text-indigo-600 mb-2" />
              <div className="font-bold text-sm text-slate-900">Live Voice Reflex</div>
              <div className="text-xs text-slate-600 mt-0.5">
                Real-time Gemini Live audio drill (captions off by default).
              </div>
            </button>

            <button
              onClick={() => setMode('dictation')}
              className={`p-4 rounded-xl text-left transition border ${
                mode === 'dictation'
                  ? 'bg-violet-50/90 border-violet-400'
                  : 'bg-slate-50 border-slate-200/70 hover:bg-slate-100'
              }`}
            >
              <Headphones className="w-5 h-5 text-violet-600 mb-2" />
              <div className="font-bold text-sm text-slate-900">Nghe điền từ (Part 1)</div>
              <div className="text-xs text-slate-600 mt-0.5">
                9 đề IELTS Part 1 MP3 thật + chính tả từ vựng IDV.
              </div>
            </button>

            <button
              onClick={() => setMode('choice')}
              className={`p-4 rounded-xl text-left transition border ${
                mode === 'choice'
                  ? 'bg-sky-50/80 border-sky-400'
                  : 'bg-slate-50 border-slate-200/70 hover:bg-slate-100'
              }`}
            >
              <ListChecks className="w-5 h-5 text-sky-600 mb-2" />
              <div className="font-bold text-sm text-slate-900">Multiple Choice</div>
              <div className="text-xs text-slate-600 mt-0.5">
                Pick the right chunk from 4 options fast.
              </div>
            </button>

            <button
              onClick={() => setMode('input')}
              className={`p-4 rounded-xl text-left transition border ${
                mode === 'input'
                  ? 'bg-sky-50/80 border-sky-400'
                  : 'bg-slate-50 border-slate-200/70 hover:bg-slate-100'
              }`}
            >
              <Keyboard className="w-5 h-5 text-indigo-600 mb-2" />
              <div className="font-bold text-sm text-slate-900">Type Recall</div>
              <div className="text-xs text-slate-600 mt-0.5">
                Active keyboard recall against the 5s clock.
              </div>
            </button>
          </div>

          {mode !== 'live' && mode !== 'dictation' && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-600">Số lượng câu phản xạ</div>
              <div className="flex flex-wrap gap-2">
                {([25, 10, 5] as const).map((cnt) => {
                  const active = questionCountPreset === cnt;
                  const label =
                    cnt === 25
                      ? `25+ câu (${sprintPool.length >= 2 ? `IDV Buổi ${IDV_ACTIVE_SPRINT.sessionNumber}` : 'Tự lặp câu sai'})`
                      : `${cnt} câu`;
                  return (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setQuestionCountPreset(cnt)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              {questionCountPreset >= 25 && (
                <p className="text-[11px] text-indigo-700 font-medium">
                  Phủ đủ toàn bộ {sprintPool.length >= 2 ? sprintPool.length : sourcePool.length} từ + tự động chèn lại tối đa 10 câu củng cố khi bạn trả lời sai.
                </p>
              )}
            </div>
          )}

          <button
            onClick={() => (mode === 'dictation' ? setStarted(true) : restartDrill(undefined, questionCountPreset))}
            className="w-full py-3.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm transition"
          >
            {mode === 'live'
              ? 'Launch Live Voice Reflex Session'
              : mode === 'dictation'
                ? 'Mở Phòng Luyện Nghe Điền Từ (9 đề IELTS Part 1 + IDV)'
                : `Start ${questionCountPreset >= 25 ? '25+' : questionCountPreset}-Question Reflex Drill`}
          </button>
        </div>
      </div>
    );
  }

  if (finished && !isDailyStage) {
    const avg = Math.round(scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length));
    const fastHits = scores.filter((s) => s === 100).length;

    return (
      <div className="surface-card border border-slate-200/70 p-6 sm:p-8 space-y-6 animate-fade-up">
        <div className="text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center mx-auto">
            <Zap className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-2xl font-extrabold text-slate-900">
              {mode === 'live' ? 'Live Voice Reflex Complete' : 'Drill Complete'}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {mode === 'live'
                ? `You used ${liveCompletedTerms.length}/${liveDrillWords.length} target chunks naturally in live speech.`
                : `You hit ${fastHits} Fast Reflex answers (≤ 3.0s).`}
            </p>
          </div>
          <div className="text-4xl font-black text-indigo-600 font-mono tabular-nums">
            {avg} / 100 pts
          </div>
        </div>

        {liveError && (
          <div className="p-3.5 rounded-2xl bg-rose-50 text-rose-800 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{liveError}</span>
          </div>
        )}

        {liveIeltsFeedback && (
          <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-50/90 to-sky-50/70 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                <Award className="w-4 h-4 text-indigo-600" />
                <span>Estimated IELTS Speaking Feedback</span>
              </div>
              <span className="px-3 py-1 rounded-full bg-indigo-600 text-white text-xs font-extrabold font-mono">
                {liveIeltsFeedback.bandEstimate}
              </span>
            </div>
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-white/85 space-y-1">
                <div className="font-bold text-slate-700">Fluency &amp; Coherence</div>
                <p className="text-slate-600 leading-relaxed">{liveIeltsFeedback.fluencyNote}</p>
              </div>
              <div className="p-3 rounded-xl bg-white/85 space-y-1">
                <div className="font-bold text-slate-700">Lexical Resource</div>
                <p className="text-slate-600 leading-relaxed">{liveIeltsFeedback.lexicalNote}</p>
              </div>
            </div>
          </div>
        )}

        {mode === 'live' && (
          <div className="space-y-2.5">
            <h4 className="text-xs font-bold text-indigo-700 flex items-center gap-1.5">
              <MessageCircle className="w-3.5 h-3.5" /> Better Way to Say It
            </h4>
            {liveCorrections.length === 0 ? (
              <div className="p-4 rounded-xl bg-indigo-50/60 text-xs text-indigo-900 font-medium">
                Your phrasing sounded natural throughout the live reflex drill!
              </div>
            ) : (
              <div className="space-y-3">
                {liveCorrections.slice(0, 3).map((c, i) => (
                  <div key={i} className="p-4 rounded-xl bg-slate-50 space-y-2">
                    <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="p-3 rounded-lg bg-rose-50 text-rose-900">
                        <div className="text-[11px] font-bold text-rose-700 mb-0.5">You said</div>
                        &ldquo;{c.original}&rdquo;
                      </div>
                      <div className="p-3 rounded-lg bg-emerald-50 text-emerald-950">
                        <div className="text-[11px] font-bold text-emerald-700 mb-0.5">
                          More Natural Native Phrasing
                        </div>
                        <span className="font-semibold">&ldquo;{c.natural}&rdquo;</span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600">{c.reasonVi}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="text-center">
          <button
            onClick={() => restartDrill()}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 text-white font-semibold text-sm hover:bg-indigo-700 transition"
          >
            <RotateCcw className="w-4 h-4" /> Practice Another Round
          </button>
        </div>
      </div>
    );
  }

  // Live Voice Reflex Active Panel
  if (mode === 'live') {
    return (
      <div className="space-y-4 animate-fade-up">
        <div className="surface-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <p className="text-xs font-semibold text-indigo-600">
                Live Voice Reflex · Pure Listening Mode
              </p>
              <h2 className="font-extrabold text-slate-900 text-base sm:text-lg mt-0.5">
                Respond Aloud with Target Chunks
              </h2>
            </div>

            <div className="inline-flex p-1 rounded-xl bg-slate-100 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setMode('live')}
                className="px-3 py-1 rounded-lg bg-white text-indigo-700 shadow-xs whitespace-nowrap"
              >
                Live Voice
              </button>
              <button
                type="button"
                onClick={() => restartDrill('choice')}
                className="px-3 py-1 rounded-lg text-slate-600 hover:text-slate-900 whitespace-nowrap"
              >
                5s Quiz
              </button>
            </div>
          </div>

          {/* Target Chunks Tracker */}
          <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100">
            <span className="text-xs font-semibold text-slate-500 flex items-center gap-1 mr-1">
              <Target className="w-3.5 h-3.5 text-indigo-600" />
              Targets ({liveCompletedTerms.length}/{liveDrillWords.length}):
            </span>
            {liveDrillWords.map((w) => {
              const done = liveCompletedTerms.some(
                (t) => t.toLowerCase() === w.term.toLowerCase()
              );
              return (
                <motion.div
                  key={w.id}
                  animate={done ? { scale: [1, 1.08, 1] } : {}}
                  transition={{ duration: 0.35 }}
                  title={w.meaningVi}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold transition-colors ${
                    done ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {done ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <span className="text-[10px] font-mono opacity-60">○</span>
                  )}
                  <span>{w.term}</span>
                  <span className="font-normal opacity-75 hidden sm:inline">({w.meaningVi})</span>
                </motion.div>
              );
            })}
          </div>
        </div>

        <LiveVoicePanel
          key={`live-reflex-${liveDrillWords.map((w) => w.id).join('-')}`}
          mode="reflex"
          partnerLabel="IELTS Reflex Coach"
          targetWords={liveDrillWords.map((w) => w.term)}
          completedWords={liveCompletedTerms}
          remainingWords={liveDrillWords
            .filter(
              (w) => !liveCompletedTerms.some((t) => t.toLowerCase() === w.term.toLowerCase())
            )
            .map((w) => ({
              term: w.term,
              meaningVi: w.meaningVi,
              collocation: w.collocation,
            }))}
          autoNudgeSeconds={7}
          defaultCaptionsOn={false}
          isGeneratingFeedback={liveGeneratingFeedback}
          systemInstruction={`You are an energetic, warm IELTS Speaking Reflex Coach running a rapid-fire spoken vocabulary drill for a Vietnamese learner.

Target chunks to drill one by one:
${liveDrillWords
  .map((w, i) => `${i + 1}. "${w.term}" (Collocation: "${w.collocation}", Meaning: "${w.meaningVi}")`)
  .join('\n')}

COACHING & VOICE RULES:
1. Keep EVERY turn ultra-short (1 to 2 spoken sentences) at a clear, natural speaking pace.
2. For each target chunk, give a quick real-life or IELTS Speaking cue (in natural English, optionally hinting the idea) so the learner immediately speaks a complete sentence using that target chunk.
3. Do NOT interrupt or lecture about grammar mid-drill. Stay encouraging, keep fast momentum, and move smoothly to the next unused target chunk once they respond.
4. TOOL CALLING: Immediately call the non-blocking tool mark_target_word_used({ word: exact target chunk, userSentence: what the learner spoke, isNatural: true or false }) whenever the learner naturally uses any of the target chunks above.`}
          openingPrompt={`Greet the learner in 1 quick energetic sentence and immediately give the first spoken situational cue to prompt "${liveDrillWords[0]?.term || 'the first chunk'}" without saying the answer directly.`}
          onMissionWordDetected={handleLiveReflexWordDetected}
          onEndSession={handleEndLiveReflex}
        />
      </div>
    );
  }

  if (started && mode === 'dictation') {
    return (
      <React.Suspense
        fallback={
          <div className="surface-card border border-slate-200/70 p-10 flex flex-col items-center justify-center gap-2 text-indigo-600">
            <Loader2 className="w-6 h-6 animate-spin" />
            <p className="text-xs font-semibold text-slate-500">Đang tải 9 đề IELTS Listening Part 1...</p>
          </div>
        }
      >
        <DictationListeningPanel
          words={words}
          onWordUpdated={onWordUpdated}
          onAddSuggestedWord={onAddSuggestedWord}
          onCompleteSession={onCompleteSession}
          onBack={() => setStarted(false)}
        />
      </React.Suspense>
    );
  }

  if (!currentQ) return null;

  const pct = (remainingMs / currentTimeLimitMs) * 100;
  const barColor = pct > 45 ? 'bg-emerald-500' : pct > 20 ? 'bg-amber-400' : 'bg-rose-500';

  return (
    <div className="space-y-5 animate-fade-up">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold font-mono tabular-nums text-slate-500">
            Question {qIndex + 1} / {questions.length}
          </span>
          {currentQ.isReinforce && (
            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
              Câu củng cố
            </span>
          )}
        </div>

        <div className="inline-flex p-1 rounded-xl bg-slate-100 text-xs font-semibold">
          {!isDailyStage && (
            <>
              <button
                onClick={() => setMode('live')}
                className="px-3 py-1 rounded-lg transition whitespace-nowrap text-indigo-600 hover:text-indigo-800"
              >
                Live Voice
              </button>
              <button
                onClick={() => setMode('dictation')}
                className="px-3 py-1 rounded-lg transition whitespace-nowrap text-violet-600 hover:text-violet-800"
              >
                Nghe Part 1
              </button>
            </>
          )}
          <button
            onClick={() => setMode('choice')}
            className={`px-3 py-1 rounded-lg transition whitespace-nowrap ${
              mode === 'choice' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            4 Options
          </button>
          <button
            onClick={() => setMode('input')}
            className={`px-3 py-1 rounded-lg transition whitespace-nowrap ${
              mode === 'input' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Type
          </button>
        </div>

        <span className="inline-flex items-center gap-1 text-sm font-bold text-slate-700 font-mono tabular-nums">
          <Timer className="w-4 h-4 text-indigo-600" />
          {(remainingMs / 1000).toFixed(1)}s
        </span>
      </div>

      {/* Countdown Bar */}
      <div className="h-2.5 rounded-full bg-slate-200/80 overflow-hidden">
        <div
          className={`h-full transition-all duration-75 ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Prompt Card */}
      <div
        className={`surface-card border p-6 sm:p-8 space-y-6 transition-all ${
          feedback?.status === 'correct'
            ? 'animate-pulse-green border-emerald-400'
            : feedback
              ? 'animate-shake border-rose-300'
              : 'border-slate-200/70'
        }`}
      >
        <div className="space-y-2 text-center">
          <p className="text-xs font-semibold text-indigo-600">{currentQ.promptLabel}</p>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 leading-snug pt-1">
            {currentQ.promptText}
          </h2>
        </div>

        {mode === 'choice' ? (
          <div className="grid sm:grid-cols-2 gap-3">
            {currentQ.options.map((opt) => {
              const isCorrectOption = opt.toLowerCase() === currentQ.word.term.toLowerCase();
              let style =
                'bg-slate-50 border-slate-200/80 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-800 text-slate-800';
              if (feedback) {
                if (isCorrectOption) {
                  style = 'bg-emerald-600 border-emerald-600 text-white shadow-sm';
                } else {
                  style = 'bg-slate-100 border-slate-100 text-slate-400 opacity-70';
                }
              }
              return (
                <button
                  key={opt}
                  disabled={Boolean(feedback)}
                  onClick={() => handleEvaluate(opt, false)}
                  className={`p-4 rounded-xl border font-bold text-sm sm:text-base transition active:scale-[0.98] ${style}`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleEvaluate(typedAnswer, false);
            }}
            className="flex gap-2"
          >
            <input
              autoFocus
              disabled={Boolean(feedback)}
              value={typedAnswer}
              onChange={(e) => setTypedAnswer(e.target.value)}
              placeholder="Type the English chunk fast..."
              className="flex-1 px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm sm:text-base font-semibold text-slate-800"
            />
            <button
              type="submit"
              disabled={Boolean(feedback) || !typedAnswer.trim()}
              className="px-5 rounded-xl bg-indigo-600 text-white font-bold text-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              Submit
            </button>
          </form>
        )}

        {feedback && (
          <div
            className={`p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-fade-up ${
              feedback.status === 'correct'
                ? 'bg-emerald-50 text-emerald-900'
                : 'bg-rose-50 text-rose-900'
            }`}
          >
            <div className="flex items-start gap-3">
              {feedback.status === 'correct' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-bold text-sm font-mono tabular-nums">
                  {feedback.status === 'correct'
                    ? feedback.points === 100
                      ? `Fast Reflex! +100 pts (${(feedback.timeMs / 1000).toFixed(2)}s)`
                      : `Good Recall! +70 pts (${(feedback.timeMs / 1000).toFixed(2)}s)`
                    : feedback.status === 'timeout'
                      ? "Time's up (0 pts)"
                      : 'Not quite (0 pts)'}
                </div>
                <div className="text-xs mt-0.5 flex items-center gap-2">
                  <span>
                    Answer: <strong>{currentQ.word.collocation}</strong>
                  </span>
                  <button
                    onClick={() => speakText(currentQ.word.collocation)}
                    aria-label="Replay pronunciation"
                    className="p-1 rounded-lg hover:bg-black/5"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <button
              onClick={handleNext}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 shrink-0 whitespace-nowrap"
            >
              {qIndex + 1 >= questions.length ? 'Finish Stage' : 'Next'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
