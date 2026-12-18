import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Zap,
  Mic,
  MicOff,
  Keyboard,
  ListChecks,
  Volume2,
  CheckCircle2,
  XCircle,
  RotateCcw,
  ArrowRight,
  Timer,
} from 'lucide-react';
import { VocabWord } from '../types';
import { applyReflexResult, scoreReflexAnswer } from '../utils/srs';
import { playSoundEffect, speakText, useSpeechRecognition } from '../utils/speech';

interface ReflexDrillViewProps {
  words: VocabWord[];
  targetWords?: VocabWord[];
  isDailyStage?: boolean;
  onWordUpdated: (word: VocabWord) => Promise<void>;
  onCompleteSession?: (result: { score: number; avgResponseTimeMs: number; wordIds: string[] }) => void;
}

type DrillMode = 'choice' | 'input';
type PromptKind = 'meaning' | 'blank' | 'intent';

interface DrillQuestion {
  word: VocabWord;
  kind: PromptKind;
  promptLabel: string;
  promptText: string;
  options: string[];
}

const TIME_LIMIT_MS = 5000;

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildQuestions(pool: VocabWord[], allWords: VocabWord[], count = 5): DrillQuestion[] {
  const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, Math.min(count, pool.length));
  const kinds: PromptKind[] = ['meaning', 'blank', 'intent'];

  return shuffled.map((word, idx) => {
    const kind = kinds[idx % kinds.length];
    const distractors = allWords
      .filter((w) => w.id !== word.id)
      .sort(() => Math.random() - 0.5)
      .slice(0, 3)
      .map((w) => w.term);

    const options = [...distractors, word.term].sort(() => Math.random() - 0.5);

    let promptLabel = 'Vietnamese Prompt';
    let promptText = word.meaningVi;

    if (kind === 'blank' && word.exampleEn) {
      const regex = new RegExp(escapeRegex(word.term), 'i');
      if (regex.test(word.exampleEn)) {
        promptLabel = 'Fill in the Blank';
        promptText = word.exampleEn.replace(regex, '______');
      } else {
        promptLabel = 'Complete the Collocation';
        promptText = `${word.meaningVi} → (${word.collocation.replace(regex, '______')})`;
      }
    } else if (kind === 'intent') {
      promptLabel = 'Quick Communication Intent';
      promptText = `Bạn muốn diễn đạt ý: "${word.meaningVi}"`;
    }

    return { word, kind, promptLabel, promptText, options };
  });
}

export const ReflexDrillView: React.FC<ReflexDrillViewProps> = ({
  words,
  targetWords,
  isDailyStage = false,
  onWordUpdated,
  onCompleteSession,
}) => {
  const sourcePool = useMemo(
    () => (targetWords && targetWords.length > 0 ? targetWords : words),
    [targetWords, words]
  );

  const [mode, setMode] = useState<DrillMode>('choice');
  const [started, setStarted] = useState(isDailyStage);
  const [questions, setQuestions] = useState<DrillQuestion[]>(() =>
    buildQuestions(sourcePool, words, 5)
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

  const startTimeRef = useRef<number>(Date.now());
  const feedbackRef = useRef(feedback);
  feedbackRef.current = feedback;

  const currentQ = questions[qIndex];

  const handleEvaluate = useCallback(
    async (userText: string, timedOut = false) => {
      if (feedbackRef.current || !currentQ) return;

      const elapsed = timedOut
        ? TIME_LIMIT_MS
        : Math.min(TIME_LIMIT_MS, Date.now() - startTimeRef.current);
      const normalizedInput = userText.trim().toLowerCase();
      const normalizedTarget = currentQ.word.term.trim().toLowerCase();
      const normalizedColloc = currentQ.word.collocation.trim().toLowerCase();

      const isCorrect =
        !timedOut &&
        (normalizedInput === normalizedTarget ||
          normalizedInput === normalizedColloc ||
          normalizedInput.includes(normalizedTarget));

      const pts = scoreReflexAnswer(isCorrect, elapsed);
      setFeedback({
        status: timedOut ? 'timeout' : isCorrect ? 'correct' : 'wrong',
        points: pts,
        timeMs: elapsed,
        answer: currentQ.word.term,
      });

      setScores((prev) => [...prev, pts]);
      setResponseTimes((prev) => [...prev, elapsed]);
      playSoundEffect(isCorrect ? 'correct' : 'wrong');
      speakText(currentQ.word.collocation);

      const updated = applyReflexResult(currentQ.word, isCorrect, elapsed);
      await onWordUpdated(updated);
    },
    [currentQ, onWordUpdated]
  );

  const { isListening, isSupported, toggleListening } = useSpeechRecognition((transcript) => {
    setTypedAnswer(transcript);
    handleEvaluate(transcript, false);
  });

  useEffect(() => {
    if (!started || finished || feedback || !currentQ) return;

    startTimeRef.current = Date.now();
    setRemainingMs(TIME_LIMIT_MS);

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - startTimeRef.current;
      const left = Math.max(0, TIME_LIMIT_MS - elapsed);
      setRemainingMs(left);
      if (left <= 0) {
        window.clearInterval(interval);
        handleEvaluate('', true);
      }
    }, 50);

    return () => window.clearInterval(interval);
  }, [started, finished, feedback, qIndex, currentQ, handleEvaluate]);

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
        onCompleteSession({
          score: avgScore,
          avgResponseTimeMs,
          wordIds: questions.map((q) => q.word.id),
        });
      }
    } else {
      setQIndex((i) => i + 1);
    }
  };

  const restartDrill = () => {
    setQuestions(buildQuestions(sourcePool, words, 5));
    setQIndex(0);
    setScores([]);
    setResponseTimes([]);
    setFeedback(null);
    setTypedAnswer('');
    setFinished(false);
    setStarted(true);
  };

  if (words.length < 2) {
    return (
      <div className="surface-card border border-slate-200/70 p-8 text-center text-slate-600">
        Add at least 2 words in Vocab Bank to start the Reflex Drill.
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

          <div className="grid sm:grid-cols-2 gap-3">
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
              <div className="font-bold text-sm text-slate-900">Type or Speak</div>
              <div className="text-xs text-slate-600 mt-0.5">
                Active recall via keyboard or microphone.
              </div>
            </button>
          </div>

          <button
            onClick={restartDrill}
            className="w-full py-3.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm transition"
          >
            Start 5-Question Reflex Drill
          </button>
        </div>
      </div>
    );
  }

  if (finished && !isDailyStage) {
    const avg = Math.round(scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length));
    const fastHits = scores.filter((s) => s === 100).length;

    return (
      <div className="surface-card border border-slate-200/70 p-8 text-center space-y-5 animate-fade-up">
        <div className="w-14 h-14 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center mx-auto">
          <Zap className="w-7 h-7" />
        </div>
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Drill Complete</h2>
          <p className="text-sm text-slate-600 mt-1">
            You hit <strong className="font-mono">{fastHits}</strong> Fast Reflex answers (&le;
            3.0s).
          </p>
        </div>
        <div className="text-4xl font-black text-indigo-600 font-mono tabular-nums">
          {avg} / 100 pts
        </div>
        <button
          onClick={restartDrill}
          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 text-white font-semibold text-sm hover:bg-indigo-700 transition"
        >
          <RotateCcw className="w-4 h-4" /> Practice Another Round
        </button>
      </div>
    );
  }

  if (!currentQ) return null;

  const pct = (remainingMs / TIME_LIMIT_MS) * 100;
  const barColor = pct > 45 ? 'bg-emerald-500' : pct > 20 ? 'bg-amber-400' : 'bg-rose-500';

  return (
    <div className="space-y-5 animate-fade-up">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold font-mono tabular-nums text-slate-500">
          Question {qIndex + 1} / {questions.length}
        </span>

        <div className="inline-flex p-1 rounded-xl bg-slate-100 text-xs font-semibold">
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
            Type / Mic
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
              placeholder="Type or speak the English chunk..."
              className="flex-1 px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm sm:text-base font-semibold text-slate-800"
            />
            {isSupported && (
              <button
                type="button"
                disabled={Boolean(feedback)}
                onClick={toggleListening}
                className={`px-4 rounded-xl transition flex items-center justify-center ${
                  isListening
                    ? 'bg-rose-600 text-white'
                    : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                }`}
                title="Speak answer"
                aria-label="Speak answer"
              >
                {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>
            )}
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
