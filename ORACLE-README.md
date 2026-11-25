# AnswerChecker oracle (Linux)

Chạy **code Swift gốc** của Tsurukame trên Linux để sinh kỳ vọng cho bản port
TypeScript. Đây là golden-master / characterization test: kỳ vọng không do người
đọc code đoán ra, mà do chính implementation gốc sinh ra.

Nguồn: https://github.com/davidsansome/tsurukame, giấy phép Apache-2.0
(copyright David Sansome). Các file dưới đây là bản sao hoặc bản port từ repo đó:

| File | Xuất xứ |
|---|---|
| `Sources/Oracle/AnswerChecker.swift` | **copy nguyên văn** `ios/AnswerChecker.swift` |
| `Sources/Oracle/TaskType.swift` | copy enum từ `ios/ReviewItem.swift` |
| `Sources/Oracle/LocalCachingClient.swift` | shim, chỉ giữ `getSubject(id:)` |
| `Sources/WaniKaniAPI/KanaInput.swift` | port `ios/TKMKanaInput.m` → `TKMConvertKanaText` |
| `Sources/WaniKaniAPI/KanaTable.swift` | bảng romaji→kana trích tự động từ `TKMKanaInput.m` (290 mục) |
| `Sources/WaniKaniAPI/Levenshtein.swift` | port `ios/Extensions/NSString+LevenshteinDistance.m` (Damerau) |
| `Sources/WaniKaniAPI/Shim.swift` | shim `TKMSubject` / `TKMStudyMaterials` / `TKMAlphabet` |

Module shim được đặt tên `WaniKaniAPI` để file gốc compile mà không phải sửa.
`AnswerChecker.swift` build sạch trên Linux, không cần patch.

## Yêu cầu

Toolchain Swift 6.1.2 Linux (Ubuntu 24.04), giải nén ở
`~/tools/swift-dl/swift-6.1.2-RELEASE-ubuntu24.04`. Cần `LD_LIBRARY_PATH` trỏ tới
`usr/lib/swift/linux` (script `scripts/regen.sh` tự set).

## Sinh lại corpus

```bash
bash oracle/scripts/regen.sh
```

Kết quả: `oracle/fixtures/answer_checker.golden.jsonl` — mỗi dòng
`{"case": {...}, "expected": {"result": "...", "ranges": [...], "value": ...}}`.

Corpus được **commit** để CI chỉ cần Node (không cần Swift); chỉ chạy lại
`regen.sh` khi muốn mở rộng bộ case hoặc sau khi quyết định sửa một hành vi.

## Phạm vi

Đã khoá: `checkAnswer` cho task reading/meaning (7 loại kết quả + NSRange),
`normalizedString`, `convertKatakanaToHiragana`, `TKMConvertKanaText`,
Damerau-Levenshtein distance.

6 case chuỗi được lấy đúng kỳ vọng trong `ios/Tests/AnswerCheckerTest.swift` và
khớp 100% trên Linux — kể cả `StringTransform.hiraganaToKatakana` (ICU), vốn là
chỗ dễ lệch nhất giữa Apple Foundation và swift-corelibs-foundation.

Chưa khoá: `ReviewSession` queue/SRS order, `LocalCachingClient` sync,
`MarkupFormatter` (bước sau, cùng cơ chế).
