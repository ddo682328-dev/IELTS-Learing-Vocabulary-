import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Send,
  Volume2,
  CheckCircle2,
  Target,
  Sparkles,
  Loader2,
  RotateCcw,
  ArrowRight,
  MessageCircle,
  AlertCircle,
  Clock,
  Plus,
  Coffee,
  Users,
  Briefcase,
  Wrench,
  Hotel,
  Plane,
  Scale,
  Stethoscope,
  Radio,
  Keyboard,
  Award,
} from 'lucide-react';
import {
  FeedbackSummary,
  IeltsSpeakingFeedback,
  RoleplayCorrection,
  RoleplayMessage,
  RoleplayScenario,
  ScenarioCategory,
  ScenarioDifficulty,
  VocabWord,
} from '../types';
import { ROLEPLAY_SCENARIOS } from '../data/seedWords';
import {
  evaluateRoleplayTurn,
  generateCustomRoleplayScenario,
  generateLiveSessionFeedback,
} from '../services/gemini';
import { applyRoleplayUsage, getLeechCount, isLeechWord, isWordDue } from '../utils/srs';
import { playSoundEffect, speakText } from '../utils/speech';
import { LiveVoicePanel, LiveSessionEndPayload } from './LiveVoicePanel';
import { MissionWordUsedEvent } from '../lib/geminiLive';

interface RoleplayViewProps {
  words: VocabWord[];
  presetMissionWords?: VocabWord[];
  isDailyStage?: boolean;
  onWordUpdated: (word: VocabWord) => Promise<void>;
  onAddSuggestedWord?: (word: VocabWord) => Promise<void>;
  onCompleteSession?: (result: {
    score: number;
    wordIds: string[];
    missionsCompletedIds: string[];
    feedbackSummary: FeedbackSummary;
  }) => void;
}

interface ActiveMissionItem {
  key: string;
  term: string;
  meaningVi: string;
  linkedWord?: VocabWord;
  fromDueBank: boolean;
}

const MAX_TURNS = 5;

const SCENARIO_ICON: Record<string, React.ElementType> = {
  'coffee-shop': Coffee,
  'casual-friend': Users,
  'tech-problem': Wrench,
  'job-interview': Briefcase,
  'hotel-checkin': Hotel,
  'airport-delay': Plane,
  'remote-debate': Scale,
  'pharmacy-visit': Stethoscope,
};

const CATEGORY_STYLE: Record<ScenarioCategory, string> = {
  Daily: 'bg-emerald-50 text-emerald-700',
  Work: 'bg-indigo-50 text-indigo-700',
  Travel: 'bg-sky-50 text-sky-700',
  Social: 'bg-rose-50 text-rose-700',
};

const DIFFICULTY_STYLE: Record<ScenarioDifficulty, string> = {
  Beginner: 'bg-teal-50 text-teal-700',
  Intermediate: 'bg-amber-50 text-amber-700',
  Confident: 'bg-violet-50 text-violet-700',
};

export const RoleplayView: React.FC<RoleplayViewProps> = ({
  words,
  presetMissionWords,
  isDailyStage = false,
  onWordUpdated,
  onAddSuggestedWord,
  onCompleteSession,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'All' | ScenarioCategory>('All');
  const [prioritizeDue, setPrioritizeDue] = useState<boolean>(true);
  const [scenario, setScenario] = useState<RoleplayScenario | null>(() =>
    isDailyStage
      ? ROLEPLAY_SCENARIOS[Math.floor(Math.random() * ROLEPLAY_SCENARIOS.length)]
      : null
  );
  const [activeMissions, setActiveMissions] = useState<ActiveMissionItem[]>([]);
  const [interactionMode, setInteractionMode] = useState<'live' | 'text'>('live');
  const [messages, setMessages] = useState<RoleplayMessage[]>([]);
  const [input, setInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [isGeneratingFeedback, setIsGeneratingFeedback] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [completedTerms, setCompletedTerms] = useState<string[]>([]);
  const [corrections, setCorrections] = useState<RoleplayCorrection[]>([]);
  const [ieltsFeedback, setIeltsFeedback] = useState<IeltsSpeakingFeedback | null>(null);
  const [userTurns, setUserTurns] = useState(0);
  const [isFinished, setIsFinished] = useState(false);
  const [finalizedMissions, setFinalizedMissions] = useState(false);
  const [savedTerms, setSavedTerms] = useState<string[]>([]);
  const [isGeneratingScenario, setIsGeneratingScenario] = useState(false);
  const [scenarioGenError, setScenarioGenError] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const completedTermsRef = useRef<string[]>([]);
  completedTermsRef.current = completedTerms;

  const dueWords = useMemo(() => {
    const due = words.filter((w) => isWordDue(w));
    return due.sort((a, b) => {
      const leechDiff = getLeechCount(b.id) - getLeechCount(a.id);
      if (leechDiff !== 0) return leechDiff;
      return a.srs.nextReviewAt - b.srs.nextReviewAt;
    });
  }, [words]);

  const targetWordsForCustomScenario = useMemo(() => {
    if (presetMissionWords && presetMissionWords.length > 0) {
      return presetMissionWords.slice(0, 3);
    }
    const picked: VocabWord[] = [];
    const seen = new Set<string>();
    const addUnique = (w: VocabWord) => {
      if (picked.length >= 3 || seen.has(w.id)) return;
      seen.add(w.id);
      picked.push(w);
    };
    dueWords.forEach(addUnique);
    if (picked.length < 3) {
      [...words]
        .sort((a, b) => {
          const leechDiff = getLeechCount(b.id) - getLeechCount(a.id);
          if (leechDiff !== 0) return leechDiff;
          const aDone = a.status === 'mastered_in_speech' ? 1 : 0;
          const bDone = b.status === 'mastered_in_speech' ? 1 : 0;
          return aDone - bDone;
        })
        .forEach(addUnique);
    }
    return picked;
  }, [presetMissionWords, dueWords, words]);

  const computeMissionsForScenario = (
    sc: RoleplayScenario,
    forcedWords?: VocabWord[]
  ): ActiveMissionItem[] => {
    if (forcedWords && forcedWords.length > 0) {
      return forcedWords.slice(0, 3).map((w) => ({
        key: w.id,
        term: w.term,
        meaningVi: w.meaningVi,
        linkedWord: w,
        fromDueBank: true,
      }));
    }

    if (presetMissionWords && presetMissionWords.length > 0) {
      return presetMissionWords.slice(0, 3).map((w) => ({
        key: w.id,
        term: w.term,
        meaningVi: w.meaningVi,
        linkedWord: w,
        fromDueBank: true,
      }));
    }

    const byTerm = new Map(words.map((w) => [w.term.toLowerCase(), w]));

    if (prioritizeDue && dueWords.length > 0) {
      // Smart Mixing: prioritize 2-3 currently due words from Firestore/bank
      const pickedDue = dueWords.slice(0, 3);
      const items: ActiveMissionItem[] = pickedDue.map((w) => ({
        key: w.id,
        term: w.term,
        meaningVi: w.meaningVi,
        linkedWord: w,
        fromDueBank: true,
      }));
      // Top up to 3 chunks using the scenario's own suggested chunks if fewer than 3 words are due
      for (const sug of sc.suggestedChunks) {
        if (items.length >= 3) break;
        if (!items.some((i) => i.term.toLowerCase() === sug.term.toLowerCase())) {
          const matched = byTerm.get(sug.term.toLowerCase());
          items.push({
            key: matched ? matched.id : `sug-${sug.term}`,
            term: sug.term,
            meaningVi: matched ? matched.meaningVi : sug.meaningVi,
            linkedWord: matched,
            fromDueBank: false,
          });
        }
      }
      return items;
    }

    return sc.suggestedChunks.map((sug) => {
      const matched = byTerm.get(sug.term.toLowerCase());
      return {
        key: matched ? matched.id : `sug-${sug.term}`,
        term: sug.term,
        meaningVi: matched ? matched.meaningVi : sug.meaningVi,
        linkedWord: matched,
        fromDueBank: false,
      };
    });
  };

  const startScenario = (selected: RoleplayScenario, forcedWords?: VocabWord[]) => {
    const missions = computeMissionsForScenario(selected, forcedWords);
    setScenario(selected);
    setActiveMissions(missions);
    const opening: RoleplayMessage = {
      id: `ai-open-${Date.now()}`,
      sender: 'ai',
      text: selected.openingLine,
      timestamp: Date.now(),
    };
    setMessages([opening]);
    setCompletedTerms([]);
    setCorrections([]);
    setIeltsFeedback(null);
    setUserTurns(0);
    setApiError(null);
    setScenarioGenError(null);
    setIsFinished(false);
    setIsGeneratingFeedback(false);
    setFinalizedMissions(false);
    setSavedTerms([]);
    if (interactionMode === 'text') {
      speakText(selected.openingLine);
    }
  };

  const handleGenerateCustomScenario = async (explicitWords?: VocabWord[]) => {
    const pool = (
      explicitWords && explicitWords.length > 0 ? explicitWords : targetWordsForCustomScenario
    ).slice(0, 3);
    if (pool.length === 0 || isGeneratingScenario) return;

    setIsGeneratingScenario(true);
    setScenarioGenError(null);
    try {
      const customScenario = await generateCustomRoleplayScenario(
        pool.map((w) => ({
          term: w.term,
          collocation: w.collocation,
          meaningVi: w.meaningVi,
          topic: w.topic,
        }))
      );
      startScenario(customScenario, pool);
    } catch (err) {
      setScenarioGenError(
        err instanceof Error
          ? err.message
          : 'Không thể tạo tình huống AI lúc này. Vui lòng thử lại.'
      );
    } finally {
      setIsGeneratingScenario(false);
    }
  };

  useEffect(() => {
    if (isDailyStage && scenario && messages.length === 0) {
      startScenario(scenario);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDailyStage]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  const filteredScenarios = useMemo(() => {
    if (categoryFilter === 'All') return ROLEPLAY_SCENARIOS;
    return ROLEPLAY_SCENARIOS.filter((s) => s.category === categoryFilter);
  }, [categoryFilter]);

  const finalizeRoleplay = async (
    finalCompletedTerms: string[],
    finalCorrections: RoleplayCorrection[],
    activeScenario: RoleplayScenario,
    finalIeltsFeedback?: IeltsSpeakingFeedback | null
  ) => {
    if (finalizedMissions) return;
    setFinalizedMissions(true);
    setIsFinished(true);

    const completedItems = activeMissions.filter((m) =>
      finalCompletedTerms.some((t) => t.toLowerCase() === m.term.toLowerCase())
    );

    const completedWordIds: string[] = [];
    for (const item of completedItems) {
      if (item.linkedWord) {
        const latestWord = words.find((w) => w.id === item.linkedWord?.id) || item.linkedWord;
        const updated = applyRoleplayUsage(latestWord);
        await onWordUpdated(updated);
        completedWordIds.push(latestWord.id);
      } else {
        completedWordIds.push(item.term);
      }
    }

    const usedWords = completedItems.map((m) => m.term);
    const missedWords = activeMissions
      .filter((m) => !usedWords.includes(m.term))
      .map((m) => m.term);

    const score =
      activeMissions.length > 0
        ? Math.min(100, Math.round((usedWords.length / activeMissions.length) * 80 + 20))
        : 100;

    const feedbackSummary: FeedbackSummary = {
      scenarioTitle: activeScenario.title,
      scenarioTopic: activeScenario.category,
      usedWords,
      missedWords,
      corrections: finalCorrections.slice(0, 3),
      ...(finalIeltsFeedback ? { ieltsFeedback: finalIeltsFeedback } : {}),
    };

    if (onCompleteSession) {
      onCompleteSession({
        score,
        wordIds: activeMissions.map((m) => m.linkedWord?.id || m.term),
        missionsCompletedIds: completedWordIds,
        feedbackSummary,
      });
    }
  };

  const handleLiveMissionDetected = (event: MissionWordUsedEvent) => {
    if (!event.isNatural) return;
    const matched = activeMissions.find(
      (m) =>
        m.term.toLowerCase() === event.word.toLowerCase() ||
        event.word.toLowerCase().includes(m.term.toLowerCase()) ||
        m.term.toLowerCase().includes(event.word.toLowerCase())
    );
    const canonicalTerm = matched ? matched.term : event.word;
    setCompletedTerms((prev) => {
      if (prev.some((t) => t.toLowerCase() === canonicalTerm.toLowerCase())) {
        return prev;
      }
      return [...prev, canonicalTerm];
    });
  };

  const handleEndLiveRoleplay = async (payload: LiveSessionEndPayload) => {
    if (!scenario) return;
    setIsGeneratingFeedback(true);
    setApiError(null);

    const naturalDetected = payload.detectedEvents
      .filter((e) => e.isNatural)
      .map((e) => e.word);
    const detectedTerms = Array.from(
      new Set([...completedTermsRef.current, ...naturalDetected])
    );

    try {
      const feedback = await generateLiveSessionFeedback({
        sessionTitle: scenario.title,
        mode: 'roleplay',
        transcript: payload.transcript.map((t) => ({ sender: t.sender, text: t.text })),
        targetTerms: activeMissions.map((m) => m.term),
        detectedUsedTerms: detectedTerms,
      });

      setCompletedTerms(feedback.usedWords);
      setCorrections(feedback.corrections);
      setIeltsFeedback(feedback.ieltsFeedback);
      setUserTurns(payload.transcript.filter((t) => t.sender === 'user').length);
      await finalizeRoleplay(
        feedback.usedWords,
        feedback.corrections,
        scenario,
        feedback.ieltsFeedback
      );
    } catch (err) {
      setApiError(
        err instanceof Error
          ? err.message
          : 'Could not generate post-session IELTS feedback, saving your completed missions.'
      );
      await finalizeRoleplay(detectedTerms, [], scenario, null);
    } finally {
      setIsGeneratingFeedback(false);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = input.trim();
    if (!text || !scenario || isThinking || isFinished) return;

    const nextTurn = userTurns + 1;
    const userMsg: RoleplayMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text,
      timestamp: Date.now(),
    };

    const previousHistory = messages;
    setMessages([...previousHistory, userMsg]);
    setInput('');
    setApiError(null);
    setIsThinking(true);

    try {
      const evalRes = await evaluateRoleplayTurn({
        scenario,
        history: previousHistory,
        userMessage: text,
        targetWords: activeMissions.map((m) => ({ term: m.term })),
        alreadyCompletedTerms: completedTerms,
        userTurnCount: nextTurn,
        maxTurns: MAX_TURNS,
      });

      setUserTurns(nextTurn);

      const newlyMatched = evalRes.usedTargetWords.filter(
        (t) => !completedTerms.some((c) => c.toLowerCase() === t.toLowerCase())
      );

      if (newlyMatched.length > 0) {
        playSoundEffect('mission');
      }

      const updatedCompleted = Array.from(new Set([...completedTerms, ...evalRes.usedTargetWords]));
      const updatedCorrections = [...corrections, ...evalRes.corrections];

      setCompletedTerms(updatedCompleted);
      setCorrections(updatedCorrections);

      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === userMsg.id && evalRes.usedTargetWords.length > 0
            ? { ...m, matchedTerms: evalRes.usedTargetWords }
            : m
        ),
        {
          id: `ai-${Date.now()}`,
          sender: 'ai',
          text: evalRes.reply,
          timestamp: Date.now(),
        },
      ]);

      speakText(evalRes.reply);

      if (evalRes.isSessionComplete || nextTurn >= MAX_TURNS) {
        await finalizeRoleplay(updatedCompleted, updatedCorrections, scenario);
      }
    } catch (err) {
      setMessages(previousHistory);
      setInput(text);
      setApiError(
        err instanceof Error
          ? err.message
          : 'Could not reach the AI conversation coach. Please try sending again.'
      );
    } finally {
      setIsThinking(false);
    }
  };

  const handleSaveSuggestedChunk = async (item: ActiveMissionItem) => {
    if (!onAddSuggestedWord || !scenario) return;
    const now = Date.now();
    const newWord: VocabWord = {
      id: `word-${now}-${Math.random().toString(36).slice(2, 6)}`,
      term: item.term,
      collocation: item.term,
      meaningVi: item.meaningVi,
      exampleEn: `Practiced during "${scenario.title}".`,
      memoryTip: `Gợi nhớ từ tình huống "${scenario.titleVi}".`,
      topic: scenario.category,
      status: 'learning',
      srs: {
        intervalDays: 1,
        easeFactor: 2.5,
        repetitions: 1,
        nextReviewAt: now + 24 * 60 * 60 * 1000,
      },
      stats: {
        reflexAttempts: 0,
        reflexCorrect: 0,
        avgResponseTimeMs: 0,
        usedInRoleplayCount: completedTerms.some(
          (t) => t.toLowerCase() === item.term.toLowerCase()
        )
          ? 1
          : 0,
      },
      createdAt: now,
      updatedAt: now,
    };
    await onAddSuggestedWord(newWord);
    setSavedTerms((prev) => [...prev, item.term]);
  };

  // Scenario Selector Grid (8 Real-World Scenarios)
  if (!scenario) {
    return (
      <div className="space-y-6 animate-fade-up">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-indigo-600">
              Thực chiến · Mission-Based AI Roleplay
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
              Real-World Scenarios
            </h1>
            <p className="text-sm text-slate-600 mt-1 max-w-2xl">
              Practice 8 everyday and workplace conversations. Use your target chunks naturally with
              zero mid-chat interruptions, then review native phrasing at the end.
            </p>
          </div>
        </div>

        {/* Filter & Smart Mixing Bar */}
        <div className="surface-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100/90 rounded-xl self-start">
            {(['All', 'Daily', 'Work', 'Travel', 'Social'] as const).map((cat) => {
              const active = categoryFilter === cat;
              return (
                <button
                  key={cat}
                  onClick={() => setCategoryFilter(cat)}
                  className={`relative px-3.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                    active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="roleplay-cat-pill"
                      transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                      className="absolute inset-0 bg-white rounded-lg shadow-sm -z-0"
                    />
                  )}
                  <span className="relative z-10">{cat}</span>
                </button>
              );
            })}
          </div>

          {/* Smart Mixing Toggle */}
          <button
            type="button"
            role="switch"
            aria-checked={prioritizeDue}
            onClick={() => setPrioritizeDue((v) => !v)}
            className="flex items-center justify-between md:justify-end gap-3 px-3.5 py-2 rounded-xl bg-indigo-50/70 hover:bg-indigo-50 transition text-left"
          >
            <div>
              <div className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-indigo-600" />
                Prioritize my due words
              </div>
              <div className="text-[11px] text-indigo-700/80 font-mono tabular-nums">
                {dueWords.length > 0
                  ? `${Math.min(3, dueWords.length)} of ${dueWords.length} due chunks ready`
                  : 'No words due — using scenario chunks'}
              </div>
            </div>
            <span
              className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                prioritizeDue ? 'bg-indigo-600 justify-end' : 'bg-slate-300 justify-start'
              }`}
            >
              <motion.span
                layout
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                className="w-5 h-5 rounded-full bg-white shadow-sm block"
              />
            </span>
          </button>
        </div>

        {/* Dynamic AI Scenario Generator */}
        {targetWordsForCustomScenario.length > 0 && (
          <div className="surface-card border border-indigo-200/80 bg-gradient-to-br from-indigo-50/70 via-white to-amber-50/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700">
                <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                Dynamic AI Roleplay · Khớp đúng từ bạn đang học
              </div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                Tạo tình huống IELTS theo đúng {targetWordsForCustomScenario.length} từ cần nhớ
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed max-w-xl">
                AI tự dựng bối cảnh nói / tranh biện thực tế xoay quanh đúng các từ ưu tiên bên dưới rồi vào luyện trực tiếp với <span className="font-mono font-semibold text-indigo-700">gemini-4-live</span>.
              </p>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {targetWordsForCustomScenario.map((w) => (
                  <span
                    key={w.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-indigo-200/70 text-xs font-semibold text-indigo-800"
                  >
                    <span>{w.term}</span>
                    {isLeechWord(w.id) && (
                      <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                        Hay quên
                      </span>
                    )}
                  </span>
                ))}
              </div>
              {scenarioGenError && (
                <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  {scenarioGenError}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleGenerateCustomScenario()}
              disabled={isGeneratingScenario}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-sm transition whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              {isGeneratingScenario ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Đang dựng tình huống...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Tạo tình huống &amp; Vào nói ngay
                </>
              )}
            </button>
          </div>
        )}

        {/* 8-Scenario Grid */}
        <div className="grid sm:grid-cols-2 gap-4">
          {filteredScenarios.map((sc, idx) => {
            const Icon = SCENARIO_ICON[sc.id] || MessageCircle;
            const previewMissions = computeMissionsForScenario(sc);

            return (
              <motion.button
                key={sc.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, delay: idx * 0.04, ease: 'easeOut' }}
                whileHover={{ y: -3 }}
                onClick={() => startScenario(sc)}
                className="surface-card p-5 text-left hover:shadow-lg hover:shadow-indigo-900/5 transition-shadow flex flex-col justify-between gap-4 group"
              >
                <div className="space-y-3">
                  {/* Top Meta Row: Category Badge, Difficulty Pill, Estimated Time */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${CATEGORY_STYLE[sc.category]}`}
                      >
                        {sc.category}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${DIFFICULTY_STYLE[sc.difficulty]}`}
                      >
                        {sc.difficulty}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 font-mono tabular-nums shrink-0">
                      <Clock className="w-3 h-3" />~{sc.estimatedMinutes} min
                    </span>
                  </div>

                  {/* Title & Icon */}
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="font-extrabold text-slate-900 text-base leading-snug group-hover:text-indigo-700 transition">
                        {sc.title}
                      </h2>
                      <p className="text-xs font-medium text-indigo-600/90 mt-0.5">{sc.titleVi}</p>
                    </div>
                  </div>

                  {/* Goal */}
                  <p className="text-xs text-slate-600 leading-relaxed">{sc.goal}</p>

                  {/* Mission Chunks Preview */}
                  <div className="pt-1 flex flex-wrap items-center gap-1.5">
                    {previewMissions.map((m) => (
                      <span
                        key={m.key}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                          m.fromDueBank
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {m.term}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="text-slate-400 truncate max-w-[65%]">{sc.roleAi}</span>
                  <span className="font-bold text-indigo-600 inline-flex items-center gap-1 shrink-0">
                    Start Chat
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </motion.button>
            );
          })}
        </div>
      </div>
    );
  }

  const ActiveIcon = SCENARIO_ICON[scenario.id] || MessageCircle;
  const unsavedChunks = activeMissions.filter(
    (m) => !m.linkedWord && !savedTerms.includes(m.term)
  );

  return (
    <div className="space-y-4 animate-fade-up">
      {/* Active Scenario & Mission Header */}
      <div className="surface-card p-4 sm:p-5 space-y-3">
        <div className="flex items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <ActiveIcon className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-extrabold text-slate-900 text-sm sm:text-base leading-tight">
                  {scenario.title}
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${CATEGORY_STYLE[scenario.category]}`}
                >
                  {scenario.category}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${DIFFICULTY_STYLE[scenario.difficulty]}`}
                >
                  {scenario.difficulty}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {scenario.roleAi} · <span className="font-mono tabular-nums">Turn {Math.min(userTurns, MAX_TURNS)}/{MAX_TURNS}</span> · {scenario.goal}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            {!isFinished && (
              <div className="inline-flex p-1 rounded-xl bg-slate-100 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setInteractionMode('live')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg transition whitespace-nowrap ${
                    interactionMode === 'live'
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Radio className="w-3.5 h-3.5" />
                  Live Voice
                </button>
                <button
                  type="button"
                  onClick={() => setInteractionMode('text')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg transition whitespace-nowrap ${
                    interactionMode === 'text'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Keyboard className="w-3.5 h-3.5" />
                  Text Chat
                </button>
              </div>
            )}

            {!isFinished && (
              <button
                type="button"
                onClick={() => {
                  const linked = activeMissions
                    .map((m) => m.linkedWord)
                    .filter((w): w is VocabWord => Boolean(w));
                  void handleGenerateCustomScenario(linked);
                }}
                disabled={isGeneratingScenario}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 px-3 py-1.5 rounded-xl transition whitespace-nowrap shrink-0"
              >
                {isGeneratingScenario ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                Đổi sang tình huống AI khớp từ
              </button>
            )}

            {!isDailyStage && (
              <button
                onClick={() => setScenario(null)}
                className="text-xs font-semibold text-slate-600 hover:text-indigo-700 px-3 py-1.5 rounded-xl hover:bg-slate-100 transition whitespace-nowrap shrink-0"
              >
                All Scenarios
              </button>
            )}
          </div>
        </div>

        {/* Real-time Mission Tracker */}
        <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100">
          <span className="text-xs font-semibold text-slate-500 flex items-center gap-1 mr-1">
            <Target className="w-3.5 h-3.5 text-indigo-600" />
            Missions:
          </span>
          {activeMissions.map((m) => {
            const done = completedTerms.some((t) => t.toLowerCase() === m.term.toLowerCase());
            return (
              <motion.div
                key={m.key}
                animate={done ? { scale: [1, 1.08, 1] } : {}}
                transition={{ duration: 0.35 }}
                title={m.meaningVi}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold transition-colors ${
                  done
                    ? 'bg-emerald-50 text-emerald-800'
                    : m.fromDueBank
                      ? 'bg-amber-50 text-amber-800'
                      : 'bg-slate-100 text-slate-700'
                }`}
              >
                {done ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <span className="text-[10px] font-mono opacity-60">○</span>
                )}
                <span>{m.term}</span>
                {!done && m.linkedWord && isLeechWord(m.linkedWord.id) && (
                  <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                    Hay quên
                  </span>
                )}
                <span className="font-normal opacity-75 hidden sm:inline">({m.meaningVi})</span>
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* Live Voice Mode OR Text Chat Mode */}
      {!isFinished && interactionMode === 'live' ? (
        <LiveVoicePanel
          key={`live-roleplay-${scenario.id}`}
          mode="roleplay"
          partnerLabel={scenario.roleAi}
          targetWords={activeMissions.map((m) => m.term)}
          completedWords={completedTerms}
          remainingWords={activeMissions
            .filter((m) => !completedTerms.some((t) => t.toLowerCase() === m.term.toLowerCase()))
            .map((m) => ({
              term: m.term,
              meaningVi: m.meaningVi,
              collocation: m.linkedWord?.collocation,
            }))}
          defaultCaptionsOn={true}
          isGeneratingFeedback={isGeneratingFeedback}
          systemInstruction={`You are playing the role of "${scenario.roleAi}" in a realistic IELTS & everyday English voice roleplay: "${scenario.title}".
Setting: ${scenario.setting}.
The learner is playing "${scenario.roleUser}". Goal: ${scenario.goal}.

Active target vocabulary chunks/idioms the learner wants to use naturally:
${activeMissions.map((m) => `- "${m.term}" (${m.meaningVi})`).join('\n')}

COACHING & VOICE RULES:
1. Keep every spoken reply SHORT (1 to 2 natural sentences) at a clear, natural speaking pace.
2. Stay 100% in character as ${scenario.roleAi}. NEVER interrupt, NEVER correct grammar, and NEVER mention target words or missions during the conversation.
3. Ask natural follow-up questions that gently create openings for the learner to use their target chunks.
4. TOOL CALLING: Whenever the learner naturally speaks ANY of the target chunks above (including normal verb inflections/tenses like "figured out" for "figure out"), immediately call the non-blocking tool mark_target_word_used with { word: exact target chunk, userSentence: what the learner said, isNatural: true or false }, while continuing the conversation smoothly.`}
          openingPrompt={`Begin the roleplay in character right now by saying your short opening line (1-2 sentences): "${scenario.openingLine}"`}
          onMissionWordDetected={handleLiveMissionDetected}
          onEndSession={handleEndLiveRoleplay}
        />
      ) : !isFinished ? (
        <>
          {/* Chat Thread */}
          <div className="surface-card p-4 sm:p-5 h-[360px] overflow-y-auto space-y-3.5">
            {messages.map((msg) => {
              const isAi = msg.sender === 'ai';
              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22 }}
                  className={`flex ${isAi ? 'justify-start' : 'justify-end'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      isAi
                        ? 'bg-slate-100/90 text-slate-800 rounded-tl-sm'
                        : 'bg-indigo-600 text-white rounded-tr-sm shadow-sm'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <p className="flex-1">{msg.text}</p>
                      {isAi && (
                        <button
                          onClick={() => speakText(msg.text)}
                          className="p-1 rounded-lg text-slate-500 hover:text-indigo-700 shrink-0"
                          title="Replay voice"
                          aria-label="Replay AI voice"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    {msg.matchedTerms && msg.matchedTerms.length > 0 && (
                      <div className="mt-2 pt-1.5 border-t border-white/20 flex flex-wrap gap-2">
                        {msg.matchedTerms.map((term) => (
                          <span
                            key={term}
                            className="inline-flex items-center gap-1 text-emerald-100 text-xs font-semibold"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Used &ldquo;{term}&rdquo;
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}

            {isThinking && (
              <div className="flex justify-start">
                <div className="bg-slate-100 text-slate-600 rounded-2xl rounded-tl-sm px-4 py-2.5 text-xs flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                  {scenario.roleAi} is replying...
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {apiError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 text-rose-800 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{apiError}</span>
            </div>
          )}

          <form onSubmit={handleSend} className="surface-card p-2.5 flex items-center gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={600}
              placeholder={`Reply as ${scenario.roleUser}...`}
              disabled={isThinking}
              className="flex-1 bg-transparent px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!input.trim() || isThinking}
              aria-label="Send message"
              className="p-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40 transition shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="surface-card p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900">Conversation Summary</h3>
                <p className="text-xs text-slate-600 font-mono tabular-nums">
                  Missions completed: {completedTerms.length}/{activeMissions.length}
                </p>
              </div>
            </div>

            {!isDailyStage && (
              <button
                onClick={() => setScenario(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" /> New Scenario
              </button>
            )}
          </div>

          {ieltsFeedback && (
            <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-50/90 to-sky-50/70 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                  <Award className="w-4 h-4 text-indigo-600" />
                  <span>Estimated IELTS Speaking Feedback</span>
                </div>
                <span className="px-3 py-1 rounded-full bg-indigo-600 text-white text-xs font-extrabold font-mono">
                  {ieltsFeedback.bandEstimate}
                </span>
              </div>
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-white/85 space-y-1">
                  <div className="font-bold text-slate-700">Fluency &amp; Coherence</div>
                  <p className="text-slate-600 leading-relaxed">{ieltsFeedback.fluencyNote}</p>
                </div>
                <div className="p-3 rounded-xl bg-white/85 space-y-1">
                  <div className="font-bold text-slate-700">Lexical Resource</div>
                  <p className="text-slate-600 leading-relaxed">{ieltsFeedback.lexicalNote}</p>
                </div>
              </div>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-xl bg-emerald-50/75">
              <div className="text-xs font-bold text-emerald-800 mb-1.5">Used Naturally</div>
              <div className="text-xs text-emerald-900 font-medium">
                {activeMissions.filter((m) =>
                  completedTerms.some((t) => t.toLowerCase() === m.term.toLowerCase())
                ).length === 0
                  ? 'None this round'
                  : activeMissions
                      .filter((m) =>
                        completedTerms.some((t) => t.toLowerCase() === m.term.toLowerCase())
                      )
                      .map((m) => m.term)
                      .join(' · ')}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50">
              <div className="text-xs font-bold text-slate-600 mb-1.5">Missed This Time</div>
              <div className="text-xs text-slate-700 font-medium">
                {activeMissions.filter(
                  (m) => !completedTerms.some((t) => t.toLowerCase() === m.term.toLowerCase())
                ).length === 0
                  ? 'All missions cleared!'
                  : activeMissions
                      .filter(
                        (m) =>
                          !completedTerms.some((t) => t.toLowerCase() === m.term.toLowerCase())
                      )
                      .map((m) => m.term)
                      .join(' · ')}
              </div>
            </div>
          </div>

          {/* Save Scenario Chunks to Personal Vocab Bank */}
          {onAddSuggestedWord && unsavedChunks.length > 0 && (
            <div className="p-4 rounded-xl bg-indigo-50/50 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-indigo-900">
                Save new scenario chunks to your Vocab Bank:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {unsavedChunks.map((item) => (
                  <button
                    key={item.key}
                    onClick={() => handleSaveSuggestedChunk(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-indigo-700 text-xs font-bold shadow-sm hover:bg-indigo-600 hover:text-white transition"
                  >
                    <Plus className="w-3 h-3" /> {item.term}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Better Way to Say It */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-bold text-indigo-700 flex items-center gap-1.5">
              <MessageCircle className="w-3.5 h-3.5" /> Better Way to Say It
            </h4>

            {corrections.length === 0 ? (
              <div className="p-4 rounded-xl bg-indigo-50/60 text-xs text-indigo-900 font-medium">
                Your phrasing sounded natural throughout the conversation!
              </div>
            ) : (
              <div className="space-y-3">
                {corrections.slice(0, 3).map((c, i) => (
                  <div key={i} className="p-4 rounded-xl bg-slate-50 space-y-2.5">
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
        </motion.div>
      )}
    </div>
  );
};
