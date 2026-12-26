# Tsurukame → Linux: kế hoạch port

Nguồn: https://github.com/davidsansome/tsurukame (Apache-2.0), clone tại `~/port/tsurukame`
(commit 8102430, 2026-11-16). Tài liệu này chốt phạm vi, kiến trúc và thứ tự làm.

## 0. Trạng thái thực tế (cập nhật sau khi làm) — đọc trước khi đọc phần dưới

Phần 1–8 là kế hoạch ban đầu; những chỗ đã khác thì ghi ở đây (xem thêm README).

| Kế hoạch | Thực tế |
|---|---|
| `better-sqlite3` | `node:sqlite` có sẵn của Node (≥ 22.5; dev 26.12.1) — `src/db/sqlite.ts` |
| `db/schema.sql`, `models/` | `src/db/migrations.ts` (port verbatim từ `LocalCachingClient.swift`), types ở `src/api/parse.ts` + `types.ts` |
| Svelte 5 | Svelte 4 (`svelte ^4.2.20`, `@sveltejs/vite-plugin-svelte ^3`) |
| `srs/session.ts`, `schedule.ts` | `src/srs/reviewEngine.ts` (thuần, không IO) + `src/srs/{srsStage,reviewItem,answerChecker,kanaInput,markup}.ts` |
| Shell chỉ spawn Swift ở hướng 1 | Shell Tauri 2 spawn **Node sidecar** (`dist/server.mjs`), HTTP loopback `127.0.0.1:8787`; UI gọi API đó |
| Cần CI `cargo tauri build` | CI hiện chỉ chạy `npm run typecheck` + `npm test` (Node 26) |
| Settings 36 key vào bảng | File JSON `~/.config/tsurukame/settings.json` (16 key hành vi); Anki mode cố ý bỏ |
| — | Thêm ngoài kế hoạch: màn Thống kê (dự báo review + level-up, `src/server/stats.ts`), i18n vi/en (`src/ui/i18n.ts`), gõ romaji→kana (`src/ui/kanaTyping.ts`), lưu token bằng keyring (`src/server/tokenStore.ts`), demo mode, log `~/.local/share/tsurukame/log/server.log`, `#7` mục này |

Yêu cầu runtime: **Node ≥ 22.5** trên PATH (sidecar là Node; shell tìm `node` theo PATH →
`/usr/bin/node` → `~/.hermes/tools/node-*/bin/node`, override bằng `TSURUKAME_NODE`).

## 1. Hiện trạng repo (số liệu thật)

| Hạng mục | Số liệu |
|---|---|
| File Swift | 168 (~33.100 LOC) |
| UI (import UIKit) | 40 file / 6.918 LOC |
| Core + model + storage | 94 file / 22.037 LOC (2.772 LOC là `wanikani_api.pb.swift` sinh tự động) |
| watchOS extension | 5 file / 1.071 LOC |
| Tests | 15 file / 2.378 LOC (WaniKaniAPITests + Hippolyte) |
| Storyboard/xib | 25 storyboard + 5 xib |
| Assets | 7 font JP (Noto Serif JP, Sawarabi Mincho, Nagayama Kai, …), 11 SVG (radical/artwork) |

Dependency: FMDB (SQLite), Haneke (image cache), MMDrawerController, Reachability, SVGKit,
PromiseKit + PMKFoundation, SwiftProtobuf, CoreText/Accelerate, WatchConnectivity/ClockKit,
SwiftGen (codegen), fastlane + CircleCI.

Kết luận: UI là **UIKit**, không SwiftUI, không target macOS → không build được trên Linux.
Nhưng **data layer dùng REST công khai** `https://api.wanikani.com/v2` (JSON) — không cần RE.

## 2. API surface cần dựng lại (từ APIClient.swift)

GET `/user`, `/assignments`, `/study_materials`, `/level_progressions`, `/subjects`,
`/voice_actors`, `/review_statistics` (tất cả hỗ trợ `updated_after` + phân trang);
POST `/reviews`, POST `/lessons` (gửi `TKMProgress`); PUT `/study_materials/{id}`.
Auth: header `Authorization: Bearer <api_token>`. Token nhập ở màn Login (user tự lấy ở
wanikani.com/settings/personal_access_tokens).

## 3. Local schema cần giữ (từ LocalCachingClient.swift)

13 bảng: `sync`, `assignments`, `pending_progress`, `study_materials`, `user`,
`pending_study_materials`, `subject_progress`, `subjects`, `error_log`, `level_progressions`,
`voice_actors`, `audio_urls`, `review_stats` + 5 index.
Điểm quan trọng: `pending_progress` là hàng đợi ghi offline (review xong không có mạng →
đẩy lại sau), `pending_study_materials` tương tự cho notes/synonyms.

## 4. Danh sách màn hình phải có (từ storyboards)

Login · Main (dashboard + drawer) · Lessons (+ LessonPicker, LessonOrder, LessonSettings) ·
Review (ReviewContainer, Review, ReviewSummary, ReviewSettings, BurnedReviewFilters) ·
SubjectDetails (+ SubjectDetailsSettings) · SubjectsRemaining / ByLevel / ByCategory /
SubjectCatalogue · SearchResult · UpcomingReviews · OfflineAudio · SelectFonts ·
Settings / AppSettings · Credits.

## 5. Kiến trúc port (hướng khuyến nghị: TS + Tauri)

```
src/
  api/        client.ts (REST v2, pagination, updated_after)   ← APIClient.swift
  db/         schema.sql, cache.ts (sync + pending queues)      ← LocalCachingClient.swift
  srs/        answerChecker.ts, session.ts, schedule.ts         ← AnswerChecker/ReviewSession/ReviewUtils
  models/     subject.ts, assignment.ts, progress.ts            ← WaniKaniAPI/Subject.swift + protobuf
  ui/         svelte components cho 25 màn ở mục 4
  assets/     fonts/, svg/ (copy từ ios/Resources, giữ NOTICE)
```
Tauri 2 shell: tray icon, notification (libnotify qua plugin), autostart, đóng gói .deb/AppImage.
Storage: `node:sqlite` (built-in Node ≥ 22.5) với đúng schema mục 3 — xem mục 0.
Audio: tải từ CDN WaniKani (URL trong `audio_urls`), cache local; player dùng `<audio>`.

## 6. Thứ tự thực hiện (mỗi mốc là demo được)

- **M0 — Scaffold (0,5 ngày)**: repo mới `~/port/tsurukame-linux`, Tauri 2 + Svelte 5 + TS +
  better-sqlite3; `schema.sql` từ mục 3; copy fonts/SVG; CI `cargo tauri build`.
- **M1 — Login + sync (1–2 ngày)**: `api/client.ts` + `/user`, `/subjects`, `/assignments`
  phân trang; lưu SQLite; màn Login + dashboard đếm "reviews available".
- **M2 — Review engine (2–3 ngày)**: `answerChecker.ts` port 1:1 từ AnswerChecker.swift
  (7 kết quả: Precise / Imprecise / OtherKanjiReading / MismatchingOkurigana /
  ContainsInvalidCharacters / IsReadingButWantMeaning / Incorrect; okurigana + kana-normalize
  + "my answer was right" + undo); session queue (SRS order, meaning→reading); POST /reviews
  + `pending_progress` retry.
- **M3 — Lessons (2 ngày)**: queue assignment, lesson picker, batch size, POST /lessons.
- **M4 — Subject details (2 ngày)**: radical/kanji/vocab layout, SVG artwork, mnemonic markup
  (MarkupFormatter), audio, study materials edit (PUT).
- **M5 — Offline + settings (2–3 ngày)**: sync diff bằng `updated_after`, refresh toàn bộ,
  `Settings.swift` (36 key) → bảng settings, offline audio download manager.
- **M6 — Đóng gói + phát hành (1 ngày)**: .deb/AppImage, desktop entry, icon, tray, notification.

Ước lượng tới bản dùng được hằng ngày: ~10–14 ngày công.

## 7. Nếu chọn hướng giữ core Swift (hướng 1)

Giữ `ios/WaniKaniAPI` gần như nguyên: bỏ PromiseKit → async/await, bỏ Hippolyte (test-only),
FMDB → SQLite.swift, chạy SPM trên Linux (swift-corelibs-foundation đã có URLSession/JSONDecoder).
Bọc core thành process local (stdio JSON hoặc Vapor) và UI vẫn là Tauri/Svelte như mục 5.
Đường cắt: `api/` + `db/` + `srs/` do Swift đảm nhiệm; nửa còn lại không đổi.
Lưu ý: `Tests/LinuxMain.swift` có sẵn trong repo → tác giả từng nhắm Linux, đỡ rủi ro.

## 8. Rủi ro / cần quyết

1. **Thuật toán review**: port tay dễ lệch. Giảm thiểu: viết test TS đối chiếu bộ case trong
   `Tests/WaniKaniAPITests` + tự tạo fixture từ AnswerChecker.swift.
2. **Artwork/SVG**: SVGKit dùng cho radical image; Linux dùng `resvg`/`librsvg` — kiểm tra
   từng SVG trong Assets.xcassets render đúng.
3. **Font JP**: 7 font có license riêng (OFL/khác) — phải giữ file license trong `ios/Resources/fonts`.
4. **Nội dung WaniKani** (mnemonic, audio) thuộc điều khoản WaniKani: app chỉ hiển thị dữ liệu
   lấy qua token của người dùng, không nhúng sẵn nội dung, không phát hành như app chính thức.
5. **Tauri vs Electron**: Tauri nhẹ hơn (~10MB) nhưng cần Rust toolchain; Electron dễ hơn nếu
   muốn tránh Rust — quyết ở M0.
