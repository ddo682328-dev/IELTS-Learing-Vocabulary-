export type WordStatus = 'new' | 'learning' | 'reflex_ready' | 'mastered_in_speech';
export type ReviewRating = 'again' | 'hard' | 'good' | 'easy';
export type SessionType = 'daily' | 'reflex' | 'roleplay';
export type TabId = 'today' | 'vocab' | 'reflex' | 'roleplay' | 'stats';
export type ScenarioCategory = 'Daily' | 'Work' | 'Travel' | 'Social';
export type ScenarioDifficulty = 'Beginner' | 'Intermediate' | 'Confident';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  streakCount: number;
  lastStudyDate: string; // YYYY-MM-DD or ''
  dailyGoal: number;
  createdAt: number; // epoch ms
}

export interface SRSData {
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  nextReviewAt: number; // epoch ms
}

export interface WordStats {
  reflexAttempts: number;
  reflexCorrect: number;
  avgResponseTimeMs: number;
  usedInRoleplayCount: number;
}

export interface VocabWord {
  id: string;
  term: string;
  collocation: string;
  meaningVi: string;
  exampleEn: string;
  memoryTip: string;
  topic: string;
  status: WordStatus;
  srs: SRSData;
  stats: WordStats;
  createdAt?: number;
  updatedAt: number;
}

export interface RoleplayCorrection {
  original: string;
  natural: string;
  reasonVi: string;
}

export interface IeltsSpeakingFeedback {
  bandEstimate: string;
  fluencyNote: string;
  lexicalNote: string;
}

export interface FeedbackSummary {
  scenarioTitle: string;
  scenarioTopic?: string;
  usedWords: string[];
  missedWords: string[];
  corrections: RoleplayCorrection[];
  ieltsFeedback?: IeltsSpeakingFeedback;
}

export interface StudySession {
  id: string;
  type: SessionType;
  completedAt: number;
  score: number; // 0-100
  avgResponseTimeMs?: number;
  wordsPracticed: string[];
  missionsCompleted: string[];
  feedbackSummary?: FeedbackSummary;
}

export interface SuggestedChunk {
  term: string;
  meaningVi: string;
}

export interface RoleplayScenario {
  id: string;
  title: string;
  titleVi: string;
  category: ScenarioCategory;
  difficulty: ScenarioDifficulty;
  estimatedMinutes: number;
  roleAi: string;
  roleUser: string;
  setting: string;
  goal: string;
  openingLine: string;
  suggestedChunks: SuggestedChunk[];
}

export interface RoleplayMessage {
  id: string;
  sender: 'ai' | 'user';
  text: string;
  matchedTerms?: string[];
  timestamp: number;
}

export interface RoleplayEvalResponse {
  reply: string;
  usedTargetWords: string[];
  corrections: RoleplayCorrection[];
  isSessionComplete: boolean;
}

export interface ToastMessage {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  text: string;
}
