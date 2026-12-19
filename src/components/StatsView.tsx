import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip as RechartsTooltip,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
} from 'recharts';
import {
  Award,
  Flame,
  Zap,
  MessageCircle,
  Calendar,
  TrendingDown,
  ArrowRight,
} from 'lucide-react';
import { StudySession, TabId, UserProfile, VocabWord } from '../types';
import { getTodayDateString } from '../utils/srs';

interface StatsViewProps {
  profile: UserProfile;
  words: VocabWord[];
  sessions: StudySession[];
  onNavigate: (tab: TabId) => void;
}

type Timeframe = '7D' | '30D';

const STATUS_COLORS = {
  mastered_in_speech: { label: 'Mastered in Speech', color: '#34d399', softBg: 'bg-emerald-50 text-emerald-700' },
  reflex_ready: { label: 'Reflex Ready', color: '#38bdf8', softBg: 'bg-sky-50 text-sky-700' },
  learning: { label: 'Learning', color: '#fbbf24', softBg: 'bg-amber-50 text-amber-700' },
  new: { label: 'New', color: '#cbd5e1', softBg: 'bg-slate-100 text-slate-600' },
} as const;

const ROLEPLAY_TOPICS = ['Daily', 'Work', 'Travel', 'Social'] as const;

const TOPIC_BAR_COLORS: Record<(typeof ROLEPLAY_TOPICS)[number], string> = {
  Daily: 'from-emerald-400 to-teal-400',
  Work: 'from-indigo-400 to-violet-400',
  Travel: 'from-sky-400 to-cyan-400',
  Social: 'from-rose-400 to-pink-400',
};

function useCountUp(target: number, durationMs = 650): number {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(eased * target));
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, durationMs]);
  return display;
}

export const StatsView: React.FC<StatsViewProps> = ({
  profile,
  words,
  sessions,
  onNavigate,
}) => {
  const [timeframe, setTimeframe] = useState<Timeframe>('7D');
  const [hoveredDay, setHoveredDay] = useState<{
    dateKey: string;
    label: string;
    sessionsCount: number;
    wordsCount: number;
  } | null>(null);

  const animatedTotalWords = useCountUp(words.length);

  // Filter sessions by selected timeframe
  const rangeDays = timeframe === '7D' ? 7 : 30;
  const rangeSessions = useMemo(() => {
    const cutoff = Date.now() - rangeDays * 24 * 60 * 60 * 1000;
    return sessions.filter((s) => s.completedAt >= cutoff);
  }, [sessions, rangeDays]);

  // 1. Vocabulary Mastery Ring Data
  const masteryData = useMemo(() => {
    const counts = {
      mastered_in_speech: 0,
      reflex_ready: 0,
      learning: 0,
      new: 0,
    };
    words.forEach((w) => {
      if (w.status in counts) {
        counts[w.status] += 1;
      } else {
        counts.new += 1;
      }
    });
    return (Object.keys(STATUS_COLORS) as Array<keyof typeof STATUS_COLORS>).map((key) => ({
      key,
      name: STATUS_COLORS[key].label,
      value: counts[key],
      color: STATUS_COLORS[key].color,
      pct: words.length > 0 ? Math.round((counts[key] / words.length) * 100) : 0,
    }));
  }, [words]);

  const nonZeroMastery = useMemo(
    () => masteryData.filter((d) => d.value > 0),
    [masteryData]
  );

  // 2. Reflex Speed Trend Data (last 7-14 timed sessions within timeframe)
  const reflexTrendData = useMemo(() => {
    const timedSessions = [...rangeSessions]
      .filter((s) => (s.type === 'reflex' || s.type === 'daily') && typeof s.avgResponseTimeMs === 'number' && s.avgResponseTimeMs > 0)
      .sort((a, b) => a.completedAt - b.completedAt)
      .slice(-14);

    if (timedSessions.length > 0) {
      return timedSessions.map((s, idx) => ({
        label: new Date(s.completedAt).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
        }),
        sessionLabel: `Session #${idx + 1}`,
        seconds: Number(((s.avgResponseTimeMs || 0) / 1000).toFixed(2)),
        score: s.score,
      }));
    }

    // Fallback to word-level recorded reflex speeds if user practiced individual questions
    const testedWords = words
      .filter((w) => w.stats.reflexCorrect > 0 && w.stats.avgResponseTimeMs > 0)
      .sort((a, b) => a.updatedAt - b.updatedAt)
      .slice(-10);

    return testedWords.map((w) => ({
      label: w.term.length > 10 ? `${w.term.slice(0, 9)}…` : w.term,
      sessionLabel: w.term,
      seconds: Number((w.stats.avgResponseTimeMs / 1000).toFixed(2)),
      score: w.stats.avgResponseTimeMs <= 3000 ? 100 : 70,
    }));
  }, [rangeSessions, words]);

  const avgReflexSeconds = useMemo(() => {
    if (reflexTrendData.length === 0) return null;
    const sum = reflexTrendData.reduce((acc, d) => acc + d.seconds, 0);
    return (sum / reflexTrendData.length).toFixed(2);
  }, [reflexTrendData]);

  // 3. 14-Day (or 30-Day) Activity & Streak Heatmap
  const heatmapDays = useMemo(() => {
    const numDays = timeframe === '7D' ? 14 : 30;
    const byDate = new Map<string, { sessionsCount: number; wordsSet: Set<string> }>();

    sessions.forEach((s) => {
      const key = getTodayDateString(new Date(s.completedAt));
      const entry = byDate.get(key) || { sessionsCount: 0, wordsSet: new Set<string>() };
      entry.sessionsCount += 1;
      s.wordsPracticed.forEach((wId) => entry.wordsSet.add(wId));
      byDate.set(key, entry);
    });

    const cells: Array<{
      dateKey: string;
      dayNum: number;
      weekday: string;
      label: string;
      sessionsCount: number;
      wordsCount: number;
      isToday: boolean;
    }> = [];

    const today = new Date();
    for (let offset = numDays - 1; offset >= 0; offset--) {
      const d = new Date(today);
      d.setDate(today.getDate() - offset);
      const dateKey = getTodayDateString(d);
      const entry = byDate.get(dateKey);
      cells.push({
        dateKey,
        dayNum: d.getDate(),
        weekday: d.toLocaleDateString(undefined, { weekday: 'short' }),
        label: d.toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }),
        sessionsCount: entry?.sessionsCount ?? 0,
        wordsCount: entry?.wordsSet.size ?? 0,
        isToday: offset === 0,
      });
    }
    return cells;
  }, [sessions, timeframe]);

  // 4. Roleplay Mission Success Rate by Topic (Daily, Work, Travel, Social)
  const roleplayTopicStats = useMemo(() => {
    const wordTopicByTerm = new Map(words.map((w) => [w.term.toLowerCase(), w.topic]));
    const totals: Record<(typeof ROLEPLAY_TOPICS)[number], { used: number; total: number }> = {
      Daily: { used: 0, total: 0 },
      Work: { used: 0, total: 0 },
      Travel: { used: 0, total: 0 },
      Social: { used: 0, total: 0 },
    };

    const isRoleplayTopic = (t?: string): t is (typeof ROLEPLAY_TOPICS)[number] =>
      Boolean(t && (ROLEPLAY_TOPICS as readonly string[]).includes(t));

    rangeSessions.forEach((s) => {
      const fb = s.feedbackSummary;
      if (!fb) return;

      const fallbackTopic = isRoleplayTopic(fb.scenarioTopic) ? fb.scenarioTopic : null;

      fb.usedWords.forEach((term) => {
        const mapped = fallbackTopic || wordTopicByTerm.get(term.toLowerCase());
        const topic = isRoleplayTopic(mapped) ? mapped : 'Daily';
        totals[topic].used += 1;
        totals[topic].total += 1;
      });

      fb.missedWords.forEach((term) => {
        const mapped = fallbackTopic || wordTopicByTerm.get(term.toLowerCase());
        const topic = isRoleplayTopic(mapped) ? mapped : 'Daily';
        totals[topic].total += 1;
      });
    });

    return ROLEPLAY_TOPICS.map((topic) => {
      const { used, total } = totals[topic];
      const rate = total > 0 ? Math.round((used / total) * 100) : 0;
      return { topic, used, total, rate };
    });
  }, [rangeSessions, words]);

  const totalSessionsInRange = rangeSessions.length;
  const activeDaysCount = heatmapDays.filter((d) => d.sessionsCount > 0).length;

  const getCellColorClass = (sessionsCount: number, wordsCount: number) => {
    const intensity = sessionsCount + Math.floor(wordsCount / 4);
    if (intensity <= 0) return 'bg-slate-100/90 text-slate-400';
    if (intensity === 1) return 'bg-emerald-100 text-emerald-800';
    if (intensity === 2) return 'bg-emerald-200 text-emerald-900';
    if (intensity === 3) return 'bg-emerald-300 text-emerald-950';
    return 'bg-emerald-500 text-white shadow-sm shadow-emerald-200';
  };

  return (
    <div className="space-y-6">
      {/* Header & Timeframe Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-indigo-600">Thống kê · Progress Analytics</p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
            Fluency &amp; Reflex Insights
          </h1>
        </div>

        {/* 7D / 30D Animated Switcher */}
        <div className="inline-flex items-center p-1 rounded-xl bg-white/85 shadow-sm self-start sm:self-auto">
          {(['7D', '30D'] as const).map((tf) => {
            const active = timeframe === tf;
            return (
              <button
                key={tf}
                onClick={() => setTimeframe(tf)}
                className={`relative px-4 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                  active ? 'text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="stats-timeframe-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                    className="absolute inset-0 bg-indigo-600 rounded-lg shadow-sm"
                  />
                )}
                <span className="relative z-10 font-mono">{tf}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Current Streak',
            value: `${profile.streakCount}d`,
            sub: `${activeDaysCount} active days shown`,
            icon: Flame,
            tint: 'bg-amber-50 text-amber-600',
          },
          {
            label: `Sessions (${timeframe})`,
            value: String(totalSessionsInRange),
            sub: 'Daily, reflex & roleplay',
            icon: Calendar,
            tint: 'bg-indigo-50 text-indigo-600',
          },
          {
            label: 'Avg Reflex Speed',
            value: avgReflexSeconds ? `${avgReflexSeconds}s` : '—',
            sub: 'Target ≤ 3.00s',
            icon: Zap,
            tint: 'bg-sky-50 text-sky-600',
          },
          {
            label: 'Mastered Chunks',
            value: String(
              masteryData.find((m) => m.key === 'mastered_in_speech')?.value ?? 0
            ),
            sub: `of ${words.length} total chunks`,
            icon: Award,
            tint: 'bg-emerald-50 text-emerald-600',
          },
        ].map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <motion.div
              key={kpi.label}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: idx * 0.05, ease: 'easeOut' }}
              className="surface-card p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">{kpi.label}</span>
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${kpi.tint}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-3 font-mono tabular-nums">
                {kpi.value}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">{kpi.sub}</div>
            </motion.div>
          );
        })}
      </div>

      {/* Main 2-Column Charts Grid */}
      <AnimatePresence mode="wait">
        <motion.div
          key={timeframe}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.24, ease: 'easeOut' }}
          className="grid lg:grid-cols-12 gap-5"
        >
          {/* 1. Vocabulary Mastery Ring (Animated Donut Chart) */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, delay: 0.08 }}
            className="surface-card p-6 lg:col-span-5 flex flex-col justify-between"
          >
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Vocabulary Mastery Ring</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Distribution of chunks across speech readiness stages
              </p>
            </div>

            <div className="relative h-56 my-3">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={nonZeroMastery.length > 0 ? nonZeroMastery : [{ name: 'Empty', value: 1, color: '#e2e8f0' }]}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius="64%"
                    outerRadius="88%"
                    paddingAngle={nonZeroMastery.length > 1 ? 3 : 0}
                    cornerRadius={8}
                    isAnimationActive
                    animationDuration={750}
                    animationEasing="ease-out"
                  >
                    {(nonZeroMastery.length > 0
                      ? nonZeroMastery
                      : [{ name: 'Empty', value: 1, color: '#e2e8f0' }]
                    ).map((entry) => (
                      <Cell key={entry.name} fill={entry.color} stroke="none" />
                    ))}
                  </Pie>
                  <RechartsTooltip
                    formatter={(val: unknown, name: unknown) => [`${val} chunks`, String(name)]}
                    contentStyle={{
                      borderRadius: '14px',
                      border: 'none',
                      boxShadow: '0 10px 28px rgba(15,23,42,0.10)',
                      fontSize: '12px',
                      fontWeight: 600,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>

              {/* Center Animated Count-Up */}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-3xl font-black text-slate-900 font-mono tabular-nums leading-none">
                  {animatedTotalWords}
                </span>
                <span className="text-[11px] font-semibold text-slate-500 mt-1">Total Chunks</span>
              </div>
            </div>

            {/* Clean Legend */}
            <div className="grid grid-cols-2 gap-2.5 pt-2">
              {masteryData.map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50/80 text-xs"
                >
                  <span className="flex items-center gap-2 text-slate-700 font-medium truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate">{item.name}</span>
                  </span>
                  <span className="font-bold font-mono tabular-nums text-slate-900 ml-2">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          </motion.section>

          {/* 2. Reflex Speed Trend (Animated Area/Line Chart) */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, delay: 0.14 }}
            className="surface-card p-6 lg:col-span-7 flex flex-col justify-between"
          >
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                  Reflex Speed Trend
                  <TrendingDown className="w-4 h-4 text-emerald-500" />
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Average response time in seconds (lower is faster) · Dashed target at 3.0s
                </p>
              </div>
              {avgReflexSeconds && (
                <span className="px-3 py-1 rounded-xl bg-sky-50 text-sky-700 text-xs font-bold font-mono tabular-nums shrink-0">
                  Avg {avgReflexSeconds}s
                </span>
              )}
            </div>

            {reflexTrendData.length === 0 ? (
              <div className="flex-1 min-h-[240px] rounded-2xl bg-slate-50/80 flex flex-col items-center justify-center p-6 text-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center">
                  <Zap className="w-5 h-5" />
                </div>
                <div className="max-w-xs">
                  <p className="text-sm font-bold text-slate-800">No reflex speed data yet</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Complete a 5-Second Reflex Drill to plot your recall speed against the 3.0s
                    Fast Reflex Target.
                  </p>
                </div>
                <button
                  onClick={() => onNavigate('reflex')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition"
                >
                  Start 5s Reflex Drill <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={reflexTrendData}
                    margin={{ top: 14, right: 16, left: -14, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="reflexAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 5.5]}
                      ticks={[0, 1, 2, 3, 4, 5]}
                      tickFormatter={(v) => `${v}s`}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <RechartsTooltip
                      formatter={(value: unknown) => [`${value}s`, 'Avg Response']}
                      labelFormatter={(_label, payload) =>
                        payload?.[0]?.payload?.sessionLabel || ''
                      }
                      contentStyle={{
                        borderRadius: '14px',
                        border: 'none',
                        boxShadow: '0 10px 28px rgba(15,23,42,0.10)',
                        fontSize: '12px',
                        fontWeight: 600,
                      }}
                    />
                    <ReferenceLine
                      y={3.0}
                      stroke="#10b981"
                      strokeDasharray="6 4"
                      strokeWidth={2}
                      label={{
                        value: 'Fast Reflex Target (3.0s)',
                        position: 'insideTopRight',
                        fill: '#059669',
                        fontSize: 11,
                        fontWeight: 700,
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="seconds"
                      stroke="#4f46e5"
                      strokeWidth={2.5}
                      fill="url(#reflexAreaGrad)"
                      dot={{ r: 4, fill: '#ffffff', stroke: '#4f46e5', strokeWidth: 2 }}
                      activeDot={{ r: 6, fill: '#4f46e5', stroke: '#ffffff', strokeWidth: 2 }}
                      isAnimationActive
                      animationDuration={800}
                      animationEasing="ease-out"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </motion.section>

          {/* 3. 14-Day (or 30-Day) Activity & Streak Heatmap */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, delay: 0.2 }}
            className="surface-card p-6 lg:col-span-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  {timeframe === '7D' ? '14-Day' : '30-Day'} Activity &amp; Streak Heatmap
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Hover any day to inspect completed sessions &amp; chunks practiced
                </p>
              </div>
              <div className="flex items-center gap-1 text-[10px] text-slate-500 shrink-0">
                <span>Less</span>
                <span className="w-3 h-3 rounded bg-slate-100" />
                <span className="w-3 h-3 rounded bg-emerald-100" />
                <span className="w-3 h-3 rounded bg-emerald-300" />
                <span className="w-3 h-3 rounded bg-emerald-500" />
                <span>More</span>
              </div>
            </div>

            <div
              className={`grid gap-2 ${
                timeframe === '7D' ? 'grid-cols-7' : 'grid-cols-6 sm:grid-cols-10'
              }`}
            >
              {heatmapDays.map((cell, idx) => (
                <motion.button
                  key={cell.dateKey}
                  type="button"
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.24, delay: idx * 0.015, ease: 'easeOut' }}
                  whileHover={{ scale: 1.08 }}
                  onMouseEnter={() => setHoveredDay(cell)}
                  onFocus={() => setHoveredDay(cell)}
                  onMouseLeave={() => setHoveredDay(null)}
                  className={`aspect-square rounded-xl flex flex-col items-center justify-center transition-colors ${getCellColorClass(
                    cell.sessionsCount,
                    cell.wordsCount
                  )} ${cell.isToday ? 'ring-2 ring-indigo-500 ring-offset-1' : ''}`}
                  aria-label={`${cell.label}: ${cell.sessionsCount} sessions, ${cell.wordsCount} chunks`}
                >
                  <span className="text-[10px] font-semibold opacity-75 leading-none">
                    {cell.weekday.slice(0, 2)}
                  </span>
                  <span className="text-xs font-bold font-mono tabular-nums mt-0.5 leading-none">
                    {cell.dayNum}
                  </span>
                </motion.button>
              ))}
            </div>

            {/* Interactive Day Detail Readout */}
            <div className="px-4 py-3 rounded-xl bg-slate-50/90 flex items-center justify-between text-xs min-h-[44px]">
              {hoveredDay ? (
                <>
                  <span className="font-bold text-slate-800">{hoveredDay.label}</span>
                  <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                    {hoveredDay.sessionsCount}{' '}
                    {hoveredDay.sessionsCount === 1 ? 'session' : 'sessions'} ·{' '}
                    {hoveredDay.wordsCount} chunks
                  </span>
                </>
              ) : (
                <>
                  <span className="text-slate-500">Consistency overview</span>
                  <span className="font-mono tabular-nums text-slate-700 font-semibold">
                    {activeDaysCount} / {heatmapDays.length} active days
                  </span>
                </>
              )}
            </div>
          </motion.section>

          {/* 4. Roleplay Mission Success Rate (Animated Horizontal Progress Bars) */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, delay: 0.26 }}
            className="surface-card p-6 lg:col-span-6 flex flex-col justify-between space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Roleplay Mission Success Rate
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Target chunks used naturally vs. missed across real-life topics ({timeframe})
                </p>
              </div>
              <button
                onClick={() => onNavigate('roleplay')}
                className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-800 transition whitespace-nowrap shrink-0"
              >
                <MessageCircle className="w-3.5 h-3.5" /> Practice
              </button>
            </div>

            <div className="space-y-4 py-1">
              {roleplayTopicStats.map((row, idx) => (
                <div key={row.topic} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800">{row.topic}</span>
                    <span className="font-mono tabular-nums text-slate-600">
                      {row.total > 0 ? (
                        <>
                          <strong className="text-slate-900">{row.rate}%</strong> ({row.used}/
                          {row.total} chunks used)
                        </>
                      ) : (
                        <span className="text-slate-400">Not practiced yet</span>
                      )}
                    </span>
                  </div>
                  <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${row.rate}%` }}
                      transition={{
                        duration: 0.7,
                        delay: 0.1 + idx * 0.08,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      className={`h-full rounded-full bg-gradient-to-r ${TOPIC_BAR_COLORS[row.topic]}`}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="px-4 py-3 rounded-xl bg-indigo-50/50 text-xs text-indigo-900 flex items-center justify-between gap-2">
              <span>Use any target chunk in 2 separate roleplay chats to master it in speech.</span>
              <Award className="w-4 h-4 text-indigo-600 shrink-0" />
            </div>
          </motion.section>
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
