# tsurukame-linux

Linux desktop port of [Tsurukame](https://github.com/davidsansome/tsurukame) — the
unofficial WaniKani iOS client — rewritten in TypeScript with a web UI.

The original is UIKit-only (no SwiftUI, no macOS target), so this is a rewrite, not a
build port: 168 Swift files / 33k LOC, of which 40 files (6.9k LOC) are UIKit.

Kế hoạch đầy đủ: `../PORT-PLAN.md`. Nguồn gốc oracle: `ORACLE-README.md`, `NOTICE`.

## Status

| Mốc | Nội dung | Trạng thái |
|---|---|---|
| M0 | scaffold + golden fixture harness | ✅ |
| M1a | AnswerChecker + normalizedString + katakana/hiragana + kana input + Damerau-Levenshtein, khoá bằng 177 case sinh từ code Swift gốc | ✅ 178/178 test pass |
| M1b | SQLite schema + migrations 9→14 (verbatim từ `LocalCachingClient.swift`) | ✅ |
| M1c | API client (user/subjects/assignments/study materials, pagination, `updated_after`, typed errors) | ✅ 11 test (mock fetch) |
| M2a | SRS stage model (9 stages, intervals, accelerated levels 1-2) + queue rules `readyFor*` + lesson ordering + progress POST/PUT + offline `pending_progress` queue | ✅ 47 test |
| M2b | `ReviewSession` engine (interleaving, group meaning/reading, Anki mode, wrap-up) | chưa |
| M3 | lessons | chưa |
| M4 | subject details | chưa |
| M5 | offline sync + settings | chưa |
| M6 | Tauri/Electron packaging | chưa |

## Layout

```
src/srs/answerChecker.ts   port của ios/AnswerChecker.swift
src/srs/kanaInput.ts       port của ios/TKMKanaInput.m (romaji -> kana)
src/srs/kanaTable.ts       bảng 290 mục, trích tự động từ TKMKanaInput.m
src/srs/levenshtein.ts     port của ios/Extensions/NSString+LevenshteinDistance.m
tests/answerChecker.spec.ts  đọc golden corpus, assert từng case
oracle/                    Swift package chạy code gốc trên Linux để sinh corpus
```

## Commands

```bash
npm test          # vitest, chạy 178 test trên golden corpus
npm run typecheck # tsc --noEmit

bash oracle/scripts/regen.sh   # sinh lại corpus (cần Swift toolchain Linux)
```

Golden corpus (`oracle/fixtures/answer_checker.golden.jsonl`) được commit, nên CI chỉ
cần Node — không cần Swift.

## Ghi chú hành vi đã khoá (đáng chú ý)

- Ranges của `contains_invalid_characters` / `mismatching_okurigana` là index theo
  **Unicode scalar** nhưng dùng như offset UTF-16 (bug của bản gốc, port giữ nguyên).
- `-` được đổi thành space, còn `.` `'` `/` bị xoá — nên "to eat!" là `imprecise`
  (tolerance theo độ dài: ≤3 → 0, ≤5 → 1, ≤7 → 2, sau đó 2 + floor(len/7)).
- Long-dash `ー` được xử lý riêng khi chuyển katakana → hiragana.
- Vocab một kanji: đáp án là reading của kanji thành phần → `other_kanji_reading`.
