import {
  Behavior,
  FunctionDeclaration,
  GoogleGenAI,
  InteractionStatus,
  LiveServerMessage,
  Modality,
  Session,
  Type,
} from '@google/genai';

export type LiveVoiceName = 'Puck' | 'Aoede' | 'Charon' | 'Kore' | 'Zephyr' | 'Fenrir';

export const LIVE_VOICE_OPTIONS: Array<{
  name: LiveVoiceName;
  label: string;
  tone: string;
}> = [
  { name: 'Aoede', label: 'Aoede', tone: 'Warm · Clear IELTS Examiner' },
  { name: 'Puck', label: 'Puck', tone: 'Upbeat · Conversational' },
  { name: 'Charon', label: 'Charon', tone: 'Calm · Deep & Measured' },
  { name: 'Kore', label: 'Kore', tone: 'Crisp · Bright & Articulated' },
  { name: 'Zephyr', label: 'Zephyr', tone: 'Smooth · Natural Everyday' },
  { name: 'Fenrir', label: 'Fenrir', tone: 'Confident · Workplace Tone' },
];

export type LiveConnectionState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error';

export interface LiveTranscriptEntry {
  id: string;
  sender: 'ai' | 'user';
  text: string;
  timestamp: number;
}

export interface MissionWordUsedEvent {
  word: string;
  userSentence: string;
  isNatural: boolean;
  timestamp: number;
}

export interface LiveSessionOptions {
  voiceName: LiveVoiceName;
  systemInstruction: string;
  openingPrompt?: string;
  initialTranscript?: LiveTranscriptEntry[];
  resumeContext?: string;
  targetWords: string[];
  model?: string;
  onStateChange: (state: LiveConnectionState) => void;
  onAudioLevel?: (level: number, source: 'mic' | 'ai') => void;
  onTranscriptUpdate: (entries: LiveTranscriptEntry[]) => void;
  onMissionWordUsed: (event: MissionWordUsedEvent) => void;
  onUserSpeechLatency?: (latencyMs: number) => void;
  onUserSpeechActivity?: () => void;
  onError: (message: string) => void;
  onClose?: (reason?: string) => void;
}

const INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;
const PLAYBACK_IDLE_DEBOUNCE_MS = 180;

// Inline AudioWorkletProcessor keeps mic capture off the main UI thread so
// React animations and live caption updates never stall 16kHz PCM streaming.
const PCM_WORKLET_SOURCE = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
    this._sampleCount = 0;
    this._targetChunkSize = Math.max(512, Math.round(sampleRate * 0.1));
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) return true;
    const channel = input[0];
    const copy = new Float32Array(channel.length);
    copy.set(channel);
    this._buffer.push(copy);
    this._sampleCount += copy.length;
    if (this._sampleCount >= this._targetChunkSize) {
      const merged = new Float32Array(this._sampleCount);
      let offset = 0;
      for (let i = 0; i < this._buffer.length; i++) {
        merged.set(this._buffer[i], offset);
        offset += this._buffer[i].length;
      }
      this._buffer = [];
      this._sampleCount = 0;
      this.port.postMessage(merged, [merged.buffer]);
    }
    return true;
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
`;

const DEFAULT_LIVE_MODEL = 'gemini-4-live';

let cachedLiveAi: GoogleGenAI | null = null;
let cachedLiveApiKey = '';

export function getConfiguredLiveModel(): string {
  const configured = (import.meta.env.VITE_GEMINI_LIVE_MODEL || '').trim();
  return configured || DEFAULT_LIVE_MODEL;
}

function resolveLiveApiKey(): string {
  const viteKey = (import.meta.env.VITE_GEMINI_API_KEY || '').trim();
  if (viteKey && !viteKey.startsWith('MY_')) {
    return viteKey;
  }
  const previewKey = (process.env.GEMINI_API_KEY || '').trim();
  if (previewKey && !previewKey.startsWith('MY_')) {
    return previewKey;
  }
  return '';
}

/**
 * Returns a module-scope browser GoogleGenAI client configured for Live API (v1beta)
 * reading the API key directly from import.meta.env.VITE_GEMINI_API_KEY
 * (with AI Studio preview fallback to process.env.GEMINI_API_KEY).
 */
function getLiveAiClient(): GoogleGenAI {
  const apiKey = resolveLiveApiKey();
  if (!apiKey) {
    throw new Error(
      'Gemini API key not found. Set VITE_GEMINI_API_KEY in your environment variables (e.g., Vercel Project Settings) or GEMINI_API_KEY in AI Studio Secrets.'
    );
  }
  if (!cachedLiveAi || cachedLiveApiKey !== apiKey) {
    // Live API (BidiGenerateContent) is v1beta-only; SDK 3.x defaults to v1.
    cachedLiveAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
    });
    cachedLiveApiKey = apiKey;
  }
  return cachedLiveAi;
}

/**
 * Linear resampler from browser mic sampleRate (e.g. 44.1kHz or 48kHz) down to 16kHz mono.
 */
function downsampleFloat32(
  input: Float32Array,
  sourceRate: number,
  targetRate: number
): Float32Array {
  if (sourceRate === targetRate) return input;
  const ratio = sourceRate / targetRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const result = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const nextIdx = Math.min(idx + 1, input.length - 1);
    const frac = pos - idx;
    result[i] = input[idx] * (1 - frac) + input[nextIdx] * frac;
  }
  return result;
}

/**
 * Encodes Float32 [-1, 1] mono samples into 16-bit signed PCM little-endian Base64.
 */
function float32ToPcm16Base64(samples: Float32Array): string {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Decodes Base64 16-bit signed PCM little-endian bytes into Float32 [-1, 1] samples.
 */
function pcm16Base64ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const byteLength = binary.length;
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 4.5);
}

const MARK_TARGET_WORD_TOOL: FunctionDeclaration = {
  name: 'mark_target_word_used',
  description:
    'Call this non-blocking tool immediately whenever the learner naturally speaks one of the active target vocabulary chunks or IELTS idioms in conversation.',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      word: {
        type: Type.STRING,
        description: 'The exact target word/chunk from the active mission list that the user spoke.',
      },
      userSentence: {
        type: Type.STRING,
        description: 'The sentence or phrase the user spoke containing the target word.',
      },
      isNatural: {
        type: Type.BOOLEAN,
        description: 'True if the word was used naturally and accurately in context.',
      },
    },
    required: ['word', 'userSentence', 'isNatural'],
  },
};

export class GeminiLiveClient {
  private sessionPromise: Promise<Session> | null = null;
  private activeSession: Session | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private workletBlobUrl: string | null = null;
  private silentGainNode: GainNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private outputAnalyserBuffer: Float32Array<ArrayBuffer> | null = null;
  private outputMeterRaf: number | null = null;
  private playbackIdleTimer: number | null = null;

  private activePlaybackNodes = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private isMuted = false;
  private isClosed = false;
  private currentState: LiveConnectionState = 'idle';
  private transcript: LiveTranscriptEntry[] = [];
  private options: LiveSessionOptions | null = null;
  private lastAiSpeechEndedAt = 0;
  private awaitingUserFirstSpeech = false;
  private lifecycleListenersAttached = false;

  private boundPageHide = () => {
    this.disconnect();
  };

  private boundVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible' && !this.isClosed) {
      if (this.inputCtx && (this.inputCtx.state === 'suspended' || (this.inputCtx.state as string) === 'interrupted')) {
        this.inputCtx.resume().catch(() => {});
      }
      if (this.outputCtx && (this.outputCtx.state === 'suspended' || (this.outputCtx.state as string) === 'interrupted')) {
        this.outputCtx.resume().catch(() => {});
      }
    }
  };

  private attachLifecycleListeners(): void {
    if (this.lifecycleListenersAttached || typeof window === 'undefined') return;
    window.addEventListener('pagehide', this.boundPageHide);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.boundVisibilityChange);
    }
    this.lifecycleListenersAttached = true;
  }

  private detachLifecycleListeners(): void {
    if (!this.lifecycleListenersAttached || typeof window === 'undefined') return;
    window.removeEventListener('pagehide', this.boundPageHide);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.boundVisibilityChange);
    }
    this.lifecycleListenersAttached = false;
  }

  async connect(options: LiveSessionOptions): Promise<void> {
    this.disconnect();
    this.isClosed = false;
    this.isMuted = false;
    this.transcript = options.initialTranscript
      ? options.initialTranscript.map((e) => ({ ...e }))
      : [];
    this.options = options;
    this.lastAiSpeechEndedAt = 0;
    this.awaitingUserFirstSpeech = false;
    this.setState('connecting');
    this.attachLifecycleListeners();

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }

    try {
      const liveAi = getLiveAiClient();

      // Prepare Web Audio contexts inside the user gesture call stack.
      // Keep inputCtx at native hardware rate so Safari/Firefox never throw NotSupportedError
      // when connecting a 44.1kHz/48kHz mic stream; forwardMicFrame downsamples to 16kHz PCM.
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.inputCtx = new AudioCtx();
      try {
        this.outputCtx = new AudioCtx({ sampleRate: OUTPUT_SAMPLE_RATE });
      } catch {
        this.outputCtx = new AudioCtx();
      }

      if (this.inputCtx.state === 'suspended') {
        await this.inputCtx.resume();
      }
      if (this.outputCtx.state === 'suspended') {
        await this.outputCtx.resume();
      }
      if (this.isClosed) {
        this.cleanupAudioOnly();
        return;
      }

      // AnalyserNode syncs the AI waveform to actual speaker output rather than chunk arrival
      this.outputAnalyser = this.outputCtx.createAnalyser();
      this.outputAnalyser.fftSize = 256;
      this.outputAnalyser.smoothingTimeConstant = 0.65;
      this.outputAnalyser.connect(this.outputCtx.destination);
      this.outputAnalyserBuffer = new Float32Array(new ArrayBuffer(this.outputAnalyser.fftSize * 4));

      // Request microphone stream
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (this.isClosed) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        this.cleanupAudioOnly();
        return;
      }
      this.mediaStream = stream;

      const model = options.model || getConfiguredLiveModel();

      const sessionPromise = liveAi.live.connect({
        model,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: options.voiceName,
              },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations: [MARK_TARGET_WORD_TOOL] }],
          systemInstruction: options.systemInstruction,
        },
        callbacks: {
          onopen: () => {
            if (!this.isClosed) {
              this.setState('listening');
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (!this.isClosed) {
              this.handleServerMessage(message);
            }
          },
          onerror: (event: ErrorEvent) => {
            if (!this.isClosed) {
              const msg = event?.message || 'Live voice connection encountered an error.';
              this.setState('error');
              this.options?.onError(msg);
            }
          },
          onclose: (event: CloseEvent) => {
            if (!this.isClosed) {
              this.cleanupAudioOnly();
              this.activeSession = null;
              this.sessionPromise = null;
              this.setState('idle');
              this.options?.onClose?.(event?.reason || undefined);
            }
          },
        },
      });

      this.sessionPromise = sessionPromise;
      const session = await sessionPromise;
      if (this.isClosed) {
        session.close();
        return;
      }
      this.activeSession = session;

      await this.startMicrophoneCapture();
      if (this.isClosed) {
        this.disconnect();
        return;
      }

      // Prompt the AI coach/partner to open or seamlessly resume after a voice switch
      const promptToSend = options.resumeContext || options.openingPrompt;
      if (promptToSend) {
        this.setState('thinking');
        session.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: promptToSend }] }],
          turnComplete: true,
        });
      }
    } catch (err: unknown) {
      if (this.isClosed) {
        this.cleanupAudioOnly();
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Could not start Gemini Live voice session. Please check microphone permissions and API key.';
      this.disconnect();
      this.setState('error');
      options.onError(message);
    }
  }

  private forwardMicFrame(rawChannel: Float32Array, nativeRate: number): void {
    if (this.isClosed || this.isMuted || !this.sessionPromise) return;

    const rms = computeRms(rawChannel);
    if (this.currentState !== 'speaking') {
      this.options?.onAudioLevel?.(rms, 'mic');
    }

    const pcm16k = downsampleFloat32(rawChannel, nativeRate, INPUT_SAMPLE_RATE);
    const base64Audio = float32ToPcm16Base64(pcm16k);

    if (this.activeSession) {
      try {
        this.activeSession.sendRealtimeInput({
          audio: {
            data: base64Audio,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } catch {
        // Ignore send errors during teardown
      }
      return;
    }

    this.sessionPromise
      ?.then((session) => {
        if (!this.isClosed && !this.isMuted) {
          session.sendRealtimeInput({
            audio: {
              data: base64Audio,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        }
      })
      .catch(() => {
        // Ignore send errors during teardown
      });
  }

  private async startMicrophoneCapture(): Promise<void> {
    if (!this.inputCtx || !this.mediaStream) return;

    const source = this.inputCtx.createMediaStreamSource(this.mediaStream);
    const silentGain = this.inputCtx.createGain();
    silentGain.gain.value = 0;
    const nativeRate = this.inputCtx.sampleRate;

    this.sourceNode = source;
    this.silentGainNode = silentGain;

    // Prefer AudioWorkletNode (off-main-thread); fall back gracefully if unavailable
    if (
      typeof AudioWorkletNode !== 'undefined' &&
      this.inputCtx.audioWorklet &&
      typeof Blob !== 'undefined' &&
      typeof URL !== 'undefined'
    ) {
      let blobUrl: string | null = null;
      try {
        blobUrl = URL.createObjectURL(
          new Blob([PCM_WORKLET_SOURCE], { type: 'application/javascript' })
        );
        this.workletBlobUrl = blobUrl;
        await this.inputCtx.audioWorklet.addModule(blobUrl);
        if (this.isClosed || !this.inputCtx) return;

        const worklet = new AudioWorkletNode(this.inputCtx, 'pcm-capture-processor');
        worklet.port.onmessage = (evt: MessageEvent<Float32Array>) => {
          if (evt.data instanceof Float32Array) {
            this.forwardMicFrame(evt.data, nativeRate);
          }
        };
        source.connect(worklet);
        worklet.connect(silentGain);
        silentGain.connect(this.inputCtx.destination);
        this.workletNode = worklet;
        return;
      } catch {
        if (blobUrl) {
          URL.revokeObjectURL(blobUrl);
          if (this.workletBlobUrl === blobUrl) this.workletBlobUrl = null;
        }
        // Fall through to legacy ScriptProcessorNode
      }
    }

    if (this.isClosed || !this.inputCtx) return;
    // 2048 samples @ 16kHz = ~128ms low-latency PCM frames (fallback path)
    const processor = this.inputCtx.createScriptProcessor(2048, 1, 1);
    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(this.inputCtx.destination);

    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      this.forwardMicFrame(event.inputBuffer.getChannelData(0), nativeRate);
    };

    this.processorNode = processor;
  }

  private handleServerMessage(message: LiveServerMessage): void {
    const content = message.serverContent;

    // 1. Barge-in support: immediately stop & clear local playback queue when interrupted
    if (content?.interrupted) {
      this.awaitingUserFirstSpeech = false;
      this.stopAndClearPlaybackQueue();
      this.setState('listening');
    }

    // 2. Real-time rolling transcriptions (input = user, output = AI)
    if (content?.inputTranscription?.text) {
      const hasSpeechText = content.inputTranscription.text.trim().length > 0;
      if (hasSpeechText) {
        this.options?.onUserSpeechActivity?.();
        if (this.awaitingUserFirstSpeech && this.lastAiSpeechEndedAt > 0) {
          const latencyMs = Math.min(
            15000,
            Math.max(150, Date.now() - this.lastAiSpeechEndedAt)
          );
          this.awaitingUserFirstSpeech = false;
          this.options?.onUserSpeechLatency?.(latencyMs);
        }
      }
      this.appendTranscript('user', content.inputTranscription.text);
      if (this.activePlaybackNodes.size === 0) {
        this.setState('listening');
      }
    }

    if (content?.outputTranscription?.text) {
      this.appendTranscript('ai', content.outputTranscription.text);
    }

    // 3. Incoming 24kHz 16-bit PCM mono AI audio chunks
    const parts = content?.modelTurn?.parts ?? [];
    for (const part of parts) {
      if (part.inlineData?.data) {
        this.enqueuePcmAudioChunk(part.inlineData.data);
      }
    }

    // 4. Non-blocking real-time mission tool calls
    const functionCalls = message.toolCall?.functionCalls ?? [];
    for (const call of functionCalls) {
      if (call.name === 'mark_target_word_used') {
        const args = (call.args || {}) as {
          word?: string;
          userSentence?: string;
          isNatural?: boolean;
        };
        const word = typeof args.word === 'string' ? args.word.trim() : '';
        const userSentence =
          typeof args.userSentence === 'string' ? args.userSentence.trim() : '';
        const isNatural = args.isNatural === true;

        if (word) {
          this.options?.onMissionWordUsed({
            word,
            userSentence,
            isNatural,
            timestamp: Date.now(),
          });
        }

        if (call.id && this.sessionPromise) {
          this.sessionPromise
            .then((session) => {
              if (!this.isClosed) {
                session.sendToolResponse({
                  functionResponses: [
                    {
                      id: call.id,
                      name: call.name,
                      response: { recorded: true, word },
                    },
                  ],
                });
              }
            })
            .catch(() => {
              // Ignore during teardown
            });
        }
      }
    }

    // 5. Track interaction status / turn lifecycle for Listening vs Thinking vs Speaking
    const status = content?.interactionStatus;
    if (status === InteractionStatus.IN_PROGRESS && this.activePlaybackNodes.size === 0) {
      this.setState('thinking');
    } else if (
      (status === InteractionStatus.IDLE || content?.turnComplete) &&
      this.activePlaybackNodes.size === 0
    ) {
      this.setState('listening');
    }
  }

  private startOutputLevelMeter(): void {
    if (this.outputMeterRaf !== null || typeof requestAnimationFrame === 'undefined') return;
    const tick = () => {
      if (this.isClosed || this.activePlaybackNodes.size === 0 || !this.outputAnalyser || !this.outputAnalyserBuffer) {
        this.outputMeterRaf = null;
        return;
      }
      this.outputAnalyser.getFloatTimeDomainData(this.outputAnalyserBuffer);
      this.options?.onAudioLevel?.(computeRms(this.outputAnalyserBuffer), 'ai');
      this.outputMeterRaf = requestAnimationFrame(tick);
    };
    this.outputMeterRaf = requestAnimationFrame(tick);
  }

  private stopOutputLevelMeter(): void {
    if (this.outputMeterRaf !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.outputMeterRaf);
      this.outputMeterRaf = null;
    }
  }

  private clearPlaybackIdleTimer(): void {
    if (this.playbackIdleTimer !== null) {
      window.clearTimeout(this.playbackIdleTimer);
      this.playbackIdleTimer = null;
    }
  }

  private enqueuePcmAudioChunk(base64Pcm: string): void {
    if (!this.outputCtx || this.isClosed) return;

    if (
      this.outputCtx.state === 'suspended' ||
      (this.outputCtx.state as string) === 'interrupted'
    ) {
      this.outputCtx.resume().catch(() => {});
    }

    const samples = pcm16Base64ToFloat32(base64Pcm);
    if (samples.length === 0) return;

    this.clearPlaybackIdleTimer();
    this.awaitingUserFirstSpeech = false;

    const audioBuffer = this.outputCtx.createBuffer(1, samples.length, OUTPUT_SAMPLE_RATE);
    audioBuffer.copyToChannel(samples, 0);

    const source = this.outputCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.outputAnalyser ?? this.outputCtx.destination);

    const now = this.outputCtx.currentTime;
    const startAt = Math.max(now + 0.01, this.nextStartTime);
    this.nextStartTime = startAt + audioBuffer.duration;

    this.activePlaybackNodes.add(source);
    this.setState('speaking');
    this.startOutputLevelMeter();

    source.onended = () => {
      try {
        source.disconnect();
      } catch {
        // ignore
      }
      this.activePlaybackNodes.delete(source);
      if (!this.isClosed && this.activePlaybackNodes.size === 0) {
        this.clearPlaybackIdleTimer();
        this.playbackIdleTimer = window.setTimeout(() => {
          this.playbackIdleTimer = null;
          if (!this.isClosed && this.activePlaybackNodes.size === 0) {
            this.stopOutputLevelMeter();
            this.nextStartTime = 0;
            this.options?.onAudioLevel?.(0, 'ai');
            this.lastAiSpeechEndedAt = Date.now();
            this.awaitingUserFirstSpeech = true;
            this.setState('listening');
          }
        }, PLAYBACK_IDLE_DEBOUNCE_MS);
      }
    };

    source.start(startAt);
  }

  private stopAndClearPlaybackQueue(): void {
    this.clearPlaybackIdleTimer();
    this.stopOutputLevelMeter();
    for (const node of this.activePlaybackNodes) {
      try {
        node.onended = null;
        node.stop();
        node.disconnect();
      } catch {
        // Ignore nodes that already ended
      }
    }
    this.activePlaybackNodes.clear();
    this.nextStartTime = 0;
    this.options?.onAudioLevel?.(0, 'ai');
  }

  private appendTranscript(sender: 'ai' | 'user', deltaText: string): void {
    const cleaned = deltaText;
    if (!cleaned.trim()) return;

    const last = this.transcript[this.transcript.length - 1];
    if (last && last.sender === sender && Date.now() - last.timestamp < 8000) {
      const needsSpace =
        last.text.length > 0 &&
        !/\s$/.test(last.text) &&
        !/^[\s.,!?;:'")]/.test(cleaned);
      last.text = `${last.text}${needsSpace ? ' ' : ''}${cleaned}`.replace(/\s+/g, ' ');
      last.timestamp = Date.now();
    } else {
      this.transcript.push({
        id: `${sender}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sender,
        text: cleaned.trim(),
        timestamp: Date.now(),
      });
    }

    this.options?.onTranscriptUpdate([...this.transcript]);
  }

  private setState(next: LiveConnectionState): void {
    if (this.currentState !== next) {
      this.currentState = next;
      this.options?.onStateChange(next);
    }
  }

  setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.mediaStream) {
      for (const track of this.mediaStream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
    if (muted && this.activePlaybackNodes.size === 0) {
      this.options?.onAudioLevel?.(0, 'mic');
    }
  }

  getMuted(): boolean {
    return this.isMuted;
  }

  sendCoachingPrompt(text: string): boolean {
    const cleaned = text.trim();
    if (!cleaned || this.isClosed || !this.activeSession) return false;
    try {
      this.awaitingUserFirstSpeech = false;
      this.stopAndClearPlaybackQueue();
      this.setState('thinking');
      this.activeSession.sendClientContent({
        turns: [{ role: 'user', parts: [{ text: cleaned }] }],
        turnComplete: true,
      });
      return true;
    } catch {
      return false;
    }
  }

  getTranscript(): LiveTranscriptEntry[] {
    return [...this.transcript];
  }

  private cleanupAudioOnly(): void {
    this.stopAndClearPlaybackQueue();

    if (this.workletNode) {
      try {
        this.workletNode.port.onmessage = null;
        this.workletNode.disconnect();
      } catch {
        // ignore
      }
      this.workletNode = null;
    }

    if (this.workletBlobUrl && typeof URL !== 'undefined') {
      URL.revokeObjectURL(this.workletBlobUrl);
      this.workletBlobUrl = null;
    }

    if (this.processorNode) {
      try {
        this.processorNode.onaudioprocess = null;
        this.processorNode.disconnect();
      } catch {
        // ignore
      }
      this.processorNode = null;
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }

    if (this.silentGainNode) {
      try {
        this.silentGainNode.disconnect();
      } catch {
        // ignore
      }
      this.silentGainNode = null;
    }

    if (this.outputAnalyser) {
      try {
        this.outputAnalyser.disconnect();
      } catch {
        // ignore
      }
      this.outputAnalyser = null;
    }
    this.outputAnalyserBuffer = null;

    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }

    if (this.inputCtx) {
      this.inputCtx.close().catch(() => {});
      this.inputCtx = null;
    }

    if (this.outputCtx) {
      this.outputCtx.close().catch(() => {});
      this.outputCtx = null;
    }
  }

  disconnect(): void {
    this.isClosed = true;
    this.detachLifecycleListeners();
    this.cleanupAudioOnly();

    if (this.activeSession) {
      try {
        this.activeSession.close();
      } catch {
        // ignore
      }
      this.activeSession = null;
    } else if (this.sessionPromise) {
      this.sessionPromise
        .then((session) => {
          try {
            session.close();
          } catch {
            // ignore
          }
        })
        .catch(() => {});
    }
    this.sessionPromise = null;
  }
}
