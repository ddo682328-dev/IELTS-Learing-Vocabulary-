import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Volume2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RotateCcw,
  Eye,
  BookOpen,
} from 'lucide-react';
import { VocabWord } from '../types';
import { generateStoryWeaverWithAI, StoryWeaverData } from '../services/gemini';
import {
  getLeechCount,
  isRecallAnswerMatch,
  recordWordHit,
  recordWordMiss,
} from '../utils/srs';
import { speakText } from '../utils/speech';

interface StoryWeaverStageProps {
  words: VocabWord[];
  onComplete: (result?: { correctCount: number; totalCount: number }) => void;
  onSkip?: () => void;
  continueLabel?: string;
}

function shuffleStrings(items: string[]): string[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const StoryWeaverStage: React.FC<StoryWeaverStageProps> = ({
  words,
  onComplete,
  onSkip,
  continueLabel = 'Tiếp tục Speed Reflex →',
}) => {
  const selectedWords = useMemo(() => {
    const sorted = [...words].sort((a, b) => getLeechCount(b.id) - getLeechCount(a.id));
    return sorted.slice(0, 5);
  }, [words]);

  const [story, setStory] = useState<StoryWeaverData | null>(null);
  const [bankWords, setBankWords] = useState<string[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [checked, setChecked] = useState(false);
  const [results, setResults] = useState<boolean[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadStory = useCallback(async () => {
    if (selectedWords.length === 0) return;
    const seq = ++requestSeqRef.current;
    setIsLoading(true);
    setError(null);
    setStory(null);
    setChecked(false);
    setResults([]);
    setFocusedIndex(0);

    try {
      const data = await generateStoryWeaverWithAI(
        selectedWords.map((w) => ({
          term: w.term,
          collocation: w.collocation,
          meaningVi: w.meaningVi,
          topic: w.topic,
        }))
      );
      if (!mountedRef.current || requestSeqRef.current !== seq) return;
      setStory(data);
      setBankWords(shuffleStrings(data.segments.map((s) => s.targetTerm)));
      setAnswers(data.segments.map(() => ''));
    } catch (err) {
      if (!mountedRef.current || requestSeqRef.current !== seq) return;
      setError(
        err instanceof Error
          ? err.message
          : 'AI chưa dệt được câu chuyện lúc này. Vui lòng thử lại.'
      );
    } finally {
      if (mountedRef.current && requestSeqRef.current === seq) {
        setIsLoading(false);
      }
    }
  }, [selectedWords]);

  useEffect(() => {
    void loadStory();
  }, [loadStory]);

  const wordByTerm = useMemo(() => {
    const map = new Map<string, VocabWord>();
    selectedWords.forEach((w) => map.set(w.term.trim().toLowerCase(), w));
    return map;
  }, [selectedWords]);

  const fullStoryText = useMemo(() => {
    if (!story) return '';
    return story.segments
      .map((s) => `${s.before} ${s.targetTerm} ${s.after}`.replace(/\s+/g, ' ').trim())
      .join(' ');
  }, [story]);

  const correctCount = useMemo(
    () => results.filter(Boolean).length,
    [results]
  );

  const handleSelectChip = (chipTerm: string) => {
    if (checked || !story) return;
    setAnswers((prev) => {
      const next = [...prev];
      const targetIdx =
        focusedIndex >= 0 && focusedIndex < next.length && !next[focusedIndex].trim()
          ? focusedIndex
          : next.findIndex((val) => !val.trim());
      if (targetIdx >= 0) {
        next[targetIdx] = chipTerm;
        const nextEmpty = next.findIndex((val, i) => i > targetIdx && !val.trim());
        const fallbackEmpty = next.findIndex((val) => !val.trim());
        setFocusedIndex(nextEmpty >= 0 ? nextEmpty : fallbackEmpty >= 0 ? fallbackEmpty : targetIdx);
      } else if (focusedIndex >= 0 && focusedIndex < next.length) {
        next[focusedIndex] = chipTerm;
      }
      return next;
    });
  };

  const evaluateStory = (markAllMissedIfEmpty = false) => {
    if (!story || checked) return;
    const nextResults = story.segments.map((seg, idx) => {
      const userVal = answers[idx] || '';
      const matchedWord = wordByTerm.get(seg.targetTerm.trim().toLowerCase());
      const ok =
        !markAllMissedIfEmpty &&
        isRecallAnswerMatch(userVal, seg.targetTerm, matchedWord?.collocation);
      if (matchedWord) {
        if (ok) recordWordHit(matchedWord.id, 1);
        else recordWordMiss(matchedWord.id);
      }
      return ok;
    });
    setResults(nextResults);
    setChecked(true);
  };

  const handleResetInputs = () => {
    if (!story) return;
    setAnswers(story.segments.map(() => ''));
    setResults([]);
    setChecked(false);
    setFocusedIndex(0);
  };

  if (selectedWords.length === 0) {
    return (
      <div className="surface-card border border-slate-200/70 p-8 text-center space-y-4">
        <p className="text-slate-700 font-medium">
          Chưa có đủ từ vựng để dệt câu chuyện.
        </p>
        <button
          type="button"
          onClick={() => onComplete({ correctCount: 0, totalCount: 0 })}
          className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 transition"
        >
          {continueLabel}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-fade-up">
      {/* Header */}
      <div className="surface-card border border-slate-200/70 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600">
              <Sparkles className="w-3.5 h-3.5" />
              Story Weaver · Liên kết {selectedWords.length} từ bằng truyện ngắn có Plot Twist
            </p>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1">
              {story ? story.title : 'Đang dệt câu chuyện đáng nhớ...'}
            </h2>
            {story && (
              <p className="text-xs font-medium text-indigo-600/90 mt-0.5">{story.titleVi}</p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {story && (
              <button
                type="button"
                onClick={() => speakText(fullStoryText)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold transition"
                title="Nghe toàn bộ câu chuyện"
              >
                <Volume2 className="w-4 h-4" />
                Nghe
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadStory()}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs font-semibold transition disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              Tạo truyện mới
            </button>
          </div>
        </div>

        {/* Loading State */}
        {isLoading && (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
            <p className="text-sm font-semibold text-slate-700">
              AI đang dệt câu chuyện có plot twist từ {selectedWords.length} từ vựng của bạn...
            </p>
            <div className="flex flex-wrap justify-center gap-1.5 max-w-md">
              {selectedWords.map((w) => (
                <span
                  key={w.id}
                  className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold"
                >
                  {w.term}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Error State */}
        {!isLoading && error && (
          <div className="p-5 rounded-xl bg-rose-50 border border-rose-200/70 space-y-3">
            <div className="flex items-start gap-2.5 text-sm text-rose-800">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Không thể tạo câu chuyện</p>
                <p className="text-xs mt-0.5">{error}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadStory()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition"
              >
                Thử lại
              </button>
              {onSkip && (
                <button
                  type="button"
                  onClick={onSkip}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold transition"
                >
                  Bỏ qua bước này
                </button>
              )}
            </div>
          </div>
        )}

        {/* Story Cloze Content */}
        {!isLoading && story && (
          <div className="space-y-5">
            {/* Word Bank Chips */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                <span>Ngân hàng từ (chạm để điền nhanh vào ô trống)</span>
                {!checked && (
                  <button
                    type="button"
                    onClick={handleResetInputs}
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-indigo-600 transition"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Xóa điền lại
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {bankWords.map((chip, cIdx) => {
                  const usedCount = answers.filter(
                    (a) => a.trim().toLowerCase() === chip.trim().toLowerCase()
                  ).length;
                  const used = usedCount > 0;
                  return (
                    <button
                      key={`${chip}-${cIdx}`}
                      type="button"
                      disabled={checked}
                      onClick={() => handleSelectChip(chip)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border ${
                        used
                          ? 'bg-indigo-100/70 text-indigo-400 border-indigo-200/60 line-through'
                          : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50 shadow-xs'
                      } disabled:cursor-default`}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Interactive Story Passage */}
            <div className="p-5 sm:p-6 rounded-2xl bg-gradient-to-br from-slate-50 to-indigo-50/30 border border-slate-200/80 leading-[2.3] text-sm sm:text-base text-slate-800">
              {story.segments.map((seg, idx) => {
                const isOk = checked ? results[idx] : null;
                const val = answers[idx] || '';
                const inputWidth = Math.max(11, Math.min(26, Math.max(seg.targetTerm.length, val.length) + 3));

                return (
                  <React.Fragment key={`${seg.targetTerm}-${idx}`}>
                    <span>{seg.before} </span>
                    <span className="inline-flex flex-wrap items-center gap-1 align-baseline mx-0.5">
                      {!checked ? (
                        <input
                          type="text"
                          value={val}
                          onFocus={() => setFocusedIndex(idx)}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setAnswers((prev) => {
                              const next = [...prev];
                              next[idx] = nextVal;
                              return next;
                            });
                          }}
                          placeholder={seg.hintVi}
                          style={{ width: `${inputWidth}ch` }}
                          className={`px-2.5 py-0.5 rounded-lg border-b-2 text-sm font-bold text-center focus:outline-none transition ${
                            focusedIndex === idx
                              ? 'bg-white border-indigo-600 text-indigo-900 shadow-xs'
                              : val.trim()
                                ? 'bg-indigo-50 border-indigo-400 text-indigo-800'
                                : 'bg-white border-slate-300 text-slate-700'
                          }`}
                          aria-label={`Chỗ trống ${idx + 1}: ${seg.hintVi}`}
                        />
                      ) : isOk ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 font-bold text-sm">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          {seg.targetTerm}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 flex-wrap">
                          {val.trim() && (
                            <span className="px-2 py-0.5 rounded-lg bg-rose-100 text-rose-700 line-through text-xs font-semibold">
                              {val}
                            </span>
                          )}
                          <span className="px-2.5 py-0.5 rounded-lg bg-amber-100 text-amber-900 font-bold text-sm">
                            {seg.targetTerm}
                          </span>
                        </span>
                      )}
                    </span>
                    <span> {seg.after} </span>
                  </React.Fragment>
                );
              })}
            </div>

            {/* Active Blank Hint */}
            {!checked && story.segments[focusedIndex] && (
              <div className="px-3.5 py-2.5 rounded-xl bg-amber-50/80 text-amber-900 text-xs flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  Ô trống <strong>#{focusedIndex + 1}</strong>: nghĩa tiếng Việt là{' '}
                  <strong>&ldquo;{story.segments[focusedIndex].hintVi}&rdquo;</strong>
                </span>
              </div>
            )}

            {/* Checked Summary & Plot Twist */}
            {checked && (
              <div className="p-4 sm:p-5 rounded-xl bg-emerald-50/70 border border-emerald-200/70 space-y-2 animate-fade-up">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    Kết quả: {correctCount}/{story.segments.length} từ chính xác
                  </span>
                  <button
                    type="button"
                    onClick={() => speakText(fullStoryText)}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-white border border-emerald-200 text-emerald-700 text-xs font-semibold hover:bg-emerald-50 transition"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    Nghe lại cả truyện
                  </button>
                </div>
                {story.storySummaryVi && (
                  <p className="text-xs sm:text-sm text-emerald-950/90 leading-relaxed">
                    <strong>Plot twist &amp; ghi nhớ:</strong> {story.storySummaryVi}
                  </p>
                )}
              </div>
            )}

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              {!checked ? (
                <>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => evaluateStory(true)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-indigo-600 transition"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Hiện đáp án
                    </button>
                    {onSkip && (
                      <button
                        type="button"
                        onClick={onSkip}
                        className="text-xs font-semibold text-slate-400 hover:text-slate-700 transition"
                      >
                        Bỏ qua
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => evaluateStory(false)}
                    className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-sm transition"
                  >
                    Kiểm tra câu chuyện
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void loadStory()}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
                  >
                    Tạo truyện khác
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onComplete({
                        correctCount,
                        totalCount: story.segments.length,
                      })
                    }
                    className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-sm transition"
                  >
                    {continueLabel}
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
