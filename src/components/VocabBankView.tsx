import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Volume2,
  Sparkles,
  Pencil,
  Trash2,
  X,
  Loader2,
  Lightbulb,
  AlertCircle,
  RefreshCw,
  Flame,
  Target,
  GitBranch,
} from 'lucide-react';
import { VocabWord, WordStatus } from '../types';
import { getLeechCount, isLeechWord, STATUS_META } from '../utils/srs';
import { speakText } from '../utils/speech';
import { autoFillVocabWithAI, WordFamilyItem } from '../services/gemini';
import { TOPICS } from '../data/seedWords';
import { IDV_ACTIVE_SPRINT, isSprintWord } from '../data/idvSprint';
import { StoryWeaverStage } from './StoryWeaverStage';
import { WordDeepDivePanel } from './WordDeepDivePanel';

interface VocabBankViewProps {
  words: VocabWord[];
  initialStatusFilter?: 'all' | 'sprint' | 'leech' | WordStatus;
  onSaveWord: (word: VocabWord, isNew: boolean) => Promise<void>;
  onDeleteWord: (wordId: string) => Promise<void>;
  onSyncIdvWords?: () => Promise<number>;
}

const EMPTY_FORM = {
  term: '',
  collocation: '',
  meaningVi: '',
  exampleEn: '',
  memoryTip: '',
  topic: 'Daily',
};

export const VocabBankView: React.FC<VocabBankViewProps> = ({
  words,
  initialStatusFilter,
  onSaveWord,
  onDeleteWord,
  onSyncIdvWords,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'sprint' | 'leech' | WordStatus>(
    initialStatusFilter || 'all'
  );

  useEffect(() => {
    if (initialStatusFilter) {
      setStatusFilter(initialStatusFilter);
    }
  }, [initialStatusFilter]);
  const [topicFilter, setTopicFilter] = useState<string>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingWord, setEditingWord] = useState<VocabWord | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [isAutoFilling, setIsAutoFilling] = useState(false);
  const [isSyncingIdv, setIsSyncingIdv] = useState(false);
  const [storyModalOpen, setStoryModalOpen] = useState(false);
  const [deepDiveWord, setDeepDiveWord] = useState<VocabWord | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const existingTermsSet = useMemo(
    () => new Set(words.map((w) => w.term.trim().toLowerCase())),
    [words]
  );

  const availableTopics = useMemo(() => {
    const set = new Set<string>(['All', ...TOPICS]);
    words.forEach((w) => set.add(w.topic));
    return Array.from(set);
  }, [words]);

  const leechTotal = useMemo(() => words.filter((w) => isLeechWord(w.id)).length, [words]);
  const sprintTotal = useMemo(() => words.filter((w) => isSprintWord(w)).length, [words]);

  const filteredWords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return words.filter((w) => {
      const matchSearch =
        !q ||
        w.term.toLowerCase().includes(q) ||
        w.collocation.toLowerCase().includes(q) ||
        w.meaningVi.toLowerCase().includes(q);
      const matchStatus =
        statusFilter === 'all' ||
        (statusFilter === 'sprint'
          ? isSprintWord(w)
          : statusFilter === 'leech'
            ? isLeechWord(w.id)
            : w.status === statusFilter);
      const matchTopic = topicFilter === 'All' || w.topic === topicFilter;
      return matchSearch && matchStatus && matchTopic;
    });
  }, [words, search, statusFilter, topicFilter]);

  const storyPool = useMemo(() => {
    const source = filteredWords.length >= 3 ? filteredWords : words;
    return [...source]
      .sort((a, b) => {
        const leechDiff = getLeechCount(b.id) - getLeechCount(a.id);
        if (leechDiff !== 0) return leechDiff;
        const aDone = a.status === 'mastered_in_speech' ? 1 : 0;
        const bDone = b.status === 'mastered_in_speech' ? 1 : 0;
        return aDone - bDone;
      })
      .slice(0, 5);
  }, [filteredWords, words]);

  const openAddModal = () => {
    setEditingWord(null);
    setForm(EMPTY_FORM);
    setAiError(null);
    setModalOpen(true);
  };

  const openEditModal = (word: VocabWord) => {
    setEditingWord(word);
    setForm({
      term: word.term,
      collocation: word.collocation,
      meaningVi: word.meaningVi,
      exampleEn: word.exampleEn,
      memoryTip: word.memoryTip,
      topic: word.topic,
    });
    setAiError(null);
    setModalOpen(true);
  };

  const handleAutoFill = async () => {
    if (!form.term.trim()) return;
    setIsAutoFilling(true);
    setAiError(null);
    try {
      const result = await autoFillVocabWithAI(form.term.trim());
      setForm((prev) => ({
        ...prev,
        collocation: result.collocation,
        meaningVi: result.meaningVi,
        exampleEn: result.exampleEn,
        memoryTip: result.memoryTip,
        topic: result.topic,
      }));
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI auto-fill failed. Please try again.');
    } finally {
      setIsAutoFilling(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.term.trim() || !form.meaningVi.trim()) return;

    const now = Date.now();
    const isNew = !editingWord;
    const wordToSave: VocabWord = editingWord
      ? {
          ...editingWord,
          term: form.term.trim().slice(0, 100),
          collocation: (form.collocation.trim() || form.term.trim()).slice(0, 160),
          meaningVi: form.meaningVi.trim().slice(0, 240),
          exampleEn: form.exampleEn.trim().slice(0, 320),
          memoryTip: form.memoryTip.trim().slice(0, 320),
          topic: form.topic.slice(0, 40),
          updatedAt: now,
        }
      : {
          id: `word-${now}-${Math.random().toString(36).slice(2, 7)}`,
          term: form.term.trim().slice(0, 100),
          collocation: (form.collocation.trim() || form.term.trim()).slice(0, 160),
          meaningVi: form.meaningVi.trim().slice(0, 240),
          exampleEn: form.exampleEn.trim().slice(0, 320),
          memoryTip: form.memoryTip.trim().slice(0, 320),
          topic: form.topic.slice(0, 40),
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

    await onSaveWord(wordToSave, isNew);
    setModalOpen(false);
  };

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-indigo-600">Kho từ · Vocab Bank</p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
            Practical Chunks <span className="font-mono text-slate-400">({words.length})</span>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            onClick={() => setStoryModalOpen(true)}
            disabled={words.length < 2}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-800 text-sm font-semibold shadow-sm transition whitespace-nowrap disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4 text-amber-600" />
            Dệt truyện AI
          </button>
          {onSyncIdvWords && (
            <button
              onClick={async () => {
                if (isSyncingIdv) return;
                setIsSyncingIdv(true);
                try {
                  await onSyncIdvWords();
                } finally {
                  setIsSyncingIdv(false);
                }
              }}
              disabled={isSyncingIdv}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-white border border-indigo-200 hover:bg-indigo-50 text-indigo-700 text-sm font-semibold shadow-sm transition whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncingIdv ? 'animate-spin' : ''}`} />
              {isSyncingIdv ? 'Đang đồng bộ...' : 'Đồng bộ IDV-L86'}
            </button>
          )}
          <button
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm transition whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add New Chunk
          </button>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="surface-card border border-slate-200/70 p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search English chunk, collocation, or Vietnamese meaning..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200/70 text-sm text-slate-800 placeholder:text-slate-400"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
            {(
              ['all', 'sprint', 'leech', 'new', 'learning', 'reflex_ready', 'mastered_in_speech'] as const
            ).map((st) => {
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap inline-flex items-center gap-1 ${
                    active
                      ? st === 'sprint'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : st === 'leech'
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'bg-white text-slate-900 shadow-sm'
                      : st === 'sprint'
                        ? 'text-indigo-700 hover:bg-indigo-50'
                        : st === 'leech'
                          ? 'text-rose-700 hover:bg-rose-50'
                          : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st === 'sprint' && <Target className="w-3 h-3" />}
                  {st === 'leech' && <Flame className="w-3 h-3" />}
                  {st === 'all'
                    ? 'All'
                    : st === 'sprint'
                      ? `Thi 3 ngày (${sprintTotal})`
                      : st === 'leech'
                        ? `Hay quên (${leechTotal})`
                        : STATUS_META[st].label}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Filter by topic"
            value={topicFilter}
            onChange={(e) => setTopicFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-100 text-xs font-semibold text-slate-700"
          >
            {availableTopics.map((t) => (
              <option key={t} value={t}>
                Topic: {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Word Grid */}
      {filteredWords.length === 0 ? (
        <div className="surface-card border border-slate-200/70 p-10 text-center text-slate-500 text-sm">
          No chunks match your current search or filter.
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-4">
          {filteredWords.map((word) => {
            const meta = STATUS_META[word.status] || STATUS_META.new;
            return (
              <article
                key={word.id}
                className="surface-card border border-slate-200/70 p-5 flex flex-col justify-between transition hover:border-indigo-200"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                        <span className={`font-semibold ${meta.textClass}`}>{meta.label}</span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="text-slate-500">{word.topic}</span>
                        {isSprintWord(word) && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 font-bold text-[11px]">
                            <Target className="w-3 h-3" />
                            Buổi {IDV_ACTIVE_SPRINT.sessionNumber} · Thi 3 ngày
                          </span>
                        )}
                        {isLeechWord(word.id) && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold text-[11px]">
                            <Flame className="w-3 h-3" />
                            Hay quên ×{getLeechCount(word.id)}
                          </span>
                        )}
                      </div>
                      <h2 className="text-lg font-extrabold text-slate-900 mt-1">{word.term}</h2>
                      <p className="text-xs font-semibold text-indigo-600">{word.collocation}</p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => setDeepDiveWord(word)}
                        title="Đào sâu gốc từ, họ từ & cặp dễ nhầm"
                        aria-label={`Deep Dive ${word.term}`}
                        className="p-2 rounded-lg text-violet-600 hover:bg-violet-50 transition"
                      >
                        <GitBranch className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => speakText(`${word.collocation}. ${word.exampleEn}`)}
                        title="Listen"
                        aria-label={`Listen to ${word.term}`}
                        className="p-2 rounded-lg text-indigo-600 hover:bg-indigo-50 transition"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => openEditModal(word)}
                        title="Edit"
                        aria-label={`Edit ${word.term}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onDeleteWord(word.id)}
                        title="Delete"
                        aria-label={`Delete ${word.term}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-sm text-slate-700">{word.meaningVi}</p>

                  {word.exampleEn && (
                    <p className="text-xs italic text-slate-600 border-t border-slate-100 pt-2.5 leading-relaxed">
                      &ldquo;{word.exampleEn}&rdquo;
                    </p>
                  )}

                  {word.memoryTip && (
                    <p className="text-xs text-amber-800 flex items-start gap-1.5">
                      <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-500" />
                      <span>{word.memoryTip}</span>
                    </p>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 font-mono tabular-nums">
                  <span>
                    Reflex: <strong className="text-slate-700">{word.stats.reflexCorrect}</strong> ok
                    {word.stats.avgResponseTimeMs > 0 &&
                      ` (${(word.stats.avgResponseTimeMs / 1000).toFixed(1)}s)`}
                  </span>
                  <span>
                    Roleplay:{' '}
                    <strong className="text-slate-700">{word.stats.usedInRoleplayCount}/2</strong>
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Word Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vocab-modal-title"
        >
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 max-h-[92vh] overflow-y-auto animate-fade-up border border-slate-100">
            <div className="flex items-center justify-between mb-4">
              <h3 id="vocab-modal-title" className="text-lg font-bold text-slate-900">
                {editingWord ? 'Edit Chunk' : 'Add New Chunk'}
              </h3>
              <button
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {aiError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 text-rose-700 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  English Word / Phrasal Verb *
                </label>
                <div className="flex gap-2">
                  <input
                    required
                    maxLength={100}
                    value={form.term}
                    onChange={(e) => setForm({ ...form, term: e.target.value })}
                    placeholder="e.g., figure out, break the ice"
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                  />
                  <button
                    type="button"
                    onClick={handleAutoFill}
                    disabled={!form.term.trim() || isAutoFilling}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm disabled:opacity-50 transition whitespace-nowrap"
                  >
                    {isAutoFilling ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    AI Auto-fill
                  </button>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Collocation / Chunk
                  </label>
                  <input
                    maxLength={160}
                    value={form.collocation}
                    onChange={(e) => setForm({ ...form, collocation: e.target.value })}
                    placeholder="e.g., figure out a solution"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Topic</label>
                  <select
                    value={form.topic}
                    onChange={(e) => setForm({ ...form, topic: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                  >
                    {TOPICS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Vietnamese Meaning *
                </label>
                <input
                  required
                  maxLength={240}
                  value={form.meaningVi}
                  onChange={(e) => setForm({ ...form, meaningVi: e.target.value })}
                  placeholder="Nghĩa tiếng Việt ngắn gọn, tự nhiên"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Contextual Example Sentence
                </label>
                <textarea
                  rows={2}
                  maxLength={320}
                  value={form.exampleEn}
                  onChange={(e) => setForm({ ...form, exampleEn: e.target.value })}
                  placeholder="A natural sentence you would actually say..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Memory Tip (Mẹo nhớ)
                </label>
                <input
                  maxLength={320}
                  value={form.memoryTip}
                  onChange={(e) => setForm({ ...form, memoryTip: e.target.value })}
                  placeholder="Hình ảnh liên tưởng giúp nhớ lâu..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm"
                >
                  {editingWord ? 'Save Changes' : 'Add to Bank'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Story Weaver Modal */}
      {storyModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Story Weaver"
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto space-y-3 my-auto">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-white/90">
                Chủ đề đang chọn: {topicFilter}
              </span>
              <button
                type="button"
                onClick={() => setStoryModalOpen(false)}
                className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white transition"
                aria-label="Đóng Story Weaver"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <StoryWeaverStage
              words={storyPool}
              continueLabel="Đóng & Quay lại Kho từ"
              onComplete={() => setStoryModalOpen(false)}
              onSkip={() => setStoryModalOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Word Deep Dive Modal */}
      {deepDiveWord && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={`Deep Dive: ${deepDiveWord.term}`}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-4 my-auto animate-fade-up">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-violet-600">{deepDiveWord.topic}</p>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
                    {deepDiveWord.term}
                  </h2>
                  <button
                    type="button"
                    onClick={() => speakText(`${deepDiveWord.collocation}. ${deepDiveWord.exampleEn}`)}
                    aria-label={`Nghe ${deepDiveWord.term}`}
                    className="p-1.5 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-100 transition"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-sm font-semibold text-slate-600 mt-0.5">
                  {deepDiveWord.meaningVi}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeepDiveWord(null)}
                aria-label="Đóng Deep Dive"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <WordDeepDivePanel
              word={deepDiveWord}
              existingTerms={existingTermsSet}
              onApplyTipToCard={async (tipText) => {
                const updated: VocabWord = {
                  ...deepDiveWord,
                  memoryTip: tipText.slice(0, 300),
                  updatedAt: Date.now(),
                };
                setDeepDiveWord(updated);
                await onSaveWord(updated, false);
              }}
              onQuickAddFamilyWord={async (item: WordFamilyItem, parentWord: VocabWord) => {
                const now = Date.now();
                const safeTerm = item.word.trim().slice(0, 100);
                if (!safeTerm) return;
                const newWord: VocabWord = {
                  id: `word-${now}-${Math.random().toString(36).slice(2, 6)}`,
                  term: safeTerm,
                  collocation: safeTerm.slice(0, 160),
                  meaningVi: `(${item.pos}) ${item.meaningVi}`.slice(0, 240),
                  exampleEn: '',
                  memoryTip: `Cùng gốc với "${parentWord.term}" (${parentWord.meaningVi})`.slice(0, 300),
                  topic: (parentWord.topic || 'General').slice(0, 40),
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
                await onSaveWord(newWord, true);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
