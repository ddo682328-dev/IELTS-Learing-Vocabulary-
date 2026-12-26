import React, { useMemo, useState } from 'react';
import { X, CheckCircle2, Trophy, BookOpen, Zap, MessageCircle, Sparkles } from 'lucide-react';
import { FeedbackSummary, StudySession, VocabWord } from '../types';
import { getLeechCount, isLeechWord, isWordDue } from '../utils/srs';
import { computeWordForgettingRisk } from '../utils/reminders';
import { SmartReviewStage } from './SmartReviewStage';
import { StoryWeaverStage } from './StoryWeaverStage';
import { ReflexDrillView } from './ReflexDrillView';
import { RoleplayView } from './RoleplayView';

interface DailySessionFlowProps {
  words: VocabWord[];
  dailyGoal: number;
  focusWords?: VocabWord[];
  focusLabel?: string;
  onWordUpdated: (word: VocabWord) => Promise<void>;
  onFinishDailySession: (session: StudySession) => Promise<void>;
  onClose: () => void;
}

type Stage = 1 | 2 | 3 | 4 | 5;

export const DailySessionFlow: React.FC<DailySessionFlowProps> = ({
  words,
  dailyGoal,
  focusWords,
  focusLabel,
  onWordUpdated,
  onFinishDailySession,
  onClose,
}) => {
  const [stage, setStage] = useState<Stage>(1);
  const [reviewedIds, setReviewedIds] = useState<string[]>([]);
  const [reflexScore, setReflexScore] = useState(0);
  const [reflexAvgMs, setReflexAvgMs] = useState<number | undefined>(undefined);
  const [missionsCompleted, setMissionsCompleted] = useState<string[]>([]);
  const [roleplaySummary, setRoleplaySummary] = useState<FeedbackSummary | undefined>();

  const hasFocus = Boolean(focusWords && focusWords.length > 0);

  const reviewCards = useMemo(() => {
    if (focusWords && focusWords.length > 0) {
      const now = Date.now();
      return [...focusWords].sort((a, b) => {
        const riskDiff = computeWordForgettingRisk(b, now) - computeWordForgettingRisk(a, now);
        if (riskDiff !== 0) return riskDiff;
        const leechDiff = getLeechCount(b.id) - getLeechCount(a.id);
        if (leechDiff !== 0) return leechDiff;
        return a.srs.nextReviewAt - b.srs.nextReviewAt;
      });
    }
    const due = words.filter((w) => isWordDue(w));
    const pool = [...(due.length > 0 ? due : words)];
    pool.sort((a, b) => getLeechCount(b.id) - getLeechCount(a.id));
    return pool.slice(0, Math.min(Math.max(3, dailyGoal || 5), 25));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const missionCards = useMemo(() => {
    const basePool = hasFocus && focusWords ? focusWords : words;
    const candidateMap = new Map<string, VocabWord>();
    reviewCards.forEach((w) => candidateMap.set(w.id, w));
    if (candidateMap.size < 3) {
      basePool.forEach((w) => candidateMap.set(w.id, w));
    } else if (!hasFocus) {
      words.filter((w) => isLeechWord(w.id)).forEach((w) => candidateMap.set(w.id, w));
    }
    const candidates = Array.from(candidateMap.values()).sort((a, b) => {
      const leechDiff = getLeechCount(b.id) - getLeechCount(a.id);
      if (leechDiff !== 0) return leechDiff;
      const inReviewA = reviewCards.some((r) => r.id === a.id) ? 1 : 0;
      const inReviewB = reviewCards.some((r) => r.id === b.id) ? 1 : 0;
      return inReviewB - inReviewA;
    });
    return candidates.slice(0, Math.min(3, candidates.length));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewCards, words, focusWords, hasFocus, stage]);

  const [reflexQuestionCount, setReflexQuestionCount] = useState(0);

  const handleStage1Complete = (ids: string[]) => {
    setReviewedIds(ids);
    setStage(2);
  };

  const handleStage2Complete = (res: {
    score: number;
    avgResponseTimeMs: number;
    wordIds: string[];
    totalQuestions?: number;
  }) => {
    setReflexScore(res.score);
    setReflexAvgMs(res.avgResponseTimeMs);
    setReflexQuestionCount(res.totalQuestions || res.wordIds.length);
    setStage(3);
  };

  const handleStage3Complete = () => {
    setStage(4);
  };

  const handleStage4Complete = async (res: {
    score: number;
    wordIds: string[];
    missionsCompletedIds: string[];
    feedbackSummary: FeedbackSummary;
  }) => {
    setMissionsCompleted(res.missionsCompletedIds);
    setRoleplaySummary(res.feedbackSummary);

    const combinedScore = Math.round((reflexScore + res.score) / 2);
    const allPracticed = Array.from(new Set([...reviewedIds, ...res.wordIds]));

    const session: StudySession = {
      id: `daily-${Date.now()}`,
      type: 'daily',
      completedAt: Date.now(),
      score: combinedScore,
      avgResponseTimeMs: reflexAvgMs,
      wordsPracticed: allPracticed,
      missionsCompleted: res.missionsCompletedIds,
      feedbackSummary: res.feedbackSummary,
    };

    await onFinishDailySession(session);
  };

  const steps = [
    { num: 1, label: '01. Flashcard (Smart Review)', icon: BookOpen },
    { num: 2, label: '02. Multi-Choice Reflex (25+)', icon: Zap },
    { num: 3, label: '03. Story Weaver', icon: Sparkles },
    { num: 4, label: '04. AI Roleplay', icon: MessageCircle },
  ];

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Guided Loop Header */}
      <div className="surface-card border border-slate-200/70 p-4 space-y-3">
        {focusLabel && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-100 text-indigo-800 text-xs font-bold">
            <span>Mục tiêu:</span>
            <span>{focusLabel}</span>
          </div>
        )}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 sm:gap-5">
          {steps.map((s) => {
            const Icon = s.icon;
            const active = stage === s.num;
            const done = stage > s.num || (stage === 4 && Boolean(roleplaySummary));
            return (
              <div
                key={s.num}
                className={`flex items-center gap-2 text-xs font-bold transition ${
                  active ? 'text-indigo-700' : done ? 'text-emerald-700' : 'text-slate-400'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : done
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  {done ? <CheckCircle2 className="w-4 h-4" /> : <Icon className="w-3.5 h-3.5" />}
                </div>
                <span className="hidden sm:inline whitespace-nowrap">{s.label}</span>
              </div>
            );
          })}
        </div>

        <button
          onClick={onClose}
          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 self-end sm:self-auto whitespace-nowrap"
        >
          <X className="w-4 h-4" /> Exit Session
        </button>
        </div>
      </div>

      {stage === 1 && (
        <SmartReviewStage
          cards={reviewCards}
          onWordReviewed={onWordUpdated}
          onComplete={handleStage1Complete}
        />
      )}

      {stage === 2 && (
        <ReflexDrillView
          words={hasFocus && focusWords && focusWords.length >= 4 ? focusWords : words}
          targetWords={reviewCards}
          minQuestions={
            hasFocus
              ? Math.min(Math.max(25, reviewCards.length), Math.max(reviewCards.length * 2, 1))
              : Math.max(5, reviewCards.length)
          }
          autoReinforceWrong={hasFocus}
          isDailyStage
          onWordUpdated={onWordUpdated}
          onCompleteSession={handleStage2Complete}
        />
      )}

      {stage === 3 && (
        <StoryWeaverStage
          words={reviewCards}
          continueLabel="Tiếp tục AI Roleplay →"
          onComplete={handleStage3Complete}
          onSkip={handleStage3Complete}
        />
      )}

      {stage === 4 && (
        <div className="space-y-4">
          <RoleplayView
            words={words}
            presetMissionWords={missionCards}
            isDailyStage
            onWordUpdated={onWordUpdated}
            onCompleteSession={handleStage4Complete}
          />
          {roleplaySummary && (
            <button
              onClick={() => setStage(5)}
              className="w-full py-3.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm transition"
            >
              Claim Today&apos;s Streak &amp; View Daily Recap →
            </button>
          )}
        </div>
      )}

      {stage === 5 && (
        <div className="surface-card border border-slate-200/70 p-8 text-center space-y-6 animate-fade-up">
          <div className="w-16 h-16 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
            <Trophy className="w-8 h-8" />
          </div>
          <div>
            <h2 className="text-2xl font-extrabold text-slate-900">Daily Session Complete</h2>
            <p className="text-sm text-slate-600 mt-1">
              You reinforced retention, reflex speed, and real-life speaking in one loop.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 max-w-md mx-auto">
            <div className="p-3.5 rounded-xl bg-indigo-50/80">
              <div className="text-xl font-black font-mono tabular-nums text-indigo-700">
                {reviewedIds.length}
              </div>
              <div className="text-xs font-semibold text-slate-600 mt-0.5">Reviewed</div>
            </div>
            <div className="p-3.5 rounded-xl bg-sky-50/80">
              <div className="text-xl font-black font-mono tabular-nums text-sky-700">
                {reflexScore}
              </div>
              <div className="text-xs font-semibold text-slate-600 mt-0.5">
                Reflex Score{reflexQuestionCount > 0 ? ` (${reflexQuestionCount} câu)` : ''}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-emerald-50/80">
              <div className="text-xl font-black font-mono tabular-nums text-emerald-700">
                {missionsCompleted.length}/{missionCards.length}
              </div>
              <div className="text-xs font-semibold text-slate-600 mt-0.5">Missions</div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="px-8 py-3.5 rounded-xl bg-slate-900 text-white font-bold text-sm hover:bg-slate-800 transition"
          >
            Back to Today Dashboard
          </button>
        </div>
      )}
    </div>
  );
};
