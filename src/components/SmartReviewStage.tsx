import React, { useMemo, useState } from 'react';
import {
  Volume2,
  Lightbulb,
  Eye,
  RotateCcw,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Flame,
  PenLine,
  Keyboard,
  GitBranch,
} from 'lucide-react';
import { ReviewRating, VocabWord } from '../types';
import {
  buildRecallHint,
  calculateNextSRS,
  getLeechCount,
  isLeechWord,
  isRecallAnswerMatch,
  maskTermInExample,
  previewIntervalLabel,
  recordWordHit,
  recordWordMiss,
} from '../utils/srs';
import { speakText } from '../utils/speech';
import { polishPersonalSentenceWithAI } from '../services/gemini';
import { WordDeepDivePanel } from './WordDeepDivePanel';

interface SmartReviewStageProps {
  cards: VocabWord[];
  onWordReviewed: (updatedWord: VocabWord) => Promise<void>;
  onComplete: (reviewedIds: string[]) => void;
}

const RECALL_MODE_KEY = 'echovocab_recall_mode_v1';

const RATING_BUTTONS: Array<{
  rating: ReviewRating;
  label: string;
  className: string;
}> = [
  { rating: 'again', label: 'Again', className: 'bg-rose-50 text-rose-800 hover:bg-rose-100' },
  { rating: 'hard', label: 'Hard', className: 'bg-amber-50 text-amber-800 hover:bg-amber-100' },
  { rating: 'good', label: 'Good', className: 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100' },
  {
    rating: 'easy',
    label: 'Easy',
    className: 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100',
  },
];

function readInitialRecallMode(): boolean {
  try {
    const raw = localStorage.getItem(RECALL_MODE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export const SmartReviewStage: React.FC<SmartReviewStageProps> = ({
  cards,
  onWordReviewed,
  onComplete,
}) => {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [reviewedIds, setReviewedIds] = useState<string[]>([]);

  const [recallMode, setRecallMode] = useState<boolean>(readInitialRecallMode);
  const [recallInput, setRecallInput] = useState('');
  const [recallStatus, setRecallStatus] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [recallAttempts, setRecallAttempts] = useState(0);

  const [personalOpen, setPersonalOpen] = useState(false);
  const [personalDraft, setPersonalDraft] = useState('');
  const [isPolishing, setIsPolishing] = useState(false);
  const [personalFeedback, setPersonalFeedback] = useState<string | null>(null);
  const [personalError, setPersonalError] = useState<string | null>(null);
  const [savedPersonalExample, setSavedPersonalExample] = useState<string | null>(null);
  const [deepDiveOpen, setDeepDiveOpen] = useState(false);
  const [cardOverrides, setCardOverrides] = useState<Record<string, string>>({});
  const [tipOverrides, setTipOverrides] = useState<Record<string, string>>({});
  const [leechVersion, setLeechVersion] = useState(0);

  const current = cards[index];

  const effectiveExample = current
    ? savedPersonalExample || cardOverrides[current.id] || current.exampleEn
    : '';
  const effectiveMemoryTip = current
    ? tipOverrides[current.id] ?? current.memoryTip
    : '';

  const leechCount = useMemo(
    () => (current ? getLeechCount(current.id) : 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [current?.id, leechVersion]
  );
  const isLeech = current ? leechCount >= 2 : false;

  const maskedExample = useMemo(
    () => (current ? maskTermInExample(effectiveExample, current.term, current.collocation) : ''),
    [current, effectiveExample]
  );

  const resetCardState = () => {
    setRevealed(false);
    setRecallInput('');
    setRecallStatus('idle');
    setRecallAttempts(0);
    setPersonalOpen(false);
    setPersonalDraft('');
    setPersonalFeedback(null);
    setPersonalError(null);
    setSavedPersonalExample(null);
    setDeepDiveOpen(false);
  };

  const toggleRecallMode = (nextMode: boolean) => {
    setRecallMode(nextMode);
    try {
      localStorage.setItem(RECALL_MODE_KEY, nextMode ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
    setRecallInput('');
    setRecallStatus('idle');
    setRecallAttempts(0);
  };

  if (!current) {
    return (
      <div className="surface-card border border-slate-200/70 p-8 text-center space-y-4">
        <p className="text-slate-700 font-medium">No due cards right now!</p>
        <button
          onClick={() => onComplete(reviewedIds)}
          className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 transition"
        >
          Continue to Speed Reflex →
        </button>
      </div>
    );
  }

  const shouldAutoOpenPersonal =
    personalOpen ||
    recallStatus === 'wrong' ||
    isLeech ||
    current.status === 'new' ||
    Boolean(savedPersonalExample);

  const handleCheckRecall = (e: React.FormEvent) => {
    e.preventDefault();
    if (!recallInput.trim()) return;

    if (isRecallAnswerMatch(recallInput, current.term, current.collocation)) {
      recordWordHit(current.id, 1);
      setLeechVersion((v) => v + 1);
      setRecallStatus('correct');
      setRevealed(true);
      speakText(current.collocation);
    } else {
      recordWordMiss(current.id);
      setLeechVersion((v) => v + 1);
      setRecallAttempts((a) => a + 1);
      setRecallStatus('wrong');
    }
  };

  const handleSkipRecall = () => {
    if (recallStatus !== 'correct') {
      recordWordMiss(current.id);
      setLeechVersion((v) => v + 1);
      setRecallStatus('wrong');
    }
    setRevealed(true);
    speakText(current.collocation);
  };

  const handlePolishPersonalSentence = async (e: React.FormEvent) => {
    e.preventDefault();
    const draft = personalDraft.trim();
    if (!draft || isPolishing) return;

    setIsPolishing(true);
    setPersonalError(null);
    setPersonalFeedback(null);
    try {
      const res = await polishPersonalSentenceWithAI({
        term: current.term,
        collocation: current.collocation,
        meaningVi: current.meaningVi,
        userSentence: draft,
      });

      const updatedCard: VocabWord = {
        ...current,
        exampleEn: res.naturalSentence,
        memoryTip: effectiveMemoryTip,
        updatedAt: Date.now(),
      };
      setCardOverrides((prev) => ({ ...prev, [current.id]: res.naturalSentence }));
      setSavedPersonalExample(res.naturalSentence);
      setPersonalFeedback(
        res.usedTargetWord
          ? res.feedbackVi
          : `${res.feedbackVi} (Hãy thử lồng ghép "${current.term}" rõ hơn lần sau.)`
      );
      setPersonalDraft('');
      await onWordReviewed(updatedCard);
      speakText(res.naturalSentence);
    } catch (err) {
      setPersonalError(
        err instanceof Error ? err.message : 'Không thể chỉnh sửa câu lúc này. Vui lòng thử lại.'
      );
    } finally {
      setIsPolishing(false);
    }
  };

  const handleRate = async (rating: ReviewRating) => {
    const effectiveCard: VocabWord = {
      ...current,
      exampleEn: cardOverrides[current.id] ?? current.exampleEn,
      memoryTip: tipOverrides[current.id] ?? current.memoryTip,
    };

    if (rating === 'again') {
      recordWordMiss(current.id);
      setLeechVersion((v) => v + 1);
    } else if (rating === 'good' || rating === 'easy') {
      recordWordHit(current.id, 1);
      setLeechVersion((v) => v + 1);
    }

    const updated = calculateNextSRS(effectiveCard, rating);
    await onWordReviewed(updated);

    const nextIds = [...reviewedIds, current.id];
    setReviewedIds(nextIds);
    resetCardState();

    if (index + 1 >= cards.length) {
      onComplete(nextIds);
    } else {
      setIndex((i) => i + 1);
    }
  };

  const showRecallFront = recallMode && !revealed;
  const effectiveForPreview: VocabWord = cardOverrides[current.id]
    ? { ...current, exampleEn: cardOverrides[current.id] }
    : current;

  return (
    <div className="space-y-5 animate-fade-up">
      {/* Progress & Mode Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-500">
        <div className="flex items-center gap-2">
          <span className="font-mono tabular-nums">
            Card {index + 1} of {cards.length}
          </span>
          <span className="text-slate-300">·</span>
          <span>{current.topic}</span>
          {isLeechWord(current.id) && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold text-[11px]">
              <Flame className="w-3 h-3" />
              Hay quên ×{leechCount}
            </span>
          )}
        </div>

        <div
          className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 border border-slate-200/80"
          role="group"
          aria-label="Review mode"
        >
          <button
            type="button"
            onClick={() => toggleRecallMode(true)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition whitespace-nowrap ${
              recallMode ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Keyboard className="w-3 h-3" />
            Recall (Che từ)
          </button>
          <button
            type="button"
            onClick={() => toggleRecallMode(false)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap ${
              !recallMode ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Thường
          </button>
        </div>
      </div>

      <div className="h-2 rounded-full bg-slate-200/80 overflow-hidden">
        <div
          className="h-full bg-indigo-600 transition-all duration-300"
          style={{ width: `${((index + 1) / cards.length) * 100}%` }}
        />
      </div>

      {/* Flashcard */}
      <div className="surface-card border border-slate-200/70 p-6 sm:p-8 min-h-[340px] flex flex-col justify-between">
        <div className="space-y-5">
          {showRecallFront ? (
            <>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-indigo-600">
                    Active Recall · Hãy nhớ &amp; gõ từ tiếng Anh
                  </p>
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
                    {current.meaningVi}
                  </h2>
                  <p className="text-xs font-mono text-slate-500 mt-2">
                    Gợi ý: <span className="font-bold text-indigo-700">{buildRecallHint(current.term, recallAttempts > 0)}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRecallAttempts((a) => Math.max(1, a + 1))}
                  className="p-2.5 rounded-xl bg-amber-50 text-amber-700 hover:bg-amber-100 transition shrink-0 text-xs font-semibold"
                  title="Lộ thêm chữ cái gợi ý"
                  aria-label="Lộ thêm chữ cái gợi ý"
                >
                  <Lightbulb className="w-4 h-4" />
                </button>
              </div>

              {effectiveExample && (
                <p className="p-4 rounded-xl bg-slate-50 text-slate-700 text-sm sm:text-base leading-relaxed">
                  &ldquo;{maskedExample}&rdquo;
                  {maskedExample === effectiveExample && (
                    <span className="block text-[11px] text-slate-400 mt-1">
                      (Câu ví dụ chưa chứa chính xác dạng từ — hãy dựa vào nghĩa và gợi ý phía trên.)
                    </span>
                  )}
                </p>
              )}

              <form onSubmit={handleCheckRecall} className="space-y-3 pt-1">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={recallInput}
                    onChange={(e) => setRecallInput(e.target.value)}
                    placeholder="Gõ từ hoặc cụm từ tiếng Anh..."
                    autoFocus
                    className="flex-1 px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white focus:outline-none text-sm font-semibold text-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={!recallInput.trim()}
                    className="px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold text-sm shadow-sm transition whitespace-nowrap"
                  >
                    Kiểm tra
                  </button>
                </div>

                {recallStatus === 'wrong' && (
                  <div className="p-3 rounded-xl bg-rose-50 text-rose-800 text-xs font-medium flex items-start gap-2 animate-fade-up">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>
                      Chưa khớp! Thử lại với gợi ý mới:{' '}
                      <strong className="font-mono">{buildRecallHint(current.term, true)}</strong>
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={handleSkipRecall}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-indigo-600 transition"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Xem đáp án
                  </button>
                </div>
              </form>
            </>
          ) : (
            <>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-indigo-600">Chunk / Collocation</p>
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
                    {current.collocation}
                  </h2>
                  <p className="text-sm font-semibold text-slate-500 mt-1">Core: {current.term}</p>
                </div>
                <button
                  onClick={() => speakText(`${current.collocation}. ${effectiveExample}`)}
                  className="p-3 rounded-xl bg-indigo-50 text-indigo-600 hover:bg-indigo-100 transition shrink-0"
                  title="Play Pronunciation"
                  aria-label="Play pronunciation"
                >
                  <Volume2 className="w-5 h-5" />
                </button>
              </div>

              {recallStatus === 'correct' && revealed && (
                <div className="p-3 rounded-xl bg-emerald-50 text-emerald-800 text-xs font-semibold flex items-center gap-2 animate-fade-up">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  Chính xác! Bạn nhớ chủ động từ này rất tốt.
                </div>
              )}

              {effectiveExample && (
                <div className="p-4 rounded-xl bg-slate-50 text-slate-700 text-sm sm:text-base leading-relaxed flex items-start justify-between gap-3">
                  <div>
                    {savedPersonalExample && (
                      <span className="inline-block text-[10px] font-bold uppercase tracking-wide text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded-full mb-1.5">
                        Câu chuyện của bạn
                      </span>
                    )}
                    <p>&ldquo;{effectiveExample}&rdquo;</p>
                  </div>
                </div>
              )}

              {revealed ? (
                <div className="space-y-3 pt-1 animate-fade-up">
                  <div className="p-4 rounded-xl bg-emerald-50/80">
                    <div className="text-xs font-semibold text-emerald-700">Vietnamese Meaning</div>
                    <div className="text-base font-bold text-slate-900 mt-0.5">
                      {current.meaningVi}
                    </div>
                  </div>

                  {effectiveMemoryTip && (
                    <div className="p-3.5 rounded-xl bg-amber-50/80 flex items-start gap-2.5 text-xs sm:text-sm text-amber-900">
                      <Lightbulb className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>{effectiveMemoryTip}</span>
                    </div>
                  )}

                  {/* Quick Action Row: Personal Sentence & Deep Dive */}
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    {!shouldAutoOpenPersonal && (
                      <button
                        type="button"
                        onClick={() => setPersonalOpen(true)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800 transition"
                      >
                        <PenLine className="w-3.5 h-3.5" />
                        Đặt câu thật về chính bạn để nhớ sâu
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeepDiveOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 hover:text-violet-900 transition"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      {deepDiveOpen ? 'Ẩn gốc từ & từ dễ nhầm' : 'Đào sâu gốc từ & từ dễ nhầm'}
                    </button>
                  </div>

                  {deepDiveOpen && (
                    <WordDeepDivePanel
                      word={{
                        ...current,
                        exampleEn: effectiveExample,
                        memoryTip: effectiveMemoryTip,
                      }}
                      compact
                      onApplyTipToCard={async (tipText) => {
                        const safeTip = tipText.slice(0, 300);
                        setTipOverrides((prev) => ({ ...prev, [current.id]: safeTip }));
                        await onWordReviewed({
                          ...current,
                          exampleEn: effectiveExample,
                          memoryTip: safeTip,
                          updatedAt: Date.now(),
                        });
                      }}
                    />
                  )}

                  {/* Self-Reference Box */}
                  {shouldAutoOpenPersonal && (
                    <form
                      onSubmit={handlePolishPersonalSentence}
                      className="p-4 rounded-xl bg-indigo-50/60 border border-indigo-100 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-800">
                          <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                          Gắn với đời thật của bạn
                        </span>
                        <span className="text-[11px] text-indigo-600/80">
                          Lưu thành ví dụ riêng của thẻ
                        </span>
                      </div>

                      <textarea
                        rows={2}
                        value={personalDraft}
                        onChange={(e) => setPersonalDraft(e.target.value)}
                        placeholder={`Ví dụ: Hôm qua mình thấy ${current.term}... (có thể pha tiếng Việt nếu bí từ)`}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-indigo-200/80 focus:border-indigo-500 focus:outline-none text-xs sm:text-sm text-slate-800 resize-none"
                      />

                      {personalError && (
                        <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          {personalError}
                        </p>
                      )}

                      {personalFeedback && (
                        <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200/70 rounded-lg px-3 py-2 font-medium flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{personalFeedback}</span>
                        </p>
                      )}

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="submit"
                          disabled={!personalDraft.trim() || isPolishing}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold transition"
                        >
                          {isPolishing ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Đang sửa...
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3.5 h-3.5" />
                              AI sửa &amp; Lưu làm ví dụ của thẻ
                            </>
                          )}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <div className="py-6 text-center">
                  <p className="text-xs text-slate-500 mb-3.5">
                    Recall the Vietnamese meaning and say the example aloud first.
                  </p>
                  <button
                    onClick={() => {
                      setRevealed(true);
                      speakText(current.collocation);
                    }}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm shadow-sm transition"
                  >
                    <Eye className="w-4 h-4" />
                    Show Meaning &amp; Tip
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Rating Buttons */}
        {revealed && (
          <div className="pt-6 mt-6 border-t border-slate-100">
            <p className="text-xs text-center text-slate-500 mb-3">
              How easily did you recall this chunk?
            </p>
            <div className="grid grid-cols-4 gap-2">
              {RATING_BUTTONS.map((btn) => (
                <button
                  key={btn.rating}
                  onClick={() => handleRate(btn.rating)}
                  className={`py-3 px-2 rounded-xl flex flex-col items-center justify-center transition active:scale-95 ${btn.className}`}
                >
                  <span className="text-sm font-bold flex items-center gap-1 whitespace-nowrap">
                    {btn.rating === 'again' && <RotateCcw className="w-3.5 h-3.5" />}
                    {btn.label}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums opacity-80 mt-0.5">
                    {previewIntervalLabel(effectiveForPreview, btn.rating)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
