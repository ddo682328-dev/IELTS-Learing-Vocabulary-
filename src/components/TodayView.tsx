import React from 'react';
import {
  Flame,
  Play,
  BookOpen,
  Zap,
  MessageCircle,
  CheckCircle2,
  Clock,
  Award,
  Layers,
  ArrowRight,
  Cloud,
} from 'lucide-react';
import { StudySession, TabId, UserProfile, VocabWord } from '../types';
import { isWordDue } from '../utils/srs';

interface TodayViewProps {
  profile: UserProfile;
  words: VocabWord[];
  sessions: StudySession[];
  storageMode: 'firebase' | 'local';
  onStartDailySession: () => void;
  onNavigate: (tab: TabId) => void;
  onGoogleSignIn: () => void;
}

export const TodayView: React.FC<TodayViewProps> = ({
  profile,
  words,
  sessions,
  storageMode,
  onStartDailySession,
  onNavigate,
  onGoogleSignIn,
}) => {
  const dueWords = words.filter((w) => isWordDue(w));
  const masteredCount = words.filter((w) => w.status === 'mastered_in_speech').length;
  const reflexReadyCount = words.filter((w) => w.status === 'reflex_ready').length;
  const learningCount = words.filter((w) => w.status === 'learning').length;
  const newCount = words.filter((w) => w.status === 'new').length;
  const total = Math.max(1, words.length);
  const reviewTarget = Math.min(profile.dailyGoal || 5, dueWords.length || words.length);

  return (
    <div className="space-y-7 animate-fade-up">
      {/* Greeting & Streak */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-indigo-600">
            IELTS Learning Vocabulary · Daily Loop
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1 tracking-tight">
            Ready to speak, {profile.displayName.split(' ')[0]}?
          </h1>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          {storageMode === 'local' && (
            <button
              onClick={onGoogleSignIn}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:border-indigo-300 hover:text-indigo-700 text-xs font-semibold transition whitespace-nowrap"
            >
              <Cloud className="w-3.5 h-3.5 text-indigo-600" />
              Sync with Google
            </button>
          )}
          <div className="inline-flex items-center gap-2.5 px-4 py-2 rounded-xl bg-amber-50 border border-amber-200/70">
            <Flame className="w-5 h-5 fill-amber-500 text-amber-500 shrink-0" />
            <div>
              <div className="text-base font-extrabold text-amber-800 leading-none font-mono tabular-nums">
                {profile.streakCount} {profile.streakCount === 1 ? 'Day' : 'Days'}
              </div>
              <div className="text-[11px] font-medium text-amber-700/80 mt-0.5">Streak</div>
            </div>
          </div>
        </div>
      </div>

      {/* Hero Guided 3-Stage Session Card */}
      <section className="relative overflow-hidden rounded-2xl bg-slate-900 p-6 sm:p-8 text-white shadow-lg shadow-slate-900/10">
        <div className="absolute -right-16 -top-16 w-64 h-64 rounded-full bg-indigo-500/25 blur-3xl pointer-events-none" />
        <div className="absolute left-1/3 -bottom-20 w-56 h-56 rounded-full bg-sky-400/15 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-xl">
            <p className="text-xs font-medium text-indigo-200 flex items-center gap-2">
              <Clock className="w-3.5 h-3.5" />
              <span>~5 minutes · 3-Stage Retention Loop</span>
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight tracking-tight">
              Turn passive words into fast spoken reflex.
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              01. Smart Review ({reviewTarget} cards) · 02. 5-Second Speed Reflex · 03. AI Mission
              Roleplay
            </p>
          </div>

          <button
            onClick={onStartDailySession}
            disabled={words.length === 0}
            className="group shrink-0 inline-flex items-center justify-center gap-2.5 px-6 py-4 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-bold text-sm sm:text-base shadow-md transition active:scale-[0.98] disabled:opacity-50 whitespace-nowrap"
          >
            <Play className="w-4 h-4 fill-white" />
            <span>Start Today&apos;s Session</span>
            <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
          </button>
        </div>
      </section>

      {/* Quick Stats Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="surface-card border border-slate-200/70 p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Due for Review</span>
            <Clock className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3 font-mono tabular-nums">
            {dueWords.length}
          </div>
        </div>

        <div className="surface-card border border-slate-200/70 p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Mastered in Speech</span>
            <Award className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3 font-mono tabular-nums">
            {masteredCount}
          </div>
        </div>

        <div className="surface-card border border-slate-200/70 p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Reflex Ready</span>
            <Zap className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3 font-mono tabular-nums">
            {reflexReadyCount}
          </div>
        </div>

        <div className="surface-card border border-slate-200/70 p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Total Chunks</span>
            <Layers className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3 font-mono tabular-nums">
            {words.length}
          </div>
        </div>
      </section>

      {/* Mastery Pipeline */}
      <section className="surface-card border border-slate-200/70 p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-slate-900 text-sm">Vocabulary Mastery Pipeline</h3>
          <button
            onClick={() => onNavigate('vocab')}
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 transition whitespace-nowrap"
          >
            Manage Bank →
          </button>
        </div>

        <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden flex">
          <div
            style={{ width: `${(masteredCount / total) * 100}%` }}
            className="bg-emerald-500 transition-all duration-300"
          />
          <div
            style={{ width: `${(reflexReadyCount / total) * 100}%` }}
            className="bg-sky-500 transition-all duration-300"
          />
          <div
            style={{ width: `${(learningCount / total) * 100}%` }}
            className="bg-amber-400 transition-all duration-300"
          />
          <div
            style={{ width: `${(newCount / total) * 100}%` }}
            className="bg-slate-300 transition-all duration-300"
          />
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-1.5 text-xs text-slate-600 font-medium">
          <span className="font-mono tabular-nums">
            <strong className="text-emerald-700">{masteredCount}</strong> Mastered
          </span>
          <span className="font-mono tabular-nums">
            <strong className="text-sky-700">{reflexReadyCount}</strong> Reflex Ready
          </span>
          <span className="font-mono tabular-nums">
            <strong className="text-amber-700">{learningCount}</strong> Learning
          </span>
          <span className="font-mono tabular-nums">
            <strong className="text-slate-600">{newCount}</strong> New
          </span>
        </div>
      </section>

      {/* Quick Practice & Recent Sessions */}
      <section className="grid md:grid-cols-2 gap-5 items-stretch">
        <div className="surface-card border border-slate-200/70 p-5 space-y-3">
          <h3 className="font-bold text-slate-900 text-sm">Focused Drills</h3>
          <div className="divide-y divide-slate-100">
            <button
              onClick={() => onNavigate('reflex')}
              className="w-full flex items-center justify-between py-3.5 first:pt-1 last:pb-1 hover:text-indigo-700 transition text-left group"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900 group-hover:text-indigo-700">
                    5-Second Speed Reflex
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Train instant recall under a 5s timer
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 transition-transform group-hover:translate-x-0.5" />
            </button>

            <button
              onClick={() => onNavigate('roleplay')}
              className="w-full flex items-center justify-between py-3.5 first:pt-1 last:pb-1 hover:text-indigo-700 transition text-left group"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900 group-hover:text-indigo-700">
                    AI Mission Roleplay
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Use target chunks naturally in real conversations
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>
        </div>

        <div className="surface-card border border-slate-200/70 p-5 space-y-3">
          <h3 className="font-bold text-slate-900 text-sm">Recent Sessions</h3>
          {sessions.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              <BookOpen className="w-6 h-6 mx-auto mb-2 text-slate-300" />
              No completed sessions yet. Start today&apos;s loop above.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto pr-1">
              {sessions.slice(0, 5).map((s) => (
                <div key={s.id} className="flex items-center justify-between py-3 first:pt-1">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 capitalize truncate">
                        {s.type} Session
                      </div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums">
                        {new Date(s.completedAt).toLocaleDateString()} · {s.wordsPracticed.length}{' '}
                        chunks
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-bold font-mono tabular-nums text-indigo-700 shrink-0">
                    {s.score} pts
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
