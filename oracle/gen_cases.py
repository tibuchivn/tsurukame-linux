#!/usr/bin/env python3
"""Generate AnswerChecker oracle cases (curated + fuzz) as JSONL on stdout."""
import json
import random
import sys

KANJI_HI = {"japanese": "日", "hasKanji": True, "primaryReadings": ["にち", "ひ"],
            "alternateReadings": ["じつ"], "meanings": [{"meaning": "day"}, {"meaning": "sun"}]}
KANJI_YAMA = {"japanese": "山", "hasKanji": True, "primaryReadings": ["さん"],
              "alternateReadings": [], "meanings": [{"meaning": "mountain"}]}
VOCAB_TABERU = {"japanese": "食べる", "hasVocabulary": True, "primaryReadings": ["たべる"],
                "alternateReadings": [], "meanings": [{"meaning": "to eat"}]}
VOCAB_PAGE = {"japanese": "ページ", "hasVocabulary": True, "primaryReadings": ["ページ"],
              "alternateReadings": [], "meanings": [{"meaning": "page"}]}
VOCAB_OCHA = {"japanese": "お茶", "hasVocabulary": True, "primaryReadings": ["おちゃ"],
              "alternateReadings": [], "meanings": [{"meaning": "tea"}]}
VOCAB_YAMA = {"japanese": "山", "hasVocabulary": True, "primaryReadings": ["やま"],
              "alternateReadings": [], "componentSubjectIds": [101],
              "meanings": [{"meaning": "mountain"}]}
VOCAB_BLACKLIST = {"japanese": "大人", "hasVocabulary": True, "primaryReadings": ["おとな"],
                   "alternateReadings": [],
                   "meanings": [{"meaning": "adult"}, {"meaning": "grownup", "type": "blacklist"}]}

cases = []


def add(task, answer, subject, study=None, components=None):
    case = {"id": f"c{len(cases):04d}", "taskType": task, "answer": answer, "subject": subject}
    if study:
        case["studyMaterials"] = study
    if components:
        case["components"] = components
    cases.append(case)


# --- reading: kana handling -------------------------------------------------
for ans in ["にち", "ニチ", "ひ", "ヒ", "じつ", "ジツ", "にち ", "ニチー"]:
    add("reading", ans, KANJI_HI)
# katakana-only reading
for ans in ["ページ", "ぺーじ", "ぺじ", "page"]:
    add("reading", ans, VOCAB_PAGE)
# invalid characters in a reading answer
for ans in ["日", "にちh", "abc", "にち。"]:
    add("reading", ans, KANJI_HI)
# okurigana
for ans in ["たべる", "たべろ", "たべました", "たべ", "食たべる"]:
    add("reading", ans, VOCAB_TABERU)
# prefix kana (お茶)
for ans in ["おちゃ", "ちゃ", "おちや", "おちゃあ"]:
    add("reading", ans, VOCAB_OCHA)
# single-kanji vocabulary -> component kanji fallback
add("reading", "さん", VOCAB_YAMA,
    components=[{"id": 101, "subject": KANJI_YAMA}])
add("reading", "やま", VOCAB_YAMA,
    components=[{"id": 101, "subject": KANJI_YAMA}])

# --- meaning ---------------------------------------------------------------
for ans in ["day", "Day", " day ", "sun", "Day.", "d-a-y", "days", "dayz", "dya", "sunshine"]:
    add("meaning", ans, KANJI_HI)
for ans in ["to eat", "eat", "To Eat", "to  eat", "to eat!", "to eatt", "to", "taberu", "たべる"]:
    add("meaning", ans, VOCAB_TABERU)
add("meaning", "to consume", VOCAB_TABERU,
    study={"meaningSynonyms": ["to consume", "to munch"]})
add("meaning", "grownup", VOCAB_BLACKLIST)
add("meaning", "adult", VOCAB_BLACKLIST)
add("meaning", "大人", VOCAB_BLACKLIST)
add("meaning", "mountain", VOCAB_YAMA)

# --- fuzz ------------------------------------------------------------------
random.seed(20261118)
alphabet = list("abcxyz -.'/") + list("にちひじつたべるおちゃやまさんページ") + ["ん", "ー"]
subjects = [(KANJI_HI, None), (VOCAB_TABERU, None), (VOCAB_PAGE, None), (VOCAB_OCHA, None),
            (KANJI_YAMA, None), (VOCAB_BLACKLIST, None)]
for _ in range(120):
    subject, study = random.choice(subjects)
    task = random.choice(["reading", "meaning"])
    n = random.randint(0, 8)
    answer = "".join(random.choice(alphabet) for _ in range(n))
    add(task, answer, subject, study)

# --- string-level functions (expectations pinned by ios/Tests/AnswerCheckerTest.swift) ---
for task in ["meaning", "reading"]:
    cases.append({"id": f"s{len(cases):04d}", "mode": "normalize", "taskType": task,
                  "answer": " Foo-B.a'/r nn ", "subject": KANJI_HI})
for text in ["ヒラガナ", "ビール", "ビー", "ール"]:
    cases.append({"id": f"s{len(cases):04d}", "mode": "katakana_to_hiragana", "taskType": "reading",
                  "answer": text, "subject": KANJI_HI})

# --- markup (mnemonic formatting) ---
MARKUP_CASES = [
    "a[ja]b[b]c[i]d[/i]e[/b]f[/ja]g",
    'foo<a href="bar">baz</a>',
    "The <kanji>日</kanji> radical means <reading>sun</reading>.",
    "Think of a [radical]sun[/radical] in the [vocabulary]sky[/vocabulary].",
    "  leading spaces <b>bold</b> trailing  ",
    "<em>emph</em> and <strong>strong</strong> and <i>it</i>",
    "unclosed <b>bold stays",
    "stray </b> close with empty stack",
    "empty tags <b></b> between",
    "<a href=\"https://www.wanikani.com/kanji/日\">open link</a> end",
    "日本語 <jp>です</jp> tail",
    "no tags at all",
    "<unknown>tag</unknown> stays text",
    "nested <b><i>both</i></b> ok",
]

for text in MARKUP_CASES:
    cases.append({"id": f"m{len(cases):04d}", "mode": "markup", "taskType": "meaning",
                  "answer": text, "subject": KANJI_HI})

for case in cases:
    print(json.dumps(case, ensure_ascii=False))
print(f"generated {len(cases)} cases", file=sys.stderr)
