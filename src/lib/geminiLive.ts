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
  targetWords: string[];
  model?: string;
  onStateChange: (state: LiveConnectionState) => void;
  onAudioLevel?: (level: number, source: 'mic' | 'ai') => void;
  onTranscriptUpdate: (entries: LiveTranscriptEntry[]) => void;
  onMissionWordUsed: (event: MissionWordUsedEvent) => void;
  onError: (message: string) => void;
  onClose?: (reason?: string) => void;
}

const INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;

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
  private silentGainNode: GainNode | null = null;

  private activePlaybackNodes = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private isMuted = false;
  private isClosed = false;
  private currentState: LiveConnectionState = 'idle';
  private transcript: LiveTranscriptEntry[] = [];
  private options: LiveSessionOptions | null = null;
  private lastAiAudioAt = 0;

  async connect(options: LiveSessionOptions): Promise<void> {
    this.disconnect();
    this.isClosed = false;
    this.isMuted = false;
    this.transcript = [];
    this.options = options;
    this.setState('connecting');

    try {
      const liveAi = getLiveAiClient();

      // Prepare Web Audio contexts inside the user gesture call stack
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.inputCtx = new AudioCtx({ sampleRate: INPUT_SAMPLE_RATE });
      this.outputCtx = new AudioCtx({ sampleRate: OUTPUT_SAMPLE_RATE });

      if (this.inputCtx.state === 'suspended') {
        await this.inputCtx.resume();
      }
      if (this.outputCtx.state === 'suspended') {
        await this.outputCtx.resume();
      }

      // Request microphone stream
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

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

      this.startMicrophoneCapture();

      // Prompt the AI coach/partner to open the conversation naturally right away
      if (options.openingPrompt) {
        this.setState('thinking');
        session.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: options.openingPrompt }] }],
          turnComplete: true,
        });
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not start Gemini Live voice session. Please check microphone permissions and API key.';
      this.disconnect();
      this.setState('error');
      options.onError(message);
    }
  }

  private startMicrophoneCapture(): void {
    if (!this.inputCtx || !this.mediaStream) return;

    const source = this.inputCtx.createMediaStreamSource(this.mediaStream);
    // 2048 samples @ 16kHz = ~128ms low-latency PCM frames
    const processor = this.inputCtx.createScriptProcessor(2048, 1, 1);
    const silentGain = this.inputCtx.createGain();
    silentGain.gain.value = 0;

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(this.inputCtx.destination);

    const nativeRate = this.inputCtx.sampleRate;

    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      if (this.isClosed || this.isMuted || !this.sessionPromise) return;

      const rawChannel = event.inputBuffer.getChannelData(0);
      const rms = computeRms(rawChannel);
      if (this.activePlaybackNodes.size === 0) {
        this.options?.onAudioLevel?.(rms, 'mic');
      }

      const pcm16k = downsampleFloat32(rawChannel, nativeRate, INPUT_SAMPLE_RATE);
      const base64Audio = float32ToPcm16Base64(pcm16k);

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
    };

    this.sourceNode = source;
    this.processorNode = processor;
    this.silentGainNode = silentGain;
  }

  private handleServerMessage(message: LiveServerMessage): void {
    const content = message.serverContent;

    // 1. Barge-in support: immediately stop & clear local playback queue when interrupted
    if (content?.interrupted) {
      this.stopAndClearPlaybackQueue();
      this.setState('listening');
    }

    // 2. Real-time rolling transcriptions (input = user, output = AI)
    if (content?.inputTranscription?.text) {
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
        const isNatural = args.isNatural !== false;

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

  private enqueuePcmAudioChunk(base64Pcm: string): void {
    if (!this.outputCtx || this.isClosed) return;

    const samples = pcm16Base64ToFloat32(base64Pcm);
    if (samples.length === 0) return;

    const audioBuffer = this.outputCtx.createBuffer(1, samples.length, OUTPUT_SAMPLE_RATE);
    audioBuffer.copyToChannel(samples, 0);

    const source = this.outputCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.outputCtx.destination);

    const now = this.outputCtx.currentTime;
    const startAt = Math.max(now + 0.01, this.nextStartTime);
    this.nextStartTime = startAt + audioBuffer.duration;
    this.lastAiAudioAt = Date.now();

    this.activePlaybackNodes.add(source);
    this.setState('speaking');
    this.options?.onAudioLevel?.(computeRms(samples), 'ai');

    source.onended = () => {
      this.activePlaybackNodes.delete(source);
      if (!this.isClosed && this.activePlaybackNodes.size === 0) {
        this.options?.onAudioLevel?.(0, 'ai');
        // Reset scheduling cursor slightly after playback finishes
        if (Date.now() - this.lastAiAudioAt > 120) {
          this.setState('listening');
        }
      }
    };

    source.start(startAt);
  }

  private stopAndClearPlaybackQueue(): void {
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

  getTranscript(): LiveTranscriptEntry[] {
    return [...this.transcript];
  }

  private cleanupAudioOnly(): void {
    this.stopAndClearPlaybackQueue();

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
