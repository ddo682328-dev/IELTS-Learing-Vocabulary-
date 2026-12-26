import { WordDeepDive } from '../services/gemini';

const DEEP_DIVE_CACHE_KEY = 'echovocab_deep_dive_v1';
const MAX_CACHE_ENTRIES = 150;

function readCacheMap(): Record<string, WordDeepDive> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(DEEP_DIVE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, WordDeepDive>;
  } catch {
    return {};
  }
}

function writeCacheMap(map: Record<string, WordDeepDive>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DEEP_DIVE_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function getCachedDeepDive(term: string): WordDeepDive | null {
  const key = term.trim().toLowerCase();
  if (!key) return null;
  const map = readCacheMap();
  return map[key] || null;
}

export function saveCachedDeepDive(data: WordDeepDive): void {
  const key = data.term.trim().toLowerCase();
  if (!key) return;
  const map = readCacheMap();
  map[key] = data;

  const entries = Object.entries(map);
  if (entries.length > MAX_CACHE_ENTRIES) {
    entries.sort((a, b) => (b[1].cachedAt || 0) - (a[1].cachedAt || 0));
    const trimmed: Record<string, WordDeepDive> = {};
    for (const [k, v] of entries.slice(0, MAX_CACHE_ENTRIES)) {
      trimmed[k] = v;
    }
    writeCacheMap(trimmed);
    return;
  }

  writeCacheMap(map);
}
