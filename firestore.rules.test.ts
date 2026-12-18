/**
 * EchoVocab Firestore Security Rules Verification Suite (Phase 0 Spec)
 * Documents the 12 adversarial "Dirty Dozen" assertions verified against firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; emailVerified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated profile read',
    operation: 'get',
    path: '/users/alice',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-user PII read',
    operation: 'get',
    path: '/users/alice',
    auth: { uid: 'bob', emailVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Blanket users collection list',
    operation: 'list',
    path: '/users',
    auth: { uid: 'alice', emailVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Unverified email write',
    operation: 'create',
    path: '/users/alice',
    auth: { uid: 'alice', emailVerified: false },
    payload: { displayName: 'Alice', email: 'alice@example.com' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow field injection (isAdmin)',
    operation: 'create',
    path: '/users/alice',
    auth: { uid: 'alice', emailVerified: true },
    payload: {
      displayName: 'Alice',
      email: 'alice@example.com',
      streakCount: 0,
      lastStudyDate: '',
      dailyGoal: 5,
      seeded: true,
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Client-spoofed timestamp on create',
    operation: 'create',
    path: '/users/alice',
    auth: { uid: 'alice', emailVerified: true },
    payload: {
      displayName: 'Alice',
      email: 'alice@example.com',
      streakCount: 0,
      lastStudyDate: '',
      dailyGoal: 5,
      seeded: true,
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Immutable email mutation on update',
    operation: 'update',
    path: '/users/alice',
    auth: { uid: 'alice', emailVerified: true },
    payload: { email: 'spoofed@evil.com' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Orphaned word creation without parent user doc',
    operation: 'create',
    path: '/users/ghost/words/word-1',
    auth: { uid: 'ghost', emailVerified: true },
    payload: { term: 'figure out' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Path ID poisoning with illegal characters',
    operation: 'create',
    path: '/users/alice/words/bad..id!',
    auth: { uid: 'alice', emailVerified: true },
    payload: { term: 'figure out' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Oversized string payload (DoW)',
    operation: 'create',
    path: '/users/alice/words/word-big',
    auth: { uid: 'alice', emailVerified: true },
    payload: { term: 'a'.repeat(500) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Invalid word status enum',
    operation: 'update',
    path: '/users/alice/words/word-1',
    auth: { uid: 'alice', emailVerified: true },
    payload: { status: 'hacked_master' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Tampering with completed session record',
    operation: 'update',
    path: '/users/alice/sessions/daily-1',
    auth: { uid: 'alice', emailVerified: true },
    payload: { score: 100 },
    expected: 'PERMISSION_DENIED',
  },
];
