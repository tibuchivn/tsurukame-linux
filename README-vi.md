# tsurukame-linux

[English](README.md) | Tiếng Việt

Bản port không chính thức của [Tsurukame](https://github.com/davidsansome/tsurukame) — app iOS
học WaniKani — lên desktop Linux, viết lại bằng TypeScript: sidecar Node giữ phần logic đã
port, UI Svelte, vỏ Tauri 2.

Bản gốc chỉ dùng UIKit (không SwiftUI, không có target macOS) nên đây là viết lại chứ không
phải build lại: luật chấm bài, SRS và xếp hàng đều port từ code Swift/ObjC, khoá bằng golden
corpus sinh từ chính code gốc (xem [Kiểm thử](#kiểm-thử)).
Repo không kèm nội dung WaniKani — bạn đăng nhập bằng API token của mình.

## Tính năng

- **Reviews** — chấm bài phía server (port `AnswerChecker`), undo, "Tôi đã đúng" (override),
  wrap-up, gõ romaji→kana, theo batch (`reviewBatchSize`), gom meaning/reading.
- **Trả lời sai** — câu kế tiếp **chờ** sau nút **Next**; card hiện đáp án đúng kèm mnemonic và
  hint của đúng phần vừa sai (sai nghĩa → ghi nhớ nghĩa; sai reading → ghi nhớ cách đọc).
- **Hán Việt** — từ điển Mazii đóng gói sẵn: hiện trên đáp án khi từ đã trả lời xong reading,
  và thành dải `日 · にち · NHẬT` dưới câu kế tiếp. Không bao giờ hiện ở câu hỏi nghĩa (sẽ lộ
  reading). Không gọi mạng khi làm bài.
- **Độ chính xác trong phiên** — header hiện `x/y xong · còn z · đúng/đã trả lời (N%)`.
- **Lessons** — hàng đợi → teach (mnemonic, reading, audio) → quiz → `PUT /assignments/{id}/start`.
- **Chi tiết subject** — nghĩa/reading, chip SRS + lần review tới, mnemonic có markup, hint,
  audio, câu ví dụ (mờ đến khi bấm), thành phần, ghi chú + synonym sửa được
  (`GET/PUT /study_materials`).
- **Tìm & duyệt** — tìm trong toàn bộ catalogue theo kanji, nghĩa, reading hoặc level.
- **Thống kê** — phân bố SRS, dự báo review 24 h / 7 ngày, dự báo level-up (90 % kanji của
  level đạt Guru, mốc lấy theo kanji cần cuối).
- **Dashboard** — level, số mục theo từng stage SRS, **biểu đồ Dự báo** 10 giờ tới (cột ghi
  `+N` review mở ra mỗi giờ, đường tổng cộng dồn), và **Lỗi gần đây**: những câu trả lời sai
  mới nhất trong app (từ, sai phần nào, bạn đã gõ gì, lúc nào), bấm để xem chi tiết.
- **Offline** — catalogue trong SQLite đúng schema của iOS (migration 9–16), sync
  `updated_after`, mở app không cần mạng, hàng đợi `pending_progress` tự flush lần sync sau.
- **UI** Việt/Anh, 16 key settings, token lưu keyring, log xoay vòng 5 MB.
- **Màu theo loại từ** — radical xanh, kanji hồng, vocabulary tím, ở cả review và lesson.
- **Cửa sổ** mở ở chế độ maximize.

## Cài đặt (Ubuntu / Pop!_OS, Node ≥ 22.5)

```bash
git clone https://github.com/tibuchivn/tsurukame-linux && cd tsurukame-linux
npm ci
npm run build:ui && npm run build:server
npm run build:hanviet                  # tải 1 lần ~11 MB từ điển Mazii (có cache)
npx tauri build --bundles deb          # cần Rust + libwebkit2gtk-4.1-dev
sudo dpkg -i src-tauri/target/release/bundle/deb/Tsurukame_0.1.0_amd64.deb
tsurukame-linux                        # hoặc icon "Tsurukame"
```

Lần đầu mở app, dán API token (wanikani.com → Settings → API Tokens). Token được lưu vào
keyring nên các lần sau vào thẳng dashboard.

Gói .deb cài `/usr/bin/tsurukame-linux`, `/usr/lib/Tsurukame/server.mjs`,
`/usr/lib/Tsurukame/hanviet.tsv.gz` và desktop entry.

**Yêu cầu runtime:** Node ≥ 22.5 trên `PATH` (sidecar là Node; `node:sqlite` là builtin).
Shell tìm `node` theo PATH, rồi `/usr/bin/node`, `/usr/local/bin/node`, `/usr/bin/nodejs`,
cuối cùng `~/.hermes/tools/node-*/bin/node`; override bằng `TSURUKAME_NODE`.

## Phát triển

```bash
npm run build:ui && npm run build:server
npm run server:demo        # dữ liệu demo, không gọi API: http://127.0.0.1:8787
npm run server             # tài khoản thật (dán token ở màn Login)
npm run dev:ui             # Vite HMR ở :5199, proxy /api sang sidecar :8787

npm test                   # vitest, 363 test
npm run typecheck          # tsc --noEmit

npx tauri dev              # vỏ desktop ở chế độ dev
bash oracle/scripts/regen.sh   # sinh lại golden corpus (cần Swift toolchain)
```

Biến môi trường: `PORT` (mặc định 8787), `UI_ROOT` (`dist/ui`), `TSURUKAME_DB`
(`~/.local/share/tsurukame/cache.db`), `TSURUKAME_LOG`, `TSURUKAME_DEMO=1` hoặc `--demo`,
`TSURUKAME_NO_KEYRING=1`, `TSURUKAME_NO_MAZII=1`, `TSURUKAME_NODE`, `TSURUKAME_HANVIET_DICT`.

## Luồng review hoạt động thế nào

- Hàng đợi được trộn ngẫu nhiên mỗi đầu phiên, giống app iOS (`reviewOrder` mặc định là
  `random`; chọn `level` trong Cài đặt nếu muốn thứ tự cố định).
- Mỗi từ vựng/kanji có 2 task meaning và reading (radical chỉ meaning). Task sai được đưa lại
  hàng đợi và quay lại trước khi phiên kết thúc.
- **Kết thúc sớm (Wrap up)** không nhận thêm từ mới, nhưng hoàn tất từ đang làm, hỏi lại mọi
  từ đã bị trả lời sai trong phiên, cộng thêm `wrapUpExtraItems` (mặc định 5, chỉnh trong Cài
  đặt) từ ngẫu nhiên chưa gặp, rồi mới đóng phiên. Trong lúc wrap up, dòng đầu hiện đếm ngược
  số từ còn lại (`wrap up · còn 3 mục`) và phiên kết thúc khi về 0.
- Ô trả lời luôn được xoá sau mỗi lần gửi; trả lời sai thì phiên **dừng lại**: câu hỏi giữ
  nguyên, form ẩn, hàng nút thành `Hoàn tác · Tôi đã đúng · Next → · Kết thúc sớm · Thoát`.
- Tiến độ được gửi **theo từng mục**: một `POST /reviews` khi cả hai task của từ đó xong (số
  lần sai cộng dồn trong cùng request). Chỉ trả lời meaning thì chưa gửi gì. Request lỗi thì
  tiến độ nằm trong `pending_progress`, flush ở lần login/sync sau, dashboard hiện badge `offline`.
- Hán Việt chỉ lộ khi reading của từ đã xong: sai nghĩa → `ANSWER Sun, Day` (không có Hán
  Việt); sai reading → `NHẬT` trên `ANSWER にち, ひ`.
- Card lý thuyết sau câu sai tồn tại tới khi bạn trả lời đúng, undo, override hoặc bấm Next.

## Từ điển Hán Việt

- Nguồn: từ điển Nhật–Việt của Mazii đóng gói cho Yomitan
  ([PainterHalver/mazii_to_yomichan](https://github.com/PainterHalver/mazii_to_yomichan),
  release 1.1, zip 11 MB, 266 886 mục; dữ liệu 2022).
- `scripts/build-hanviet.mjs` tải zip một lần vào `~/.cache/tsurukame`, giữ lại
  `word <tab> reading <tab> hán việt` (174 966 từ, 2,6 MB gzip) thành `dist/hanviet.tsv.gz`,
  và .deb đóng gói file đó. **Không commit từ điển vào git** (dữ liệu của Mazii).
- Lúc chạy, sidecar chỉ import các từ có trong catalogue WaniKani vào bảng `hanviet` của
  `cache.db` (≈7 400 dòng với tài khoản 9 400 từ, ~230 ms một lần).
- Độ phủ với tài khoản đầy đủ: ~79 % subject có Hán Việt; từ loại kana thì không có, một số
  glyph radical/kanji không có trong từ điển.
- `TSURUKAME_HANVIET_DICT=/đường/dẫn/hanviet.tsv.gz` để dùng bản khác.
- Từ nào từ điển đóng gói không có thì lần đầu được *hiển thị* (trang chi tiết từ, card
  lesson, đáp án lúc ôn) app hỏi API từ điển của chính Mazii
  (`POST https://mazii.net/api/search`, endpoint mà web mazii.net dùng — không cần key).
  Kết quả lưu vào bảng `hanviet_remote` của `cache.db`: có Hán Việt thì giữ mãi, "Mazii không
  có" thì nhớ 30 ngày, lỗi mạng thì không lưu. Chỉ tin câu trả lời khớp đúng từ (trùng từ,
  trùng reading, hoặc gốc kanji của động từ する) — tìm kiếm của Mazii mờ lắm, hỏi 二万 nó
  trả 万万 nên app không hiện bừa. Từ toàn kana thì không hỏi.
- `TSURUKAME_NO_MAZII=1` tắt hẳn việc gọi API (dùng hoàn toàn offline).

## Dữ liệu và file

| Gì | Ở đâu |
|---|---|
| Catalogue / cache | `~/.local/share/tsurukame/cache.db` (`node:sqlite`) |
| Log (xoay vòng 5 MB) | `~/.local/share/tsurukame/log/server.log` |
| Settings | `~/.config/tsurukame/settings.json` |
| API token | keyring (`secret-tool`, service `tsurukame`), fallback file 0600 `~/.config/tsurukame/token` |

Token không bao giờ được ghi vào repo hay log.

## Settings

16 key trong `settings.json`: `showKanaOnlyVocab`, `prioritizeCurrentLevel`, `lessonOrder`,
`groupMeaningReading`, `reviewBatchSize`, `meaningFirst`, `lessonBatchSize`,
`reviewItemsLimitEnabled`, `reviewItemsLimit`, `exactMatch`, `showReviewAccuracy`,
`playAudioAutomatically`, `blurContextSentences`, `fontSize`, `reviewOrder`, `uiLocale`.

[`SETTINGS.md`](SETTINGS.md) phân loại đủ 60 key trong `Settings.swift` của iOS: 15 đã port,
3 key Anki mode cố ý bỏ, 4 key credential thay bằng keyring, 38 chưa làm (thông báo, audio
offline, một phần luồng review, phần thẩm mỹ).

Xem thêm [`PORT-PLAN.md`](PORT-PLAN.md) — mục 0 liệt kê chỗ đã khác kế hoạch ban đầu — và
[`ORACLE-README.md`](ORACLE-README.md) cho golden corpus.

## Kiểm thử

- `tests/answerChecker.spec.ts` đọc golden corpus (`oracle/fixtures/answer_checker.golden.jsonl`)
  sinh bằng cách chạy chính code Swift gốc trên Linux qua một Swift package nhỏ: 191 case,
  mọi giá trị kỳ vọng giống hệt bản gốc.
- Test đơn vị phủ: model SRS, luật xếp hàng, review engine, session, sync offline, lessons,
  settings/browse, token store, đối chiếu key i18n, thống kê, import từ điển và nhập kana.
- CI (`.github/workflows/ci.yml`) chạy `npm run typecheck` và `npm test` trên Node 26.

## Ghi chú hành vi port từ bản gốc

- Range của `contains_invalid_characters` / `mismatching_okurigana` là index Unicode scalar
  nhưng dùng như offset UTF-16 (bug của bản gốc, giữ nguyên).
- `-` thành space; `.` `'` `/` bị xoá; "to eat!" là `imprecise`.
- Dấu gạch dài `ー` xử lý riêng khi chuyển katakana → hiragana.
- Vocab một kanji: reading của kanji thành phần là `other_kanji_reading`.

## Giới hạn đã biết

- **Không port Anki mode** (chủ repo không dùng): không có toggle, không có nhánh code.
- **Sidecar Node** — .deb cần `node`; chưa bundle Node (~90 MB) hay chuyển session sang Rust.
- Từ điển Hán Việt là bản 2022 nên từ thêm sau này không có; app cũng chưa kèm nghĩa tiếng
  Việt (mới chỉ có reading).
- 38 settings iOS chưa làm (xem `SETTINGS.md`), và chưa interleaving review kiểu iOS.

## Giấy phép và ghi công

Viết lại từ [davidsansome/tsurukame](https://github.com/davidsansome/tsurukame) (Apache-2.0).
Các file port và nguồn corpus được liệt kê trong [`NOTICE`](NOTICE); xem
[`ORACLE-README.md`](ORACLE-README.md) cho oracle. WaniKani là thương hiệu của Tofugu LLC;
repo này không kèm nội dung, hình ảnh hay âm thanh của WaniKani — bạn dùng token của mình.
