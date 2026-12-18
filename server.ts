import 'dotenv/config';
import http from 'http';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_NAME = 'gemini-2.5-flash';
const PORT = Number(process.env.PORT) || 3000;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      const isRetryable = !status || status >= 500 || status === 429;
      if (!isRetryable || attempt === maxAttempts) break;
      await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt - 1)));
    }
  }
  throw lastError;
}

const VALID_TOPICS = new Set(['Daily', 'Work', 'Social', 'Travel', 'Tech', 'General']);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // POST /api/vocab/autofill — Structured JSON auto-fill for Vocab Bank
  app.post('/api/vocab/autofill', async (req: Request, res: Response) => {
    const rawTerm = typeof req.body?.term === 'string' ? req.body.term.trim() : '';
    if (!rawTerm || rawTerm.length > 100) {
      res.status(400).json({ error: 'Please provide an English word or chunk (1-100 characters).' });
      return;
    }

    try {
      const ai = getAiClient();
      const interaction = await withRetry(() =>
        ai.interactions.create({
          model: MODEL_NAME,
          input: `You are an expert English coach for Vietnamese learners.
Generate practical learning data for the English word/chunk: "${rawTerm}".
Return:
- collocation: natural modern English collocation containing the chunk (max 80 chars)
- meaningVi: concise natural Vietnamese meaning (max 150 chars)
- exampleEn: 1 realistic everyday spoken English sentence using the chunk (max 200 chars)
- memoryTip: a short vivid Vietnamese memory tip (max 200 chars)
- topic: one of Daily, Work, Social, Travel, Tech, General`,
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
        })
      );

      const text = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(text) as {
        collocation?: string;
        meaningVi?: string;
        exampleEn?: string;
        memoryTip?: string;
        topic?: string;
      };

      const topic = parsed.topic && VALID_TOPICS.has(parsed.topic) ? parsed.topic : 'Daily';
      res.json({
        collocation: (parsed.collocation || rawTerm).slice(0, 120),
        meaningVi: (parsed.meaningVi || '').slice(0, 200),
        exampleEn: (parsed.exampleEn || '').slice(0, 300),
        memoryTip: (parsed.memoryTip || '').slice(0, 300),
        topic,
      });
    } catch (err: unknown) {
      console.error('Auto-fill API error:', err);
      const message =
        err instanceof Error ? err.message : 'Failed to generate vocabulary details with AI.';
      res.status(500).json({ error: message });
    }
  });

  // POST /api/roleplay/evaluate — Mission-Based AI Roleplay turn evaluator
  app.post('/api/roleplay/evaluate', async (req: Request, res: Response) => {
    const body = req.body as {
      scenario?: { title?: string; description?: string; roleAi?: string; roleUser?: string };
      history?: Array<{ sender: 'ai' | 'user'; text: string }>;
      userMessage?: string;
      targetTerms?: string[];
      alreadyCompletedTerms?: string[];
      userTurnCount?: number;
      maxTurns?: number;
    };

    const userMessage = typeof body?.userMessage === 'string' ? body.userMessage.trim() : '';
    if (!userMessage || userMessage.length > 600) {
      res.status(400).json({ error: 'Message must be between 1 and 600 characters.' });
      return;
    }

    const scenario = body?.scenario;
    if (!scenario?.title || !scenario?.roleAi || !scenario?.roleUser) {
      res.status(400).json({ error: 'Invalid roleplay scenario payload.' });
      return;
    }

    const targetTerms = Array.isArray(body.targetTerms)
      ? body.targetTerms.filter((t): t is string => typeof t === 'string').slice(0, 6)
      : [];
    const alreadyCompletedTerms = Array.isArray(body.alreadyCompletedTerms)
      ? body.alreadyCompletedTerms.filter((t): t is string => typeof t === 'string').slice(0, 6)
      : [];
    const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
    const userTurnCount = Number(body.userTurnCount) || 1;
    const maxTurns = Math.min(10, Math.max(1, Number(body.maxTurns) || 5));

    const transcript = history
      .map((m) => `${m.sender === 'ai' ? scenario.roleAi : 'User'}: ${String(m.text).slice(0, 400)}`)
      .join('\n');

    const prompt = `You are playing the role of "${scenario.roleAi}" in a realistic, casual English roleplay scenario: "${scenario.title}" (${scenario.description || ''}).
The user is playing "${scenario.roleUser}".

Conversation so far:
${transcript}
User's latest message (Turn ${userTurnCount} of ${maxTurns}): "${userMessage}"

Target mission phrases the user is practicing: ${JSON.stringify(targetTerms)}
Mission phrases already completed in earlier turns: ${JSON.stringify(alreadyCompletedTerms)}

STRICT RULES:
1. "reply": Respond completely IN CHARACTER as ${scenario.roleAi} in 1-3 natural spoken sentences. NEVER correct grammar or mention missions in "reply". Keep the conversation flowing naturally and gently create openings for any remaining mission words. If this is turn ${maxTurns} or all missions are done (and turn >= 3), wrap up the conversation warmly.
2. "usedTargetWords": Array of exact strings from ${JSON.stringify(targetTerms)} that the user used naturally and correctly in their LATEST message (allow normal verb tense/inflection like "figured out" for "figure out").
3. "corrections": Array (0 to 1 item for this latest message) ONLY if the user's latest message has a grammar error or sounds unnatural/translated from Vietnamese. Provide "original" (the user's phrase), "natural" (native phrasing), and "reasonVi" (short explanation in Vietnamese). Return empty array [] if the user's sentence is already natural.
4. "isSessionComplete": true if turn >= ${maxTurns}, or if all target words (including earlier turns + this turn) are completed and turn >= 3.`;

    try {
      const ai = getAiClient();
      const interaction = await withRetry(() =>
        ai.interactions.create({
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
        })
      );

      const text = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(text) as {
        reply?: string;
        usedTargetWords?: string[];
        corrections?: Array<{ original: string; natural: string; reasonVi: string }>;
        isSessionComplete?: boolean;
      };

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

      res.json({
        reply: (parsed.reply || "That's awesome! Tell me a bit more about it.").slice(0, 600),
        usedTargetWords,
        corrections,
        isSessionComplete: Boolean(parsed.isSessionComplete) || userTurnCount >= maxTurns,
      });
    } catch (err: unknown) {
      console.error('Roleplay evaluation API error:', err);
      const message =
        err instanceof Error ? err.message : 'Failed to evaluate roleplay turn with AI.';
      res.status(500).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`IELTS Learning Vocabulary server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
