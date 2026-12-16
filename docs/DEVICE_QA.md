# Device and browser QA matrix

**Date:** 14 December 2026
**Rule:** Emulation is not physical-device evidence. A blank result means not tested.

| Device / browser                              | Version              | Installation        | Offline     | Sync                              | Marks preservation              | Responsive                      | Defects       |
| --------------------------------------------- | -------------------- | ------------------- | ----------- | --------------------------------- | ------------------------------- | ------------------------------- | ------------- |
| Chromium desktop (Playwright)                 | Bundled with project | Not applicable      | VERIFIED    | IMPLEMENTED BUT NOT VERIFIED live | VERIFIED                        | VERIFIED                        | None observed |
| Pixel 5 emulation (Playwright mobile project) | Bundled              | Emulated shell only | VERIFIED    | Not verified live                 | VERIFIED for exercised journeys | VERIFIED                        | None observed |
| Tablet-width viewport 820 px                  | Chromium             | Not applicable      | Not tested  | Not applicable                    | Not tested                      | VERIFIED no horizontal overflow | None observed |
| Windows Chrome (physical)                     | Unknown              | **BLOCKED**         | **BLOCKED** | **BLOCKED**                       | **BLOCKED**                     | **BLOCKED**                     | Unknown       |
| Windows Firefox (physical)                    | Unknown              | **BLOCKED**         | **BLOCKED** | **BLOCKED**                       | **BLOCKED**                     | **BLOCKED**                     | Unknown       |
| Android Chrome (physical)                     | Unknown              | **BLOCKED**         | **BLOCKED** | **BLOCKED**                       | **BLOCKED**                     | **BLOCKED**                     | Unknown       |
| iPhone Safari (physical)                      | Unknown              | **BLOCKED**         | **BLOCKED** | **BLOCKED**                       | **BLOCKED**                     | **BLOCKED**                     | Unknown       |
| iPad Safari (physical)                        | Unknown              | **BLOCKED**         | **BLOCKED** | **BLOCKED**                       | **BLOCKED**                     | **BLOCKED**                     | Unknown       |

## Owner action required

Provide access to real Windows Chrome, Windows Firefox, Android Chrome, iPhone Safari and iPad Safari devices, or an approved device service. For each device record: model, OS/browser version, test date, PWA installation result, offline start and reload, authenticated sync result, mark preservation after restart, responsive screenshots and any defects. Do not convert Playwright mobile emulation into physical-device evidence.

## Print QA

`tests/e2e/masba.spec.ts` generates an A4 PDF from the synthetic results page in Chromium and verifies a valid PDF with content. This verifies browser print-to-PDF generation only. Physical printer output, page-break inspection on multi-page classes, long learner names and dark-background suppression require manual review. Status: **IMPLEMENTED BUT NOT VERIFIED** for print layout; **BLOCKED** for physical printing.

## Phase 4 update

- PDF print output of all four Results views was generated from a 40-learner synthetic class and inspected page by page. Defects found and fixed: a sticky table header printed at the wrong page boundary, a missing repeated header on continuation pages, and an empty trailing page. After the fix, no view has an empty page and continuation pages repeat their headings.
- Physical printer output: **BLOCKED**.
- Physical devices: **BLOCKED** (unchanged).

## Phone acceptance session (Phase 5)

The owner performs this on a physical phone. Staging must be published over HTTPS first. Record each result; do not mark a step passed until it is observed.

1. Open the staging URL in the phone browser.
2. Install MaSBA to the Home Screen or app launcher.
3. Launch the installed app.
4. Sign in with the designated synthetic teacher account.
5. Open an assigned class.
6. Enter several synthetic marks.
7. Confirm the app shows **Saved on device**.
8. Enable airplane mode.
9. Navigate away from Marks Entry.
10. Close MaSBA.
11. Reopen it while still offline.
12. Verify the exact marks are still present.
13. Disable airplane mode.
14. Use **Sync Now**.
15. Verify the backend holds the exact marks.
16. Verify no duplicate records were created.
17. Make a controlled conflicting update from a second session.
18. Export CSV.
19. Sign out and test the device lock.

| Field                    | Owner result |
| ------------------------ | ------------ |
| Device model             |              |
| OS version               |              |
| Browser                  |              |
| Date                     |              |
| PWA installation result  |              |
| Offline entry            |              |
| Offline restart          |              |
| Local draft restoration  |              |
| Synchronisation          |              |
| Conflict handling        |              |
| Touch interaction        |              |
| CSV export               |              |
| Sign-out and device lock |              |
| Defects                  |              |

Status until the owner returns results: **OWNER ACTION REQUIRED**. No physical-device result is claimed.

## Phase 6 phone acceptance results

| Test                                        | Result     |
| ------------------------------------------- | ---------- |
| Open staging URL                            | NOT TESTED |
| Install MaSBA                               | NOT TESTED |
| Launch from home screen                     | NOT TESTED |
| Sign in                                     | NOT TESTED |
| Open class and learners                     | NOT TESTED |
| Enter marks                                 | NOT TESTED |
| Saved on device                             | NOT TESTED |
| Airplane mode, navigate away, close, reopen | NOT TESTED |
| Exact marks still present                   | NOT TESTED |
| Reconnect and synchronise                   | NOT TESTED |
| No duplicate records                        | NOT TESTED |
| Conflict handling                           | NOT TESTED |
| Tutorial experience on phone                | NOT TESTED |
| Dialogs, forms, analytics                   | NOT TESTED |
| Touch and keyboard behaviour                | NOT TESTED |
| CSV export                                  | NOT TESTED |
| Backup and recovery                         | NOT TESTED |

Allowed values: PASS, FAIL, NOT TESTED. The owner fills this after staging is published and installed on the phone.

## Phone installation instructions

### Android Chrome

1. Open the staging URL in Chrome.
2. Tap the three-dot menu.
3. Tap **Add to Home screen** or **Install app**.
4. Confirm **Install**.
5. Open MaSBA from the home screen.

### iPhone and iPad Safari

1. Open the staging URL in Safari (not Chrome on iPhone).
2. Tap the Share button.
3. Tap **Add to Home Screen**.
4. Tap **Add**.
5. Open MaSBA from the home screen.

### During the test

- If MaSBA offers an **Install MaSBA** dialog, tap **Install**. Tap **Not now** to be asked again only after a later update.
- If no dialog appears, use the browser menu (Android) or Share → Add to Home Screen (iPhone Safari). Settings and Help show the right instructions for the current browser.
- Keep the phone charged and connected for the first sign-in.
- Turn on airplane mode only when the guide asks.
- Take a screenshot of any error, but never of real learner names.
- If the app shows "Reconnect needed", reconnect before expecting sync.

### Tablet

Repeat the install steps on a tablet if available. Check that the marks table scrolls sideways without hiding the learner name column.

## Phase 11 owner-reported defects

| Defect                                      | Local status                                                                                                 | Phone retest                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| Tutorial Next did not change page on mobile | **FIXED LOCALLY**: route-aware steps, waits for the target, fallback, no card/target overlap                 | Retest on the phone                                   |
| Notification panel cut off on the left      | **FIXED LOCALLY**: viewport-clamped portal placement with safe-area insets, tested at 320/360/390 px         | Retest after sign-in works                            |
| No PWA install prompt                       | **IMPLEMENTED LOCALLY**: captured `beforeinstallprompt`, Install / Not now, platform guidance                | Retest on the phone                                   |
| Google sign-in shows "Failed to fetch"      | **ROOT CAUSE FOUND LOCALLY**: the CSP blocked the Convex host. CSP fixed and classified error messages added | **OWNER ACTION REQUIRED** on staging after the update |
| No learner sorting / gender filter          | **IMPLEMENTED LOCALLY**: A–Z, Z–A, roster order; All / Boys / Girls / Need gender                            | Review on the phone                                   |
| Mobile sections hidden in Settings          | **IMPLEMENTED LOCALLY**: All Sections menu lists every route                                                 | Review on the phone                                   |
| Cannot add a subject after import           | **IMPLEMENTED LOCALLY**: Add subject with scheme choice, duplicate check, blank marks                        | Review on the phone                                   |
| Typing loses focus after one letter         | **FIXED LOCALLY**: shared dialog no longer re-focuses on each keystroke; regression tests added              | Retest on the phone                                   |

## Mobile student entry emulation update - 16 December 2026

| Check (Pixel 5 emulation, Chromium, synthetic data)                                                                                              | Result                                                                       | Phone retest             |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- | ------------------------ |
| Student list replaces the marks grid on phones; no horizontal scrolling                                                                          | **VERIFIED in emulation** (`docs/release/evidence/mobile-marks-list.png`)    | Retest on the phone      |
| Student entry full-screen sheet: name, class/subject, `Student N of M`, components, maxima, saved-mark hints, total, Previous/Next, Save actions | **VERIFIED in emulation** (`docs/release/evidence/mobile-student-entry.png`) | Retest on the phone      |
| Decimal keyboard hint on score fields                                                                                                            | **VERIFIED in emulation** (`inputmode="decimal"`)                            | Retest on the phone      |
| Drafts survive close, navigation, refresh and offline reload with active service worker                                                          | **VERIFIED in emulation**                                                    | Retest on the phone      |
| Save All commits valid learners and keeps invalid entries for correction                                                                         | **VERIFIED in emulation**                                                    | Retest on the phone      |
| Blank versus zero and discard confirmation                                                                                                       | **VERIFIED in emulation**                                                    | Retest on the phone      |
| Installed PWA restart on a physical phone                                                                                                        | **OWNER ACTION REQUIRED** — not tested on a physical device                  | Required before sign-off |

Emulation is not physical-device evidence. Physical device rows above remain **BLOCKED** until the owner tests on real devices.
