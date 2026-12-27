# tsurukame-linux

English | [Tiếng Việt](README-vi.md)

Unofficial Linux desktop port of [Tsurukame](https://github.com/davidsansome/tsurukame) — the
WaniKani iOS client — rewritten in TypeScript: a Node sidecar holding the ported logic, a
Svelte UI, and a Tauri 2 shell.

The original app is UIKit-only (no SwiftUI, no macOS target), so this is a rewrite, not a
build port. The grading, SRS and queue rules are ports of the Swift/ObjC core, locked by a
golden corpus generated from the original code (see [Testing](#testing)).
No WaniKani content is bundled — you sign in with your own API token.

## Features

- **Reviews** — server-side grading (port of `AnswerChecker`), undo, "I was right" override,
  wrap-up, romaji→kana typing, batch (`reviewBatchSize`), meaning/reading grouping.
- **Wrong answers** — after a miss the next question waits behind a **Next** button; a card
  shows the correct value plus the mnemonic and hint for that task (meaning mnemonic for a
  missed meaning, reading mnemonic/readings for a missed reading).
- **Hán Việt** — from a bundled Mazii dictionary (see below): shown above the answer once the
  word's reading has been answered, and as `日 · にち · NHẬT` under the following question.
  Never shown for a meaning question (it would give the reading away). No network calls.
- **Live accuracy** — the review header shows `x/y done · z left · correct/answered (N%)`.
- **Lessons** — queue → teach (mnemonic, readings, audio) → quiz → `PUT /assignments/{id}/start`.
- **Subject detail** — meanings/readings, SRS chip and next review, mnemonic with markup,
  hints, audio, example sentences (blurred until clicked), components, editable notes and
  synonyms (`GET/PUT /study_materials`).
- **Browse** — search the whole catalogue by kanji, meaning, reading or level.
- **Stats** — SRS distribution, 24 h / 7 day review forecast, level-up forecast (90 % of the
  level's kanji at Guru, dated by the last kanji needed).
- **Dashboard** — level, counts per SRS stage, a **Forecast** chart of the next ten hours
  (bars with `+N` reviews per hour, a line through the running totals), and **Recent
  mistakes**: the latest wrong
  answers made in this app (word, what was missed, what you typed, when), clickable for detail.
- **Offline** — catalogue in SQLite using the iOS schema (migrations 9–16), `updated_after`
  sync, start without a network, `pending_progress` queue flushed on the next sync.
- **UI** in Vietnamese and English, 16 settings, token in the OS keyring, rotating log file.
- **Subject colours** — radical blue, kanji pink, vocabulary purple, in reviews and lessons.
- **Window** opens maximised.

## Install (Ubuntu / Pop!_OS, Node ≥ 22.5)

```bash
git clone https://github.com/tibuchivn/tsurukame-linux && cd tsurukame-linux
npm ci
npm run build:ui && npm run build:server
npm run build:hanviet                  # one-off ~11 MB Mazii dictionary download (cached)
npx tauri build --bundles deb          # needs Rust + libwebkit2gtk-4.1-dev
sudo dpkg -i src-tauri/target/release/bundle/deb/Tsurukame_0.1.0_amd64.deb
tsurukame-linux                        # or the "Tsurukame" app icon
```

On first launch, paste your API token (wanikani.com → Settings → API Tokens). It is stored in
the keyring, so later launches go straight to the dashboard.

The .deb installs `/usr/bin/tsurukame-linux`, `/usr/lib/Tsurukame/server.mjs`,
`/usr/lib/Tsurukame/hanviet.tsv.gz` and a desktop entry.

**Runtime requirement:** Node ≥ 22.5 on `PATH` (the sidecar is Node; `node:sqlite` is a
builtin). The shell looks for `node` on `PATH`, then `/usr/bin/node`, `/usr/local/bin/node`,
`/usr/bin/nodejs`, then `~/.hermes/tools/node-*/bin/node`; override with `TSURUKAME_NODE`.

## Development

```bash
npm run build:ui && npm run build:server
npm run server:demo        # demo data, no API calls: http://127.0.0.1:8787
npm run server             # real account (paste the token on the login screen)
npm run dev:ui             # Vite with HMR on :5199, proxies /api to the sidecar on :8787

npm test                   # vitest, 363 tests
npm run typecheck          # tsc --noEmit

npx tauri dev              # desktop shell in dev mode
bash oracle/scripts/regen.sh   # regenerate the golden corpus (needs a Swift toolchain)
```

Environment: `PORT` (default 8787), `UI_ROOT` (`dist/ui`), `TSURUKAME_DB`
(`~/.local/share/tsurukame/cache.db`), `TSURUKAME_LOG`, `TSURUKAME_DEMO=1` or `--demo`,
`TSURUKAME_NO_KEYRING=1`, `TSURUKAME_NO_MAZII=1`, `TSURUKAME_NODE`, `TSURUKAME_HANVIET_DICT`.

## How reviews behave

- The due queue is shuffled at the start of every session, like the iOS app (`reviewOrder`
  defaults to `random`; pick `level` in Settings for a fixed order).
- Meaning and reading are two tasks per vocabulary/kanji (radicals: meaning only). A wrong
  task is re-queued and comes back before the session ends.
- **Wrap up** stops new subjects from coming in, but first finishes the subject in hand and
  re-asks every subject that was answered wrong in this session, plus `wrapUpExtraItems`
  (default 5, set in Settings) random subjects not seen yet. While wrapping up the header
  counts those subjects down (`wrap up · 3 left`) and the session ends when it reaches 0.
- The answer box is cleared on every submit; a wrong answer **pauses** the session — the
  question stays, the form hides, and the action row offers `Undo · I was right · Next → ·
  Wrap up · Quit`.
- Progress is posted **per subject**: one `POST /reviews` when both tasks of that word are
  done (wrong counts accumulate into that single request). Nothing is sent after the meaning
  task alone. If the request fails, the progress is stored in `pending_progress` and flushed
  on the next login/sync, and the dashboard shows an `offline` badge.
- Hán Việt is revealed only when the word's reading is done. A wrong meaning shows
  `ANSWER Sun, Day` with no Hán Việt; a wrong reading shows `NHẬT` above `ANSWER にち, ひ`.
- A failed answer's theory card stays until you answer correctly, undo, override or press Next.

## Hán Việt dictionary

- Source: the Mazii Japanese–Vietnamese dictionary packaged for Yomitan
  ([PainterHalver/mazii_to_yomichan](https://github.com/PainterHalver/mazii_to_yomichan),
  release 1.1, 11 MB zip, 266 886 entries; data as of 2022).
- `scripts/build-hanviet.mjs` downloads the zip once into `~/.cache/tsurukame`, keeps
  `word <tab> reading <tab> hán việt` (174 966 words, 2.6 MB gzip) as `dist/hanviet.tsv.gz`,
  and the .deb ships that file. **The generated dictionary is not committed** (Mazii data).
- At runtime the sidecar imports only the words in your WaniKani catalogue into the
  `hanviet` table of `cache.db` (≈7 400 rows for a 9 400-word account, ~230 ms once).
- Coverage of a full account: ~79 % of subjects have a Hán Việt reading; kana-only
  vocabulary has none, and some radicals/kanji glyphs are missing from the dictionary.
- `TSURUKAME_HANVIET_DICT=/path/to/hanviet.tsv.gz` points the app at another copy.
- Words the bundled dictionary lacks are looked up on Mazii's own dictionary API
  (`POST https://mazii.net/api/search`, the endpoint mazii.net's web app uses — no key) the
  first time they are *shown* (subject detail, lesson card, review answer). The answer is
  cached in `hanviet_remote` in `cache.db`: hits forever, "Mazii has nothing" for 30 days,
  network errors not at all. Only answers that really match the word are trusted (exact
  word, same reading, or the kanji stem of a する-verb) — Mazii's fuzzy search would happily
  answer 二万 with 万万, which is not shown. Kana-only words are never asked.
- `TSURUKAME_NO_MAZII=1` turns the remote lookup off (fully offline installs).

## Data and files

| What | Where |
|---|---|
| Catalogue / cache | `~/.local/share/tsurukame/cache.db` (`node:sqlite`) |
| Log (rotates at 5 MB) | `~/.local/share/tsurukame/log/server.log` |
| Settings | `~/.config/tsurukame/settings.json` |
| API token | OS keyring (`secret-tool`, service `tsurukame`), 0600 file fallback `~/.config/tsurukame/token` |

The token is never written to the repository or the log.

## Settings

16 keys in `settings.json`: `showKanaOnlyVocab`, `prioritizeCurrentLevel`, `lessonOrder`,
`groupMeaningReading`, `reviewBatchSize`, `meaningFirst`, `lessonBatchSize`,
`reviewItemsLimitEnabled`, `reviewItemsLimit`, `exactMatch`, `showReviewAccuracy`,
`playAudioAutomatically`, `blurContextSentences`, `fontSize`, `reviewOrder`, `uiLocale`.

[`SETTINGS.md`](SETTINGS.md) classifies all 60 keys of the iOS `Settings.swift`: 15 ported,
3 Anki-mode keys deliberately skipped, 4 credential keys handled by the keyring, 38 not
implemented (notifications, offline audio, part of the review flow, visual extras).

See also [`PORT-PLAN.md`](PORT-PLAN.md) — section 0 lists where the implementation differs
from the original plan — and [`ORACLE-README.md`](ORACLE-README.md) for the golden corpus.

## Testing

- `tests/answerChecker.spec.ts` reads a golden corpus (`oracle/fixtures/answer_checker.golden.jsonl`)
  produced by running the original Swift code on Linux with a small Swift package; 191 cases,
  every expectation byte-identical to the original.
- Unit tests cover the SRS model, queue rules, review engine, session, offline sync, lessons,
  settings/browse, token store, i18n key parity, stats, dictionary import and the kana input.
- CI (`.github/workflows/ci.yml`) runs `npm run typecheck` and `npm test` on Node 26.

## Notes on ported behaviour

- `contains_invalid_characters` / `mismatching_okurigana` ranges are Unicode-scalar indexes
  used as UTF-16 offsets (an original bug, kept).
- `-` becomes a space; `.` `'` `/` are removed; "to eat!" is `imprecise`.
- Long dash `ー` is handled separately when converting katakana → hiragana.
- Single-kanji vocabulary: the reading of the component kanji is `other_kanji_reading`.

## Known limitations

- **Anki mode is not ported** (the maintainer does not use it): no toggle, no code path.
- **Node sidecar** — the .deb needs `node`; bundling Node (~90 MB) or moving the session to
  Rust is not done.
- The bundled Hán Việt dictionary is from 2022; newer words fall back to Mazii's API (see
  above) and, if Mazii does not know them either, simply show no Hán Việt. The subject page
  still ships no Vietnamese meaning (only the reading) yet.
- 38 iOS settings are not implemented (see `SETTINGS.md`), and interleaving reviews the iOS
  way.

## License and credits

Rewrite of [davidsansome/tsurukame](https://github.com/davidsansome/tsurukame) (Apache-2.0).
Ported files and corpus sources are listed in [`NOTICE`](NOTICE); see
[`ORACLE-README.md`](ORACLE-README.md) for the oracle. WaniKani is a trademark of Tofugu LLC;
this repository ships no WaniKani content, images or audio — you use your own token.
