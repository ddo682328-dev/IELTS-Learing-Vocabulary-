#!/usr/bin/env python3
"""
Download 6 Cambridge 16-21 Part 2 Map PNG diagrams locally to public/maps/ and
parse all 24 Cambridge 16-21 Part 1 Form/Note/Table sheets + 6 Map Labelling
tests from ieltsvault.com, aligning every answer's explanation quote to exact
audio timestamps from our existing src/data/cambridgeDictationData.ts!

Generates:
  - public/maps/*.png (6 crisp map diagrams)
  - src/data/cambridgePart1ExamData.ts (24 Part 1 tests, 240 blanks, lazy-loaded)
  - src/data/cambridgeMapTests.ts (6 Map Labelling tests)
"""
import html as html_lib
import json
import re
import time
import unicodedata
import urllib.error
import urllib.request
from pathlib import Path
from typing import Dict, List, Optional, Tuple

BASE_URL = "https://www.ieltsvault.com"
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; IELTS-Vocab-Study/1.0)"}

REPO_ROOT = Path(__file__).resolve().parent.parent
CATALOG_PATH = REPO_ROOT / "src" / "data" / "cambridgeDictationCatalog.ts"
DATA_PATH = REPO_ROOT / "src" / "data" / "cambridgeDictationData.ts"
MAPS_DIR = REPO_ROOT / "public" / "maps"
PART1_OUT = REPO_ROOT / "src" / "data" / "cambridgePart1ExamData.ts"
MAP_OUT = REPO_ROOT / "src" / "data" / "cambridgeMapTests.ts"

MAP_FILES = {
    (21, 2): ("cambridge-21-listening-test-2-melby-coal-mine.png", "cam21-t2-melby-coal-mine.png", "Melby Coal Mine Visitor Map", "Bản đồ khu tham quan mỏ than Melby"),
    (20, 3): ("cambridge-20-listening-test-3-bidcaster-dig.png", "cam20-t3-bidcaster-dig.png", "Bidcaster Archaeological Dig", "Bản đồ khu khai quật khảo cổ Bidcaster"),
    (19, 1): ("cambridge-19-listening-test-1-farley-house.png", "cam19-t1-farley-house.png", "Farley House Grounds Map", "Bản đồ khuôn viên dinh thự Farley House"),
    (18, 2): ("cambridge-18-listening-test-2-nunston-development.png", "cam18-t2-nunston-development.png", "Nunston Housing Development", "Quy hoạch khu dân cư mới Nunston"),
    (16, 1): ("cambridge-16-listening-test-1-stevensons-site.png", "cam16-t1-stevensons-site.png", "Plan of Stevenson's Site", "Sơ đồ nhà máy & văn phòng Stevenson's"),
    (16, 4): ("cambridge-16-listening-test-4-recreation-ground.png", "cam16-t4-recreation-ground.png", "Recreation Ground Map", "Bản đồ cải tạo công viên & khu vui chơi"),
}

BLANK_RE = re.compile(
    r'<span class="whitespace-nowrap"><span class="font-semibold">\(\d+\)\s*</span><span[^>]*>…………………………</span></span>|_{3,}|…{5,}'
)

NUM_WORD_MAP = {
    "0": "zero", "1": "one", "2": "two", "3": "three", "4": "four",
    "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine",
    "10": "ten", "11": "eleven", "12": "twelve", "13": "thirteen",
    "14": "fourteen", "15": "fifteen", "16": "sixteen", "17": "seventeen",
    "18": "eighteen", "19": "nineteen", "20": "twenty", "30": "thirty",
    "40": "forty", "50": "fifty", "60": "sixty", "70": "seventeen",
    "80": "eighty", "90": "ninety", "100": "hundred",
}
NUM_WORD_MAP["70"] = "seventy"
WORD_NUM_MAP = {v: k for k, v in NUM_WORD_MAP.items()}

UK_US_PAIRS = [
    ("centre", "center"),
    ("theatre", "theater"),
    ("colour", "color"),
    ("grey", "gray"),
    ("travelling", "traveling"),
    ("harbour", "harbor"),
    ("organisation", "organization"),
    ("organised", "organized"),
    ("programme", "program"),
    ("metre", "meter"),
    ("kilometre", "kilometer"),
    ("litre", "liter"),
    ("neighbour", "neighbor"),
    ("jewellery", "jewelry"),
    ("licence", "license"),
]

MONTHS = (
    "January|February|March|April|May|June|July|August|September|October|November|December"
)

STOP_ALIGN = {
    "a", "an", "the", "and", "or", "to", "of", "in", "on", "at", "is", "it",
    "be", "as", "so", "we", "you", "he", "she", "they", "for", "with", "that",
    "this", "are", "was", "were", "can", "will", "not", "but", "have", "has",
}


def fetch_bytes(url: str, retries: int = 3, timeout: int = 20) -> bytes:
    last_err: Optional[Exception] = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except urllib.error.HTTPError as err:
            last_err = err
            if err.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                wait = 3 * (attempt + 1)
                print(f"  HTTP {err.code} on {url}; retrying in {wait}s...")
                time.sleep(wait)
                continue
            raise
        except Exception as err:
            last_err = err
            if attempt < retries - 1:
                wait = 3 * (attempt + 1)
                print(f"  Error {err} on {url}; retrying in {wait}s...")
                time.sleep(wait)
                continue
            raise
    assert last_err is not None
    raise last_err


def load_ts_json(path: Path, marker: str):
    raw = path.read_text(encoding="utf-8")
    idx = raw.find(marker)
    if idx == -1:
        raise ValueError(f"Marker {marker!r} not found in {path}")
    start = idx + len(marker)
    json_str = raw[start:].strip()
    if json_str.endswith(";"):
        json_str = json_str[:-1].strip()
    return json.loads(json_str)


def strip_tags(s: str) -> str:
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = html_lib.unescape(s)
    # Normalize spaces inside lines while keeping newlines
    lines = [re.sub(r"[ \t\r\f\v]+", " ", ln).strip() for ln in s.splitlines()]
    return "\n".join(ln for ln in lines if ln).strip()


def normalize_align_words(text: str) -> List[str]:
    low = text.lower().replace("\u2018", "'").replace("\u2019", "'")
    low = re.sub(r"[^a-z0-9'\s]", " ", low)
    return [w for w in low.split() if len(w) >= 2]


def find_audio_timestamp(
    sentences: List[Dict],
    explanation: str,
    answer: str,
    start_idx: int = 0,
    prefer_after_idx: int = 0,
) -> Tuple[Optional[float], Optional[float]]:
    if not sentences:
        return None, None

    search_from = max(0, min(start_idx, len(sentences) - 1))

    # Extract single-quoted transcript snippets >= 12 chars
    quotes = re.findall(r"'([^']{12,})'|\"([^\"]{12,})\"|\u2018([^\u2019]{12,})\u2019", explanation)
    quote_texts = [q[0] or q[1] or q[2] for q in quotes]

    def score_quote(quote_words: List[str], window_words: List[str]) -> float:
        qw = [w for w in quote_words if w not in STOP_ALIGN]
        if not qw:
            qw = quote_words
        if not qw:
            return 0.0
        ws = set(window_words)
        hits = sum(1 for w in qw if w in ws)
        # Small bonus for exact bigram match
        q_bigrams = {(quote_words[i], quote_words[i + 1]) for i in range(len(quote_words) - 1)}
        w_bigrams = {(window_words[i], window_words[i + 1]) for i in range(len(window_words) - 1)}
        bi_hits = len(q_bigrams & w_bigrams)
        return (hits / len(qw)) + 0.04 * min(bi_hits, 6)

    best_score = 0.0
    best_span: Optional[Tuple[int, int]] = None

    for qt in quote_texts:
        qw = normalize_align_words(qt)
        if len(qw) < 3:
            continue
        for i in range(search_from, len(sentences)):
            # Try single sentence and 2-sentence window
            w1 = normalize_align_words(sentences[i]["t"])
            sc1 = score_quote(qw, w1)
            if i >= prefer_after_idx:
                sc1 += 0.02
            if sc1 > best_score:
                best_score = sc1
                best_span = (i, i)
            if i + 1 < len(sentences):
                w2 = w1 + normalize_align_words(sentences[i + 1]["t"])
                sc2 = score_quote(qw, w2)
                if i >= prefer_after_idx:
                    sc2 += 0.02
                # Only prefer 2-sentence span if it meaningfully beats 1-sentence
                if sc2 > best_score + 0.14:
                    best_score = sc2
                    best_span = (i, i + 1)

    if best_span and best_score >= 0.50:
        s_i, e_i = best_span
        return round(float(sentences[s_i]["s"]), 2), round(float(sentences[e_i]["e"]), 2)

    # Fallback: locate sentence containing answer keyword
    ans_clean = re.sub(r"[^a-z0-9\s]", "", answer.lower()).strip()
    if len(ans_clean) >= 2:
        for i in range(max(search_from, prefer_after_idx), len(sentences)):
            if ans_clean in sentences[i]["t"].lower():
                return round(float(sentences[i]["s"]), 2), round(float(sentences[i]["e"]), 2)
        for i in range(search_from, len(sentences)):
            if ans_clean in sentences[i]["t"].lower():
                return round(float(sentences[i]["s"]), 2), round(float(sentences[i]["e"]), 2)

    return None, None


def strip_accents(text: str) -> str:
    return "".join(
        ch for ch in unicodedata.normalize("NFKD", text) if not unicodedata.combining(ch)
    )


def build_accepted_answers(display_ans: str) -> List[str]:
    ans = display_ans.strip()
    cands: List[str] = []

    def add(v: str):
        v = v.strip()
        if v and v not in cands:
            cands.append(v)

    add(ans)
    # Handle slash alternatives like "10 / ten"
    if " / " in ans:
        for part in ans.split(" / "):
            add(part)

    low = ans.lower()
    # Accent-stripped variant (café -> cafe)
    no_acc = strip_accents(ans)
    if no_acc != ans:
        add(no_acc)

    # Number <-> word variants
    if low in NUM_WORD_MAP:
        add(NUM_WORD_MAP[low])
    if low in WORD_NUM_MAP:
        add(WORD_NUM_MAP[low])

    # Ordinal day (28th -> 28)
    m_ord = re.fullmatch(r"(\d+)(?:st|nd|rd|th)", low)
    if m_ord:
        add(m_ord.group(1))

    # Dates like "13 January" or "24 April" or "6 April"
    m_date = re.fullmatch(rf"(\d+)(?:st|nd|rd|th)?\s+({MONTHS})", ans, re.I)
    if m_date:
        day_num = m_date.group(1)
        month = m_date.group(2)
        suffix = "th"
        if not (11 <= int(day_num) <= 13):
            suffix = {"1": "st", "2": "nd", "3": "rd"}.get(day_num[-1], "th")
        add(f"{day_num} {month}")
        add(f"{day_num}{suffix} {month}")
        add(f"{month} {day_num}")
        add(f"{month} {day_num}{suffix}")

    # Postcode without space (DW30 7YZ -> DW307YZ)
    if re.fullmatch(r"[A-Z0-9]{2,4}\s+[A-Z0-9]{2,4}", ans):
        add(ans.replace(" ", ""))

    # Currency symbols stripped
    if ans.startswith(("£", "$", "€")):
        add(ans[1:].strip())

    # UK / US spelling variants
    for uk, us in UK_US_PAIRS:
        if uk in low:
            add(re.sub(uk, us, ans, flags=re.I))
        if us in low:
            add(re.sub(us, uk, ans, flags=re.I))

    return cands


def pick_saveable_term(display_ans: str) -> Optional[str]:
    clean = display_ans.strip().rstrip(".")
    # Skip numbers, dates, postcodes, prices, single short tokens
    if not clean or len(clean) < 4:
        return None
    if re.search(r"\d", clean):
        return None
    if clean.lower() in (
        "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
        "wednesdays", "tuesdays", "mondays", "fridays", "saturdays", "sundays",
        "january", "february", "march", "april", "may", "june", "july", "august",
        "september", "october", "november", "december",
    ):
        return None
    # Skip capitalized single proper names (heuristic: Title Case single word not a weekday)
    if " " not in clean and clean[0].isupper():
        return None
    return clean


def parse_answers_and_explanations(body: str) -> Tuple[Dict[int, str], Dict[int, Tuple[str, str]]]:
    answers: Dict[int, str] = {}
    explanations: Dict[int, Tuple[str, str]] = {}

    exp_marker = body.find(">Explanations<")
    if exp_marker == -1:
        return answers, explanations

    # Answers grid sits immediately before >Explanations<
    grid_start = body.rfind("grid-cols-2", 0, exp_marker)
    if grid_start != -1:
        grid_html = body[grid_start:exp_marker]
        for m in re.finditer(r'<p[^>]*><span class="font-bold">(\d+)\.</span>\s*(.*?)</p>', grid_html, re.S):
            q_num = int(m.group(1))
            val = strip_tags(m.group(2)).strip()
            if q_num <= 10 or re.fullmatch(r"[A-J]\.?", val):
                val = val.rstrip(".").strip()
            answers[q_num] = val

    # Explanations <dl> after >Explanations<
    dl_match = re.search(r"<dl[^>]*>(.*?)</dl>", body[exp_marker:], re.S)
    if dl_match:
        dl_html = dl_match.group(1)
        for m in re.finditer(
            r'<dt[^>]*>(\d+)\.\s*(.*?)</dt>\s*<dd[^>]*>(.*?)</dd>',
            dl_html,
            re.S,
        ):
            q_num = int(m.group(1))
            dd_html = m.group(3)
            trap = ""
            trap_m = re.search(
                r'<span class="block">\s*<em>\s*Common trap:\s*</em>\s*(.*?)</span>',
                dd_html,
                re.S | re.I,
            )
            if trap_m:
                trap = strip_tags(trap_m.group(1)).strip()
                main_dd = dd_html[: trap_m.start()] + dd_html[trap_m.end() :]
            else:
                main_dd = dd_html
            exp_text = strip_tags(main_dd).strip()
            explanations[q_num] = (exp_text, trap)

    return answers, explanations


def parse_segments_with_counter(inner_html: str, counter: List[int]) -> List[Dict]:
    segments: List[Dict] = []
    pos = 0
    for m in BLANK_RE.finditer(inner_html):
        before = inner_html[pos : m.start()]
        if before:
            txt = html_lib.unescape(re.sub(r"<br\s*/?>", "\n", before, flags=re.I))
            txt = re.sub(r"<[^>]+>", "", txt)
            txt = re.sub(r"[ \t\r\f\v]+", " ", txt)
            if txt:
                segments.append({"type": "text", "text": txt})
        counter[0] += 1
        segments.append({"type": "blank", "qNum": counter[0]})
        pos = m.end()
    after = inner_html[pos:]
    if after:
        txt = html_lib.unescape(re.sub(r"<br\s*/?>", "\n", after, flags=re.I))
        txt = re.sub(r"<[^>]+>", "", txt)
        txt = re.sub(r"[ \t\r\f\v]+", " ", txt)
        if txt:
            segments.append({"type": "text", "text": txt})
    # Trim leading/trailing newline noise on standalone whitespace segments
    cleaned: List[Dict] = []
    for seg in segments:
        if seg["type"] == "text":
            t = seg["text"]
            if not t.strip() and "\n" not in t and len(cleaned) == 0:
                continue
            if cleaned and cleaned[-1]["type"] == "text":
                cleaned[-1]["text"] += t
            else:
                cleaned.append({"type": "text", "text": t})
        else:
            cleaned.append(seg)
    return cleaned


def parse_part1_sections(sec1_html: str, book: int, test: int) -> List[Dict]:
    counter = [0]
    sections: List[Dict] = []

    # Split question blocks (<div class="mt-8">...)
    blocks = re.split(r'<div class="mt-8">', sec1_html)
    for block in blocks[1:]:
        # Extract heading ("Questions 1–10") and instructions
        hm = re.search(r'<p class="font-bold">(.*?)</p>', block, re.S)
        heading = strip_tags(hm.group(1)) if hm else "Questions 1–10"
        im = re.search(r'<p class="mt-1[^"]*">(.*?)</p>', block, re.S)
        instructions = strip_tags(im.group(1)) if im else "Write ONE WORD AND/OR A NUMBER for each answer."

        content_pos = block.find('<div class="mt-4">')
        if content_pos == -1:
            continue
        content_html = block[content_pos + len('<div class="mt-4">') :]

        # Walk top-level <p ...>...</p> and <table ...>...</table> in DOM order
        token_re = re.compile(r'<table\b[^>]*>(.*?)</table>|<p(\s+[^>]*)?>(.*?)</p>', re.S)
        note_rows: List[Dict] = []

        def flush_notes(use_heading: str, use_instr: str):
            nonlocal note_rows
            if note_rows:
                sections.append(
                    {
                        "heading": use_heading,
                        "instructions": use_instr,
                        "rows": note_rows,
                    }
                )
                note_rows = []

        first_part = True
        for tm in token_re.finditer(content_html):
            if tm.group(1) is not None:
                # Flush any accumulated notes before table
                flush_notes(heading if first_part else f"{heading} (continued)", instructions if first_part else "")
                if note_rows == [] and not first_part:
                    pass
                table_html = tm.group(1)
                headers: List[str] = []
                thead_m = re.search(r"<thead>(.*?)</thead>", table_html, re.S)
                if thead_m:
                    for th in re.findall(r"<th\b[^>]*>(.*?)</th>", thead_m.group(1), re.S):
                        headers.append(strip_tags(th))
                tbody_rows: List[Dict] = []
                tbody_m = re.search(r"<tbody>(.*?)</tbody>", table_html, re.S)
                rows_src = tbody_m.group(1) if tbody_m else table_html
                for tr_html in re.findall(r"<tr\b[^>]*>(.*?)</tr>", rows_src, re.S):
                    cells: List[List[Dict]] = []
                    for cell_html in re.findall(r"<(?:th|td)\b[^>]*>(.*?)</(?:th|td)>", tr_html, re.S):
                        segs = parse_segments_with_counter(cell_html, counter)
                        if not segs:
                            segs = [{"type": "text", "text": ""}]
                        cells.append(segs)
                    if cells:
                        tbody_rows.append({"cells": cells})
                if tbody_rows:
                    sections.append(
                        {
                            "heading": heading if first_part else heading,
                            "instructions": instructions if first_part else "Complete the table below.",
                            "tableHeaders": headers if headers else None,
                            "rows": tbody_rows,
                        }
                    )
                    # Remove None tableHeaders for clean JSON
                    if sections[-1]["tableHeaders"] is None:
                        del sections[-1]["tableHeaders"]
                    first_part = False
            else:
                attrs = tm.group(2) or ""
                p_inner = tm.group(3) or ""
                has_blank = bool(BLANK_RE.search(p_inner))
                is_bold = "font-bold" in attrs and not has_blank
                if is_bold:
                    txt = strip_tags(p_inner)
                    if txt:
                        note_rows.append({"isHeader": True, "segments": [{"type": "text", "text": txt}]})
                else:
                    segs = parse_segments_with_counter(p_inner, counter)
                    if segs:
                        note_rows.append({"segments": segs})
        if note_rows:
            flush_notes(heading if first_part else f"{heading} · Notes", instructions if first_part else "Complete the notes below.")

    if counter[0] != 10:
        raise RuntimeError(f"Expected 10 blanks for Cam {book} T{test} Part 1, got {counter[0]}")
    return sections


def parse_map_section(
    sec2_html: str,
    book: int,
    test: int,
    answers: Dict[int, str],
    explanations: Dict[int, Tuple[str, str]],
    sentences: List[Dict],
    map_start_idx: int,
) -> Dict:
    img_m = re.search(r"(?:%2F|/)images(?:%2F|/)listening(?:%2F|/)", sec2_html)
    if not img_m:
        raise RuntimeError(f"No map image found in section-2 for Cam {book} T{test}")
    img_pos = img_m.start()

    # Find enclosing <div class="mt-8"> block before image
    block_start = sec2_html.rfind('<div class="mt-8">', 0, img_pos)
    if block_start == -1:
        block_start = max(0, img_pos - 400)
    block_end = sec2_html.find('<div class="mt-8">', img_pos)
    if block_end == -1:
        block_end = len(sec2_html)
    map_block = sec2_html[block_start:block_end]

    hm = re.search(r'<p class="font-bold">(.*?)</p>', map_block, re.S)
    q_range = strip_tags(hm.group(1)) if hm else "Questions 15–20"
    im = re.search(r'<p class="mt-1[^"]*">(.*?)</p>', map_block, re.S)
    instructions = strip_tags(im.group(1)) if im else "Label the map below."

    # Determine letter options from "A–I" / "A-J" / "A–H" / "A–G"
    m_letters = re.search(r"\bA\s*[–-]\s*([F-Z])\b", instructions)
    end_letter = m_letters.group(1) if m_letters else "I"
    letter_options = [chr(c) for c in range(ord("A"), ord(end_letter) + 1)]

    # Extract map question labels after the <img> tag
    after_img = map_block[map_block.find("<img") :]
    q_items: List[Dict] = []
    for m in re.finditer(r'<p[^>]*><span class="font-semibold">(\d+)\.</span>\s*(.*?)</p>', after_img, re.S):
        q_num = int(m.group(1))
        label = strip_tags(m.group(2)).strip()
        ans_letter = answers.get(q_num, "").strip().rstrip(".").upper()
        if not ans_letter or len(ans_letter) != 1:
            raise RuntimeError(f"Missing letter answer for Map Cam {book} T{test} Q{q_num}: {ans_letter!r}")
        exp_text, trap_text = explanations.get(q_num, ("", ""))
        a_start, a_end = find_audio_timestamp(
            sentences,
            exp_text,
            label,
            start_idx=map_start_idx,
            prefer_after_idx=map_start_idx,
        )
        q_items.append(
            {
                "qNum": q_num,
                "label": label,
                "answer": ans_letter,
                "explanation": exp_text,
                "commonTrap": trap_text,
                "saveableTerm": label.lower() if len(label) >= 4 else None,
                "audioStart": a_start,
                "audioEnd": a_end,
            }
        )
        # Drop None optional fields
        if q_items[-1]["saveableTerm"] is None:
            del q_items[-1]["saveableTerm"]
        if q_items[-1]["audioStart"] is None:
            del q_items[-1]["audioStart"]
            del q_items[-1]["audioEnd"]
        if not q_items[-1]["commonTrap"]:
            del q_items[-1]["commonTrap"]

    if len(q_items) < 4:
        raise RuntimeError(f"Too few Map questions ({len(q_items)}) for Cam {book} T{test}")

    return {
        "questionRange": q_range,
        "instructions": instructions,
        "letterOptions": letter_options,
        "questions": q_items,
    }


def main() -> None:
    # 1. Load existing verified DailyDictation catalog & timestamped sentences
    catalog = load_ts_json(CATALOG_PATH, "export const CAMBRIDGE_DICTATION_CATALOG: CambridgeExerciseMeta[] =")
    sentences_by_id = load_ts_json(DATA_PATH, "export const CAMBRIDGE_SENTENCES_BY_ID: Record<string, CambridgeSentence[]> =")
    catalog_by_id = {item["id"]: item for item in catalog}

    # 2. Download 6 Map PNGs into public/maps/
    MAPS_DIR.mkdir(parents=True, exist_ok=True)
    print("=== Downloading 6 Map PNG diagrams ===")
    for (b, t), (remote_name, local_name, _, _) in sorted(MAP_FILES.items(), reverse=True):
        out_file = MAPS_DIR / local_name
        if out_file.exists() and out_file.stat().st_size > 50_000:
            print(f"  [cached] {local_name} ({out_file.stat().st_size/1024:.1f} KB)")
            continue
        url = f"{BASE_URL}/images/listening/{remote_name}"
        raw_bytes = fetch_bytes(url)
        if len(raw_bytes) < 50_000:
            raise RuntimeError(f"Downloaded map PNG too small ({len(raw_bytes)} bytes): {url}")
        out_file.write_bytes(raw_bytes)
        print(f"  [saved]  {local_name} ({len(raw_bytes)/1024:.1f} KB)")
        time.sleep(0.25)

    # 3. Parse all 24 Cambridge 16-21 test pages
    part1_tests: List[Dict] = []
    map_tests: List[Dict] = []

    print("\n=== Parsing 24 Cambridge 16-21 Listening pages ===")
    test_idx = 0
    for book in [21, 20, 19, 18, 17, 16]:
        for test in [1, 2, 3, 4]:
            test_idx += 1
            time.sleep(0.35)
            page_url = f"{BASE_URL}/resources/listening/tests/cambridge-ielts-{book}-listening-test-{test}"
            raw_html = fetch_bytes(page_url).decode("utf-8", "ignore")
            body = re.sub(r"<script[^>]*>.*?</script>", "", raw_html, flags=re.S)
            body = body.replace("<!-- -->", "")

            answers, explanations = parse_answers_and_explanations(body)

            # Part 1
            m_sec1 = re.search(r'<section id="section-1"[^>]*>(.*?)</section>', body, re.S)
            if not m_sec1:
                raise RuntimeError(f"Missing section-1 on {page_url}")
            sections = parse_part1_sections(m_sec1.group(1), book, test)

            ex_id = f"cam{book}-t{test}-p1"
            cat = catalog_by_id[ex_id]
            sents = sentences_by_id.get(ex_id, [])

            ans_specs: List[Dict] = []
            aligned_count = 0
            last_start_sec = 0.0
            last_idx = 0
            for q_num in range(1, 11):
                disp = answers.get(q_num, "")
                if not disp:
                    raise RuntimeError(f"Missing Part 1 answer Q{q_num} on Cam {book} T{test}")
                exp_text, trap_text = explanations.get(q_num, ("", ""))
                a_start, a_end = find_audio_timestamp(sents, exp_text, disp, start_idx=0, prefer_after_idx=last_idx)
                if a_start is not None:
                    aligned_count += 1
                    for si, sv in enumerate(sents):
                        if sv["s"] >= a_start:
                            last_idx = si
                            break
                    last_start_sec = max(last_start_sec, a_start)

                spec: Dict = {
                    "qNum": q_num,
                    "accepted": build_accepted_answers(disp),
                    "displayAnswer": disp,
                }
                sav = pick_saveable_term(disp)
                if sav:
                    spec["saveableTerm"] = sav
                if exp_text:
                    spec["explanation"] = exp_text
                if trap_text:
                    spec["commonTrap"] = trap_text
                if a_start is not None and a_end is not None:
                    spec["audioStart"] = a_start
                    spec["audioEnd"] = a_end
                ans_specs.append(spec)

            # Build clean title from existing catalog ("Cam 21 · Test 1 · Part 1 — Oyster Bay Sailing Club")
            short_title = cat["title"].split("—", 1)[1].strip() if "—" in cat["title"] else cat["title"]
            part1_tests.append(
                {
                    "id": f"cam{book}-t{test}-p1-exam",
                    "testNumber": test_idx,
                    "book": book,
                    "camTest": test,
                    "sourceLabel": f"Cambridge {book} · Test {test}",
                    "title": short_title,
                    "titleVi": cat["subtitleVi"],
                    "topicTag": cat["topicTag"],
                    "audioUrl": cat["audioUrl"],
                    "sourceUrl": page_url,
                    "questionCount": 10,
                    "sections": sections,
                    "answers": ans_specs,
                }
            )
            print(f"  [{test_idx:2d}/24] Cam {book} T{test} Part 1 -> 10 blanks, {aligned_count}/10 audio cues aligned")

            # Part 2 Map if applicable
            if (book, test) in MAP_FILES:
                _, local_png, map_title, map_vi = MAP_FILES[(book, test)]
                m_sec2 = re.search(r'<section id="section-2"[^>]*>(.*?)</section>', body, re.S)
                if not m_sec2:
                    raise RuntimeError(f"Missing section-2 for Map Cam {book} T{test}")
                map_cat_id = f"cam{book}-t{test}-p2-map"
                map_cat = catalog_by_id[map_cat_id]
                map_sents = sentences_by_id.get(map_cat_id, [])
                map_start_idx = int(map_cat.get("mapStartIdx", 0))
                map_start_sec = round(float(map_sents[map_start_idx]["s"]), 2) if map_sents else 0.0

                parsed_map = parse_map_section(
                    m_sec2.group(1), book, test, answers, explanations, map_sents, map_start_idx
                )
                m_aligned = sum(1 for q in parsed_map["questions"] if "audioStart" in q)
                map_tests.append(
                    {
                        "id": f"cam{book}-t{test}-map-exam",
                        "book": book,
                        "test": test,
                        "title": map_title,
                        "titleVi": map_vi,
                        "topicTag": map_cat["topicTag"],
                        "imageUrl": f"/maps/{local_png}",
                        "audioUrl": map_cat["audioUrl"],
                        "sourceUrl": page_url,
                        "mapStartSec": map_start_sec,
                        **parsed_map,
                    }
                )
                print(f"           + Map ({local_png}): {len(parsed_map['questions'])} Qs ({','.join(parsed_map['letterOptions'])}), mapStart={map_start_sec}s, {m_aligned}/{len(parsed_map['questions'])} audio cues aligned")

    # 4. Write TypeScript modules
    PART1_OUT.write_text(
        """// Auto-generated by scripts/fetch_cam16_21_exam_sheets.py
// Loaded lazily via dynamic import() so initial bundle stays minimal.
import type { ListeningPart1Test } from './ieltsListeningPart1';

export const CAMBRIDGE_PART1_EXAM_TESTS: ListeningPart1Test[] = """
        + json.dumps(part1_tests, ensure_ascii=False, indent=2)
        + ";\n",
        encoding="utf-8",
    )

    MAP_OUT.write_text(
        """// Auto-generated by scripts/fetch_cam16_21_exam_sheets.py
export interface CambridgeMapQuestion {
  qNum: number;
  label: string;
  answer: string;
  explanation: string;
  commonTrap?: string;
  saveableTerm?: string;
  audioStart?: number;
  audioEnd?: number;
}

export interface CambridgeMapTest {
  id: string;
  book: number;
  test: number;
  title: string;
  titleVi: string;
  topicTag: 'Daily' | 'Work' | 'Social' | 'Travel' | 'Tech' | 'Education' | 'Environment' | 'General';
  imageUrl: string;
  audioUrl: string;
  sourceUrl: string;
  mapStartSec: number;
  questionRange: string;
  instructions: string;
  letterOptions: string[];
  questions: CambridgeMapQuestion[];
}

export const CAMBRIDGE_MAP_TESTS: CambridgeMapTest[] = """
        + json.dumps(map_tests, ensure_ascii=False, indent=2)
        + ";\n",
        encoding="utf-8",
    )

    print(f"\nWrote {PART1_OUT} ({PART1_OUT.stat().st_size:,} bytes)")
    print(f"Wrote {MAP_OUT} ({MAP_OUT.stat().st_size:,} bytes)")
    print(f"Total: {len(part1_tests)} Part 1 exam sheets, {len(map_tests)} Map tests")


if __name__ == "__main__":
    main()
