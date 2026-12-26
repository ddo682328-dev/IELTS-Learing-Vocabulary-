#!/usr/bin/env python3
"""
Fetch Cambridge IELTS 16-21 Listening (Part 1 + Part 2 Map/Plan exercises)
from dailydictation.com sequentially with gentle rate-limiting and generate:
  - src/data/cambridgeDictationCatalog.ts
  - src/data/cambridgeDictationData.ts
"""
import html as html_lib
import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Dict, List, Optional, Tuple

BASE_URL = "https://dailydictation.com"
INDEX_URL = f"{BASE_URL}/exercises/ielts-listening"
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; IELTS-Vocab-Study/1.0)"}

VERIFIED_MAP_SLUGS = {
    "cam16-test-1-part-2.517": "orientate yourselves around the site",
    "cam16-test-4-part-2.530": "have a look at the map",
    "cam18-test-2-part-2.772": "map of the proposed development",
    "cam18-test-4-part-2.780": "main gallery's called Town and Country",
    "cam19-test-1-part-2.1384": "taking our visitors to Farley House",
    "cam20-test-3-part-2.2233": "Take a look at the map",
    "cam21-test-2-part-2.2369": "Many of the buildings around the mine",
}

KNOWN_MAP_META = {
    "cam16-test-1-part-2.517": (
        "Stevenson's Site Plan",
        "Sơ đồ nhà máy & khu văn phòng Stevenson's",
        "Work",
    ),
    "cam16-test-4-part-2.530": (
        "Recreation Ground Map",
        "Bản đồ cải tạo khu công viên & sinh hoạt cộng đồng",
        "Environment",
    ),
    "cam18-test-2-part-2.772": (
        "Nunston Housing Development Map",
        "Quy hoạch khu dân cư mới Nunston",
        "Environment",
    ),
    "cam18-test-4-part-2.780": (
        "Museum of Farming Life Plan",
        "Sơ đồ Bảo tàng Đời sống Nông nghiệp",
        "Travel",
    ),
    "cam19-test-1-part-2.1384": (
        "Farley House Grounds Map",
        "Bản đồ khuôn viên dinh thự Farley House",
        "Travel",
    ),
    "cam20-test-3-part-2.2233": (
        "Archaeological Site Map",
        "Bản đồ khu khai quật khảo cổ & cầu cổ",
        "Education",
    ),
    "cam21-test-2-part-2.2369": (
        "Melby Coal Mine Visitor Map",
        "Bản đồ khu tham quan mỏ than Melby",
        "Travel",
    ),
}

REPO_ROOT = Path(__file__).resolve().parent.parent
CATALOG_OUT = REPO_ROOT / "src" / "data" / "cambridgeDictationCatalog.ts"
DATA_OUT = REPO_ROOT / "src" / "data" / "cambridgeDictationData.ts"


def fetch_url(url: str, retries: int = 3, timeout: int = 20) -> str:
    last_err: Optional[Exception] = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read().decode("utf-8", "ignore")
        except urllib.error.HTTPError as err:
            last_err = err
            if err.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                wait = 5 * (attempt + 1)
                print(f"  HTTP {err.code} on {url}; backing off {wait}s...")
                time.sleep(wait)
                continue
            raise
        except Exception as err:
            last_err = err
            if attempt < retries - 1:
                wait = 4 * (attempt + 1)
                print(f"  Error {err} on {url}; retrying in {wait}s...")
                time.sleep(wait)
                continue
            raise
    assert last_err is not None
    raise last_err


def head_status(url: str) -> int:
    req = urllib.request.Request(url, headers=HEADERS, method="HEAD")
    with urllib.request.urlopen(req, timeout=15) as resp:
        return resp.status


def extract_audio_url(page_html: str) -> str:
    # Prefer JSON-LD Quiz audio field
    for m in re.finditer(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', page_html, re.S):
        try:
            obj = json.loads(m.group(1))
            audio = obj.get("audio")
            if isinstance(audio, str) and audio.startswith("http") and ".mp3" in audio:
                return audio.strip()
        except Exception:
            pass
    # Fallback regex across unescaped slashes
    unescaped = page_html.replace("\\/", "/")
    m_mp3 = re.search(r"https://dailydictation\.com/upload/[^\"'<>\s]+?\.mp3", unescaped)
    if m_mp3:
        return m_mp3.group(0)
    m_src = re.search(r'<source[^>]+src="([^"]+\.mp3)"', unescaped)
    if m_src:
        val = m_src.group(1)
        return val if val.startswith("http") else BASE_URL + val
    return ""


def extract_challenges(page_html: str) -> List[Dict]:
    marker = "window.challengesData ="
    idx = page_html.find(marker)
    if idx == -1:
        raise ValueError("window.challengesData not found in listen-and-read page")
    start = page_html.find("[", idx)
    if start == -1:
        raise ValueError("JSON array start not found after window.challengesData")
    decoder = json.JSONDecoder()
    data, _ = decoder.raw_decode(page_html, start)
    if not isinstance(data, list):
        raise ValueError("window.challengesData did not decode to a list")
    data.sort(key=lambda item: item.get("position", 0))
    sentences: List[Dict] = []
    for item in data:
        content = str(item.get("content", "")).strip()
        if not content:
            continue
        content = html_lib.unescape(content)
        t_start = round(float(item.get("timeStart", 0)), 2)
        t_end = round(float(item.get("timeEnd", t_start + 1)), 2)
        if t_end < t_start:
            t_end = t_start
        sentences.append({"s": t_start, "e": t_end, "t": content})
    return sentences


def infer_part1_meta(sentences: List[Dict], book: int, test: int) -> Tuple[str, str, str]:
    joined = " ".join(x["t"] for x in sentences[:20])
    low = joined.lower()
    all_low = " ".join(x["t"] for x in sentences).lower()

    # Specific keyword -> (English context, Vietnamese subtitle, TopicTag)
    rules = [
        (["sailing club", "oyster bay", "sailing courses"], "Oyster Bay Sailing Club", "Đăng ký khóa học chèo thuyền", "Travel"),
        (["children's engineering", "engineering workshop"], "Children's Engineering Workshops", "Đăng ký lớp kỹ thuật cho trẻ em", "Education"),
        (["bicycle", "bike", "cycling", "rental"], "Cycle / Bike Enquiry", "Hỏi thuê xe đạp / chuyến đi xe đạp", "Travel"),
        (["hotel", "room", "booking", "reservation", "suite"], "Hotel & Room Booking", "Đặt phòng khách sạn & dịch vụ", "Travel"),
        (["holiday", "tour", "island", "cruise", "beach", "camping", "campsite"], "Holiday & Tour Enquiry", "Hỏi thông tin du lịch & đặt tour", "Travel"),
        (["theatre", "theater", "concert", "music", "festival", "ticket", "show", "art class", "painting", "pottery", "drama", "film"], "Arts & Events Enquiry", "Hỏi thông tin sự kiện / lớp nghệ thuật", "Social"),
        (["restaurant", "cafe", "café", "dinner", "menu", "wedding", "party", "catering"], "Restaurant & Event Booking", "Đặt bàn nhà hàng / tổ chức sự kiện", "Social"),
        (["job", "work", "volunteer", "interview", "agency", "shift", "salary", "receptionist", "driver", "waiter", "office", "staff"], "Job & Volunteering Enquiry", "Hỏi tuyển dụng & tình nguyện viên", "Work"),
        (["gym", "fitness", "sports", "swimming", "yoga", "tennis", "running", "club"], "Sports & Fitness Club", "Đăng ký câu lạc bộ thể thao & gym", "Daily"),
        (["course", "class", "college", "university", "school", "workshop", "lesson", "library", "study", "language", "cooking"], "Course & Class Enquiry", "Hỏi đăng ký khóa học & lớp học", "Education"),
        (["flat", "apartment", "rent", "tenant", "house", "property", "accommodation", "clean"], "Housing & Services Enquiry", "Thuê nhà / dịch vụ gia đình", "Daily"),
        (["computer", "laptop", "internet", "website", "app", "phone", "repair", "insurance", "delivery"], "Service & Tech Enquiry", "Hỏi dịch vụ sửa chữa & công nghệ", "Tech"),
        (["recycle", "recycling", "garden", "park", "tree", "wildlife", "conservation", "nature", "farm"], "Environment & Community", "Hoạt động môi trường & cộng đồng", "Environment"),
        (["hospital", "clinic", "doctor", "dentist", "health", "insurance"], "Health & Clinic Enquiry", "Đặt lịch phòng khám & bảo hiểm", "Daily"),
    ]

    for kws, en_label, vi_label, topic in rules:
        if any(kw in low for kw in kws):
            return en_label, vi_label, topic
    for kws, en_label, vi_label, topic in rules:
        if any(kw in all_low for kw in kws):
            return en_label, vi_label, topic
    return f"Cam {book} Test {test} Dialogue", "Hội thoại điền thông tin Part 1", "General"


def find_map_start_idx(sentences: List[Dict], anchor: str) -> Optional[int]:
    anchor_low = anchor.lower()
    for i, item in enumerate(sentences):
        if anchor_low in item["t"].lower():
            return i
    return None


def main() -> None:
    print("Fetching index page...")
    idx_html = fetch_url(INDEX_URL)
    part1_matches = list(
        dict.fromkeys(
            re.findall(r"(cam(?:16|17|18|19|20|21)-test-\d+-part-1\.\d+)", idx_html)
        )
    )
    print(f"Found {len(part1_matches)} Part 1 slugs.")
    if len(part1_matches) != 24:
        raise RuntimeError(f"Expected 24 Part 1 slugs, found {len(part1_matches)}: {part1_matches}")

    targets: List[Tuple[str, str]] = []
    for slug in part1_matches:
        targets.append((slug, "part1"))
    for slug in VERIFIED_MAP_SLUGS:
        targets.append((slug, "map"))

    # Sort newest book first (21 -> 16), test asc (1 -> 4), part asc (1 -> 2)
    def sort_key(item: Tuple[str, str]) -> Tuple[int, int, int]:
        m = re.match(r"cam(\d+)-test-(\d+)-part-(\d+)", item[0])
        assert m is not None
        return (-int(m.group(1)), int(m.group(2)), int(m.group(3)))

    targets.sort(key=sort_key)

    catalog: List[Dict] = []
    sentences_by_id: Dict[str, List[Dict]] = {}

    for pos, (slug, category) in enumerate(targets, start=1):
        m = re.match(r"cam(\d+)-test-(\d+)-part-(\d+)\.(\d+)", slug)
        assert m is not None
        book, test, part = int(m.group(1)), int(m.group(2)), int(m.group(3))
        ex_id = f"cam{book}-t{test}-p{part}" + ("-map" if category == "map" else "")
        page_url = f"{BASE_URL}/exercises/ielts-listening/{slug}/listen-and-read"
        source_url = f"{BASE_URL}/exercises/ielts-listening/{slug}/listen-and-type"

        print(f"[{pos}/{len(targets)}] Fetching {slug} ({category})...")
        if pos > 1:
            time.sleep(0.6)
        page_html = fetch_url(page_url)

        audio_url = extract_audio_url(page_html)
        if not audio_url.startswith("https://dailydictation.com/upload/"):
            raise RuntimeError(f"Unexpected audio URL for {slug}: {audio_url!r}")

        sentences = extract_challenges(page_html)
        if len(sentences) < 30:
            raise RuntimeError(f"Too few sentences ({len(sentences)}) for {slug}")

        duration_sec = round(max(s["e"] for s in sentences), 1)

        entry: Dict = {
            "id": ex_id,
            "slug": slug,
            "book": book,
            "test": test,
            "part": part,
            "category": category,
            "audioUrl": audio_url,
            "sourceUrl": source_url,
            "sentenceCount": len(sentences),
            "durationSec": duration_sec,
        }

        if category == "map":
            short_title, subtitle_vi, topic_tag = KNOWN_MAP_META[slug]
            entry["title"] = f"Cam {book} · Test {test} · Part 2 Map — {short_title}"
            entry["subtitleVi"] = subtitle_vi
            entry["topicTag"] = topic_tag
            anchor = VERIFIED_MAP_SLUGS[slug]
            map_idx = find_map_start_idx(sentences, anchor)
            if map_idx is None:
                raise RuntimeError(f"Anchor {anchor!r} not found in {slug}")
            entry["mapStartIdx"] = map_idx
        else:
            short_title, subtitle_vi, topic_tag = infer_part1_meta(sentences, book, test)
            entry["title"] = f"Cam {book} · Test {test} · Part 1 — {short_title}"
            entry["subtitleVi"] = subtitle_vi
            entry["topicTag"] = topic_tag
            print(f"    opening: {sentences[0]['t']} | {sentences[1]['t']} -> {short_title}")

        catalog.append(entry)
        sentences_by_id[ex_id] = sentences

    # Spot-check 3 MP3 URLs via HEAD
    sample_indices = [0, len(catalog) // 2, len(catalog) - 1]
    print("\nSpot-checking MP3 URLs:")
    for idx in sample_indices:
        u = catalog[idx]["audioUrl"]
        status = head_status(u)
        print(f"  HEAD {catalog[idx]['id']} -> {status}")
        if status != 200:
            raise RuntimeError(f"MP3 HEAD failed ({status}) for {u}")

    # Write catalog file
    CATALOG_OUT.parent.mkdir(parents=True, exist_ok=True)
    catalog_ts = """// Auto-generated by scripts/fetch_cam16_21_dictation.py
// Source: dailydictation.com/exercises/ielts-listening (Cambridge IELTS 16-21)

export type CambridgeCategory = 'part1' | 'map';

export interface CambridgeSentence {
  s: number; // timeStart in seconds
  e: number; // timeEnd in seconds
  t: string; // exact transcript sentence
}

export interface CambridgeExerciseMeta {
  id: string;
  slug: string;
  book: number;
  test: number;
  part: 1 | 2;
  category: CambridgeCategory;
  title: string;
  subtitleVi: string;
  topicTag: 'Daily' | 'Work' | 'Social' | 'Travel' | 'Tech' | 'Education' | 'Environment' | 'General';
  audioUrl: string;
  sourceUrl: string;
  sentenceCount: number;
  durationSec: number;
  mapStartIdx?: number;
}

export const CAMBRIDGE_DICTATION_CATALOG: CambridgeExerciseMeta[] = """ + json.dumps(catalog, ensure_ascii=False, indent=2) + ";\n"

    DATA_OUT_TS = """// Auto-generated by scripts/fetch_cam16_21_dictation.py
// Loaded lazily via dynamic import() so initial bundle size stays minimal.
import type { CambridgeSentence } from './cambridgeDictationCatalog';

export const CAMBRIDGE_SENTENCES_BY_ID: Record<string, CambridgeSentence[]> = """ + json.dumps(sentences_by_id, ensure_ascii=False, separators=(",", ":")) + ";\n"

    CATALOG_OUT.write_text(catalog_ts, encoding="utf-8")
    DATA_OUT.write_text(DATA_OUT_TS, encoding="utf-8")

    print(f"\nWrote {CATALOG_OUT} ({CATALOG_OUT.stat().st_size:,} bytes)")
    print(f"Wrote {DATA_OUT} ({DATA_OUT.stat().st_size:,} bytes)")
    print(f"Total exercises: {len(catalog)} ({sum(1 for c in catalog if c['category']=='part1')} part1, {sum(1 for c in catalog if c['category']=='map')} map)")


if __name__ == "__main__":
    main()
