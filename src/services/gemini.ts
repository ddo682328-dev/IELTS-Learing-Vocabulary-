import { GoogleGenAI } from '@google/genai';
import { RoleplayEvalResponse, RoleplayMessage, RoleplayScenario } from '../types';

const MODEL_NAME = 'gemini-3.5-flash-lite';
const VALID_TOPICS = new Set([
  'Daily',
  'Work',
  'Social',
  'Travel',
  'Tech',
  'Education',
  'Environment',
  'General',
]);

export interface AutoFillResult {
  collocation: string;
  meaningVi: string;
  exampleEn: string;
  memoryTip: string;
  topic: string;
}

export interface PersonalSentenceResult {
  naturalSentence: string;
  feedbackVi: string;
  usedTargetWord: boolean;
}

function resolveGeminiApiKey(): string {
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

let cachedAi: GoogleGenAI | null = null;
let cachedApiKey = '';

function getAiClient(): GoogleGenAI {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'Gemini API key is not configured. Set VITE_GEMINI_API_KEY in your environment variables (e.g., Vercel Project Settings) or GEMINI_API_KEY in AI Studio Secrets.'
    );
  }
  if (!cachedAi || cachedApiKey !== apiKey) {
    cachedAi = new GoogleGenAI({ apiKey });
    cachedApiKey = apiKey;
  }
  return cachedAi;
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      const message = err instanceof Error ? err.message : '';
      const isParseError =
        err instanceof SyntaxError ||
        message.includes('Invalid JSON') ||
        message.includes('Empty JSON');
      const isRetryable = isParseError || !status || status >= 500 || status === 429;
      if (!isRetryable || attempt === maxAttempts) break;
      await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt - 1)));
    }
  }
  throw lastError;
}

function parseGeminiJsonObject<T extends object>(raw?: string): Partial<T> {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    throw new Error('Empty JSON response from Gemini.');
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  let candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  if (!candidate.startsWith('{')) {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      candidate = candidate.slice(firstBrace, lastBrace + 1);
    }
  }

  const parsed = JSON.parse(candidate) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid JSON object from Gemini.');
  }
  return parsed as Partial<T>;
}

/**
 * Client-side AI Auto-fill for Vocab Bank using @google/genai Interactions API
 */
export async function autoFillVocabWithAI(term: string): Promise<AutoFillResult> {
  const rawTerm = term.trim();
  if (!rawTerm || rawTerm.length > 100) {
    throw new Error('Please provide an English word or chunk (1-100 characters).');
  }

  const ai = getAiClient();
  const parsed = await withRetry(async () => {
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: `You are an expert English coach for Vietnamese learners preparing for IELTS.
Generate practical learning data for the English word/chunk: "${rawTerm}".
Return:
- collocation: natural modern English collocation containing the chunk (max 80 chars)
- meaningVi: concise natural Vietnamese meaning (max 150 chars)
- exampleEn: 1 realistic everyday or IELTS spoken English sentence using the chunk (max 200 chars)
- memoryTip: a short vivid Vietnamese memory tip (max 200 chars)
- topic: one of Daily, Work, Social, Travel, Tech, Education, Environment, General`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            collocation: { type: 'string' },
            meaningVi: { type: 'string' },
            exampleEn: { type: 'string' },
            memoryTip: { type: 'string' },
            topic: { type: 'string' },
          },
          required: ['collocation', 'meaningVi', 'exampleEn', 'memoryTip', 'topic'],
        },
      },
    });
    return parseGeminiJsonObject<AutoFillResult>(interaction.output_text);
  });

  const topic = parsed.topic && VALID_TOPICS.has(parsed.topic) ? parsed.topic : 'Daily';

  return {
    collocation: (parsed.collocation || rawTerm).slice(0, 120),
    meaningVi: (parsed.meaningVi || '').slice(0, 200),
    exampleEn: (parsed.exampleEn || '').slice(0, 300),
    memoryTip: (parsed.memoryTip || '').slice(0, 300),
    topic,
  };
}

/**
 * Rewrite a learner's personal real-life sentence into natural IELTS English
 * while preserving their personal context/meaning so the memory sticks.
 */
export async function polishPersonalSentenceWithAI(params: {
  term: string;
  collocation: string;
  meaningVi: string;
  userSentence: string;
}): Promise<PersonalSentenceResult> {
  const term = params.term.trim();
  const collocation = params.collocation.trim() || term;
  const meaningVi = params.meaningVi.trim();
  const userSentence = params.userSentence.trim();

  if (!userSentence || userSentence.length < 3) {
    throw new Error('Hãy nhập một câu ngắn về bản thân (ít nhất 3 ký tự).');
  }

  const ai = getAiClient();
  const parsed = await withRetry(async () => {
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: `You are a supportive IELTS speaking & writing coach for Vietnamese learners.
The learner wants to remember the English vocabulary item below by linking it to their real life.
Target word: "${term}"
Collocation: "${collocation}"
Vietnamese meaning: "${meaningVi}"
Learner's draft sentence (may mix Vietnamese or have grammar mistakes): "${userSentence}"

Rewrite it into ONE natural IELTS-level English sentence that:
- Keeps the learner's exact real-life idea/emotion/story.
- Naturally includes "${term}" (or "${collocation}" if appropriate).
- Is at most 220 characters.

Return JSON with:
- naturalSentence: the polished English sentence (max 220 chars)
- feedbackVi: 1 concise Vietnamese sentence explaining why the rewrite sounds more natural (max 180 chars)
- usedTargetWord: true if naturalSentence naturally uses the target word or collocation`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            naturalSentence: { type: 'string' },
            feedbackVi: { type: 'string' },
            usedTargetWord: { type: 'boolean' },
          },
          required: ['naturalSentence', 'feedbackVi', 'usedTargetWord'],
        },
      },
    });
    return parseGeminiJsonObject<PersonalSentenceResult>(interaction.output_text);
  });

  const naturalSentence = (parsed.naturalSentence || userSentence).trim().slice(0, 300);
  if (!naturalSentence) {
    throw new Error('AI chưa tạo được câu ví dụ. Vui lòng thử lại.');
  }

  return {
    naturalSentence,
    feedbackVi: (parsed.feedbackVi || 'Đã chỉnh lại câu tự nhiên hơn theo ý của bạn.')
      .trim()
      .slice(0, 220),
    usedTargetWord: Boolean(parsed.usedTargetWord),
  };
}

/**
 * Client-side Mission-Based AI Roleplay Evaluator using @google/genai Interactions API
 */
export async function evaluateRoleplayTurn(params: {
  scenario: RoleplayScenario;
  history: RoleplayMessage[];
  userMessage: string;
  targetWords: Array<{ term: string }>;
  alreadyCompletedTerms: string[];
  userTurnCount: number;
  maxTurns: number;
}): Promise<RoleplayEvalResponse> {
  const {
    scenario,
    history,
    userMessage: rawUserMessage,
    targetWords,
    alreadyCompletedTerms,
    userTurnCount,
    maxTurns: rawMaxTurns,
  } = params;

  const userMessage = rawUserMessage.trim();
  if (!userMessage || userMessage.length > 600) {
    throw new Error('Message must be between 1 and 600 characters.');
  }

  const targetTerms = targetWords
    .map((w) => w.term)
    .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    .slice(0, 6);
  const completedTerms = alreadyCompletedTerms.slice(0, 6);
  const maxTurns = Math.min(10, Math.max(1, Number(rawMaxTurns) || 5));
  const turnCount = Number(userTurnCount) || 1;
  const description = `${scenario.setting}. Goal: ${scenario.goal}`;

  const transcript = history
    .slice(-12)
    .map((m) => `${m.sender === 'ai' ? scenario.roleAi : 'User'}: ${String(m.text).slice(0, 400)}`)
    .join('\n');

  const prompt = `You are playing the role of "${scenario.roleAi}" in a realistic, casual English roleplay scenario: "${scenario.title}" (${description}).
The user is playing "${scenario.roleUser}".

Conversation so far:
${transcript}
User's latest message (Turn ${turnCount} of ${maxTurns}): "${userMessage}"

Target mission phrases the user is practicing: ${JSON.stringify(targetTerms)}
Mission phrases already completed in earlier turns: ${JSON.stringify(completedTerms)}

STRICT RULES:
1. "reply": Respond completely IN CHARACTER as ${scenario.roleAi} in 1-3 natural spoken sentences. NEVER correct grammar or mention missions in "reply". Keep the conversation flowing naturally and gently create openings for any remaining mission words. If this is turn ${maxTurns} or all missions are done (and turn >= 3), wrap up the conversation warmly.
2. "usedTargetWords": Array of exact strings from ${JSON.stringify(targetTerms)} that the user used naturally and correctly in their LATEST message (allow normal verb tense/inflection like "figured out" for "figure out").
3. "corrections": Array (0 to 1 item for this latest message) ONLY if the user's latest message has a grammar error or sounds unnatural/translated from Vietnamese. Provide "original" (the user's phrase), "natural" (native phrasing), and "reasonVi" (short explanation in Vietnamese). Return empty array [] if the user's sentence is already natural.
4. "isSessionComplete": true if turn >= ${maxTurns}, or if all target words (including earlier turns + this turn) are completed and turn >= 3.`;

  const ai = getAiClient();
  const parsed = await withRetry(async () => {
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: { type: 'string' },
            usedTargetWords: {
              type: 'array',
              items: { type: 'string' },
            },
            corrections: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  original: { type: 'string' },
                  natural: { type: 'string' },
                  reasonVi: { type: 'string' },
                },
                required: ['original', 'natural', 'reasonVi'],
              },
            },
            isSessionComplete: { type: 'boolean' },
          },
          required: ['reply', 'usedTargetWords', 'corrections', 'isSessionComplete'],
        },
      },
    });
    return parseGeminiJsonObject<{
      reply?: string;
      usedTargetWords?: string[];
      corrections?: Array<{ original: string; natural: string; reasonVi: string }>;
      isSessionComplete?: boolean;
    }>(interaction.output_text);
  });

  const validTargetSet = new Set(targetTerms.map((t) => t.toLowerCase()));
  const usedTargetWords = Array.isArray(parsed.usedTargetWords)
    ? parsed.usedTargetWords.filter(
        (t): t is string => typeof t === 'string' && validTargetSet.has(t.toLowerCase())
      )
    : [];

  const corrections = Array.isArray(parsed.corrections)
    ? parsed.corrections
        .filter((c) => c && typeof c.original === 'string' && typeof c.natural === 'string')
        .slice(0, 2)
        .map((c) => ({
          original: c.original.slice(0, 250),
          natural: c.natural.slice(0, 250),
          reasonVi: String(c.reasonVi || '').slice(0, 300),
        }))
    : [];

  return {
    reply: (parsed.reply || "That's awesome! Tell me a bit more about it.").slice(0, 600),
    usedTargetWords,
    corrections,
    isSessionComplete: Boolean(parsed.isSessionComplete) || turnCount >= maxTurns,
  };
}

export interface LiveSessionFeedbackResult {
  usedWords: string[];
  corrections: Array<{ original: string; natural: string; reasonVi: string }>;
  ieltsFeedback: {
    bandEstimate: string;
    fluencyNote: string;
    lexicalNote: string;
  };
}

/**
 * Post-session standard Gemini call analyzing the full Live Voice transcript
 * to generate "Better way to say it" comparisons and IELTS Fluency & Lexical feedback.
 */
export async function generateLiveSessionFeedback(params: {
  sessionTitle: string;
  mode: 'roleplay' | 'reflex';
  transcript: Array<{ sender: 'ai' | 'user'; text: string }>;
  targetTerms: string[];
  detectedUsedTerms: string[];
}): Promise<LiveSessionFeedbackResult> {
  const { sessionTitle, mode, transcript, targetTerms, detectedUsedTerms } = params;

  const userLines = transcript.filter((t) => t.sender === 'user' && t.text.trim().length > 0);
  if (userLines.length === 0) {
    return {
      usedWords: detectedUsedTerms,
      corrections: [],
      ieltsFeedback: {
        bandEstimate: 'N/A',
        fluencyNote: 'Chưa có câu nói tiếng Anh nào được ghi nhận trong phiên này. Hãy thử nói ít nhất 2-3 lượt để nhận đánh giá IELTS.',
        lexicalNote: 'Hãy thử lồng ghép các cụm từ mục tiêu vào câu trả lời tự nhiên của bạn.',
      },
    };
  }

  const formattedTranscript = transcript
    .slice(-30)
    .map((m) => `${m.sender === 'ai' ? 'Coach/Partner' : 'Learner'}: ${m.text.slice(0, 400)}`)
    .join('\n');

  const prompt = `You are a certified IELTS Speaking Examiner and English coach for Vietnamese learners.
Analyze this completed live voice ${mode === 'reflex' ? 'Speaking Reflex Drill' : 'Roleplay'} transcript for "${sessionTitle}".

Transcript:
${formattedTranscript}

Target vocabulary chunks/idioms: ${JSON.stringify(targetTerms)}
Target chunks already marked used live: ${JSON.stringify(detectedUsedTerms)}

Return strict JSON:
1. "usedWords": Exact strings from ${JSON.stringify(targetTerms)} that the learner used naturally and accurately anywhere in the transcript (include valid verb tense/inflection matches and keep already marked natural ones).
2. "corrections": Up to 3 highest-impact "Better way to say it" comparisons from the learner's utterances. Each has:
   - "original": the learner's actual phrase/sentence (max 200 chars)
   - "natural": a more natural, native Band 7.5+ spoken phrasing (max 200 chars)
   - "reasonVi": concise, encouraging explanation in Vietnamese (max 240 chars)
   Return [] only if every single utterance was already natural Band 8+ English.
3. "ieltsFeedback":
   - "bandEstimate": realistic IELTS Speaking band range string like "Band 6.0 - 6.5" or "Band 7.0" (max 24 chars)
   - "fluencyNote": 1-2 concise sentences in Vietnamese + English keywords evaluating Fluency & Coherence (max 240 chars)
   - "lexicalNote": 1-2 concise sentences in Vietnamese + English keywords evaluating Lexical Resource & collocation usage (max 240 chars)`;

  const ai = getAiClient();
  const parsed = await withRetry(async () => {
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            usedWords: {
              type: 'array',
              items: { type: 'string' },
            },
            corrections: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  original: { type: 'string' },
                  natural: { type: 'string' },
                  reasonVi: { type: 'string' },
                },
                required: ['original', 'natural', 'reasonVi'],
              },
            },
            ieltsFeedback: {
              type: 'object',
              properties: {
                bandEstimate: { type: 'string' },
                fluencyNote: { type: 'string' },
                lexicalNote: { type: 'string' },
              },
              required: ['bandEstimate', 'fluencyNote', 'lexicalNote'],
            },
          },
          required: ['usedWords', 'corrections', 'ieltsFeedback'],
        },
      },
    });
    return parseGeminiJsonObject<LiveSessionFeedbackResult>(interaction.output_text);
  });

  const validTargetByLower = new Map(targetTerms.map((t) => [t.toLowerCase(), t]));
  const mergedUsed = new Set<string>();
  for (const t of detectedUsedTerms) {
    const canonical = validTargetByLower.get(t.toLowerCase());
    if (canonical) mergedUsed.add(canonical);
  }
  if (Array.isArray(parsed.usedWords)) {
    for (const t of parsed.usedWords) {
      if (typeof t === 'string') {
        const canonical = validTargetByLower.get(t.toLowerCase());
        if (canonical) mergedUsed.add(canonical);
      }
    }
  }

  const corrections = Array.isArray(parsed.corrections)
    ? parsed.corrections
        .filter((c) => c && typeof c.original === 'string' && typeof c.natural === 'string')
        .slice(0, 3)
        .map((c) => ({
          original: c.original.slice(0, 250),
          natural: c.natural.slice(0, 250),
          reasonVi: String(c.reasonVi || '').slice(0, 300),
        }))
    : [];

  return {
    usedWords: Array.from(mergedUsed),
    corrections,
    ieltsFeedback: {
      bandEstimate: String(parsed.ieltsFeedback?.bandEstimate || 'Band 6.5').slice(0, 40),
      fluencyNote: String(
        parsed.ieltsFeedback?.fluencyNote ||
          'Tốc độ phản xạ tự nhiên, tiếp tục duy trì mạch nói liền mạch không ngập ngừng.'
      ).slice(0, 300),
      lexicalNote: String(
        parsed.ieltsFeedback?.lexicalNote ||
          'Sử dụng cụm từ theo ngữ cảnh khá tốt; hãy mở rộng thêm collocations học thuật.'
      ).slice(0, 300),
    },
  };
}

export interface StoryBlankSegment {
  before: string;
  targetTerm: string;
  hintVi: string;
  after: string;
}

export interface StoryWeaverData {
  title: string;
  titleVi: string;
  storySummaryVi: string;
  segments: StoryBlankSegment[];
}

/**
 * Weave 3-5 target vocabulary items into one memorable mini-story with a plot twist
 * structured as cloze segments so learners remember the words together in context.
 */
export async function generateStoryWeaverWithAI(
  words: Array<{ term: string; collocation: string; meaningVi: string; topic: string }>
): Promise<StoryWeaverData> {
  const picked = words.slice(0, 5).filter((w) => w.term.trim().length > 0);
  if (picked.length === 0) {
    throw new Error('Cần ít nhất 1 từ vựng để tạo câu chuyện.');
  }

  const ai = getAiClient();
  const vocabList = picked
    .map(
      (w, i) =>
        `${i + 1}. term="${w.term}" | collocation="${w.collocation}" | meaningVi="${w.meaningVi}" | topic="${w.topic}"`
    )
    .join('\n');

  const parsed = await withRetry(async () => {
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: `You are a creative IELTS memory coach for Vietnamese students.
Weave ALL ${picked.length} vocabulary items below into ONE short, vivid, slightly surprising or funny English mini-story (IELTS Band 5.5-6.5) with a memorable plot twist at the end.

Vocabulary items:
${vocabList}

Split the story into EXACTLY ${picked.length} consecutive "segments" — one segment per vocabulary item (each term used once as targetTerm, matching the exact "term" string provided).
Each segment has:
- before: sentence text immediately BEFORE the blank (must flow naturally from the previous segment's "after")
- targetTerm: the EXACT target "term" string (do NOT put it inside "before" or "after")
- hintVi: short Vietnamese meaning hint (max 60 chars)
- after: sentence text immediately AFTER the blank (end with natural punctuation)

Also return:
- title: catchy short English title (max 80 chars)
- titleVi: Vietnamese title (max 100 chars)
- storySummaryVi: 1-2 short Vietnamese sentences explaining the plot twist so the learner remembers all words together (max 240 chars)`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            titleVi: { type: 'string' },
            storySummaryVi: { type: 'string' },
            segments: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  before: { type: 'string' },
                  targetTerm: { type: 'string' },
                  hintVi: { type: 'string' },
                  after: { type: 'string' },
                },
                required: ['before', 'targetTerm', 'hintVi', 'after'],
              },
            },
          },
          required: ['title', 'titleVi', 'storySummaryVi', 'segments'],
        },
      },
    });
    return parseGeminiJsonObject<StoryWeaverData>(interaction.output_text);
  });

  const hintByLower = new Map(picked.map((w) => [w.term.trim().toLowerCase(), w.meaningVi]));
  const rawSegments = Array.isArray(parsed.segments) ? parsed.segments : [];
  const validSegments: StoryBlankSegment[] = rawSegments
    .filter((s) => s && typeof s.targetTerm === 'string' && s.targetTerm.trim().length > 0)
    .slice(0, picked.length)
    .map((s) => {
      const term = s.targetTerm.trim();
      return {
        before: String(s.before || '').trim(),
        targetTerm: term,
        hintVi: String(s.hintVi || hintByLower.get(term.toLowerCase()) || 'nghĩa tiếng Việt')
          .trim()
          .slice(0, 80),
        after: String(s.after || '').trim(),
      };
    });

  if (validSegments.length === 0) {
    throw new Error('AI chưa tách được đoạn truyện Cloze hợp lệ. Vui lòng thử lại.');
  }

  return {
    title: String(parsed.title || 'Unexpected Story').trim().slice(0, 100),
    titleVi: String(parsed.titleVi || 'Câu chuyện bất ngờ').trim().slice(0, 120),
    storySummaryVi: String(parsed.storySummaryVi || '').trim().slice(0, 260),
    segments: validSegments,
  };
}

/**
 * Dynamically generate a tailored IELTS / real-life roleplay scenario
 * built specifically around 2-3 target words the learner needs to memorize deeply.
 */
export async function generateCustomRoleplayScenario(
  words: Array<{ term: string; collocation: string; meaningVi: string; topic: string }>
): Promise<RoleplayScenario> {
  const picked = words.slice(0, 3).filter((w) => w.term.trim().length > 0);
  if (picked.length === 0) {
    throw new Error('Cần ít nhất 1 từ vựng để tạo tình huống Roleplay.');
  }

  const ai = getAiClient();
  const vocabList = picked
    .map(
      (w, i) =>
        `${i + 1}. "${w.term}" (collocation: "${w.collocation}", meaning: "${w.meaningVi}", topic: "${w.topic}")`
    )
    .join('\n');

  const parsed = await withRetry(async () => {
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: `You are an IELTS Speaking scenario designer.
Create ONE vivid, realistic roleplay or IELTS Speaking Part 2/3 mini-debate scenario where the learner can naturally use ALL of these target words:
${vocabList}

Return JSON with:
- title: short English scenario title (max 80 chars)
- titleVi: concise Vietnamese title (max 110 chars)
- category: exactly one of "Daily", "Work", "Travel", "Social"
- difficulty: exactly one of "Beginner", "Intermediate", "Confident"
- roleAi: who the AI plays (max 70 chars)
- roleUser: who the learner plays (max 70 chars)
- setting: vivid setting description in English (max 180 chars)
- goal: clear speaking goal in English (max 180 chars)
- openingLine: AI's natural opening line, 1-2 short spoken sentences that invite the learner to talk (max 220 chars)`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            titleVi: { type: 'string' },
            category: { type: 'string' },
            difficulty: { type: 'string' },
            roleAi: { type: 'string' },
            roleUser: { type: 'string' },
            setting: { type: 'string' },
            goal: { type: 'string' },
            openingLine: { type: 'string' },
          },
          required: [
            'title',
            'titleVi',
            'category',
            'difficulty',
            'roleAi',
            'roleUser',
            'setting',
            'goal',
            'openingLine',
          ],
        },
      },
    });
    return parseGeminiJsonObject<Omit<RoleplayScenario, 'id' | 'estimatedMinutes' | 'suggestedChunks'>>(
      interaction.output_text
    );
  });

  const validCategories = new Set(['Daily', 'Work', 'Travel', 'Social']);
  const validDifficulties = new Set(['Beginner', 'Intermediate', 'Confident']);
  const category =
    parsed.category && validCategories.has(parsed.category)
      ? (parsed.category as RoleplayScenario['category'])
      : 'Social';
  const difficulty =
    parsed.difficulty && validDifficulties.has(parsed.difficulty)
      ? (parsed.difficulty as RoleplayScenario['difficulty'])
      : 'Intermediate';

  return {
    id: `ai-custom-${Date.now()}`,
    title: String(parsed.title || 'Custom IELTS Discussion').trim().slice(0, 80),
    titleVi: String(parsed.titleVi || 'Tình huống IELTS theo từ vựng của bạn')
      .trim()
      .slice(0, 110),
    category,
    difficulty,
    estimatedMinutes: 3,
    roleAi: String(parsed.roleAi || 'IELTS Speaking Partner').trim().slice(0, 70),
    roleUser: String(parsed.roleUser || 'Student / Speaker').trim().slice(0, 70),
    setting: String(parsed.setting || 'A lively discussion about everyday and social issues.')
      .trim()
      .slice(0, 180),
    goal: String(parsed.goal || 'Share your opinion and naturally weave in all 3 target chunks.')
      .trim()
      .slice(0, 180),
    openingLine: String(
      parsed.openingLine ||
        "Hi! Let's jump right into today's topic — what is your honest opinion about this?"
    )
      .trim()
      .slice(0, 220),
    suggestedChunks: picked.map((w) => ({
      term: w.term,
      meaningVi: w.meaningVi,
    })),
  };
}

export interface WordFamilyItem {
  word: string;
  pos: string;
  meaningVi: string;
}

export interface ConfusableOrAntonym {
  word: string;
  relation: 'antonym' | 'confusable' | 'synonym';
  differenceVi: string;
}

export interface WordDeepDive {
  term: string;
  rootBreakdown: string;
  rootMeaningVi: string;
  wordFamily: WordFamilyItem[];
  contrasts: ConfusableOrAntonym[];
  vividImageVi: string;
  cachedAt: number;
}

/**
 * Deep etymology breakdown, word family, antonyms/confusables, and vivid mental picture
 * for IELTS vocabulary mastery (especially tailored for root-word lessons).
 */
export async function generateWordDeepDiveWithAI(params: {
  term: string;
  collocation: string;
  meaningVi: string;
  topic: string;
}): Promise<WordDeepDive> {
  const term = params.term.trim();
  if (!term) {
    throw new Error('Thiếu từ vựng cần phân tích.');
  }

  const ai = getAiClient();
  const parsed = await withRetry(async () => {
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: `You are an expert etymology & IELTS vocabulary coach for Vietnamese high-school students.
Analyze the English word/chunk below so the learner forms a deep, unforgettable memory anchor.

Word: "${term}"
Collocation: "${params.collocation}"
Vietnamese meaning: "${params.meaningVi}"
Topic: "${params.topic}"

Return JSON with:
- rootBreakdown: break down prefix + Latin/Greek root + suffix with meanings in Vietnamese (max 140 chars). Example: "per- (xuyên suốt) + -enn- (năm, annus) + -ial"
- rootMeaningVi: explain in Vietnamese how the root connects to the modern meaning (max 220 chars)
- wordFamily: 3 to 5 related words sharing the same root/family (exclude "${term}" itself), each with:
  - word: English word (max 60 chars)
  - pos: short part of speech like "n", "v", "adj", "adv" (max 12 chars)
  - meaningVi: concise Vietnamese meaning (max 80 chars)
- contrasts: 2 to 3 antonyms, easily confused words, or nuanced synonyms, each with:
  - word: English word (max 60 chars)
  - relation: strictly one of "antonym", "confusable", "synonym"
  - differenceVi: short Vietnamese explanation distinguishing it from "${term}" (max 140 chars)
- vividImageVi: ONE memorable, quirky or funny Vietnamese mental picture to lock the meaning in memory forever (max 220 chars)`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            rootBreakdown: { type: 'string' },
            rootMeaningVi: { type: 'string' },
            wordFamily: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  word: { type: 'string' },
                  pos: { type: 'string' },
                  meaningVi: { type: 'string' },
                },
                required: ['word', 'pos', 'meaningVi'],
              },
            },
            contrasts: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  word: { type: 'string' },
                  relation: { type: 'string' },
                  differenceVi: { type: 'string' },
                },
                required: ['word', 'relation', 'differenceVi'],
              },
            },
            vividImageVi: { type: 'string' },
          },
          required: ['rootBreakdown', 'rootMeaningVi', 'wordFamily', 'contrasts', 'vividImageVi'],
        },
      },
    });
    return parseGeminiJsonObject<WordDeepDive>(interaction.output_text);
  });

  const validRelations = new Set(['antonym', 'confusable', 'synonym']);

  const wordFamily: WordFamilyItem[] = Array.isArray(parsed.wordFamily)
    ? parsed.wordFamily
        .filter((f) => f && typeof f.word === 'string' && f.word.trim().length > 0)
        .slice(0, 5)
        .map((f) => ({
          word: f.word.trim().slice(0, 60),
          pos: String(f.pos || 'word').trim().slice(0, 12),
          meaningVi: String(f.meaningVi || '').trim().slice(0, 100),
        }))
    : [];

  const contrasts: ConfusableOrAntonym[] = Array.isArray(parsed.contrasts)
    ? parsed.contrasts
        .filter((c) => c && typeof c.word === 'string' && c.word.trim().length > 0)
        .slice(0, 4)
        .map((c) => ({
          word: c.word.trim().slice(0, 60),
          relation: (validRelations.has(c.relation) ? c.relation : 'confusable') as ConfusableOrAntonym['relation'],
          differenceVi: String(c.differenceVi || '').trim().slice(0, 180),
        }))
    : [];

  return {
    term,
    rootBreakdown: String(parsed.rootBreakdown || term).trim().slice(0, 160),
    rootMeaningVi: String(parsed.rootMeaningVi || params.meaningVi).trim().slice(0, 260),
    wordFamily,
    contrasts,
    vividImageVi: String(parsed.vividImageVi || '').trim().slice(0, 260),
    cachedAt: Date.now(),
  };
}
