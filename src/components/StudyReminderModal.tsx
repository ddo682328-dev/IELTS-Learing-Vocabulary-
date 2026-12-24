import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Bell,
  BellRing,
  Calendar,
  CalendarPlus,
  Download,
  Flame,
  Plus,
  Trash2,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Play,
} from 'lucide-react';
import { ToastMessage, VocabWord } from '../types';
import { IDV_ACTIVE_SPRINT } from '../data/idvSprint';
import {
  analyzeForgettingRisk,
  buildNextGoogleCalendarUrl,
  buildThreeDaySchedulePlan,
  downloadSprintIcsCalendar,
  getNotificationPermissionState,
  loadReminderSettings,
  ReminderSettings,
  requestNotificationPermission,
  saveReminderSettings,
  sendStudyNotification,
} from '../utils/reminders';

interface StudyReminderModalProps {
  isOpen: boolean;
  onClose: () => void;
  words: VocabWord[];
  sprintWords: VocabWord[];
  onStartFocusedReview: () => void;
  onNotifyToast: (tone: ToastMessage['tone'], text: string) => void;
}

export const StudyReminderModal: React.FC<StudyReminderModalProps> = ({
  isOpen,
  onClose,
  words,
  sprintWords,
  onStartFocusedReview,
  onNotifyToast,
}) => {
  const [settings, setSettings] = useState<ReminderSettings>(() => loadReminderSettings());
  const [permState, setPermState] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermissionState()
  );
  const [newTime, setNewTime] = useState('17:30');
  const [newLabel, setNewLabel] = useState('Chiều · Ôn nhanh 10 từ hay quên');

  useEffect(() => {
    if (!isOpen) return;
    setSettings(loadReminderSettings());
    setPermState(getNotificationPermissionState());
  }, [isOpen]);

  const analysis = useMemo(
    () => analyzeForgettingRisk(words, sprintWords, IDV_ACTIVE_SPRINT.deadlineIso),
    [words, sprintWords]
  );

  const threeDayPlan = useMemo(
    () =>
      buildThreeDaySchedulePlan(
        IDV_ACTIVE_SPRINT.deadlineIso,
        settings.slots,
        IDV_ACTIVE_SPRINT.title
      ),
    [settings.slots]
  );

  const googleCalendarUrl = useMemo(
    () =>
      buildNextGoogleCalendarUrl(
        settings,
        IDV_ACTIVE_SPRINT.title,
        analysis.criticalWords.length > 0 ? analysis.criticalWords : sprintWords
      ),
    [settings, analysis.criticalWords, sprintWords]
  );

  if (!isOpen) return null;

  const updateSettings = (next: ReminderSettings) => {
    setSettings(next);
    saveReminderSettings(next);
  };

  const handleToggleBrowserNotify = async () => {
    if (!settings.browserNotifications) {
      const state = await requestNotificationPermission();
      setPermState(state);
      if (state === 'granted') {
        updateSettings({ ...settings, browserNotifications: true, enabled: true });
        onNotifyToast('success', 'Đã bật thông báo trình duyệt/PWA nhắc học từ vựng!');
      } else if (state === 'unsupported') {
        onNotifyToast(
          'warning',
          'Thiết bị/trình duyệt này chưa hỗ trợ Push Notification. Hãy tải lịch .ics để máy tự đổ chuông.'
        );
      } else {
        onNotifyToast(
          'warning',
          'Bạn chưa cấp quyền Thông báo. Có thể bật lại trong cài đặt trình duyệt hoặc tải file lịch .ics.'
        );
      }
    } else {
      updateSettings({ ...settings, browserNotifications: false });
    }
  };

  const handleTestNotification = async () => {
    let state = getNotificationPermissionState();
    if (state === 'default') {
      state = await requestNotificationPermission();
      setPermState(state);
    }
    if (state === 'granted') {
      const ok = await sendStudyNotification(
        `🔔 Thử nhắc học · ${analysis.headlineVi}`,
        analysis.bodyVi
      );
      if (ok) {
        onNotifyToast('success', 'Đã gửi thông báo thử nghiệm lên thiết bị của bạn.');
        return;
      }
    }
    onNotifyToast('info', `${analysis.headlineVi} — ${analysis.bodyVi}`);
  };

  const handleAddSlot = () => {
    if (!/^\d{2}:\d{2}$/.test(newTime)) return;
    const nextSlots = [
      ...settings.slots,
      {
        id: `slot-${Date.now()}`,
        time: newTime,
        label: newLabel.trim() || 'Ôn tập từ vựng',
        enabled: true,
      },
    ].sort((a, b) => a.time.localeCompare(b.time));
    updateSettings({ ...settings, slots: nextSlots });
    setNewLabel('');
  };

  const handleDownloadIcs = () => {
    downloadSprintIcsCalendar(
      settings,
      IDV_ACTIVE_SPRINT.title,
      IDV_ACTIVE_SPRINT.sessionNumber,
      IDV_ACTIVE_SPRINT.deadlineIso,
      analysis.criticalWords.length > 0 ? analysis.criticalWords : sprintWords
    );
    onNotifyToast(
      'success',
      `Đã tải lịch 3 ngày (.ics) cho Buổi ${IDV_ACTIVE_SPRINT.sessionNumber}. Mở file để thêm vào Lịch điện thoại/máy tính bảng!`
    );
  };

  const badgeClass =
    analysis.level === 'critical'
      ? 'bg-rose-50 border-rose-200 text-rose-900'
      : analysis.level === 'warning'
        ? 'bg-amber-50 border-amber-200 text-amber-900'
        : 'bg-emerald-50 border-emerald-200 text-emerald-900';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Lịch nhắc học & Thông báo mức độ quên"
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5 my-auto animate-fade-up">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600">
              <BellRing className="w-3.5 h-3.5" />
              Nhắc học thông minh · Chu kỳ 3 ngày IDV
            </p>
            <h2 className="text-xl font-extrabold text-slate-900 mt-0.5">
              Thông báo &amp; Lịch nhắc theo mức độ quên
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 1. Current Forgetting Risk */}
        <div className={`p-4 rounded-xl border space-y-2.5 ${badgeClass}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-sm font-extrabold">
                {analysis.level === 'critical' ? (
                  <Flame className="w-4 h-4 text-rose-600" />
                ) : analysis.level === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                )}
                {analysis.headlineVi}
              </div>
              <p className="text-xs opacity-90 leading-relaxed">{analysis.bodyVi}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartFocusedReview();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition whitespace-nowrap shrink-0"
            >
              <Play className="w-3 h-3 fill-white" />
              Ôn ngay bây giờ
            </button>
          </div>

          {analysis.criticalWords.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {analysis.criticalWords.slice(0, 6).map((w) => (
                <span
                  key={w.id}
                  className="px-2 py-0.5 rounded-lg bg-white/80 text-rose-800 text-[11px] font-semibold"
                >
                  {w.term}
                </span>
              ))}
              {analysis.criticalWords.length > 6 && (
                <span className="px-2 py-0.5 rounded-lg bg-white/60 text-rose-700 text-[11px] font-semibold">
                  +{analysis.criticalWords.length - 6} từ khác
                </span>
              )}
            </div>
          )}
        </div>

        {/* 2. Smart Notification Toggles */}
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Bell className="w-4 h-4 text-indigo-600" />
            Cài đặt thông báo tự động
          </h3>

          <div className="grid sm:grid-cols-2 gap-2.5">
            <label className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => updateSettings({ ...settings, enabled: e.target.checked })}
                className="mt-0.5 accent-indigo-600 w-4 h-4"
              />
              <div>
                <div className="text-xs font-bold text-slate-900">Bật nhắc học trong app</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Tự kiểm tra khung giờ nhắc mỗi phút khi mở app.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.adaptiveForgettingAlerts}
                onChange={(e) =>
                  updateSettings({ ...settings, adaptiveForgettingAlerts: e.target.checked })
                }
                className="mt-0.5 accent-indigo-600 w-4 h-4"
              />
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Nhắc thích ứng theo độ quên
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Nhắc mỗi 2h khi nguy cơ quên cao, 4h khi sắp quên (07:00–22:30).
                </div>
              </div>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-100">
            <div>
              <div className="text-xs font-bold text-indigo-900">
                Thông báo trình duyệt / PWA ({permState === 'granted' ? 'Đã cấp quyền' : permState === 'denied' ? 'Bị chặn' : permState === 'unsupported' ? 'Không hỗ trợ' : 'Chưa bật'})
              </div>
              <div className="text-[11px] text-indigo-700/80 mt-0.5">
                Khuyên thêm tải file lịch <strong>.ics</strong> bên dưới để máy đổ chuông kể cả khi đóng app.
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleToggleBrowserNotify()}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                  settings.browserNotifications && permState === 'granted'
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-indigo-600 text-white hover:bg-indigo-700'
                }`}
              >
                {settings.browserNotifications && permState === 'granted' ? 'Đang bật' : 'Bật thông báo'}
              </button>
              <button
                type="button"
                onClick={() => void handleTestNotification()}
                className="px-3 py-1.5 rounded-xl bg-white border border-indigo-200 text-indigo-700 text-xs font-semibold hover:bg-indigo-50 transition"
              >
                Gửi thử
              </button>
            </div>
          </div>
        </div>

        {/* 3. Daily Reminder Slots */}
        <div className="space-y-2.5">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-indigo-600" />
            Khung giờ nhắc học có sẵn hằng ngày
          </h3>

          <div className="space-y-2">
            {settings.slots.map((slot) => (
              <div
                key={slot.id}
                className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200/70"
              >
                <input
                  type="checkbox"
                  checked={slot.enabled}
                  onChange={(e) => {
                    const nextSlots = settings.slots.map((s) =>
                      s.id === slot.id ? { ...s, enabled: e.target.checked } : s
                    );
                    updateSettings({ ...settings, slots: nextSlots });
                  }}
                  className="accent-indigo-600 w-4 h-4 shrink-0"
                  aria-label={`Bật mốc ${slot.time}`}
                />
                <input
                  type="time"
                  value={slot.time}
                  onChange={(e) => {
                    const nextSlots = settings.slots
                      .map((s) => (s.id === slot.id ? { ...s, time: e.target.value } : s))
                      .sort((a, b) => a.time.localeCompare(b.time));
                    updateSettings({ ...settings, slots: nextSlots });
                  }}
                  className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-mono font-bold text-slate-800 shrink-0"
                />
                <input
                  type="text"
                  value={slot.label}
                  onChange={(e) => {
                    const nextSlots = settings.slots.map((s) =>
                      s.id === slot.id ? { ...s, label: e.target.value } : s
                    );
                    updateSettings({ ...settings, slots: nextSlots });
                  }}
                  className="flex-1 min-w-[140px] px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700"
                />
                {settings.slots.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextSlots = settings.slots.filter((s) => s.id !== slot.id);
                      updateSettings({ ...settings, slots: nextSlots });
                    }}
                    aria-label="Xóa khung giờ"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="time"
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono font-bold text-slate-800"
            />
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Tên khung giờ nhắc mới..."
              className="flex-1 min-w-[160px] px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800"
            />
            <button
              type="button"
              onClick={handleAddSlot}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm mốc
            </button>
          </div>
        </div>

        {/* 4. 3-Day Schedule Plan & Calendar Sync */}
        <div className="space-y-3 pt-2 border-t border-slate-100">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-indigo-600" />
            Lộ trình lên lịch sẵn 3 ngày ({IDV_ACTIVE_SPRINT.title})
          </h3>

          <div className="grid sm:grid-cols-3 gap-2.5">
            {threeDayPlan.map((d) => (
              <div
                key={d.dayIndex}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1.5"
              >
                <div className="text-[11px] font-mono font-bold text-indigo-700">{d.dateLabel}</div>
                <div className="text-xs font-extrabold text-slate-900">{d.focusTitle}</div>
                <p className="text-[11px] text-slate-600 leading-relaxed">{d.focusDesc}</p>
                <div className="flex flex-wrap gap-1 pt-1">
                  {d.slots.map((s) => (
                    <span
                      key={s.id}
                      className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono font-bold text-slate-700"
                    >
                      {s.time}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="grid sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadIcs}
              className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition"
            >
              <Download className="w-4 h-4" />
              Tải lịch 3 ngày (.ics — có chuông báo)
            </button>
            <a
              href={googleCalendarUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-white border border-indigo-200 hover:bg-indigo-50 text-indigo-700 text-xs font-bold transition"
            >
              <CalendarPlus className="w-4 h-4" />
              Thêm buổi kế tiếp vào Google Calendar
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
