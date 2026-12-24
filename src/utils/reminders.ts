import { VocabWord } from '../types';
import { getLeechCount, isWordDue } from './srs';
import { isSprintWord } from '../data/idvSprint';

export interface ReminderSlot {
  id: string;
  time: string; // HH:mm
  label: string;
  enabled: boolean;
}

export interface ReminderSettings {
  enabled: boolean;
  browserNotifications: boolean;
  adaptiveForgettingAlerts: boolean;
  slots: ReminderSlot[];
  lastNotifiedKey: string;
  lastAdaptiveAt: number;
}

export interface ForgettingAnalysis {
  level: 'critical' | 'warning' | 'calm';
  criticalWords: VocabWord[];
  warningWords: VocabWord[];
  sprintRemainingCount: number;
  recommendedIntervalHours: number;
  headlineVi: string;
  bodyVi: string;
  nextSlotLabel: string;
}

export interface ThreeDayPlanDay {
  dayIndex: number;
  dateLabel: string;
  dateObj: Date;
  focusTitle: string;
  focusDesc: string;
  slots: ReminderSlot[];
}

const REMINDER_STORAGE_KEY = 'echovocab_reminders_v1';

export const DEFAULT_REMINDER_SLOTS: ReminderSlot[] = [
  {
    id: 'slot-morning',
    time: '07:30',
    label: 'Sáng · Flashcard 25 từ IDV',
    enabled: true,
  },
  {
    id: 'slot-noon',
    time: '12:30',
    label: 'Trưa · Phản xạ Trắc nghiệm 25+ câu',
    enabled: true,
  },
  {
    id: 'slot-evening',
    time: '20:30',
    label: 'Tối · Ôn từ Hay quên & Roleplay',
    enabled: true,
  },
];

export function loadReminderSettings(): ReminderSettings {
  const defaults: ReminderSettings = {
    enabled: true,
    browserNotifications: false,
    adaptiveForgettingAlerts: true,
    slots: DEFAULT_REMINDER_SLOTS.map((s) => ({ ...s })),
    lastNotifiedKey: '',
    lastAdaptiveAt: 0,
  };
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(REMINDER_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<ReminderSettings>;
    const validSlots =
      Array.isArray(parsed.slots) && parsed.slots.length > 0
        ? parsed.slots
            .filter(
              (s): s is ReminderSlot =>
                Boolean(s) &&
                typeof s.id === 'string' &&
                typeof s.time === 'string' &&
                /^\d{2}:\d{2}$/.test(s.time)
            )
            .map((s) => ({
              id: s.id,
              time: s.time,
              label: String(s.label || 'Ôn tập từ vựng').slice(0, 80),
              enabled: Boolean(s.enabled),
            }))
        : defaults.slots;

    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : defaults.enabled,
      browserNotifications: Boolean(parsed.browserNotifications),
      adaptiveForgettingAlerts:
        typeof parsed.adaptiveForgettingAlerts === 'boolean'
          ? parsed.adaptiveForgettingAlerts
          : defaults.adaptiveForgettingAlerts,
      slots: validSlots,
      lastNotifiedKey: typeof parsed.lastNotifiedKey === 'string' ? parsed.lastNotifiedKey : '',
      lastAdaptiveAt:
        typeof parsed.lastAdaptiveAt === 'number' && Number.isFinite(parsed.lastAdaptiveAt)
          ? parsed.lastAdaptiveAt
          : 0,
    };
  } catch {
    return defaults;
  }
}

export function saveReminderSettings(settings: ReminderSettings): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private browsing errors
  }
}

export function computeWordForgettingRisk(
  word: VocabWord,
  now = Date.now(),
  sprintDeadlineMs?: number
): number {
  let risk = 0;
  const leechCount = getLeechCount(word.id);

  // Leech penalty (words repeatedly missed or skipped)
  if (leechCount >= 3) risk += 45;
  else if (leechCount === 2) risk += 35;
  else if (leechCount === 1) risk += 18;

  // SRS overdue severity
  const diffMs = word.srs.nextReviewAt - now;
  const HOUR_MS = 3600 * 1000;
  if (word.status !== 'new') {
    if (diffMs < -24 * HOUR_MS) risk += 35;
    else if (diffMs <= 0) risk += 22;
    else if (diffMs <= 6 * HOUR_MS) risk += 12;
  }

  // Low ease factor indicates fragile retention
  if (word.srs.easeFactor <= 1.7) risk += 18;
  else if (word.srs.easeFactor <= 2.1) risk += 10;

  // Active 3-day IDV sprint urgency
  if (isSprintWord(word)) {
    const hoursLeft =
      typeof sprintDeadlineMs === 'number' && Number.isFinite(sprintDeadlineMs)
        ? (sprintDeadlineMs - now) / HOUR_MS
        : 72;
    if (word.status === 'new') {
      risk += hoursLeft <= 24 ? 42 : hoursLeft <= 48 ? 30 : 20;
    } else if (word.status === 'learning' && hoursLeft <= 24) {
      risk += 16;
    }
  } else if (isWordDue(word, now) && word.status === 'learning') {
    risk += 10;
  }

  return Math.max(0, Math.min(100, Math.round(risk)));
}

function getNextSlotLabel(slots: ReminderSlot[], now = new Date()): string {
  const enabled = slots
    .filter((s) => s.enabled && /^\d{2}:\d{2}$/.test(s.time))
    .sort((a, b) => a.time.localeCompare(b.time));
  if (enabled.length === 0) return 'Chưa bật khung giờ';

  const curMins = now.getHours() * 60 + now.getMinutes();
  for (const s of enabled) {
    const [h, m] = s.time.split(':').map(Number);
    if (h * 60 + m > curMins) {
      return `${s.time} hôm nay (${s.label})`;
    }
  }
  const first = enabled[0];
  return `${first.time} ngày mai (${first.label})`;
}

export function analyzeForgettingRisk(
  words: VocabWord[],
  sprintWords: VocabWord[],
  sprintDeadlineIso?: string
): ForgettingAnalysis {
  const now = Date.now();
  const parsedDeadline = sprintDeadlineIso ? Date.parse(sprintDeadlineIso) : NaN;
  const deadlineMs = Number.isNaN(parsedDeadline) ? undefined : parsedDeadline;

  const scored = words
    .map((word) => ({
      word,
      risk: computeWordForgettingRisk(word, now, deadlineMs),
    }))
    .sort((a, b) => b.risk - a.risk);

  const criticalWords = scored.filter((x) => x.risk >= 55).map((x) => x.word);
  const warningWords = scored.filter((x) => x.risk >= 30 && x.risk < 55).map((x) => x.word);
  const sprintRemainingCount = sprintWords.filter(
    (w) => w.status === 'new' || w.status === 'learning'
  ).length;

  let level: ForgettingAnalysis['level'] = 'calm';
  let recommendedIntervalHours = 8;

  if (criticalWords.length > 0) {
    level = 'critical';
    recommendedIntervalHours = 2;
  } else if (warningWords.length > 0 || sprintRemainingCount > 0) {
    level = 'warning';
    recommendedIntervalHours = 4;
  }

  const sampleList = (criticalWords.length > 0 ? criticalWords : warningWords.length > 0 ? warningWords : sprintWords)
    .slice(0, 3)
    .map((w) => `"${w.term}"`)
    .join(', ');

  let headlineVi = 'Tiến độ nhớ từ đang rất ổn định';
  let bodyVi = 'Duy trì ôn nhẹ theo lịch để giữ trí nhớ dài hạn cho kỳ kiểm tra.';

  if (level === 'critical') {
    headlineVi = `Cảnh báo quên cao: ${criticalWords.length} từ cần ôn lại gấp`;
    bodyVi = `Hệ thống khuyên nhắc lại mỗi 2 giờ. Ưu tiên: ${sampleList}.`;
  } else if (level === 'warning') {
    headlineVi =
      sprintRemainingCount > 0
        ? `Còn ${sprintRemainingCount} từ chu kỳ 3 ngày cần củng cố`
        : `${warningWords.length} từ sắp đến hạn quên`;
    bodyVi = sampleList
      ? `Hệ thống khuyên nhắc mỗi 4 giờ. Gợi ý ôn sớm: ${sampleList}.`
      : 'Hệ thống khuyên ôn lại 1 lượt Flashcard + Trắc nghiệm 25 câu trong ngày.';
  }

  const settings = loadReminderSettings();
  return {
    level,
    criticalWords,
    warningWords,
    sprintRemainingCount,
    recommendedIntervalHours,
    headlineVi,
    bodyVi,
    nextSlotLabel: getNextSlotLabel(settings.slots),
  };
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function sendStudyNotification(title: string, body: string): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: 'ielts-vocab-reminder',
      });
      return true;
    }
  } catch {
    // Fallback to window Notification below
  }

  try {
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: 'ielts-vocab-reminder',
    });
    return true;
  } catch {
    return false;
  }
}

function getTodayKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function checkAndFireScheduledReminder(
  words: VocabWord[],
  sprintWords: VocabWord[],
  sprintDeadlineIso?: string
): Promise<{ fired: boolean; title: string; body: string } | null> {
  const settings = loadReminderSettings();
  if (!settings.enabled || words.length === 0) return null;

  const now = new Date();
  const nowMs = now.getTime();
  const curMins = now.getHours() * 60 + now.getMinutes();
  const todayKey = getTodayKey(now);
  const analysis = analyzeForgettingRisk(words, sprintWords, sprintDeadlineIso);

  // 1. Check scheduled daily slots (0..15 minute window)
  for (const slot of settings.slots) {
    if (!slot.enabled || !/^\d{2}:\d{2}$/.test(slot.time)) continue;
    const [h, m] = slot.time.split(':').map(Number);
    const slotMins = h * 60 + m;
    const diff = curMins - slotMins;
    const fireKey = `${todayKey}-${slot.id}`;
    if (diff >= 0 && diff <= 15 && settings.lastNotifiedKey !== fireKey) {
      const title = `Đến giờ ôn từ vựng (${slot.time})`;
      const body = `${slot.label} — ${analysis.headlineVi}.`;
      saveReminderSettings({
        ...settings,
        lastNotifiedKey: fireKey,
      });
      if (settings.browserNotifications) {
        await sendStudyNotification(title, body);
      }
      return { fired: true, title, body };
    }
  }

  // 2. Adaptive forgetting-risk reminder (only during daytime 07:00 - 22:30)
  const inDaytime = curMins >= 7 * 60 && curMins <= 22 * 60 + 30;
  const intervalMs = analysis.recommendedIntervalHours * 3600 * 1000;
  if (
    settings.adaptiveForgettingAlerts &&
    inDaytime &&
    analysis.level === 'critical' &&
    nowMs - settings.lastAdaptiveAt >= intervalMs
  ) {
    const title = analysis.headlineVi;
    const body = analysis.bodyVi;
    saveReminderSettings({
      ...settings,
      lastAdaptiveAt: nowMs,
    });
    if (settings.browserNotifications) {
      await sendStudyNotification(title, body);
    }
    return { fired: true, title, body };
  }

  return null;
}

export function buildThreeDaySchedulePlan(
  deadlineIso: string,
  slots: ReminderSlot[],
  sprintTitle: string
): ThreeDayPlanDay[] {
  const activeSlots =
    slots.filter((s) => s.enabled).sort((a, b) => a.time.localeCompare(b.time)).length > 0
      ? slots.filter((s) => s.enabled).sort((a, b) => a.time.localeCompare(b.time))
      : [DEFAULT_REMINDER_SLOTS[0]];

  const now = new Date();
  const baseStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const parsedDeadline = deadlineIso ? Date.parse(deadlineIso) : NaN;
  if (!Number.isNaN(parsedDeadline)) {
    const deadlineDate = new Date(parsedDeadline);
    const diffDays = Math.ceil((deadlineDate.getTime() - baseStart.getTime()) / (24 * 3600 * 1000));
    if (diffDays >= 1 && diffDays <= 2) {
      // Shift so Day 3 lands on the deadline day
      baseStart.setDate(deadlineDate.getDate() - 2);
      baseStart.setMonth(deadlineDate.getMonth());
      baseStart.setFullYear(deadlineDate.getFullYear());
    }
  }

  const fmt = (d: Date) =>
    `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

  const plans = [
    {
      focusTitle: 'Ngày 1 · Nạp & Gắn ấn tượng',
      focusDesc: `Flashcard Recall đủ 25 từ "${sprintTitle}" + Phản xạ Trắc nghiệm 25+ câu.`,
    },
    {
      focusTitle: 'Ngày 2 · Quét từ Hay quên',
      focusDesc: 'Lặp lại 25 từ (tự đặt câu thật) + Story Weaver Cloze + Trắc nghiệm tốc độ.',
    },
    {
      focusTitle: 'Ngày 3 · Tổng duyệt trước giờ thi',
      focusDesc: 'Đấu tốc độ 25+ câu không sai sót + AI Roleplay thực chiến 3 từ khó nhất.',
    },
  ];

  return plans.map((p, idx) => {
    const d = new Date(baseStart);
    d.setDate(baseStart.getDate() + idx);
    return {
      dayIndex: idx + 1,
      dateLabel: fmt(d),
      dateObj: d,
      focusTitle: p.focusTitle,
      focusDesc: p.focusDesc,
      slots: activeSlots,
    };
  });
}

function toIcsLocalTimestamp(dateObj: Date, hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const y = dateObj.getFullYear();
  const mo = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  const hh = String(h || 0).padStart(2, '0');
  const mm = String(m || 0).padStart(2, '0');
  return `${y}${mo}${d}T${hh}${mm}00`;
}

function escapeIcsText(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function downloadSprintIcsCalendar(
  settings: ReminderSettings,
  sprintTitle: string,
  sessionNumber: number,
  deadlineIso: string,
  focusWords: VocabWord[]
): void {
  const plan = buildThreeDaySchedulePlan(deadlineIso, settings.slots, sprintTitle);
  const previewWords = focusWords
    .slice(0, 8)
    .map((w) => `${w.term} (${w.meaningVi})`)
    .join('; ');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//IELTS Learning Vocabulary//3-Day Sprint//VI',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  for (const day of plan) {
    for (const slot of day.slots) {
      const startStr = toIcsLocalTimestamp(day.dateObj, slot.time);
      const endDate = new Date(day.dateObj);
      const [sh, sm] = slot.time.split(':').map(Number);
      endDate.setHours(sh, sm + 25, 0, 0);
      const endStr = `${endDate.getFullYear()}${String(endDate.getMonth() + 1).padStart(2, '0')}${String(endDate.getDate()).padStart(2, '0')}T${String(endDate.getHours()).padStart(2, '0')}${String(endDate.getMinutes()).padStart(2, '0')}00`;

      const summary = `[IELTS Buổi ${sessionNumber}] ${slot.label}`;
      const description = `${day.focusTitle}: ${day.focusDesc}\nTừ tiêu biểu: ${previewWords}\nMở app: https://ielts-learning-vocabulary.vercel.app`;
      const uid = `idv-b${sessionNumber}-d${day.dayIndex}-${slot.id}-${startStr}@ielts-vocab.local`;

      lines.push(
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${startStr}`,
        `DTEND:${endStr}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        `DESCRIPTION:${escapeIcsText(description)}`,
        'BEGIN:VALARM',
        'TRIGGER:-PT10M',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeIcsText(`Sắp tới giờ ôn: ${summary}`)}`,
        'END:VALARM',
        'END:VEVENT'
      );
    }
  }

  lines.push('END:VCALENDAR');
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ielts-idv-buoi-${sessionNumber}-schedule.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildNextGoogleCalendarUrl(
  settings: ReminderSettings,
  sprintTitle: string,
  focusWords: VocabWord[]
): string {
  const enabled = settings.slots
    .filter((s) => s.enabled && /^\d{2}:\d{2}$/.test(s.time))
    .sort((a, b) => a.time.localeCompare(b.time));
  const chosen = enabled[0] || DEFAULT_REMINDER_SLOTS[0];

  const now = new Date();
  const curMins = now.getHours() * 60 + now.getMinutes();
  let targetSlot = chosen;
  let dayOffset = 1;
  for (const s of enabled) {
    const [h, m] = s.time.split(':').map(Number);
    if (h * 60 + m > curMins) {
      targetSlot = s;
      dayOffset = 0;
      break;
    }
  }

  const startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset);
  const [sh, sm] = targetSlot.time.split(':').map(Number);
  startDate.setHours(sh, sm, 0, 0);
  const endDate = new Date(startDate.getTime() + 25 * 60 * 1000);

  const fmtLocal = (d: Date) =>
    `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}00`;

  const topWords = focusWords
    .slice(0, 6)
    .map((w) => w.term)
    .join(', ');

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `[IELTS Vocab] ${targetSlot.label} - ${sprintTitle}`,
    dates: `${fmtLocal(startDate)}/${fmtLocal(endDate)}`,
    details: `Ôn đủ 25 từ chu kỳ 3 ngày + Phản xạ Trắc nghiệm 25+ câu.\nTừ ưu tiên: ${topWords}\nApp: https://ielts-learning-vocabulary.vercel.app`,
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
