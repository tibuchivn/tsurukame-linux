<p align="center">
  <img src="src-tauri/icons/icon.png" alt="Icon ứng dụng Tsurukame Linux: đầu cá sấu xanh lá với hai càng cua hồng" width="160">
</p>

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
  wrap-up, gõ romaji→kana, theo batch (`reviewBatchSize`), gom meaning/reading, hàng đợi trộn
  (`reviewOrder`, mặc định random giống app iOS).
- **Nhãn đúng/sai** — mỗi câu trả lời đều có nhãn rõ: `✓ Chính xác` màu xanh (câu hỏi đứng
  lại nửa giây rồi mới sang câu kế), hoặc `✕ Chưa đúng` màu hồng kèm lý do bên dưới (*Chưa
  đúng*, sai okurigana, đó là reading của kanji…).
- **Trả lời sai** — câu kế tiếp **chờ** sau nút **Next** (Enter cũng được); card hiện đáp án
  đúng kèm mnemonic và hint của đúng phần vừa sai (sai nghĩa → ghi nhớ nghĩa; sai reading →
  ghi nhớ cách đọc). Ô trả lời luôn được xoá cho câu sau.
- **Wrap up** — không nhận thêm từ mới, hoàn tất từ đang làm, hỏi lại mọi từ đã sai trong
  phiên, cộng thêm `wrapUpExtraItems` từ ngẫu nhiên chưa gặp (mặc định 5). Dòng đầu hiện đếm
  ngược số từ còn lại (`wrap up · còn 3 mục`).
- **Mazii integration** (mặc định tắt, bật bằng `maziiIntegration` trong Cài đặt) — Hán
  Việt, Hán Việt từng chữ và nghĩa tiếng Việt, lấy từ từ điển Mazii đóng gói sẵn và API
  Mazii khi từ điển thiếu (xem [Từ điển Hán Việt](#từ-điển-hán-việt)). Khi từ đã xong task
  cuối: từ vựng hiện từ · reading · nghĩa · nghĩa tiếng Việt, rồi `Kanji` kèm Hán Việt từng
  chữ

  ```
  破壊 · はかい · Destruction · sự phá hoại; sự phá hủy; vết đứt gãy
  Kanji
  破 - PHÁ
  壊 - HOẠI
  ```

  còn kanji/radical giữ dạng một dòng `日 · にち · NHẬT`. Sai nghĩa thì không hiện Hán Việt (sẽ
  lộ reading), sai reading thì có. Card đáp án, trang chi tiết từ và card lesson cũng hiện
  nghĩa tiếng Việt. Tắt setting (mặc định) thì không hiện gì của phần này và không gọi API.
- **Audio** — giọng đọc của WaniKani ở trang chi tiết từ và card teach của lesson (control
  `<audio>` gốc của trình duyệt, `playAudioAutomatically` trong Cài đặt).
- **Độ chính xác trong phiên** — header hiện `x/y xong · còn z · đúng/đã trả lời (N%)`.
- **Lessons** — hàng đợi → teach (mnemonic, reading, audio, Hán Việt) → quiz →
  `PUT /assignments/{id}/start`.
- **Chi tiết subject** — nghĩa/reading, chip SRS + lần review tới, mnemonic có markup, hint,
  audio, câu ví dụ (mờ đến khi bấm), thành phần, ghi chú + synonym sửa được
  (`GET/PUT /study_materials`), Hán Việt ngay trên dòng header.
- **Tìm & duyệt** — tìm trong toàn bộ catalogue theo kanji, nghĩa, reading hoặc level.
- **Thống kê** — phân bố SRS, dự báo review 24 h / 7 ngày, dự báo level-up (90 % kanji của
  level đạt Guru, mốc lấy theo kanji cần cuối).
- **Dashboard** — level, số mục theo từng stage SRS, **biểu đồ Dự báo** 10 giờ tới (mỗi giờ
  một cột ghi `+N` review mở ra, đường đi qua tổng cộng dồn), và **Lỗi gần đây**: những câu
  trả lời sai mới nhất trong app (từ, sai phần nào, bạn đã gõ gì, lúc nào), bấm để xem chi
  tiết. Mở dashboard thì app tự sync với WaniKani một lần; nút **Refresh** chạy lại việc đó.
- **Offline** — catalogue trong SQLite đúng schema của iOS (migration 9–18), sync
  `updated_after`, mở app không cần mạng, hàng đợi `pending_progress` tự flush lần sync sau,
  dashboard hiện badge `offline` khi cần.
- **UI** Việt/Anh, 18 key settings, token lưu keyring, log xoay vòng 5 MB.
- **Màu theo loại từ** — radical xanh, kanji hồng, vocabulary tím, ở cả review và lesson.
- **Icon** — con crabigator: đầu cá sấu xanh lá với hai càng cua hồng, vẽ tay trong
  `assets/icon.svg` rồi rasterise ra `src-tauri/icons` (32–512 px, `.ico`, `.icns`).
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
`/usr/lib/Tsurukame/hanviet.tsv.gz`, bộ icon trong `/usr/share/icons/hicolor` và desktop entry.

**Yêu cầu runtime:** Node ≥ 22.5 trên `PATH` (sidecar là Node; `node:sqlite` là builtin).
Shell tìm `node` theo PATH, rồi `/usr/bin/node`, `/usr/local/bin/node`, `/usr/bin/nodejs`,
cuối cùng `~/.hermes/tools/node-*/bin/node`; override bằng `TSURUKAME_NODE`.

## Phát triển

```bash
npm run build:ui && npm run build:server
npm run server:demo        # dữ liệu demo, không gọi API: http://127.0.0.1:8787
npm run server             # tài khoản thật (dán token ở màn Login)
npm run dev:ui             # Vite HMR ở :5199, proxy /api sang sidecar :8787

npm test                   # vitest, 401 test
npm run typecheck          # tsc --noEmit

npx tauri dev              # vỏ desktop ở chế độ dev
npx tauri icon assets/icon.svg   # sinh lại mọi cỡ icon từ file SVG
bash oracle/scripts/regen.sh     # sinh lại golden corpus (cần Swift toolchain)
```

Biến môi trường: `PORT` (mặc định 8787), `UI_ROOT` (`dist/ui`), `TSURUKAME_DB`
(`~/.local/share/tsurukame/cache.db`), `TSURUKAME_LOG`, `TSURUKAME_DEMO=1` hoặc `--demo`,
`TSURUKAME_NO_KEYRING=1`, `TSURUKAME_NO_MAZII=1`, `TSURUKAME_NODE`, `TSURUKAME_HANVIET_DICT`.

## Luồng review hoạt động thế nào

- Hàng đợi được trộn ngẫu nhiên mỗi đầu phiên, giống app iOS (`reviewOrder` mặc định là
  `random`; chọn `level` trong Cài đặt nếu muốn thứ tự cố định).
- Mỗi từ vựng/kanji có 2 task meaning và reading (radical chỉ meaning). Task sai được đưa lại
  hàng đợi và quay lại trước khi phiên kết thúc.
- Trả lời đúng hiện `✓ Chính xác` khoảng 550 ms rồi sang câu kế. Trả lời sai thì phiên **dừng
  lại**: câu hỏi giữ nguyên, form ẩn, nhãn đỏ + card lý thuyết còn đó, hàng nút thành
  `Hoàn tác · Tôi đã đúng · Next → · Kết thúc sớm · Thoát`.
- **Kết thúc sớm (Wrap up)** không nhận thêm từ mới, nhưng hoàn tất từ đang làm, hỏi lại mọi
  từ đã bị trả lời sai trong phiên, cộng thêm `wrapUpExtraItems` (mặc định 5, chỉnh trong Cài
  đặt, 0–50) từ ngẫu nhiên chưa gặp, rồi mới đóng phiên. Trong lúc wrap up, dòng đầu hiện đếm
  ngược số từ còn lại (`wrap up · còn 3 mục`) và phiên kết thúc khi về 0.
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
  `word <tab> reading <tab> hán việt <tab> nghĩa tiếng Việt` (174 966 từ, 5,2 MB gzip)
  thành `dist/hanviet.tsv.gz`, và .deb đóng gói file đó. **Không commit từ điển vào git**
  (dữ liệu của Mazii). Những dòng glossary tiếng Anh lẫn vào nghĩa tiếng Việt bị loại.
- Lúc chạy, sidecar chỉ import các từ có trong catalogue WaniKani vào bảng `hanviet` của
  `cache.db` (≈7 400 dòng với tài khoản 9 400 từ, ~230 ms một lần). Cùng lượt đó nó bỏ
  phiếu Hán Việt cho từng chữ từ mọi từ ghép (破壊 = PHÁ HOẠI → 破 = PHÁ, 壊 = HOẠI) vào
  bảng `hanviet_kanji` (4 780 chữ): nhờ vậy chữ không có entry một chữ trong từ điển (壊)
  vẫn có reading. 2 097/2 104 kanji WaniKani có; 7 chữ không có là kokuji như 込, 畑, 枠.
- Độ phủ trong tài khoản đầy đủ (9 371 subject): 8 342 subject có Hán Việt — từ vựng 97 %
  (6 589/6 776), kanji 68 % (1 431/2 104), radical 66 % (322/491). Từ loại kana thì không
  bao giờ có. Nghĩa tiếng Việt có cho 6 596/6 776 từ vựng (97 %).
- `TSURUKAME_HANVIET_DICT=/đường/dẫn/hanviet.tsv.gz` để dùng bản khác.
- Từ nào từ điển đóng gói không có thì lần đầu được *hiển thị* (trang chi tiết từ, card
  lesson, đáp án lúc ôn) app hỏi API từ điển của chính Mazii
  (`POST https://mazii.net/api/search`, endpoint mà web mazii.net dùng — không cần key).
  Kết quả lưu vào bảng `hanviet_remote` của `cache.db`: có Hán Việt thì giữ mãi, "Mazii không
  có" thì nhớ 30 ngày, lỗi mạng thì không lưu. Chỉ tin câu trả lời khớp đúng từ (trùng từ,
  trùng reading, hoặc gốc kanji của động từ する) — tìm kiếm của Mazii mờ lắm, hỏi 二万 nó
  trả 万万 nên app không hiện bừa. Từ toàn kana thì không hỏi.
- `TSURUKAME_NO_MAZII=1` tắt hẳn việc gọi API (dùng hoàn toàn offline). Setting
  `maziiIntegration` (Cài đặt → Mazii, mặc định tắt) ẩn toàn bộ phần này — Hán Việt, dải
  `Kanji`, nghĩa tiếng Việt — và không gọi API nữa.

## Dữ liệu và file

| Gì | Ở đâu |
|---|---|
| Catalogue / cache | `~/.local/share/tsurukame/cache.db` (`node:sqlite`, schema 18) |
| Log (xoay vòng 5 MB) | `~/.local/share/tsurukame/log/server.log` |
| Settings | `~/.config/tsurukame/settings.json` |
| API token | keyring (`secret-tool`, service `tsurukame`), fallback file 0600 `~/.config/tsurukame/token` |

Token không bao giờ được ghi vào repo hay log (chỉ có fingerprint ngắn,
`độ dài:8 hex của sha256`, để chẩn đoán khi token bị từ chối).

## Settings

18 key trong `settings.json`: `showKanaOnlyVocab`, `prioritizeCurrentLevel`, `lessonOrder`,
`groupMeaningReading`, `reviewBatchSize`, `meaningFirst`, `lessonBatchSize`,
`reviewItemsLimitEnabled`, `reviewItemsLimit`, `exactMatch`, `showReviewAccuracy`,
`playAudioAutomatically`, `blurContextSentences`, `fontSize`, `reviewOrder`,
`wrapUpExtraItems`, `maziiIntegration`, `uiLocale`.

[`SETTINGS.md`](SETTINGS.md) phân loại đủ 60 key trong `Settings.swift` của iOS: 15 đã port,
3 key riêng của bản port (`uiLocale`, `wrapUpExtraItems`, `maziiIntegration`), 3 key Anki
mode cố ý bỏ, 4 key credential thay bằng keyring, 38 chưa làm (thông báo, audio offline, một
phần luồng review, phần thẩm mỹ).

Xem thêm [`PORT-PLAN.md`](PORT-PLAN.md) — mục 0 liệt kê chỗ đã khác kế hoạch ban đầu — và
[`ORACLE-README.md`](ORACLE-README.md) cho golden corpus.

## Kiểm thử

- `tests/answerChecker.spec.ts` đọc golden corpus (`oracle/fixtures/answer_checker.golden.jsonl`)
  sinh bằng cách chạy chính code Swift gốc trên Linux qua một Swift package nhỏ: 191 case,
  mọi giá trị kỳ vọng giống hệt bản gốc.
- Test đơn vị phủ: model SRS, luật xếp hàng, review engine, session, sync offline, lessons,
  settings/browse, token store, đối chiếu key i18n, thống kê, import từ điển, fallback Mazii,
  dự báo trên dashboard, lưu token và nhập kana.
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
- Từ điển Hán Việt đóng gói là bản 2022 nên từ mới hơn nhờ API Mazii (xem trên); nếu Mazii
  cũng không có thì đơn giản không hiện Hán Việt. Trang chi tiết vẫn chưa kèm nghĩa tiếng
  Việt đầy đủ (chỉ có reading).
- 38 settings iOS chưa làm (xem `SETTINGS.md`), và chưa interleaving review kiểu iOS.

## Giấy phép và ghi công

Viết lại từ [davidsansome/tsurukame](https://github.com/davidsansome/tsurukame) (Apache-2.0).
Các file port và nguồn corpus được liệt kê trong [`NOTICE`](NOTICE); xem
[`ORACLE-README.md`](ORACLE-README.md) cho oracle. Icon là hình tự vẽ (`assets/icon.svg`).
WaniKani là thương hiệu của Tofugu LLC; repo này không kèm nội dung, hình ảnh hay âm thanh của
WaniKani — bạn dùng token của mình.
