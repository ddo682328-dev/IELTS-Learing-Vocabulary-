import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  GitBranch,
  Volume2,
  RefreshCw,
  Loader2,
  AlertCircle,
  Plus,
  Check,
  Lightbulb,
  Scale,
  Layers,
  BookmarkPlus,
} from 'lucide-react';
import { VocabWord } from '../types';
import {
  generateWordDeepDiveWithAI,
  WordDeepDive,
  WordFamilyItem,
} from '../services/gemini';
import { getCachedDeepDive, saveCachedDeepDive } from '../utils/deepDiveCache';
import { speakText } from '../utils/speech';

interface WordDeepDivePanelProps {
  word: VocabWord;
  existingTerms?: Set<string>;
  compact?: boolean;
  onApplyTipToCard?: (tipText: string) => Promise<void>;
  onQuickAddFamilyWord?: (item: WordFamilyItem, parentWord: VocabWord) => Promise<void>;
}

const RELATION_STYLE = {
  antonym: {
    label: 'Trái nghĩa',
    className: 'bg-rose-100 text-rose-700',
  },
  confusable: {
    label: 'Dễ nhầm',
    className: 'bg-amber-100 text-amber-800',
  },
  synonym: {
    label: 'Đồng nghĩa',
    className: 'bg-emerald-100 text-emerald-700',
  },
} as const;

export const WordDeepDivePanel: React.FC<WordDeepDivePanelProps> = ({
  word,
  existingTerms,
  compact = false,
  onApplyTipToCard,
  onQuickAddFamilyWord,
}) => {
  const [data, setData] = useState<WordDeepDive | null>(() => getCachedDeepDive(word.term));
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedFamilyTerms, setSavedFamilyTerms] = useState<string[]>([]);
  const [savingFamilyTerm, setSavingFamilyTerm] = useState<string | null>(null);
  const [appliedTip, setAppliedTip] = useState(false);

  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadDeepDive = useCallback(
    async (forceRefresh = false) => {
      const seq = ++requestSeqRef.current;
      setError(null);
      setAppliedTip(false);

      if (!forceRefresh) {
        const cached = getCachedDeepDive(word.term);
        if (cached) {
          setData(cached);
          setIsLoading(false);
          return;
        }
      }

      setIsLoading(true);
      try {
        const result = await generateWordDeepDiveWithAI({
          term: word.term,
          collocation: word.collocation,
          meaningVi: word.meaningVi,
          topic: word.topic,
        });
        saveCachedDeepDive(result);
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        setData(result);
      } catch (err) {
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Chưa thể phân tích gốc từ lúc này. Vui lòng thử lại.'
        );
      } finally {
        if (mountedRef.current && requestSeqRef.current === seq) {
          setIsLoading(false);
        }
      }
    },
    [word.term, word.collocation, word.meaningVi, word.topic]
  );

  useEffect(() => {
    setSavedFamilyTerms([]);
    void loadDeepDive(false);
  }, [word.id, loadDeepDive]);

  const handleSaveFamily = async (item: WordFamilyItem) => {
    if (!onQuickAddFamilyWord || savingFamilyTerm) return;
    setSavingFamilyTerm(item.word);
    try {
      await onQuickAddFamilyWord(item, word);
      if (mountedRef.current) {
        setSavedFamilyTerms((prev) => [...prev, item.word.trim().toLowerCase()]);
      }
    } finally {
      if (mountedRef.current) {
        setSavingFamilyTerm(null);
      }
    }
  };

  const handleApplyTip = async () => {
    if (!onApplyTipToCard || !data) return;
    const tipText = `${data.rootBreakdown} — ${data.vividImageVi || data.rootMeaningVi}`.slice(
      0,
      300
    );
    await onApplyTipToCard(tipText);
    if (mountedRef.current) {
      setAppliedTip(true);
    }
  };

  return (
    <div
      className={`rounded-2xl border border-violet-200/80 bg-gradient-to-br from-violet-50/60 via-white to-indigo-50/40 ${
        compact ? 'p-4 space-y-3.5' : 'p-5 space-y-4'
      }`}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-violet-800">
          <GitBranch className="w-4 h-4 text-violet-600" />
          Deep Dive · Gốc từ, Họ từ &amp; Đối lập
        </div>
        <button
          type="button"
          onClick={() => void loadDeepDive(true)}
          disabled={isLoading}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-violet-200 text-violet-700 hover:bg-violet-50 text-[11px] font-semibold transition disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
          Phân tích lại
        </button>
      </div>

      {/* Loading */}
      {isLoading && (
        <div className="py-6 flex flex-col items-center justify-center gap-2 text-center">
          <Loader2 className="w-6 h-6 text-violet-600 animate-spin" />
          <p className="text-xs font-semibold text-slate-600">
            AI đang giải phẫu gốc từ &ldquo;{word.term}&rdquo;, họ từ và cặp dễ nhầm...
          </p>
        </div>
      )}

      {/* Error */}
      {!isLoading && error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200/70 text-xs text-rose-800 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadDeepDive(true)}
            className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 shrink-0"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Content */}
      {!isLoading && data && (
        <div className="space-y-3.5">
          {/* 1. Etymology Breakdown */}
          <div className="p-3.5 rounded-xl bg-white border border-violet-100 space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wide text-violet-600">
              Giải phẫu gốc từ
            </div>
            <div className="text-sm font-mono font-extrabold text-slate-900">
              {data.rootBreakdown}
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">{data.rootMeaningVi}</p>
          </div>

          {/* 2. Word Family */}
          {data.wordFamily.length > 0 && (
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Layers className="w-3.5 h-3.5 text-indigo-600" />
                Họ từ cùng gốc ({data.wordFamily.length})
              </div>
              <div className={`grid gap-2 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2'}`}>
                {data.wordFamily.map((item, idx) => {
                  const key = item.word.trim().toLowerCase();
                  const alreadyInBank =
                    Boolean(existingTerms?.has(key)) || savedFamilyTerms.includes(key);
                  const isSaving = savingFamilyTerm === item.word;

                  return (
                    <div
                      key={`${item.word}-${idx}`}
                      className="p-2.5 rounded-xl bg-white border border-slate-200/80 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-extrabold text-slate-900">
                            {item.word}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono text-slate-600">
                            {item.pos}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                          {item.meaningVi}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => speakText(item.word)}
                          aria-label={`Nghe ${item.word}`}
                          className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 transition"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        {onQuickAddFamilyWord && (
                          <button
                            type="button"
                            disabled={alreadyInBank || isSaving}
                            onClick={() => void handleSaveFamily(item)}
                            className={`inline-flex items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-bold transition ${
                              alreadyInBank
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                            } disabled:opacity-80`}
                          >
                            {alreadyInBank ? (
                              <>
                                <Check className="w-3 h-3" />
                                Đã có
                              </>
                            ) : isSaving ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <>
                                <Plus className="w-3 h-3" />
                                Lưu
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. Contrasts / Confusables */}
          {data.contrasts.length > 0 && (
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Scale className="w-3.5 h-3.5 text-rose-600" />
                Neo đối lập &amp; cặp dễ nhầm
              </div>
              <div className="space-y-1.5">
                {data.contrasts.map((c, idx) => {
                  const st = RELATION_STYLE[c.relation] || RELATION_STYLE.confusable;
                  return (
                    <div
                      key={`${c.word}-${idx}`}
                      className="p-2.5 rounded-xl bg-white border border-slate-200/80 flex items-start justify-between gap-2"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-extrabold text-slate-900">{c.word}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${st.className}`}
                          >
                            {st.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 leading-relaxed">
                          {c.differenceVi}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => speakText(c.word)}
                        aria-label={`Nghe ${c.word}`}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition shrink-0"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. Vivid Mental Picture */}
          {data.vividImageVi && (
            <div className="p-3.5 rounded-xl bg-amber-50/85 border border-amber-200/70 space-y-2">
              <div className="flex items-start gap-2 text-xs text-amber-950 leading-relaxed">
                <Lightbulb className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Hình ảnh liên tưởng: </span>
                  {data.vividImageVi}
                </div>
              </div>
              {onApplyTipToCard && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={appliedTip}
                    onClick={() => void handleApplyTip()}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold transition ${
                      appliedTip
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-600 hover:bg-amber-700 text-white'
                    }`}
                  >
                    {appliedTip ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Đã lưu vào mẹo nhớ của thẻ
                      </>
                    ) : (
                      <>
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        Lưu mẹo gốc từ vào thẻ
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
