# Settings audit (iOS `Settings.swift` → this port)

`ios/Settings.swift` defines **60** keys (`static var …`) on the original app; the
issue tracker mentioned 36, which is a subset of the same file. This is where each one
stands in the Linux port.

## Implemented: 15 iOS keys + 3 port-only keys

Stored in `~/.config/tsurukame/settings.json` (JSON file, not a SQLite table — different from
the iOS `UserDefaults`), validated and clamped in `src/settings.ts`, and applied where noted:

| Key | Applied in |
|---|---|
| `prioritizeCurrentLevel` | `src/server/session.ts` (queue / review options) |
| `lessonOrder` | `src/server/session.ts` (queue / review options) |
| `lessonBatchSize` | `src/server/session.ts` / `src/settings.ts` (clamped in settings) |
| `wrapUpExtraItems` (port-only) | `src/server/session.ts`: random subjects added to the wrap-up queue (default 5, 0..50) |
| `maziiIntegration` (port-only) | `src/server/session.ts`: Hán Việt, kanji breakdown and Vietnamese senses from Mazii data; off by default hides them and stops API calls |
| `reviewOrder` | `src/server/session.ts`: `random` (default, like iOS) shuffles the due queue; `level` keeps level/subject order |
| `reviewBatchSize` | `src/server/session.ts` (review engine options) |
| `reviewItemsLimit` | `src/server/session.ts` (review engine options) |
| `groupMeaningReading` | `src/server/session.ts` (review engine options) |
| `reviewItemsLimitEnabled` | `src/server/session.ts` (review engine options) |
| `meaningFirst` | `src/server/session.ts` (review engine options) |
| `fontSize` | `src/server/session.ts` / `src/settings.ts` (clamped in settings) |
| `exactMatch` | `src/server/session.ts` / `src/settings.ts` (clamped in settings) |
| `blurContextSentences` | `src/server/session.ts` / `src/settings.ts` (clamped in settings) |
| `showReviewAccuracy` | `src/server/session.ts` / `src/settings.ts` (clamped in settings) |
| `showKanaOnlyVocab` | `src/server/session.ts` (queue / review options) |
| `playAudioAutomatically` | `src/server/session.ts` / `src/settings.ts` (clamped in settings) |

Port-only keys (not in the iOS app): `uiLocale` (`vi` / `en`, see `src/ui/i18n.ts`),
`wrapUpExtraItems` and `maziiIntegration` (in the table above).

## Deliberately skipped: Anki mode (3 keys)

`ankiMode`, `ankiModeTaskType`, `ankiModeCombineReadingMeaning` — the maintainer of this port does not use Anki mode, so
it is not implemented and there is no toggle for it (see README).

## Credentials handled elsewhere (4 keys)

`userCookie`, `userEmailAddress`, `userApiToken`, `apiBaseUrl` — the API token is stored in the desktop keyring
(`src/server/tokenStore.ts`), not in settings, and the API base URL is fixed to
`https://api.wanikani.com/v2`.

## Not implemented yet: 38 keys

Mostly cosmetic or platform-specific; none of them change grading or scheduling. Grouped by
area so a future PR can pick one (each key appears once):

- **Notifications / system** (4): `notificationsAllReviews`, `notificationsBadging`, `notificationSounds`, `gravatarCustomEmail`
- **Offline audio cache** (4): `offlineAudio`, `offlineAudioCellular`, `offlineAudioVoiceActors`, `interruptBackgroundAudio`
- **Review / lesson flow** (16): `incorrectAnswerReturnDelay`, `apprenticeLessonsLimit`, `skipKanjiReadings`, `allowSkippingReviews`, `minimizeReviewPenalty`, `allowExcludeItems`, `showAnswerImmediately`, `showFullAnswer`, `seenFullAnswerPrompt`, `showAllReadings`, `autoSwitchKeyboard`, `enableCheats`, `showMinutesForNextLevelUpReview`, `leechThreshold`, `showSimilarKanjiAboveLevel`, `showStatsSection`
- **Visuals / animations** (14): `interfaceStyle`, `showArtwork`, `selectedFonts`, `showOldMnemonic`, `useKatakanaForOnyomi`, `srsLevelIndicatorStyle`, `showPreviousLevelGraph`, `expandLevelGraphs`, `animateParticleExplosion`, `animateLevelUpPopup`, `animatePlusOne`, `showWavesBackground`, `subjectCatalogueViewShowAnswers`, `dismissedRedesignFeedbackCard`
