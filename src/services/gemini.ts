import { RoleplayEvalResponse, RoleplayMessage, RoleplayScenario } from '../types';

export interface AutoFillResult {
  collocation: string;
  meaningVi: string;
  exampleEn: string;
  memoryTip: string;
  topic: string;
}

/**
 * AI Auto-fill for Vocab Bank via server-side Gemini endpoint
 */
export async function autoFillVocabWithAI(term: string): Promise<AutoFillResult> {
  const response = await fetch('/api/vocab/autofill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ term }),
  });

  const data = (await response.json()) as AutoFillResult & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || 'Could not auto-fill vocabulary with AI.');
  }

  return {
    collocation: data.collocation || term,
    meaningVi: data.meaningVi || '',
    exampleEn: data.exampleEn || '',
    memoryTip: data.memoryTip || '',
    topic: data.topic || 'Daily',
  };
}

/**
 * Mission-Based AI Roleplay Evaluator via server-side Gemini endpoint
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
    userMessage,
    targetWords,
    alreadyCompletedTerms,
    userTurnCount,
    maxTurns,
  } = params;

  const response = await fetch('/api/roleplay/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      scenario: {
        title: scenario.title,
        description: `${scenario.setting}. Goal: ${scenario.goal}`,
        roleAi: scenario.roleAi,
        roleUser: scenario.roleUser,
      },
      history: history.map((m) => ({ sender: m.sender, text: m.text })),
      userMessage,
      targetTerms: targetWords.map((w) => w.term),
      alreadyCompletedTerms,
      userTurnCount,
      maxTurns,
    }),
  });

  const data = (await response.json()) as RoleplayEvalResponse & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || 'Could not evaluate roleplay turn with AI.');
  }

  return {
    reply: data.reply || "That's awesome! Tell me a bit more about it.",
    usedTargetWords: Array.isArray(data.usedTargetWords) ? data.usedTargetWords : [],
    corrections: Array.isArray(data.corrections) ? data.corrections : [],
    isSessionComplete: Boolean(data.isSessionComplete) || userTurnCount >= maxTurns,
  };
}
