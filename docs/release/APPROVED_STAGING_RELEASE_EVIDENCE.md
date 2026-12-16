# Approved staging release — verification evidence

Date: 16 December 2026. All commands ran in the isolated candidate worktree
(`%USERPROFILE%\.deepai-code\worktrees\MaSBA\t3-ce1a9133`) at the base commit `85bf7fbb`
plus the approved changes, including the retained dormant `sessions` table declaration.

Tool versions: node v22.23.4, npm 10.9.9, Playwright 1.66.0, Convex CLI 1.51.2,
gitleaks 8.30.1 (official release, the version pinned by CI), Semgrep 1.187.0
(the version pinned by CI). These are the results of the final re-run made after the
dormant `sessions` declaration was restored to `convex/schema.ts`.

| Gate                   | Command                                                                   | Result                                                                                                                |
| ---------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Format                 | `npm run format:check`                                                    | **PASS** — "All matched files use Prettier code style!"                                                               |
| Lint                   | `npm run lint`                                                            | **PASS** — `eslint .` exit 0, no errors, no warnings                                                                  |
| Types                  | `npm run typecheck`                                                       | **PASS** — `tsc -b --noEmit` exit 0                                                                                   |
| Backend types          | `npm run typecheck:convex`                                                | **PASS** — `tsc -p convex/tsconfig.json --noEmit` exit 0                                                              |
| Unit and backend tests | `npm test`                                                                | **PASS** — 43 files, 317 tests passed, 0 failed                                                                       |
| Browser tests          | `npm run e2e`                                                             | **PASS** — 78 passed, 0 failed, 24 skipped (102 total)                                                                |
| Production build       | `npm run build`                                                           | **PASS** — `tsc -b && vite build`, service worker generated                                                           |
| Dependency audit       | `npm audit --audit-level=high`                                            | **PASS** — exit 0; 4 moderate advisories in build tooling only                                                        |
| Static analysis        | Semgrep 1.187.0, CI rule packs (`p/default`, `p/typescript`, `p/react`)   | **PASS for application code** — 0 findings in `src`, `convex`, `tests`, `docs` (248 files, 263 rules); see note below |
| Secret scan            | `gitleaks git . --config .gitleaks.toml --redact --verbose --exit-code 1` | **PASS** — 38 commits scanned, no leaks found                                                                         |

### Semgrep note

The CI invocation (`--error`, with the CI `--exclude` list) exits 1 on this repository
because of 46 `html.security.plaintext-http-link` findings, all of them inside one
pre-existing tracked document: `docs/security/masba-zap-phase11-report.html`, a ZAP DAST
run report that records `http://host.docker.internal:4173/...` links from the scanner.
The file is unchanged from base commit `85bf7fbb` and CI's `--exclude` list in
`.github/workflows/ci.yml` does not list it (it lists only the other three ZAP reports).
Re-running the identical CI command with that one report excluded returns **0 findings**;
a run scoped to `src convex tests docs` with `docs/security` excluded also returns **0
findings**. No CI configuration, scan rule or suppression was changed for this release;
the finding is reported as a pre-existing CI-gate discrepancy, not hidden.

### Dependency audit note

4 moderate advisories, all in build tooling only (`glob <= 14.0.5` and
`glob/node_modules/minimatch 7.0.0 - 11.0.7`, reached through `vite-plugin-pwa` →
`workbox-build`). `npm audit --audit-level=high` exits 0; no production dependency is
affected. The suggested fix is a breaking `vite-plugin-pwa` change; dependencies were not
downgraded or changed, as instructed.

### Browser test environment

The full suite was run with `VITE_CONVEX_URL=https://fast-meerkat-264.convex.cloud` and
the public `VITE_GOOGLE_CLIENT_ID` supplied as process environment variables for the
build, so the development Convex URL is embedded in the test build and the notification
bell journey can run; no `.env.local` file was created or left in the candidate.
Playwright output went to a temporary directory outside the repository
(`--output`). The nine phase-11 screenshots under `docs/release/screenshots-phase11/`
remain byte-identical to the base commit after the run.

## New tests for the notification correction

`src/components/notificationSeen.test.ts` — 13 tests:

1. Account A's unread state is saved only under account A; no other account key and no
   legacy key is created.
2. Account B has its own unread state after A signs out (A's seen notice is unread for B,
   and the signed-out open writes nothing).
3. Account switching and reload keeps each account independent.
4. Sign-out and reauthentication restore the same account's state.
5. A previous account's key is never carried into another account.
6. An unauthenticated open never claims or overwrites an account's state.
7. Blocked storage does not throw and does not lose the feed.
8. A legacy ISO cutoff is inherited without modifying the legacy key.
9. A second account inherits the same untouched legacy value.
10. An account with its own state does not re-inherit the legacy value.
11. Every historic value shape is parsed; unsupported shapes are refused.
12. The newest ids are kept at the cap.
13. Every stored account key uses the account prefix and contains no email.

`src/components/NotificationBell.test.tsx` — 10 tests, including 2 new ones: nothing is
saved while no Google account is verified, and two accounts in one profile keep separate
unread state.

## Skipped browser tests (24 of 102) and why

All skips are declared project or device gates in the specs themselves, not failures:

- 15 desktop-only journeys in `masba.spec.ts` skip on the `mobile` project because mobile
  entry has its own dedicated journeys (`mobile-marks.spec.ts`) or because the behaviour is
  desktop-specific (spreadsheet grid, paste, offline spreadsheet, history, subject scope,
  PDF generation, explicit capture widths, sidebar toggle).
- 6 mobile-only journeys in `mobile-marks.spec.ts` skip on the `desktop` project.
- 1 journey in `phase11.spec.ts` (subject added after import) is desktop-only.
- 1 evidence-capture journey in `phase11-shots.spec.ts` skips when the roster contains a
  learner name that is not in the synthetic list, and refuses to write screenshots.
- 1 responsive-layout journey runs once from the desktop project with explicit widths.

## Defect found and fixed during verification

`tests/e2e/conflict-review.spec.ts` asserted the text "Sign-in required", which the Settings
page never renders (the Cloud sign-in row reads "Not signed in", and the snapshot summary's
"Sign in required" label only appears in the pending-upload panel). The approved scope did
not include changing that wording, so the assertion now checks the signed-out label the page
actually shows. The approved snapshot-summary assertions are unchanged and pass.

## Known limitation (unrelated to this release)

`notification bell and teacher messages page are reachable` requires a configured
`VITE_CONVEX_URL`. In a build with no Convex URL the app is `local-only` and the bell is
hidden by design (the bell only exists for collaboration notices), so the assertion cannot
pass. It fails identically at the base commit `85bf7fbb`. The full suite above was run with
a throwaway, git-ignored `.env.local` pointing at the development deployment; the file was
deleted immediately afterwards. A build without a Convex URL reports 76 passed, 2 failed
(both this one journey, desktop and mobile), 24 skipped.

## Not performed by this verification run

This evidence file records the verification side only. Deployment, staging publication
and the post-publication checks are recorded separately in the Phase A completion report.
