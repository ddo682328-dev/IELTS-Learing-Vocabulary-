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
  CheckCircle2,
  Sparkles,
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

interface LiveVoicePanelProps {
  mode: 'roleplay' | 'reflex';
  partnerLabel: string;
  systemInstruction: string;
  openingPrompt: string;
  targetWords: string[];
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
  const [elapsedSec, setElapsedSec] = useState<number>(0);

  const clientRef = useRef<GeminiLiveClient | null>(null);
  const detectedEventsRef = useRef<MissionWordUsedEvent[]>([]);
  const responseTimesRef = useRef<number[]>([]);
  const lastAiDoneAtRef = useRef<number>(0);
  const prevStateRef = useRef<LiveConnectionState>('idle');
  const captionsEndRef = useRef<HTMLDivElement>(null);
  const onMissionRef = useRef(onMissionWordDetected);
  onMissionRef.current = onMissionWordDetected;

  const isActive =
    connState === 'connecting' ||
    connState === 'listening' ||
    connState === 'thinking' ||
    connState === 'speaking';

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

  // Clean up Live WebSocket + microphone on unmount
  useEffect(() => {
    return () => {
      clientRef.current?.disconnect();
      clientRef.current = null;
    };
  }, []);

  const startLiveSession = async (overrideVoice?: LiveVoiceName) => {
    const selectedVoice = overrideVoice || voiceName;
    setErrorMsg(null);
    setIsMuted(false);
    setElapsedSec(0);
    setTranscript([]);
    detectedEventsRef.current = [];
    responseTimesRef.current = [];
    lastAiDoneAtRef.current = 0;

    const client = new GeminiLiveClient();
    clientRef.current = client;

    await client.connect({
      voiceName: selectedVoice,
      systemInstruction,
      openingPrompt,
      targetWords,
      onStateChange: (next) => {
        if (prevStateRef.current === 'speaking' && next === 'listening') {
          lastAiDoneAtRef.current = Date.now();
        }
        prevStateRef.current = next;
        setConnState(next);
      },
      onAudioLevel: (lvl) => {
        setAudioLevel(lvl);
      },
      onTranscriptUpdate: (entries) => {
        setTranscript(entries);
      },
      onMissionWordUsed: (evt) => {
        if (lastAiDoneAtRef.current > 0) {
          const latency = Math.min(12000, Math.max(400, Date.now() - lastAiDoneAtRef.current));
          responseTimesRef.current.push(latency);
        }
        detectedEventsRef.current = [...detectedEventsRef.current, evt];
        playSoundEffect('mission');
        setRecentBadge(evt.word);
        window.setTimeout(() => {
          setRecentBadge((cur) => (cur === evt.word ? null : cur));
        }, 2800);
        onMissionRef.current(evt);
      },
      onError: (msg) => {
        setErrorMsg(msg);
      },
      onClose: () => {
        setAudioLevel(0);
      },
    });
  };

  const handleToggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    clientRef.current?.setMuted(nextMuted);
  };

  const handleEndSession = async () => {
    const finalTranscript = clientRef.current?.getTranscript() || transcript;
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
      clientRef.current?.disconnect();
      await startLiveSession(nextVoice);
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

          {/* Live Mission Chime Pill */}
          <AnimatePresence>
            {recentBadge && (
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.94 }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-600 text-white text-xs font-bold shadow-md"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Natural use detected: &ldquo;{recentBadge}&rdquo;</span>
              </motion.div>
            )}
          </AnimatePresence>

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
            <div className="flex items-center justify-center gap-3 flex-wrap">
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
