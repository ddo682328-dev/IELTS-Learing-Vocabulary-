import type { CambridgeCategory } from '../data/cambridgeDictationCatalog';
import { computeSpellDiff, isListeningAnswerCorrect, SpellDiffToken } from './spellDiff';

export interface SmartClozeSegmentText {
  type: 'text';
  text: string;
}

export interface SmartClozeSegmentBlank {
  type: 'blank';
  blankIndex: number;
  target: string; // word/token to match (e.g. "opposite", "£120", "corridor")
  hint: string; // first-letter + length hint
}

export type SmartClozeSegment = SmartClozeSegmentText | SmartClozeSegmentBlank;

export interface SmartClozeSpec {
  segments: SmartClozeSegment[];
  blanks: Array<{
    blankIndex: number;
    target: string;
    hint: string;
  }>;
  saveableKeywords: string[];
}

export interface FullSentenceWordResult {
  targetWord: string;
  userWord: string;
  match: boolean;
  status: 'match' | 'typo' | 'missing';
  diff?: SpellDiffToken[];
}

export interface FullSentenceGrade {
  accuracy: number; // 0..100
  matchedCount: number;
  totalCount: number;
  allCorrect: boolean;
  extraWords: string[];
  words: FullSentenceWordResult[];
}

const STOPWORDS = new Set<string>([
  'a', 'an', 'the', 'and', 'or', 'but', 'so', 'if', 'as', 'at', 'by', 'for', 'from',
  'in', 'into', 'of', 'on', 'to', 'with', 'up', 'out', 'off', 'over', 'down', 'about',
  'i', 'me', 'my', 'mine', 'you', 'your', 'yours', 'he', 'him', 'his', 'she', 'her',
  'hers', 'it', 'its', 'we', 'us', 'our', 'ours', 'they', 'them', 'their', 'theirs',
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'done', 'doing',
  'have', 'has', 'had', 'having',
  'can', 'could', 'will', 'would', 'shall', 'should', 'may', 'might', 'must',
  'this', 'that', 'these', 'those', 'there', 'here', 'where', 'when', 'what', 'which',
  'who', 'whom', 'whose', 'why', 'how',
  'no', 'not', 'yes', 'yeah', 'yep', 'ok', 'okay', 'oh', 'uh', 'um', 'er', 'ah', 'huh',
  'well', 'just', 'very', 'too', 'also', 'even', 'only', 'still', 'then', 'than',
  'now', 'all', 'any', 'some', 'such', 'more', 'most', 'much', 'many', 'own', 'other',
  'really', 'actually', 'basically', 'probably', 'quite', 'pretty', 'bit', 'lot', 'lots',
  'get', 'got', 'go', 'goes', 'went', 'gone', 'going', 'come', 'came', 'make', 'made',
  'take', 'took', 'see', 'saw', 'say', 'said', 'know', 'knew', 'think', 'thought',
  'like', 'want', 'wanted', 'need', 'needed', 'mean', 'meant', 'put', 'let', 'try',
  'sure', 'fine', 'good', 'great', 'nice', 'right', 'oh', 'hi', 'hello', 'hey', 'bye',
  'thanks', 'thank', 'please', 'sorry', 'excuse', 'yes', 'course', 'thing', 'things',
  'something', 'anything', 'everything', 'nothing', 'someone', 'anyone', 'everyone',
  'because', 'though', 'although', 'while', 'whether', 'until', 'since', 'after', 'before',
  'again', 'always', 'never', 'often', 'usually', 'sometimes', 'already', 'yet', 'ever',
  'i\'m', 'i\'d', 'i\'ll', 'i\'ve', 'you\'re', 'you\'d', 'you\'ll', 'you\'ve',
  'we\'re', 'we\'d', 'we\'ll', 'we\'ve', 'they\'re', 'they\'d', 'they\'ll', 'they\'ve',
  'he\'s', 'she\'s', 'it\'s', 'that\'s', 'there\'s', 'here\'s', 'what\'s', 'who\'s',
  'don\'t', 'doesn\'t', 'didn\'t', 'won\'t', 'wouldn\'t', 'can\'t', 'couldn\'t',
  'shouldn\'t', 'isn\'t', 'aren\'t', 'wasn\'t', 'weren\'t', 'haven\'t', 'hasn\'t', 'hadn\'t',
  'let\'s',
]);

const SPATIAL_KEYWORDS = new Set<string>([
  'north', 'south', 'east', 'west', 'northern', 'southern', 'eastern', 'western',
  'left', 'right', 'opposite', 'adjacent', 'beyond', 'past', 'through', 'across',
  'along', 'corner', 'bend', 'straight', 'ahead', 'facing', 'between', 'behind',
  'bottom', 'top', 'middle', 'centre', 'center', 'clockwise', 'turning', 'junction',
  'crossroads', 'parallel', 'winding', 'via', 'directly', 'entrance', 'reception',
  'corridor', 'warehouse', 'courtyard', 'factory', 'footpath', 'path', 'paths',
  'bridge', 'river', 'pond', 'lake', 'stables', 'gallery', 'galleries', 'staircase',
  'walkway', 'car', 'park', 'hall', 'gate', 'island', 'barn', 'cafe', 'café',
  'exhibition', 'lockers', 'locker', 'building', 'buildings', 'boundary', 'road',
  'harbour', 'harbor', 'tower', 'wing', 'floor', 'ground', 'grounds', 'site',
  'yard', 'garden', 'gardens', 'trees', 'woods', 'forest', 'field', 'stream',
  'entrance', 'exit', 'door', 'side', 'end', 'far', 'beside', 'near',
]);

const NUMBER_TIME_WORDS = new Set<string>([
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen',
  'eighteen', 'nineteen', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy',
  'eighty', 'ninety', 'hundred', 'thousand', 'million', 'quarter', 'half',
  'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'double', 'twin', 'single',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september',
  'october', 'november', 'december', 'weekend', 'annual', 'morning', 'afternoon',
  'evening', 'midnight', 'noon', 'pound', 'pounds', 'dollar', 'dollars', 'euro',
  'pence', 'percent', 'per', 'cent', 'fortnight', 'monthly', 'weekly', 'daily',
]);

const SPATIAL_PHRASES = [
  'opposite side', 'far corner', 'main road', 'covered walkway', 'car park',
  'straight ahead', 'turning to the left', 'turning to the right', 'on the left',
  'on the right', 'on your left', 'on your right', 'next to', 'at the end',
  'far side', 'at the bottom', 'in the middle', 'changing rooms', 'ticket office',
  'visitor centre', 'visitor center', 'community hall', 'farm shop', 'sports centre',
  'sports center', 'bike racks', 'reception area', 'coffee room',
];

const SHORT_FILLER_EXACT = new Set<string>([
  'ok', 'okay', 'oh', 'ah', 'yes', 'yeah', 'yep', 'no', 'nope', 'great', 'right',
  'good', 'fine', 'sure', 'definitely', 'possibly', 'certainly', 'absolutely',
  'exactly', 'really', 'indeed', 'uh huh', 'mm hmm', 'ok good', 'ok great',
  'ok thanks', 'yes definitely', 'yes please', 'no problem', 'thank you', 'thanks',
  'thanks very much', 'thank you very much', 'sounds good', 'oh thats fine',
  'oh thats great', 'thats fine', 'thats good', 'thats great', 'thats right',
  'i see', 'got it', 'all right', 'alright', 'of course', 'youre welcome',
  'no worries', 'lovely', 'wonderful', 'fantastic', 'perfect', 'brilliant',
  'excellent', 'cool', 'nice', 'hello', 'hi', 'hey', 'good morning', 'good afternoon',
  'good evening', 'bye', 'goodbye', 'just a moment', 'oh right', 'oh yes', 'oh no',
  'oh ok', 'oh really', 'oh great', 'oh i see', 'ok then', 'right ok', 'yes i do',
  'yes it is', 'no it isnt',
]);

function normalizeToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/^[^a-z0-9£$€%]+|[^a-z0-9%]+$/g, '')
    .trim();
}

function normalizeSentenceWords(raw: string): string[] {
  return raw
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/[.,?!;:"()[\]{}—–…]/g, ' ')
    .replace(/[-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => w.trim())
    .filter(Boolean);
}

function cleanCompareWord(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/[£$€.,?!;:"()[\]{}—–…]/g, '')
    .trim();
}

export function buildClozeHint(target: string): string {
  const clean = target.trim();
  if (!clean) return '';
  if (/^\d/.test(clean) || /^[£$€]\d/.test(clean)) {
    return `(số/giá · ${clean.length} ký tự)`;
  }
  if (clean.length <= 2) {
    return `${clean[0]}${'_'.repeat(Math.max(1, clean.length - 1))} (${clean.length})`;
  }
  return `${clean[0]}${'_'.repeat(clean.length - 1)} (${clean.length})`;
}

export function buildFullSentenceMask(sentence: string): string {
  return sentence
    .split(/(\s+)/)
    .map((part) => {
      if (/^\s+$/.test(part)) return part;
      return part.replace(/[A-Za-z0-9]+/g, (word) => {
        if (word.length === 1) return '_';
        return word[0] + '_'.repeat(word.length - 1);
      });
    })
    .join('');
}

export function isShortFillerSentence(text: string): boolean {
  const cleaned = text
    .toLowerCase()
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/[^a-z0-9\s']/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return true;
  if (SHORT_FILLER_EXACT.has(cleaned)) return true;

  const words = cleaned.split(' ').filter(Boolean);
  if (words.length <= 3) {
    const hasDigitOrCurrency = /[\d£$€%]/.test(text);
    const hasSpatial = words.some((w) => SPATIAL_KEYWORDS.has(w) && w !== 'right' && w !== 'end' && w !== 'side');
    if (!hasDigitOrCurrency && !hasSpatial) {
      return true;
    }
  }
  return false;
}

interface RawToken {
  raw: string;
  isWord: boolean;
  clean: string;
  score: number;
  wordPos: number;
}

function scoreWordToken(clean: string, category: CambridgeCategory): number {
  if (!clean) return -1;
  // Never blank ultra-short pure punctuation or single letters
  if (clean.length <= 1 && !/\d/.test(clean)) return -1;

  // Numbers / prices / times / percentages
  if (/[\d£$€%]/.test(clean)) return 90;

  // Spatial terms (especially prized in Map exercises)
  if (SPATIAL_KEYWORDS.has(clean)) {
    return category === 'map' ? 100 : 75;
  }

  if (STOPWORDS.has(clean)) return -1;

  if (NUMBER_TIME_WORDS.has(clean)) return 90;

  // Avoid blanking words with contractions that aren't meaningful nouns
  if (clean.includes("'") && clean.length <= 5) return -1;

  if (clean.length >= 6) return 60;
  if (clean.length >= 4) return 40;
  return 15;
}

function extractSaveableKeywords(
  sentence: string,
  tokens: RawToken[],
  category: CambridgeCategory
): string[] {
  const low = sentence.toLowerCase();
  const picked: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (phrase: string) => {
    const key = phrase.trim().toLowerCase();
    if (!key || key.length < 3 || seen.has(key)) return;
    if (/^\d+$/.test(key)) return;
    seen.add(key);
    picked.push(phrase.trim());
  };

  // Prioritize known spatial/IELTS phrases first
  for (const phrase of SPATIAL_PHRASES) {
    if (low.includes(phrase)) {
      pushUnique(phrase);
      if (picked.length >= 4) return picked;
    }
  }

  // Then pick highest-scoring non-numeric vocabulary words
  const candidates = tokens
    .filter((t) => t.isWord && !/[\d£$€%]/.test(t.clean) && t.clean.length >= 4 && !STOPWORDS.has(t.clean))
    .map((t) => ({
      clean: t.clean.replace(/'s$/, ''),
      score:
        (SPATIAL_KEYWORDS.has(t.clean) ? (category === 'map' ? 120 : 80) : 0) +
        (t.clean.length >= 7 ? 70 : t.clean.length >= 5 ? 50 : 25),
    }))
    .filter((c) => c.clean.length >= 4 && !STOPWORDS.has(c.clean))
    .sort((a, b) => b.score - a.score || b.clean.length - a.clean.length);

  for (const c of candidates) {
    pushUnique(c.clean);
    if (picked.length >= 4) break;
  }

  return picked;
}

export function buildSmartCloze(sentence: string, category: CambridgeCategory): SmartClozeSpec {
  // Split preserving whitespace and surrounding punctuation
  // Match either currency+number / word-with-optional-apostrophe-or-hyphen OR non-word chunks
  const regex = /([£$€]?\d[\d.,:%/-]*[a-zA-Z]*|[A-Za-zÀ-ÿ]+(?:['\u2019-][A-Za-zÀ-ÿ]+)*)/g;
  const tokens: RawToken[] = [];
  let lastIdx = 0;
  let wordCounter = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(sentence)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({
        raw: sentence.slice(lastIdx, match.index),
        isWord: false,
        clean: '',
        score: -1,
        wordPos: -1,
      });
    }
    const raw = match[0];
    const clean = normalizeToken(raw);
    tokens.push({
      raw,
      isWord: true,
      clean,
      score: scoreWordToken(clean, category),
      wordPos: wordCounter,
    });
    wordCounter += 1;
    lastIdx = regex.lastIndex;
  }
  if (lastIdx < sentence.length) {
    tokens.push({
      raw: sentence.slice(lastIdx),
      isWord: false,
      clean: '',
      score: -1,
      wordPos: -1,
    });
  }

  const totalWords = wordCounter;
  const targetBlanks = totalWords <= 7 ? 1 : totalWords <= 15 ? 2 : 3;

  const scoredCandidates = tokens
    .map((t, idx) => ({ idx, token: t }))
    .filter((x) => x.token.isWord && x.token.score > 0)
    .sort((a, b) => b.token.score - a.token.score || b.token.clean.length - a.token.clean.length || a.idx - b.idx);

  const chosenIdxSet = new Set<number>();
  const chosenWordPositions: number[] = [];

  // Pass 1: prefer non-adjacent positions
  for (const cand of scoredCandidates) {
    if (chosenIdxSet.size >= targetBlanks) break;
    const isAdjacent = chosenWordPositions.some((p) => Math.abs(p - cand.token.wordPos) <= 1);
    if (!isAdjacent) {
      chosenIdxSet.add(cand.idx);
      chosenWordPositions.push(cand.token.wordPos);
    }
  }

  // Pass 2: fill remaining blanks even if adjacent
  if (chosenIdxSet.size < targetBlanks) {
    for (const cand of scoredCandidates) {
      if (chosenIdxSet.size >= targetBlanks) break;
      if (!chosenIdxSet.has(cand.idx)) {
        chosenIdxSet.add(cand.idx);
        chosenWordPositions.push(cand.token.wordPos);
      }
    }
  }

  // Fallback if every token was a stopword / short filler
  if (chosenIdxSet.size === 0) {
    const longest = tokens
      .map((t, idx) => ({ idx, len: t.clean.length, isWord: t.isWord }))
      .filter((x) => x.isWord && x.len >= 2)
      .sort((a, b) => b.len - a.len)[0];
    if (longest) {
      chosenIdxSet.add(longest.idx);
    } else {
      const firstWord = tokens.findIndex((t) => t.isWord);
      if (firstWord >= 0) chosenIdxSet.add(firstWord);
    }
  }

  // Build ordered segments + blanks
  const segments: SmartClozeSegment[] = [];
  const blanks: SmartClozeSpec['blanks'] = [];
  let textBuffer = '';

  tokens.forEach((tok, idx) => {
    if (chosenIdxSet.has(idx)) {
      if (textBuffer) {
        segments.push({ type: 'text', text: textBuffer });
        textBuffer = '';
      }
      const blankIndex = blanks.length;
      const hint = buildClozeHint(tok.raw);
      blanks.push({ blankIndex, target: tok.raw, hint });
      segments.push({
        type: 'blank',
        blankIndex,
        target: tok.raw,
        hint,
      });
    } else {
      textBuffer += tok.raw;
    }
  });
  if (textBuffer) {
    segments.push({ type: 'text', text: textBuffer });
  }

  const saveableKeywords = extractSaveableKeywords(sentence, tokens, category);

  return { segments, blanks, saveableKeywords };
}

export function checkClozeBlank(userInput: string, targetWord: string): boolean {
  const accepted = [targetWord];
  const cleanPunct = targetWord.replace(/[.,?!;:"()]+$/, '');
  if (cleanPunct && cleanPunct !== targetWord) {
    accepted.push(cleanPunct);
  }
  // Allow numeric value without leading currency symbol
  if (/^[£$€]/.test(targetWord)) {
    accepted.push(targetWord.replace(/^[£$€]/, ''));
  }
  // Allow common UK/US spelling variants for centre/harbour/colour
  const lower = targetWord.toLowerCase();
  if (lower === 'centre') accepted.push('center');
  if (lower === 'center') accepted.push('centre');
  if (lower === 'harbour') accepted.push('harbor');
  if (lower === 'harbor') accepted.push('harbour');
  if (lower === 'colour') accepted.push('color');
  if (lower === 'color') accepted.push('colour');
  if (lower === 'café') accepted.push('cafe');
  if (lower === 'cafe') accepted.push('café');
  if (lower === 'metre') accepted.push('meter');
  if (lower === 'programme') accepted.push('program');
  if (lower === 'travelling') accepted.push('traveling');
  if (lower === 'mechanisation') accepted.push('mechanization');
  if (lower === 'organised') accepted.push('organized');
  if (lower === 'recognised') accepted.push('recognized');

  return isListeningAnswerCorrect(userInput, accepted).correct;
}

/**
 * Word-level alignment using LCS so missing/misspelled words are clearly pinpointed
 * and typos include character-level SpellDiffToken arrays.
 */
export function gradeFullSentence(userInput: string, targetSentence: string): FullSentenceGrade {
  const targetWords = normalizeSentenceWords(targetSentence);
  const userWords = normalizeSentenceWords(userInput);

  if (targetWords.length === 0) {
    return {
      accuracy: 100,
      matchedCount: 0,
      totalCount: 0,
      allCorrect: true,
      extraWords: [],
      words: [],
    };
  }

  const tClean = targetWords.map(cleanCompareWord);
  const uClean = userWords.map(cleanCompareWord);

  const m = tClean.length;
  const n = uClean.length;

  // LCS matrix for exact word matches
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (tClean[i - 1] && tClean[i - 1] === uClean[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  // Backtrack aligned pairs (target index -> user index if exact match)
  const matchedUserForTarget = new Map<number, number>();
  const usedUserIdx = new Set<number>();
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (tClean[i - 1] && tClean[i - 1] === uClean[j - 1]) {
      matchedUserForTarget.set(i - 1, j - 1);
      usedUserIdx.add(j - 1);
      i -= 1;
      j -= 1;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i -= 1;
    } else {
      j -= 1;
    }
  }

  // Pair remaining unmatched user words between matched anchors as typos
  const results: FullSentenceWordResult[] = targetWords.map((tw, idx) => {
    const uIdx = matchedUserForTarget.get(idx);
    if (uIdx !== undefined) {
      return {
        targetWord: tw,
        userWord: userWords[uIdx],
        match: true,
        status: 'match',
      };
    }
    return {
      targetWord: tw,
      userWord: '',
      match: false,
      status: 'missing',
      diff: computeSpellDiff('', tw),
    };
  });

  // Assign nearest unused user words within each gap between matched anchors
  let tCursor = 0;
  let uCursor = 0;
  while (tCursor < m) {
    if (matchedUserForTarget.has(tCursor)) {
      uCursor = matchedUserForTarget.get(tCursor)! + 1;
      tCursor += 1;
      continue;
    }
    let tEnd = tCursor;
    while (tEnd < m && !matchedUserForTarget.has(tEnd)) tEnd += 1;
    const uEnd = tEnd < m ? matchedUserForTarget.get(tEnd)! : n;

    let k = 0;
    while (tCursor + k < tEnd && uCursor + k < uEnd) {
      const ti = tCursor + k;
      const ui = uCursor + k;
      const uWord = userWords[ui];
      usedUserIdx.add(ui);
      // Accept single-word variant like centre/center, £120/120
      const ok = checkClozeBlank(uWord, targetWords[ti]);
      results[ti] = {
        targetWord: targetWords[ti],
        userWord: uWord,
        match: ok,
        status: ok ? 'match' : 'typo',
        diff: ok ? undefined : computeSpellDiff(uWord, targetWords[ti]),
      };
      k += 1;
    }
    tCursor = tEnd;
    uCursor = uEnd;
  }

  const extraWords = userWords.filter((_, idx) => !usedUserIdx.has(idx));
  const matchedCount = results.filter((r) => r.match).length;
  const accuracy = Math.round((matchedCount / m) * 100);
  const allCorrect = matchedCount === m && extraWords.length === 0;

  return {
    accuracy,
    matchedCount,
    totalCount: m,
    allCorrect,
    extraWords,
    words: results,
  };
}
