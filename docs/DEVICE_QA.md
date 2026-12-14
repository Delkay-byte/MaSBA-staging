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
