#!/usr/bin/env python3
"""Sync the active 3-day vocabulary assignment from IELTS Duong Vu LMS.

Reads credentials strictly from environment variables (never hardcoded):
  IDV_CLASS   (e.g. IDV-L86)
  IDV_STUDENT (student code)
  IDV_PIN     (student PIN)

Optionally reads VITE_GEMINI_API_KEY from .env.local to enrich any brand-new
words not yet present in src/data/idvL86Words.ts.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE_URL = "https://ieltsduongvu.com"
REPO_ROOT = Path(__file__).resolve().parent.parent
ENV_PATH = REPO_ROOT / ".env.local"
BANK_PATH = REPO_ROOT / "src" / "data" / "idvL86Words.ts"
SPRINT_PATH = REPO_ROOT / "src" / "data" / "idvSprint.ts"
ALLOWED_TOPICS = ["Daily", "Work", "Social", "Travel", "Tech", "Education", "Environment", "General"]


def api_req(path: str, method: str = "GET", body: dict | None = None, token: str | None = None) -> dict:
    headers = {"Content-Type": "application/json"}
    if token:
        headers["X-LMS-Token"] = token
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(BASE_URL + path, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def clean_term(raw: str) -> str:
    s = re.sub(r"^[\-\*\•\s]+", "", (raw or "").strip())
    s = re.sub(r"\s*\((?:adj|adv|n|v|prep|conj|pron|phr|n\.|v\.|adj\.|adv\.)\)\s*", " ", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip()
    return s[:100]


def clean_meaning(raw: str) -> str:
    s = (raw or "").strip()
    if "\t" in s:
        parts = [p.strip() for p in s.split("\t") if p.strip()]
        if len(parts) >= 2:
            pos = parts[0]
            meaning = " ".join(parts[1:])
            s = f"({pos}) {meaning}"
        else:
            s = " ".join(parts)
    s = re.sub(r"\s+", " ", s).strip()
    return (s or "nghĩa tiếng Việt")[:240]


def read_gemini_key() -> str:
    env_key = os.environ.get("VITE_GEMINI_API_KEY", "").strip()
    if env_key and not env_key.startswith("MY_"):
        return env_key
    if not ENV_PATH.exists():
        return ""
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line.startswith("VITE_GEMINI_API_KEY="):
            val = line.split("=", 1)[1].strip().strip('"').strip("'")
            if val and not val.startswith("MY_"):
                return val
    return ""


def enrich_missing_words(new_items: list[dict], api_key: str) -> None:
    if not new_items or not api_key:
        return
    compact = [{"id": w["id"], "term": w["term"], "meaningVi": w["meaningVi"]} for w in new_items]
    prompt = f"""Bạn là chuyên gia IELTS. Phân loại chủ đề và viết ghi chú học nhanh cho danh sách từ vựng sau.
Với mỗi từ (giữ nguyên `id`), trả về JSON array gồm các object có đúng 5 trường:
- "id": giữ nguyên id
- "topic": chọn ĐÚNG 1 trong: {ALLOWED_TOPICS}
- "collocation": 1 collocation tiếng Anh tự nhiên (<= 70 ký tự)
- "exampleEn": 1 câu ví dụ tiếng Anh ngắn tự nhiên Band 5.5-6.5 (<= 140 ký tự)
- "memoryTip": mẹo nhớ ngắn bằng tiếng Việt (<= 100 ký tự)

Danh sách từ:
{json.dumps(compact, ensure_ascii=False)}
Chỉ trả về JSON array hợp lệ."""

    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={api_key}"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.3, "responseMimeType": "application/json"},
    }
    for attempt in range(5):
        try:
            req = urllib.request.Request(
                url,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            text = data["candidates"][0]["content"]["parts"][0]["text"]
            enriched = {item["id"]: item for item in json.loads(text) if isinstance(item, dict) and item.get("id")}
            for w in new_items:
                e = enriched.get(w["id"])
                if not e:
                    continue
                t = e.get("topic", "General")
                w["topic"] = t if t in ALLOWED_TOPICS else "General"
                if (e.get("collocation") or "").strip():
                    w["collocation"] = e["collocation"].strip()[:160]
                if (e.get("exampleEn") or "").strip():
                    w["exampleEn"] = e["exampleEn"].strip()[:320]
                if (e.get("memoryTip") or "").strip():
                    w["memoryTip"] = f"[IDV-L86] {e['memoryTip'].strip()}"[:320]
            return
        except urllib.error.HTTPError as err:
            if err.code in (429, 500, 502, 503, 504) and attempt < 4:
                time.sleep(2 ** attempt)
                continue
            print(f"Warning: Gemini enrichment failed with HTTP {err.code}; keeping defaults.")
            return
        except Exception as err:
            print(f"Warning: Gemini enrichment error: {err}; keeping defaults.")
            return


def load_bank() -> tuple[str, re.Match[str], list[dict]]:
    content = BANK_PATH.read_text(encoding="utf-8")
    m = re.search(r"export const IDV_L86_WORD_SEEDS: IdvWordSeed\[\] = (\[.*?\]);", content, re.S)
    if not m:
        raise RuntimeError(f"Could not parse IDV_L86_WORD_SEEDS in {BANK_PATH}")
    return content, m, json.loads(m.group(1))


def save_bank(content: str, match: re.Match[str], seeds: list[dict]) -> None:
    new_json = json.dumps(seeds, ensure_ascii=False, indent=2)
    BANK_PATH.write_text(content[: match.start(1)] + new_json + content[match.end(1) :], encoding="utf-8")


def load_existing_sprint() -> dict | None:
    if not SPRINT_PATH.exists():
        return None
    try:
        content = SPRINT_PATH.read_text(encoding="utf-8")
        m = re.search(
            r"export const IDV_ACTIVE_SPRINT: IdvSprintMeta = (\{.*?\});\n\nconst",
            content,
            re.S,
        )
        if not m:
            return None
        return json.loads(m.group(1))
    except Exception:
        return None


def main() -> None:
    class_code = os.environ.get("IDV_CLASS", "").strip()
    student_code = os.environ.get("IDV_STUDENT", "").strip()
    pin = os.environ.get("IDV_PIN", "").strip()
    if not class_code or not student_code or not pin:
        raise SystemExit("Missing required env vars: IDV_CLASS, IDV_STUDENT, IDV_PIN")

    r1 = api_req("/api/lms/login", "POST", {"classCode": class_code, "studentCode": student_code})
    r2 = api_req("/api/lms/pin/verify", "POST", {"tempToken": r1["tempToken"], "pin": pin})
    token = r2["token"]

    try:
        assignments = api_req("/api/lms/my-assignments", token=token).get("assignments", [])
        vocab_asgs = [a for a in assignments if a.get("exerciseType") == "vocabulary"]
        if not vocab_asgs:
            raise RuntimeError("No vocabulary assignments found on LMS.")

        active_asg = next((a for a in vocab_asgs if a.get("myStatus") != "graded"), vocab_asgs[0])
        ex_id = active_asg["exerciseId"]
        all_words = api_req("/api/lms/games/vocabulary-source?sourceType=assigned_all", token=token).get("words", [])
        sprint_raw = [w for w in all_words if str(w.get("word_id", "")).startswith(f"{ex_id}::")]
    finally:
        try:
            api_req("/api/lms/logout", "POST", {}, token=token)
        except Exception:
            pass

    if not sprint_raw:
        raise RuntimeError(f"No words found for active assignment {ex_id}")

    # Load and clean existing bank (strip stray tab characters in meaningVi)
    bank_content, bank_match, bank_seeds = load_bank()
    tabs_cleaned = 0
    for w in bank_seeds:
        cleaned_m = clean_meaning(w.get("meaningVi", ""))
        if cleaned_m != w.get("meaningVi", ""):
            w["meaningVi"] = cleaned_m
            tabs_cleaned += 1

    bank_by_term = {w["term"].strip().lower(): w for w in bank_seeds}
    sprint_words: list[dict] = []
    brand_new: list[dict] = []
    seen_terms: set[str] = set()

    for w in sprint_raw:
        term = clean_term(w.get("word", ""))
        if not term:
            continue
        key = term.lower()
        if key in seen_terms:
            continue
        seen_terms.add(key)
        meaning = clean_meaning(w.get("meaning", ""))

        existing = bank_by_term.get(key)
        if existing:
            item = {
                "id": existing["id"],
                "term": existing["term"],
                "collocation": existing["collocation"],
                "meaningVi": clean_meaning(existing.get("meaningVi") or meaning),
                "exampleEn": existing.get("exampleEn", ""),
                "memoryTip": existing.get("memoryTip", ""),
                "topic": existing.get("topic", "General"),
            }
        else:
            h = hashlib.md5(f"{w.get('word_id', '')}-{term}".encode("utf-8")).hexdigest()[:10]
            item = {
                "id": f"idv-l86-{h}",
                "term": term,
                "collocation": term,
                "meaningVi": meaning,
                "exampleEn": (w.get("context_sentence") or "").strip()[:320],
                "memoryTip": f"[{class_code}] {active_asg.get('exerciseTitle') or active_asg.get('title') or ''}"[:320],
                "topic": "General",
            }
            brand_new.append(item)
        sprint_words.append(item)

    if brand_new:
        enrich_missing_words(brand_new, read_gemini_key())
        bank_seeds.extend(brand_new)

    if tabs_cleaned > 0 or brand_new:
        save_bank(bank_content, bank_match, bank_seeds)

    existing_sprint = load_existing_sprint()
    comparable_new = {
        "classCode": class_code,
        "sessionNumber": int(active_asg.get("sessionNumber") or 0),
        "exerciseId": ex_id,
        "title": str(active_asg.get("exerciseTitle") or active_asg.get("title") or "IDV Vocabulary Sprint"),
        "deadlineIso": str(active_asg.get("deadline") or ""),
        "words": sprint_words,
    }
    if existing_sprint is not None:
        comparable_old = {
            "classCode": existing_sprint.get("classCode", ""),
            "sessionNumber": int(existing_sprint.get("sessionNumber") or 0),
            "exerciseId": existing_sprint.get("exerciseId", ""),
            "title": existing_sprint.get("title", ""),
            "deadlineIso": existing_sprint.get("deadlineIso", ""),
            "words": existing_sprint.get("words", []),
        }
        if comparable_old == comparable_new and tabs_cleaned == 0 and not brand_new:
            print("No sprint changes detected; skipping write.")
            return

    sprint_meta = {
        **comparable_new,
        "syncedAtIso": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }

    ts_out = f"""import {{ VocabWord }} from '../types';
import {{ IdvWordSeed }} from './idvL86Words';

export interface IdvSprintMeta {{
  classCode: string;
  sessionNumber: number;
  exerciseId: string;
  title: string;
  deadlineIso: string;
  syncedAtIso: string;
  words: IdvWordSeed[];
}}

export const IDV_ACTIVE_SPRINT: IdvSprintMeta = {json.dumps(sprint_meta, ensure_ascii=False, indent=2)};

const SPRINT_TERM_SET = new Set(
  IDV_ACTIVE_SPRINT.words.map((w) => w.term.trim().toLowerCase())
);
const SPRINT_ID_SET = new Set(IDV_ACTIVE_SPRINT.words.map((w) => w.id));

export function isSprintWord(word: Pick<VocabWord, 'id' | 'term'>): boolean {{
  return SPRINT_ID_SET.has(word.id) || SPRINT_TERM_SET.has(word.term.trim().toLowerCase());
}}

export function getSprintWordsFromBank(words: VocabWord[]): VocabWord[] {{
  const matched = words.filter((w) => isSprintWord(w));
  const orderMap = new Map(
    IDV_ACTIVE_SPRINT.words.map((w, idx) => [w.term.trim().toLowerCase(), idx])
  );
  return matched.sort(
    (a, b) =>
      (orderMap.get(a.term.trim().toLowerCase()) ?? 999) -
      (orderMap.get(b.term.trim().toLowerCase()) ?? 999)
  );
}}

export function createIdvSprintWords(): VocabWord[] {{
  const now = Date.now();
  return IDV_ACTIVE_SPRINT.words.map((item) => ({{
    ...item,
    status: 'new',
    srs: {{
      intervalDays: 0,
      easeFactor: 2.5,
      repetitions: 0,
      nextReviewAt: now - 1000,
    }},
    stats: {{
      reflexAttempts: 0,
      reflexCorrect: 0,
      avgResponseTimeMs: 0,
      usedInRoleplayCount: 0,
    }},
    createdAt: now,
    updatedAt: now,
  }}));
}}
"""
    SPRINT_PATH.write_text(ts_out, encoding="utf-8")
    print(
        f"Synced sprint: Lesson {sprint_meta['sessionNumber']} - {sprint_meta['title']} "
        f"({len(sprint_words)} words, {len(brand_new)} brand new, {tabs_cleaned} tab meanings cleaned)."
    )


if __name__ == "__main__":
    main()
