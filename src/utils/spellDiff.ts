export interface SpellDiffToken {
  char: string;
  status: 'match' | 'missing' | 'extra';
}

export function normalizeListeningAnswer(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/\.+$/, '')
    .trim();
}

function stripCurrencyAndHyphens(raw: string): string {
  return raw
    .replace(/[£$€]/g, '')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export function isListeningAnswerCorrect(
  userInput: string,
  acceptedAnswers: string[]
): { correct: boolean; bestTarget: string } {
  const fallback = acceptedAnswers[0] || '';
  const normUser = normalizeListeningAnswer(userInput);
  if (!normUser || acceptedAnswers.length === 0) {
    return { correct: false, bestTarget: fallback };
  }

  const looseUser = stripCurrencyAndHyphens(normUser);
  let bestTarget = fallback;
  let bestDist = Number.POSITIVE_INFINITY;

  for (const cand of acceptedAnswers) {
    const normCand = normalizeListeningAnswer(cand);
    const looseCand = stripCurrencyAndHyphens(normCand);
    if (normUser === normCand || (looseUser && looseUser === looseCand)) {
      return { correct: true, bestTarget: cand };
    }
    const dist = levenshtein(normUser, normCand);
    if (dist < bestDist) {
      bestDist = dist;
      bestTarget = cand;
    }
  }

  return { correct: false, bestTarget };
}

/**
 * Character-level LCS diff to visually highlight missing or extra letters
 * (e.g. "milenium" vs "millennium").
 */
export function computeSpellDiff(userInput: string, targetAnswer: string): SpellDiffToken[] {
  const uRaw = userInput.trim().replace(/\s+/g, ' ');
  const tRaw = targetAnswer.trim().replace(/\s+/g, ' ');
  const u = uRaw.toLowerCase();
  const t = tRaw.toLowerCase();

  const m = u.length;
  const n = t.length;
  if (m === 0) {
    return Array.from(tRaw, (char) => ({ char, status: 'missing' as const }));
  }
  if (n === 0) {
    return Array.from(uRaw, (char) => ({ char, status: 'extra' as const }));
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (u[i - 1] === t[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  const reversed: SpellDiffToken[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && u[i - 1] === t[j - 1]) {
      reversed.push({ char: tRaw[j - 1], status: 'match' });
      i -= 1;
      j -= 1;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      reversed.push({ char: tRaw[j - 1], status: 'missing' });
      j -= 1;
    } else {
      reversed.push({ char: uRaw[i - 1], status: 'extra' });
      i -= 1;
    }
  }

  return reversed.reverse();
}
