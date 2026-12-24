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
  CalendarClock,
  Target,
  BellRing,
  AlertTriangle,
} from 'lucide-react';
import { StudySession, TabId, UserProfile, VocabWord } from '../types';
import { isLeechWord, isWordDue } from '../utils/srs';
import { getSprintWordsFromBank, IDV_ACTIVE_SPRINT } from '../data/idvSprint';
import { analyzeForgettingRisk } from '../utils/reminders';

interface TodayViewProps {
  profile: UserProfile;
  words: VocabWord[];
  sessions: StudySession[];
  storageMode: 'firebase' | 'local';
  onStartDailySession: () => void;
  onStartSprintSession: () => void;
  onOpenSprintBank: () => void;
  onOpenReminders: () => void;
  onNavigate: (tab: TabId) => void;
  onGoogleSignIn: () => void;
}

function formatSprintCountdown(deadlineIso: string): { countdown: string; deadlineLabel: string } {
  if (!deadlineIso) return { countdown: 'Chu kỳ 3 ngày', deadlineLabel: '' };
  const targetMs = Date.parse(deadlineIso);
  if (Number.isNaN(targetMs)) return { countdown: 'Chu kỳ 3 ngày', deadlineLabel: '' };

  const deadlineDate = new Date(targetMs);
  const deadlineLabel = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  }).format(deadlineDate);

  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) {
    return { countdown: 'Đã đến giờ kiểm tra', deadlineLabel };
  }
  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) {
    return { countdown: `Còn ${days} ngày ${hours} giờ`, deadlineLabel };
  }
  return { countdown: `Còn ${hours} giờ ${mins} phút`, deadlineLabel };
}

export const TodayView: React.FC<TodayViewProps> = ({
  profile,
  words,
  sessions,
  storageMode,
  onStartDailySession,
  onStartSprintSession,
  onOpenSprintBank,
  onOpenReminders,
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

  const sprintWords = getSprintWordsFromBank(words);
  const sprintTotal = IDV_ACTIVE_SPRINT.words.length;
  const sprintPracticed = sprintWords.filter((w) => w.status !== 'new').length;
  const sprintReady = sprintWords.filter(
    (w) => w.status === 'reflex_ready' || w.status === 'mastered_in_speech'
  ).length;
  const sprintLeech = sprintWords.filter((w) => isLeechWord(w.id)).length;
  const sprintPercent = sprintTotal > 0 ? Math.round((sprintPracticed / sprintTotal) * 100) : 0;
  const { countdown: sprintCountdown, deadlineLabel: sprintDeadlineLabel } = formatSprintCountdown(
    IDV_ACTIVE_SPRINT.deadlineIso
  );
  const forgettingAnalysis = analyzeForgettingRisk(
    words,
    sprintWords,
    IDV_ACTIVE_SPRINT.deadlineIso
  );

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

      {/* Active 3-Day Sprint Card (IELTS Duong Vu) */}
      <section className="surface-card border border-indigo-200/80 bg-gradient-to-br from-indigo-50/80 via-white to-violet-50/50 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-600 text-white">
                <Target className="w-3 h-3" />
                {IDV_ACTIVE_SPRINT.classCode} · Buổi {IDV_ACTIVE_SPRINT.sessionNumber} · Thi định kỳ 3 ngày
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                <CalendarClock className="w-3 h-3" />
                {sprintCountdown}
                {sprintDeadlineLabel ? ` (Hạn ${sprintDeadlineLabel})` : ''}
              </span>
            </div>
            <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
              {IDV_ACTIVE_SPRINT.title}{' '}
              <span className="font-mono text-indigo-600">({sprintTotal} từ)</span>
            </h3>
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-600">
              <span>
                Đã ôn: <strong className="font-mono text-indigo-700">{sprintPracticed}/{sprintTotal}</strong>
              </span>
              <span className="text-slate-300">·</span>
              <span>
                Phản xạ/Thành thạo: <strong className="font-mono text-emerald-700">{sprintReady}</strong>
              </span>
              <span className="text-slate-300">·</span>
              <span>
                Hay quên: <strong className="font-mono text-rose-700">{sprintLeech}</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onStartSprintSession}
              disabled={sprintWords.length === 0}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold shadow-sm transition whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              Ôn đủ {sprintTotal} từ + Trắc nghiệm 25+ câu
            </button>
            <button
              type="button"
              onClick={onOpenSprintBank}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-white border border-indigo-200 hover:bg-indigo-50 text-indigo-700 text-xs sm:text-sm font-semibold transition whitespace-nowrap"
            >
              Xem danh sách {sprintTotal} từ
            </button>
          </div>
        </div>

        <div className="h-2 rounded-full bg-indigo-100 overflow-hidden">
          <div
            className="h-full bg-indigo-600 transition-all duration-300"
            style={{ width: `${sprintPercent}%` }}
          />
        </div>
      </section>

      {/* Adaptive Forgetting-Risk & Study Schedule Banner */}
      <section
        className={`surface-card border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          forgettingAnalysis.level === 'critical'
            ? 'border-rose-200 bg-rose-50/70'
            : forgettingAnalysis.level === 'warning'
              ? 'border-amber-200 bg-amber-50/60'
              : 'border-emerald-200 bg-emerald-50/60'
        }`}
      >
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
            {forgettingAnalysis.level === 'critical' ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <BellRing
                className={`w-4 h-4 shrink-0 ${
                  forgettingAnalysis.level === 'warning' ? 'text-amber-600' : 'text-emerald-600'
                }`}
              />
            )}
            <span
              className={
                forgettingAnalysis.level === 'critical'
                  ? 'text-rose-900'
                  : forgettingAnalysis.level === 'warning'
                    ? 'text-amber-900'
                    : 'text-emerald-900'
              }
            >
              {forgettingAnalysis.headlineVi}
            </span>
          </div>
          <p className="text-xs text-slate-700 leading-relaxed">{forgettingAnalysis.bodyVi}</p>
          <p className="text-[11px] font-semibold text-slate-500">
            Nhắc học kế tiếp: <strong className="text-slate-700">{forgettingAnalysis.nextSlotLabel}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {forgettingAnalysis.level !== 'calm' && (
            <button
              type="button"
              onClick={onStartSprintSession}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition whitespace-nowrap"
            >
              Ôn ngay
            </button>
          )}
          <button
            type="button"
            onClick={onOpenReminders}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 text-indigo-700 text-xs font-bold transition whitespace-nowrap"
          >
            <BellRing className="w-3.5 h-3.5" />
            Lịch nhắc &amp; Thông báo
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
