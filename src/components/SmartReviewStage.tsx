import React, { useState } from 'react';
import { Volume2, Lightbulb, Eye, RotateCcw } from 'lucide-react';
import { ReviewRating, VocabWord } from '../types';
import { calculateNextSRS, previewIntervalLabel } from '../utils/srs';
import { speakText } from '../utils/speech';

interface SmartReviewStageProps {
  cards: VocabWord[];
  onWordReviewed: (updatedWord: VocabWord) => Promise<void>;
  onComplete: (reviewedIds: string[]) => void;
}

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

export const SmartReviewStage: React.FC<SmartReviewStageProps> = ({
  cards,
  onWordReviewed,
  onComplete,
}) => {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [reviewedIds, setReviewedIds] = useState<string[]>([]);

  const current = cards[index];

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

  const handleRate = async (rating: ReviewRating) => {
    const updated = calculateNextSRS(current, rating);
    await onWordReviewed(updated);

    const nextIds = [...reviewedIds, current.id];
    setReviewedIds(nextIds);
    setRevealed(false);

    if (index + 1 >= cards.length) {
      onComplete(nextIds);
    } else {
      setIndex((i) => i + 1);
    }
  };

  return (
    <div className="space-y-5 animate-fade-up">
      {/* Progress */}
      <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
        <span className="font-mono tabular-nums">
          Card {index + 1} of {cards.length}
        </span>
        <span>{current.topic}</span>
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
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-indigo-600">Chunk / Collocation</p>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
                {current.collocation}
              </h2>
              <p className="text-sm font-semibold text-slate-500 mt-1">Core: {current.term}</p>
            </div>
            <button
              onClick={() => speakText(`${current.collocation}. ${current.exampleEn}`)}
              className="p-3 rounded-xl bg-indigo-50 text-indigo-600 hover:bg-indigo-100 transition shrink-0"
              title="Play Pronunciation"
              aria-label="Play pronunciation"
            >
              <Volume2 className="w-5 h-5" />
            </button>
          </div>

          <p className="p-4 rounded-xl bg-slate-50 text-slate-700 text-sm sm:text-base leading-relaxed">
            &ldquo;{current.exampleEn}&rdquo;
          </p>

          {revealed ? (
            <div className="space-y-3 pt-1 animate-fade-up">
              <div className="p-4 rounded-xl bg-emerald-50/80">
                <div className="text-xs font-semibold text-emerald-700">Vietnamese Meaning</div>
                <div className="text-base font-bold text-slate-900 mt-0.5">{current.meaningVi}</div>
              </div>

              {current.memoryTip && (
                <div className="p-3.5 rounded-xl bg-amber-50/80 flex items-start gap-2.5 text-xs sm:text-sm text-amber-900">
                  <Lightbulb className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{current.memoryTip}</span>
                </div>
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
                    {previewIntervalLabel(current, btn.rating)}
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
