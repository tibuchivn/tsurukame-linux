# tsurukame-linux

Linux desktop port of [Tsurukame](https://github.com/davidsansome/tsurukame) — the
unofficial WaniKani iOS client — rewritten in TypeScript with a web UI.

The original is UIKit-only (no SwiftUI, no macOS target), so this is a rewrite, not a
build port: 168 Swift files / 33k LOC, of which 40 files (6.9k LOC) are UIKit.

Unofficial Linux port of Tsurukame (the WaniKani iOS client), rewritten in TypeScript:
Node sidecar for the logic (port of the Swift/ObjC core) + Svelte UI + Tauri 2 shell.
No WaniKani content is bundled — you sign in with your own API token.

Kế hoạch đầy đủ: [`PORT-PLAN.md`](PORT-PLAN.md) (kèm mục 0: chỗ nào đã khác kế hoạch).
Đối chiếu các key trong `Settings.swift` với bản port: [`SETTINGS.md`](SETTINGS.md). Nguồn gốc oracle: [`ORACLE-README.md`](ORACLE-README.md),
[`NOTICE`](NOTICE). Giấy phép: [Apache-2.0](LICENSE) (kế thừa từ bản gốc của David Sansome).

## Cài nhanh (Ubuntu/Pop!_OS, cần Node ≥ 22)

```bash
git clone <repo-url> && cd tsurukame-linux
npm ci
npm run build:ui && npm run build:server
npm run build:hanviet                  # tải 1 lần ~11 MB từ điển Mazii (cache ở ~/.cache/tsurukame)
npx tauri build --bundles deb          # cần Rust + libwebkit2gtk-4.1-dev
sudo dpkg -i src-tauri/target/release/bundle/deb/Tsurukame_0.1.0_amd64.deb
tsurukame-linux                        # hoặc bấm icon "Tsurukame"
```

Lần đầu đăng nhập bằng API token (wanikani.com → Settings → API Tokens); token được lưu
vào keyring (libsecret) nên các lần sau mở app là vào thẳng.

## Tính năng

- Reviews + lessons đầy đủ: chấm bài server-side (port `AnswerChecker`), undo, wrap-up,
  gõ romaji tự chuyển kana, batch `reviewBatchSize`
- Chi tiết subject: mnemonic có markup, audio, câu ví dụ (mờ đến khi bấm), thành phần,
  ghi chú + synonym sửa được (PUT /study_materials)
- Tìm & duyệt toàn bộ catalogue (kanji/nghĩa/reading/level), thống kê SRS, dự báo review
  24h/7 ngày và dự báo level-up (quy tắc 90% kanji đạt Guru)
- Offline: catalogue trong SQLite theo đúng schema của bản iOS, sync `updated_after`,
  mở app không cần mạng, write queue tự flush khi có mạng lại
- Giao diện Việt/Anh, settings 15 key, log tại `~/.local/share/tsurukame/log/server.log`
- Hán Việt offline: từ điển Mazii (bản Yomitan) build sẵn thành `dist/hanviet.tsv.gz` (~2,6 MB,
  đóng gói cùng app); lúc chạy chỉ import các từ có trong catalogue (~7,4k dòng) vào `cache.db`.
  Không gọi mạng khi làm bài. Cần `npm run build:hanviet` trước khi build .deb

## Status

| Mốc | Nội dung | Trạng thái |
|---|---|---|
| M0 | scaffold + golden fixture harness | ✅ |
| M1a | AnswerChecker + normalizedString + katakana/hiragana + kana input + Damerau-Levenshtein, khoá bằng 177 case sinh từ code Swift gốc | ✅ 178/178 test pass |
| M1b | SQLite schema + migrations 9→14 (verbatim từ `LocalCachingClient.swift`) | ✅ |
| M1c | API client (user/subjects/assignments/study materials, pagination, `updated_after`, typed errors) | ✅ 11 test (mock fetch) |
| M2a | SRS stage model (9 stages, intervals, accelerated levels 1-2) + queue rules `readyFor*` + lesson ordering + progress POST/PUT + offline `pending_progress` queue | ✅ 47 test |
| M2b | review session: engine (meaning→reading grouping, wrong answers re-queue, undo, wrap-up), POST /reviews per finished subject, summary screen | ✅ 11 test, chạy end-to-end trên browser |
| M3 | lessons: queue → teach (mnemonic/readings/audio) → quiz meaning+reading (server-side grading, romaji→kana) → PUT start | ✅ 11 test, chạy end-to-end trên browser |
| M4 | subject detail: meaning/reading, SRS chip + next review, mnemonic có markup (port MarkupFormatter), hints, audio, câu ví dụ, thành phần, notes | ✅ 21 test (274 total), xem được trên browser |
| M5 | offline: catalogue trong SQLite (schema gốc), sync `updated_after`, khởi động offline từ cache, hàng đợi `pending_progress` tự flush; settings lưu JSON + áp vào queue/review | ✅ 18 test (281 total) |
| M6a | Svelte UI (Login + Dashboard, SRS stage view, due list) + Node sidecar (session API, demo mode, static build) | ✅ chạy được, 5 test |
| M6b | Tauri desktop shell (cửa sổ webview + tự spawn sidecar, kill khi thoát) | ✅ chạy được (đã kiểm chứng: app tự spawn sidecar, webview nối API) |
| M7 | settings đầy đủ (14 key hành vi: meaningFirst, lessonBatchSize, reviewItemsLimit, exactMatch, fontSize, blur, autoplay, reviewOrder…), màn Cài đặt riêng, review theo batch `reviewBatchSize`, màn Tìm & duyệt (search kanji/nghĩa/reading/level) | ✅ 10 test (291 total), kiểm chứng trên browser |
| M9 | Thống kê: phân bố SRS theo stage, dự báo review 24h/7 ngày, dự báo level up (quy tắc 90% kanji đạt Guru, chọn mốc theo kanji cần cuối cùng) | ✅ 8 test (301 total), kiểm chứng trên browser |
| M10 | i18n Việt/Anh: toàn bộ UI qua `src/ui/i18n.ts` (2 locale, cùng bộ key, nội suy `{param}`), chọn ngôn ngữ trong Cài đặt, lưu vào settings (uiLocale), tên SRS stage dịch theo stage number | ✅ 10 test (311 total), kiểm chứng cả 2 ngôn ngữ trên browser |
| M11 | sửa treo lần sync đầu (transaction theo lô: 87,7s → 109ms cho 9000 subjects), log file + tiến độ sync trong UI | ✅ 6 test (317 total) |
| M12 | gõ romaji tự chuyển kana ngay trong ô trả lời (port delegate `shouldChangeCharactersInRange` của TKMKanaInput: sokuon っ, n+phụ âm → ん, khớp dài nhất, chữ hoa → katakana; chỉ bật cho câu hỏi reading) | ✅ 22 test (339 total), kiểm chứng trên bundle thật |

Ghi chú: **Anki mode không được port** (không cần cho bản Linux) — không có toggle trong Settings và không có nhánh code nào cho nó.

Các key settings thuần thẩm mỹ của iOS **cố ý bỏ qua** (không đổi hành vi, chỉ đổi giao diện — làm lại khi có nhu cầu):
`selectedFonts`, `fontSize` cho từng loại chữ, màu SRS từng stage, `srsLevelIndicatorStyle`,
`showSRSLevelIndicator`, `blurContextSentences` cho từng màn, `groupMeaningReading` cho từng loại,
`animateSRSUpgrades`/`animateLevelUp`/`animateBurns`, `notificationsBadging`, `reviewOrderAll`,
`singleReviewUndoDuration`, `reviewWrapUpThreshold` (hiện wrap-up dùng mặc định của engine),
`useKatakanaForOnyomi`, `showFullAnswer`, `showAnswerImmediately`.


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
# Chạy app (chế độ demo, dữ liệu mẫu, không gọi API)
npm run build:ui && npm run build:server
npm run server:demo        # mở http://127.0.0.1:8787

# Chạy với tài khoản thật (dán API token ở màn Login)
npm run server

# Phát triển UI (HMR, proxy /api → sidecar ở :8787)
npm run dev:ui             # http://127.0.0.1:5199

# Kiểm tra
npm test                   # vitest, 362 test
npm run typecheck          # tsc --noEmit

bash oracle/scripts/regen.sh   # sinh lại corpus (cần Swift toolchain Linux)
```

Sidecar giữ session (token, catalogue, queue) và phục vụ luôn bản build UI, nên cùng một
code chạy được dưới Vite dev, Tauri hay Electron — shell chỉ cần mở webview + gọi sidecar.

## Desktop shell (Tauri 2)

Yêu cầu: Rust (đã cài 1.100.0 qua rustup ở `~/.cargo`) + `libwebkit2gtk-4.1-dev`,
`libgtk-3-dev`, `librsvg2-dev`, `patchelf`, `build-essential`.

```bash
npm run build:ui && npm run build:server   # dist/ui + dist/server.mjs
npx tauri build --debug --no-bundle        # ra src-tauri/target/debug/tsurukame-linux
TSURUKAME_DEMO=1 ./src-tauri/target/debug/tsurukame-linux
```

Hoặc `npx tauri dev` (tự chạy beforeDevCommand) và `npx tauri build --bundles deb`.

`src-tauri/src/main.rs` làm ba việc: nếu cổng 8787 chưa mở thì spawn
`node dist/server.mjs` (thêm `--demo` khi có `TSURUKAME_DEMO`), hiển thị SPA trong webview,
và kill sidecar khi thoát. Webview chạy trên `tauri://localhost` nên UI gọi API qua
`http://127.0.0.1:8787` (sidecar trả `Access-Control-Allow-Origin: *`).

**Nợ kỹ thuật:** bản release hiện cần `node` trên PATH. Muốn .deb tự chứa thì phải bundle
node (thêm ~90MB) hoặc chuyển session/sidecar sang Rust — chưa làm.

### Cài bản .deb

```bash
npx tauri build --bundles deb
sudo dpkg -i src-tauri/target/release/bundle/deb/Tsurukame_0.1.0_amd64.deb
tsurukame-linux        # hoặc bấm icon "Tsurukame" trong menu ứng dụng
sudo apt remove tsurukame   # gỡ
```

Gói cài vào `/usr/bin/tsurukame-linux`, `/usr/lib/Tsurukame/server.mjs`, `/usr/share/applications`.

Runtime cần Node: shell tìm `node` theo PATH, rồi `/usr/bin/node`, `/usr/local/bin/node`,
`/usr/bin/nodejs`, cuối cùng là các bản trong `~/.hermes/tools/node-*/bin/node`.
Override bằng biến `TSURUKAME_NODE=/đường/dẫn/node`.

Sidecar có watchdog: nếu shell bị kill không sạch, tiến trình node tự thoát khi bị reparent,
không giữ port 8787 (nếu không, lần mở sau sẽ nói chuyện với session cũ).

Golden corpus (`oracle/fixtures/answer_checker.golden.jsonl`) được commit, nên CI chỉ
cần Node — không cần Swift.

## Ghi chú hành vi đã khoá (đáng chú ý)

- Ranges của `contains_invalid_characters` / `mismatching_okurigana` là index theo
  **Unicode scalar** nhưng dùng như offset UTF-16 (bug của bản gốc, port giữ nguyên).
- `-` được đổi thành space, còn `.` `'` `/` bị xoá — nên "to eat!" là `imprecise`
  (tolerance theo độ dài: ≤3 → 0, ≤5 → 1, ≤7 → 2, sau đó 2 + floor(len/7)).
- Long-dash `ー` được xử lý riêng khi chuyển katakana → hiragana.
- Vocab một kanji: đáp án là reading của kanji thành phần → `other_kanji_reading`.

## Giấy phép và ghi công

Code trong repo này là bản viết lại của [davidsansome/tsurukame](https://github.com/davidsansome/tsurukame)
(Apache License 2.0). Các file port trực tiếp và corpus sinh từ code gốc được liệt kê trong
[`NOTICE`](NOTICE); xem [`ORACLE-README.md`](ORACLE-README.md) để biết cách sinh lại.
WaniKani là thương hiệu của Tofugu LLC; repo này không kèm nội dung, hình ảnh hay âm thanh
của WaniKani — bạn dùng token của chính mình.
