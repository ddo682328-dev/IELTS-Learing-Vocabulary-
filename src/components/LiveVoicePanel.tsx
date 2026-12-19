import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Captions,
  CaptionsOff,
  Volume2,
  Loader2,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  Lightbulb,
  Gauge,
  SkipForward,
} from 'lucide-react';
import {
  GeminiLiveClient,
  LIVE_VOICE_OPTIONS,
  LiveConnectionState,
  LiveTranscriptEntry,
  LiveVoiceName,
  MissionWordUsedEvent,
} from '../lib/geminiLive';
import { playSoundEffect } from '../utils/speech';

export interface LiveSessionEndPayload {
  transcript: LiveTranscriptEntry[];
  detectedEvents: MissionWordUsedEvent[];
  responseTimesMs: number[];
}

export interface RemainingTargetInfo {
  term: string;
  meaningVi?: string;
  collocation?: string;
}

interface LiveVoicePanelProps {
  mode: 'roleplay' | 'reflex';
  partnerLabel: string;
  systemInstruction: string;
  openingPrompt: string;
  targetWords: string[];
  completedWords?: string[];
  remainingWords?: RemainingTargetInfo[];
  autoNudgeSeconds?: number;
  defaultCaptionsOn: boolean;
  isGeneratingFeedback?: boolean;
  onMissionWordDetected: (event: MissionWordUsedEvent) => void;
  onEndSession: (payload: LiveSessionEndPayload) => Promise<void> | void;
}

const WAVE_BAR_COUNT = 13;
const BAR_WEIGHTS = [0.35, 0.55, 0.72, 0.88, 0.96, 1.0, 0.92, 1.0, 0.96, 0.88, 0.72, 0.55, 0.35];

export const LiveVoicePanel: React.FC<LiveVoicePanelProps> = ({
  mode,
  partnerLabel,
  systemInstruction,
  openingPrompt,
  targetWords,
  completedWords = [],
  remainingWords = [],
  autoNudgeSeconds,
  defaultCaptionsOn,
  isGeneratingFeedback = false,
  onMissionWordDetected,
  onEndSession,
}) => {
  const [connState, setConnState] = useState<LiveConnectionState>('idle');
  const [voiceName, setVoiceName] = useState<LiveVoiceName>('Aoede');
  const [captionsOn, setCaptionsOn] = useState<boolean>(defaultCaptionsOn);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [transcript, setTranscript] = useState<LiveTranscriptEntry[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recentBadge, setRecentBadge] = useState<string | null>(null);
  const [retryBadge, setRetryBadge] = useState<string | null>(null);
  const [nudgeNotice, setNudgeNotice] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number>(0);

  const clientRef = useRef<GeminiLiveClient | null>(null);
  const detectedEventsRef = useRef<MissionWordUsedEvent[]>([]);
  const responseTimesRef = useRef<number[]>([]);
  const transcriptRef = useRef<LiveTranscriptEntry[]>([]);
  const prevStateRef = useRef<LiveConnectionState>('idle');
  const captionsEndRef = useRef<HTMLDivElement>(null);
  const onMissionRef = useRef(onMissionWordDetected);
  onMissionRef.current = onMissionWordDetected;
  const badgeTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const nudgeNoticeTimerRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const nudgeSentForTurnRef = useRef<boolean>(false);
  const intentionalDisconnectRef = useRef<boolean>(false);

  const effectiveAutoNudgeSec = autoNudgeSeconds ?? (mode === 'reflex' ? 7 : 0);
  const completedCount = completedWords.length;
  const allTargetsDone = targetWords.length > 0 && completedCount >= targetWords.length;
  const remainingRef = useRef(remainingWords);
  remainingRef.current = remainingWords;
  const completedRef = useRef(completedWords);
  completedRef.current = completedWords;
  const connStateRef = useRef<LiveConnectionState>(connState);
  connStateRef.current = connState;
  const isMutedRef = useRef<boolean>(isMuted);
  isMutedRef.current = isMuted;
  const isGeneratingRef = useRef<boolean>(isGeneratingFeedback);
  isGeneratingRef.current = isGeneratingFeedback;
  const allTargetsDoneRef = useRef<boolean>(allTargetsDone);
  allTargetsDoneRef.current = allTargetsDone;

  const isActive =
    connState === 'connecting' ||
    connState === 'listening' ||
    connState === 'thinking' ||
    connState === 'speaking';

  const clearSilenceTimer = () => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  };

  const scheduleSilenceTimer = () => {
    clearSilenceTimer();
    if (
      effectiveAutoNudgeSec <= 0 ||
      connStateRef.current !== 'listening' ||
      isMutedRef.current ||
      isGeneratingRef.current ||
      allTargetsDoneRef.current ||
      nudgeSentForTurnRef.current
    ) {
      return;
    }

    silenceTimerRef.current = window.setTimeout(() => {
      silenceTimerRef.current = null;
      if (
        nudgeSentForTurnRef.current ||
        connStateRef.current !== 'listening' ||
        isMutedRef.current ||
        isGeneratingRef.current ||
        allTargetsDoneRef.current
      ) {
        return;
      }
      const nextTarget = remainingRef.current[0];
      if (!nextTarget || !clientRef.current) return;
      const sent = clientRef.current.sendCoachingPrompt(
        mode === 'reflex'
          ? `[Coach system hint: the learner paused silently for ${effectiveAutoNudgeSec}s. Give one ultra-short encouraging hint or collocation clue (1 sentence) for "${nextTarget.term}"${nextTarget.meaningVi ? ` (${nextTarget.meaningVi})` : ''} without giving the full answer sentence.]`
          : `[Coach system hint: the learner paused for ${effectiveAutoNudgeSec}s. Gently re-phrase your last line in 1 short sentence to keep the conversation moving naturally.]`
      );
      if (sent) {
        nudgeSentForTurnRef.current = true;
        showNudgeNotice('Coach sent a gentle hint');
      }
    }, effectiveAutoNudgeSec * 1000);
  };

  const showNudgeNotice = (text: string) => {
    setNudgeNotice(text);
    if (nudgeNoticeTimerRef.current !== null) {
      window.clearTimeout(nudgeNoticeTimerRef.current);
    }
    nudgeNoticeTimerRef.current = window.setTimeout(() => {
      setNudgeNotice(null);
      nudgeNoticeTimerRef.current = null;
    }, 2800);
  };

  // Keep elapsed session timer
  useEffect(() => {
    if (!isActive || connState === 'connecting') return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isActive, connState]);

  // Auto-scroll live captions
  useEffect(() => {
    if (captionsOn) {
      captionsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [transcript, captionsOn]);

  // Auto-nudge after silence during Reflex Listening turns
  useEffect(() => {
    scheduleSilenceTimer();
    return clearSilenceTimer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connState, isMuted, isGeneratingFeedback, allTargetsDone, effectiveAutoNudgeSec, mode]);

  // Clean up Live WebSocket + timers + microphone on unmount
  useEffect(() => {
    return () => {
      intentionalDisconnectRef.current = true;
      clearSilenceTimer();
      if (badgeTimerRef.current !== null) window.clearTimeout(badgeTimerRef.current);
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
      if (nudgeNoticeTimerRef.current !== null) window.clearTimeout(nudgeNoticeTimerRef.current);
      clientRef.current?.disconnect();
      clientRef.current = null;
    };
  }, []);

  const buildResumeContext = (entries: LiveTranscriptEntry[]): string => {
    const recent = entries
      .slice(-6)
      .map((e) => `${e.sender === 'ai' ? partnerLabel : 'Learner'}: ${e.text.slice(0, 180)}`)
      .join('\n');
    const doneList = completedRef.current.length > 0 ? completedRef.current.join(', ') : 'none yet';
    const leftList = remainingRef.current.map((w) => w.term).join(', ') || 'all completed';
    return `[System note: The learner switched voice to continue the ongoing session seamlessly. Do NOT repeat your opening greeting.
Recent transcript:
${recent}
Already used naturally: ${doneList}.
Remaining targets: ${leftList}.
Acknowledge naturally in 1 short sentence and continue right from where you left off.]`;
  };

  const startLiveSession = async (overrideVoice?: LiveVoiceName, preserveHistory = false) => {
    const selectedVoice = overrideVoice || voiceName;
    const preservedTranscript = preserveHistory ? [...transcriptRef.current] : [];

    if (clientRef.current) {
      intentionalDisconnectRef.current = true;
      clientRef.current.disconnect();
      clientRef.current = null;
    }

    intentionalDisconnectRef.current = false;
    setErrorMsg(null);
    setIsMuted(false);
    nudgeSentForTurnRef.current = false;

    if (!preserveHistory) {
      setElapsedSec(0);
      setTranscript([]);
      transcriptRef.current = [];
      detectedEventsRef.current = [];
      responseTimesRef.current = [];
    }

    const client = new GeminiLiveClient();
    clientRef.current = client;

    await client.connect({
      voiceName: selectedVoice,
      systemInstruction,
      openingPrompt,
      initialTranscript: preserveHistory ? preservedTranscript : undefined,
      resumeContext:
        preserveHistory && preservedTranscript.length > 0
          ? buildResumeContext(preservedTranscript)
          : undefined,
      targetWords,
      onStateChange: (next) => {
        if (clientRef.current !== client) return;
        if (prevStateRef.current === 'speaking' && next === 'listening') {
          nudgeSentForTurnRef.current = false;
        }
        prevStateRef.current = next;
        setConnState(next);
      },
      onAudioLevel: (lvl) => {
        if (clientRef.current !== client) return;
        setAudioLevel(lvl);
      },
      onTranscriptUpdate: (entries) => {
        if (clientRef.current !== client) return;
        transcriptRef.current = entries;
        setTranscript(entries);
      },
      onUserSpeechActivity: () => {
        if (clientRef.current !== client) return;
        nudgeSentForTurnRef.current = false;
        scheduleSilenceTimer();
      },
      onUserSpeechLatency: (latencyMs) => {
        if (clientRef.current !== client) return;
        responseTimesRef.current.push(latencyMs);
      },
      onMissionWordUsed: (evt) => {
        if (clientRef.current !== client) return;
        detectedEventsRef.current = [...detectedEventsRef.current, evt];

        if (evt.isNatural) {
          playSoundEffect('mission');
          setRetryBadge(null);
          setRecentBadge(evt.word);
          if (badgeTimerRef.current !== null) window.clearTimeout(badgeTimerRef.current);
          badgeTimerRef.current = window.setTimeout(() => {
            setRecentBadge((cur) => (cur === evt.word ? null : cur));
            badgeTimerRef.current = null;
          }, 2800);
          onMissionRef.current(evt);
        } else {
          // Do not celebrate or mark complete when Gemini flags usage as unnatural
          setRetryBadge(evt.word);
          if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
          retryTimerRef.current = window.setTimeout(() => {
            setRetryBadge((cur) => (cur === evt.word ? null : cur));
            retryTimerRef.current = null;
          }, 3600);
        }
      },
      onError: (msg) => {
        if (clientRef.current !== client) return;
        setErrorMsg(msg);
      },
      onClose: (reason) => {
        if (clientRef.current !== client) return;
        setAudioLevel(0);
        if (!intentionalDisconnectRef.current && reason) {
          setErrorMsg(`Live session closed: ${reason}`);
        }
      },
    });
  };

  const handleToggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (nextMuted) clearSilenceTimer();
    clientRef.current?.setMuted(nextMuted);
  };

  const handleCoachingAction = (action: 'hint' | 'slower' | 'skip') => {
    if (!clientRef.current || !isActive || connState === 'connecting') return;
    clearSilenceTimer();
    nudgeSentForTurnRef.current = true;
    const nextTarget = remainingRef.current[0];

    if (action === 'hint') {
      const targetClause = nextTarget
        ? `for "${nextTarget.term}"${nextTarget.collocation ? ` (collocation idea: "${nextTarget.collocation}")` : ''}`
        : 'to continue the conversation naturally';
      if (
        clientRef.current.sendCoachingPrompt(
          `[Learner clicked Hint: Give ONE short, encouraging hint or phrase starter (1 sentence) ${targetClause} without giving away a full script.]`
        )
      ) {
        showNudgeNotice(nextTarget ? `Hint requested for "${nextTarget.term}"` : 'Hint requested');
      }
      return;
    }

    if (action === 'slower') {
      if (
        clientRef.current.sendCoachingPrompt(
          '[Learner clicked Slower: Repeat your previous question or line more slowly, clearly, and concisely in 1 short sentence.]'
        )
      ) {
        showNudgeNotice('Asked coach to repeat more slowly');
      }
      return;
    }

    // skip / next unused word in reflex mode
    const skipTarget = remainingRef.current[1] || remainingRef.current[0];
    if (
      clientRef.current.sendCoachingPrompt(
        skipTarget
          ? `[Learner clicked Next Word: Smoothly skip the previous cue and immediately give a quick real-life situational cue for "${skipTarget.term}" without saying the exact answer.]`
          : '[Learner clicked Next Word: Move smoothly to wrap up the drill with one quick encouraging sentence.]'
      )
    ) {
      showNudgeNotice(skipTarget ? `Moving to "${skipTarget.term}"` : 'Wrapping up drill');
    }
  };

  const handleEndSession = async () => {
    intentionalDisconnectRef.current = true;
    clearSilenceTimer();
    const finalTranscript = clientRef.current?.getTranscript() || transcriptRef.current;
    clientRef.current?.disconnect();
    clientRef.current = null;
    setConnState('idle');
    setAudioLevel(0);
    setIsMuted(false);

    await onEndSession({
      transcript: finalTranscript,
      detectedEvents: [...detectedEventsRef.current],
      responseTimesMs: [...responseTimesRef.current],
    });
  };

  const handleVoiceChange = async (nextVoice: LiveVoiceName) => {
    setVoiceName(nextVoice);
    if (isActive) {
      intentionalDisconnectRef.current = true;
      clearSilenceTimer();
      const snapshot = clientRef.current?.getTranscript() || transcriptRef.current;
      transcriptRef.current = snapshot;
      clientRef.current?.disconnect();
      await startLiveSession(nextVoice, true);
    }
  };

  const formatDuration = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const statusMeta: Record<
    LiveConnectionState,
    { label: string; sub: string; dotClass: string; barClass: string; bgTint: string }
  > = {
    idle: {
      label: 'Ready for Live Voice',
      sub: 'Real-time 2-way voice with natural barge-in',
      dotClass: 'bg-slate-400',
      barClass: 'bg-indigo-300',
      bgTint: 'from-indigo-50/70 via-white to-sky-50/60',
    },
    connecting: {
      label: 'Connecting...',
      sub: 'Opening Gemini Live audio stream',
      dotClass: 'bg-indigo-500 animate-pulse',
      barClass: 'bg-indigo-400',
      bgTint: 'from-indigo-50/80 via-white to-indigo-50/60',
    },
    listening: {
      label: isMuted ? 'Mic Paused' : 'Listening',
      sub: isMuted
        ? 'Tap Resume Mic to continue speaking'
        : 'Speak naturally — you can interrupt anytime',
      dotClass: isMuted ? 'bg-slate-400' : 'bg-emerald-500 animate-pulse',
      barClass: isMuted ? 'bg-slate-300' : 'bg-emerald-500',
      bgTint: isMuted
        ? 'from-slate-50 via-white to-slate-50'
        : 'from-emerald-50/70 via-white to-teal-50/50',
    },
    thinking: {
      label: 'Thinking',
      sub: `${partnerLabel} is responding...`,
      dotClass: 'bg-amber-500 animate-pulse',
      barClass: 'bg-amber-400',
      bgTint: 'from-amber-50/70 via-white to-indigo-50/50',
    },
    speaking: {
      label: 'Speaking',
      sub: `${partnerLabel} is talking · speak to barge in`,
      dotClass: 'bg-sky-500 animate-pulse',
      barClass: 'bg-indigo-500',
      bgTint: 'from-sky-50/80 via-white to-indigo-50/70',
    },
    error: {
      label: 'Connection Issue',
      sub: 'Check microphone access or API key and retry',
      dotClass: 'bg-rose-500',
      barClass: 'bg-rose-400',
      bgTint: 'from-rose-50/70 via-white to-slate-50',
    },
  };

  const currentMeta = statusMeta[connState];

  return (
    <div className="space-y-4">
      {/* Main Live Voice Stage Card */}
      <div
        className={`surface-card overflow-hidden bg-gradient-to-br ${currentMeta.bgTint} p-5 sm:p-6 space-y-5 transition-colors duration-300`}
      >
        {/* Top Controls Row: Status + Voice Selector + Captions Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${currentMeta.dotClass}`} />
            <div>
              <div className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <span>{currentMeta.label}</span>
                {isActive && connState !== 'connecting' && (
                  <span className="text-xs font-mono tabular-nums text-slate-400 font-semibold">
                    {formatDuration(elapsedSec)}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">{currentMeta.sub}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Voice Selector */}
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/90 text-xs font-semibold text-slate-700 shadow-xs">
              <Volume2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span className="sr-only">AI Voice</span>
              <select
                value={voiceName}
                onChange={(e) => handleVoiceChange(e.target.value as LiveVoiceName)}
                disabled={isGeneratingFeedback || connState === 'connecting'}
                className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none cursor-pointer pr-1"
              >
                {LIVE_VOICE_OPTIONS.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.label} · {v.tone.split('·')[0].trim()}
                  </option>
                ))}
              </select>
            </label>

            {/* Captions Toggle */}
            <button
              type="button"
              onClick={() => setCaptionsOn((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition shadow-xs ${
                captionsOn
                  ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                  : 'bg-white/90 text-slate-600 hover:bg-slate-100'
              }`}
              title={captionsOn ? 'Hide live captions' : 'Show live captions'}
            >
              {captionsOn ? (
                <>
                  <Captions className="w-3.5 h-3.5" />
                  <span>Captions On</span>
                </>
              ) : (
                <>
                  <CaptionsOff className="w-3.5 h-3.5" />
                  <span>Captions Off</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Center Animated Audio Waveform */}
        <div className="py-5 flex flex-col items-center justify-center gap-4">
          <div
            className="h-20 flex items-center justify-center gap-1.5 sm:gap-2 px-4"
            aria-label={`Audio visualizer: ${currentMeta.label}`}
          >
            {BAR_WEIGHTS.slice(0, WAVE_BAR_COUNT).map((weight, idx) => {
              let targetHeight = 12;
              if (connState === 'listening' && !isMuted) {
                targetHeight = Math.max(12, Math.min(72, 14 + audioLevel * 62 * weight));
              } else if (connState === 'speaking') {
                targetHeight = Math.max(16, Math.min(76, 18 + Math.max(0.22, audioLevel) * 60 * weight));
              } else if (connState === 'thinking' || connState === 'connecting') {
                targetHeight = 16 + weight * 22;
              }

              return (
                <motion.span
                  key={idx}
                  className={`w-1.5 sm:w-2 rounded-full ${currentMeta.barClass}`}
                  animate={
                    connState === 'thinking' || connState === 'connecting'
                      ? {
                          height: [12, targetHeight, 12],
                          opacity: [0.45, 1, 0.45],
                        }
                      : {
                          height: targetHeight,
                          opacity: connState === 'idle' || isMuted ? 0.35 : 0.95,
                        }
                  }
                  transition={
                    connState === 'thinking' || connState === 'connecting'
                      ? {
                          duration: 0.9,
                          repeat: Infinity,
                          delay: idx * 0.06,
                          ease: 'easeInOut',
                        }
                      : {
                          type: 'spring',
                          stiffness: 320,
                          damping: 22,
                        }
                  }
                />
              );
            })}
          </div>

          {/* Live Mission Chime / Retry Coaching / Nudge Pills */}
          <AnimatePresence>
            {recentBadge && (
              <motion.div
                key={`ok-${recentBadge}`}
                initial={{ opacity: 0, y: 8, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.94 }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-600 text-white text-xs font-bold shadow-md"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Natural use detected: &ldquo;{recentBadge}&rdquo;</span>
              </motion.div>
            )}
            {!recentBadge && retryBadge && (
              <motion.div
                key={`retry-${retryBadge}`}
                initial={{ opacity: 0, y: 8, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.94 }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold shadow-sm"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                <span>Try using &ldquo;{retryBadge}&rdquo; more naturally in context</span>
              </motion.div>
            )}
            {!recentBadge && !retryBadge && nudgeNotice && (
              <motion.div
                key={`nudge-${nudgeNotice}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-semibold"
              >
                <Lightbulb className="w-3.5 h-3.5" />
                <span>{nudgeNotice}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 100% Targets Completed Banner */}
          {isActive && allTargetsDone && !isGeneratingFeedback && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              className="w-full max-w-md px-4 py-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3 text-xs"
            >
              <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                All {targetWords.length} targets completed!
              </span>
              <button
                type="button"
                onClick={handleEndSession}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold whitespace-nowrap transition"
              >
                Finish &amp; Review
              </button>
            </motion.div>
          )}

          {/* Primary Action Controls */}
          {isGeneratingFeedback ? (
            <div className="inline-flex items-center gap-2.5 px-5 py-3 rounded-xl bg-indigo-50 text-indigo-800 text-xs font-bold">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              <span>Analyzing transcript for IELTS fluency &amp; native phrasing...</span>
            </div>
          ) : !isActive ? (
            <button
              type="button"
              onClick={() => startLiveSession()}
              className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md shadow-indigo-600/20 transition active:scale-[0.98]"
            >
              <Radio className="w-4 h-4" />
              <span>
                {mode === 'reflex' ? 'Start Live Voice Reflex' : 'Start Live Voice Conversation'}
              </span>
            </button>
          ) : (
            <div className="flex flex-col items-center gap-2.5 w-full">
              <div className="flex items-center justify-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={handleToggleMute}
                  disabled={connState === 'connecting'}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition shadow-xs ${
                    isMuted
                      ? 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                      : 'bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {isMuted ? (
                    <>
                      <MicOff className="w-4 h-4 text-amber-700" />
                      <span>Resume Mic</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-4 h-4 text-emerald-600" />
                      <span>Mute / Pause</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleEndSession}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition active:scale-[0.98]"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>End Session &amp; Review</span>
                </button>
              </div>

              {/* Micro-Coaching Scaffolding Controls */}
              {connState !== 'connecting' && (
                <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
                  <button
                    type="button"
                    onClick={() => handleCoachingAction('hint')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/85 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 text-[11px] font-semibold shadow-xs transition"
                  >
                    <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                    <span>Hint</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCoachingAction('slower')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/85 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 text-[11px] font-semibold shadow-xs transition"
                  >
                    <Gauge className="w-3.5 h-3.5 text-sky-500" />
                    <span>Slower</span>
                  </button>
                  {mode === 'reflex' && remainingWords.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleCoachingAction('skip')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/85 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 text-[11px] font-semibold shadow-xs transition"
                    >
                      <SkipForward className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Next Word</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Error Alert */}
      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-rose-50 text-rose-800 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Rolling Live Captions (Toggleable) */}
      {captionsOn ? (
        <div className="surface-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
              Live Captions
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {transcript.length} {transcript.length === 1 ? 'turn' : 'turns'}
            </span>
          </div>

          <div className="max-h-56 overflow-y-auto space-y-2.5 pr-1">
            {transcript.length === 0 ? (
              <p className="text-xs text-slate-400 py-5 text-center">
                {isActive
                  ? 'Listening for live speech... captions appear here in real time.'
                  : 'Start Live Voice above to see real-time input & AI captions.'}
              </p>
            ) : (
              transcript.map((entry) => {
                const isAi = entry.sender === 'ai';
                return (
                  <motion.div
                    key={entry.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`flex ${isAi ? 'justify-start' : 'justify-end'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed ${
                        isAi
                          ? 'bg-slate-100/90 text-slate-800 rounded-tl-sm'
                          : 'bg-indigo-600 text-white rounded-tr-sm'
                      }`}
                    >
                      <span className="block text-[10px] font-bold opacity-70 mb-0.5">
                        {isAi ? partnerLabel : 'You'}
                      </span>
                      {entry.text}
                    </div>
                  </motion.div>
                );
              })
            )}
            <div ref={captionsEndRef} />
          </div>
        </div>
      ) : (
        <div className="surface-card px-4 py-3 flex items-center justify-between gap-2 text-xs text-slate-500">
          <span className="flex items-center gap-2">
            <CaptionsOff className="w-4 h-4 text-indigo-500 shrink-0" />
            Pure Listening Reflex mode — captions hidden while you practice.
          </span>
          <button
            type="button"
            onClick={() => setCaptionsOn(true)}
            className="text-xs font-bold text-indigo-600 hover:text-indigo-800 whitespace-nowrap"
          >
            Show Captions
          </button>
        </div>
      )}
    </div>
  );
};
