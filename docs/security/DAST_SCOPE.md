# Authorised DAST and API security scope

**Document ID:** MaSBA-DAST-SCOPE
**Version:** 1.0
**Date:** 14 December 2026
**Owner:** BloomCore Technologies
**Status:** Internal passive baseline prepared and executed locally. Authenticated active testing and an independent assessment remain release gates.

## 1. Authorised targets

| Target                                           | Type                                                                                                     | Authorisation                                 |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `http://127.0.0.1:5173`                          | Local Vite development frontend                                                                          | Owner authorised local development testing.   |
| Development Convex deployment `fast-meerkat-264` | Backend used only with synthetic identities created in `convex-test` and the owner's development account | Owner authorised development deployment only. |
| Local JSON/CSV exports                           | Generated from synthetic records                                                                         | Authorised.                                   |

## 2. Explicit exclusions

- Convex provider infrastructure, management plane and any host other than the named development deployment.
- Google Identity, Google Drive and Google APIs.
- GitHub infrastructure and the deployed GitHub Pages site (not deployed).
- Denial-of-service, volumetric load, credential stuffing against real accounts, and destructive writes.
- Real learner data. Only synthetic records are used.

## 3. Stop conditions

Stop immediately on: unexpected writes to a non-development deployment, a request to a third-party host, a 5xx rate above 1% during passive checks, owner instruction, or any sign that a target is outside this scope.

## 4. Test catalogue

| Area                                                       | Method                                                                                              | Status                                                  |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Missing security headers, cookie flags, passive disclosure | OWASP ZAP baseline, passive rules                                                                   | Executed against local frontend; see findings register. |
| Authentication enforced on every backend function          | `convex-test` unauthenticated and cross-user tests                                                  | Passed.                                                 |
| Class/subject IDOR and BOLA                                | `convex-test` cross-user tests                                                                      | Passed.                                                 |
| Invitation acceptance and revocation                       | `convex-test` and `collab.test.ts`                                                                  | Passed.                                                 |
| Stale revision, replay and duplicate operation IDs         | `convex-test` sync and collab tests                                                                 | Passed.                                                 |
| Input validation and size limits                           | Workspace parser and mark validation tests                                                          | Passed.                                                 |
| Error leakage                                              | Error message assertions in store and backend tests                                                 | Passed.                                                 |
| Export and backup permissions                              | Backend authorisation and local backup tests                                                        | Passed.                                                 |
| Concurrency on the same and different records              | `collab.test.ts`                                                                                    | Passed.                                                 |
| Active authenticated ZAP scan                              | Requires a stable staging deployment and test accounts                                              | **BLOCKED** — owner must authorise staging.             |
| Rate limiting abuse test                                   | Convex platform controls are provider-managed; no product endpoint exposes an unauthenticated write | Partially addressed; documented.                        |

## 5. Evidence rule

A scan result is evidence only for the target and time recorded. Automated scans are not an independent penetration test. Findings, retests and residual risks are recorded in `docs/security/SECURITY_FINDINGS.md`.

## Phase 4 executed evidence

- Target: local production build served by `vite preview` at `http://host.docker.internal:4173`, plus the Vite dev server at `:5173`.
- Tool: OWASP ZAP baseline (passive rules plus spider) in the pinned local container image.
- Result, production build: **0 FAIL, 1 WARN (Non-Storable Content), 67 PASS**.
- Result, dev server: 0 FAIL, 10 WARN, 58 PASS (development headers and unminified modules).
- Report: `docs/security/masba-zap-preview-report.html`, `docs/security/masba-zap-report.html`.
- Authenticated active testing: **NOT RUN**. It needs an approved staging deployment and test accounts with Google sign-in.

## Phase 5 ZAP triage (production build, 14 December 2026)

Latest authorised passive baseline: **0 FAIL, 7 WARN, 61 PASS**. An earlier run discovered fewer URLs and reported 1 WARN; the latest is authoritative.

| Warning                                                        | Affected                     | Verdict                                                                                                                                                                                                  |
| -------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing Anti-clickjacking Header [10020]                       | HTML entry pages             | Header-only check. GitHub Pages does not allow custom headers. Mitigated by `frame-ancestors 'none'` in the meta CSP and the frame-buster script. Accepted hosting limitation.                           |
| X-Content-Type-Options Header Missing [10021]                  | icons, CSS, manifest, robots | Header-only. Cannot be set on GitHub Pages. All assets are served with explicit types. Accepted hosting limitation.                                                                                      |
| Storable but Non-Cacheable Content [10049]                     | static assets                | Informational. Offline caching is owned by the service worker. Accepted.                                                                                                                                 |
| CSP: Failure to Define Directive with No Fallback [10055]      | entry and static responses   | ZAP evaluates the CSP header. MaSBA ships CSP as a meta element because GitHub Pages cannot set headers. The policy defines `default-src 'self'` as the fallback. Hosting limitation, not a code defect. |
| Permissions Policy Header Not Set [10063]                      | entry and assets             | Header-only. GitHub Pages limitation. No powerful APIs are used by the app. Accepted.                                                                                                                    |
| Modern Web Application [10109]                                 | entry pages                  | Informational SPA detection. No action.                                                                                                                                                                  |
| Cross-Origin-Embedder-Policy Header Missing or Invalid [90004] | entry pages                  | Deliberately not set. COEP would block Google Identity popups and scripts without cross-origin resource policy. Accepted with rationale.                                                                 |

No warning was suppressed. All are either informational or constrained by the approved GitHub Pages hosting model.

## Authenticated DAST status

**BLOCKED.** Authenticated active scanning needs a published staging target and an authenticated session. Backend authorisation, cross-user, cross-class, revocation, replay and concurrency are covered by `convex-test`. Live authenticated scanning remains outstanding.

## Phase 10 staging baseline - 15 December 2026

Target: `https://delkay-byte.github.io/MaSBA-staging/` (published staging site, HTTPS).

Result: **0 FAIL, 11 WARN, 57 PASS**, report `docs/security/masba-zap-staging-report.html`.

| Warning                                                        | Disposition                                                                                                                            |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Re-examine Cache-control Directives [10015]                    | GitHub Pages static caching; service worker owns offline caching. Accepted.                                                            |
| Missing Anti-clickjacking Header [10020]                       | Header-only; meta CSP has `frame-ancestors 'none'` plus a frame-buster. Pages cannot set headers. Accepted.                            |
| X-Content-Type-Options Header Missing [10021]                  | Header-only; Pages limitation. Accepted.                                                                                               |
| Strict-Transport-Security Header Not Set [10035]               | Header-only; Pages limitation. HTTPS is enforced. Accepted.                                                                            |
| Storable and Cacheable Content [10049]                         | Expected for hashed static assets. Accepted.                                                                                           |
| Retrieved from Cache [10050]                                   | Informational. Accepted.                                                                                                               |
| CSP: Failure to Define Directive with No Fallback [10055]      | CSP delivered by meta element; `default-src 'self'` is present. Pages cannot set headers. Accepted.                                    |
| Permissions Policy Header Not Set [10063]                      | Header-only; no powerful APIs used. Accepted.                                                                                          |
| Cross-Domain Misconfiguration [10098]                          | GitHub Pages sends `Access-Control-Allow-Origin: *` for public static files; no private data is served without backend auth. Accepted. |
| Modern Web Application [10109]                                 | Informational SPA detection. Accepted.                                                                                                 |
| Cross-Origin-Embedder-Policy Header Missing or Invalid [90004] | Deliberately omitted; COEP would block Google Identity. Accepted with rationale.                                                       |

No warning was suppressed. Authenticated active DAST remains blocked until a signed-in staging session is captured.

## Phase 11 baseline - 15 December 2026

Target: local production build served by `vite preview` on port 4173 (HTTP, isolated machine).
Report: `docs/security/masba-zap-phase11-report.html`.
Result: **0 FAIL, 7 WARN, 61 PASS**.

| Warning                                                        | Disposition                                                                                                  |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Missing Anti-clickjacking Header [10020]                       | Header-only. The meta CSP keeps `frame-ancestors 'none'` and `security/frame-buster.js` is loaded. Accepted. |
| X-Content-Type-Options Header Missing [10021]                  | Header-only; no server we control sets it in preview. GitHub Pages has the same limit. Accepted.             |
| Storable but Non-Cacheable Content [10049]                     | Informational caching notice. Offline caching belongs to the service worker. Accepted.                       |
| CSP: Failure to Define Directive with No Fallback [10055]      | The CSP is delivered by a meta element with `default-src 'self'`. Accepted.                                  |
| Permissions Policy Header Not Set [10063]                      | Header-only; no powerful APIs are used. Accepted.                                                            |
| Modern Web Application [10109]                                 | Informational SPA detection. Accepted.                                                                       |
| Cross-Origin-Embedder-Policy Header Missing or Invalid [90004] | Deliberately omitted; COEP would block Google Identity. Accepted with rationale.                             |

No warning was suppressed. The CSP now includes the configured Convex origin in `connect-src`; the missing origin was the root cause of the staging "Failed to fetch" sign-in defect. Authenticated active testing remains blocked until a signed-in staging session exists.

### Phase 11 report SAST remediation (17 December 2026)

The generated HTML report remains tracked as evidence, with its scan results and warnings
unchanged. Semgrep's `html.security.plaintext-http-link` rule flagged the 46 anchor links
that ZAP recorded for the isolated local preview target (`http://host.docker.internal:4173`
links in the evidence tables). Those anchors were converted to non-link text (with the URL
retained in a `title` attribute) so the report is no longer an executable plaintext-HTTP
link target. The original unmodified report is archived locally with SHA-256
`feb03c09fa1978748bc799e2c682192f76df2046cc89489abdf24b8e44541fe3` at
`private/phase-b-preservation/gate-2026-12-17/masba-zap-phase11-report.html.orig`
(gitignored recovery evidence, with `.sha256`). The sanitised tracked report's SHA-256 is
`1b943008d22a21f8c93dda5da0fdd38d645f6345859cac33e1e51e1a5168c3ea`. No Semgrep rule,
suppression, CI exclude or scan scope was changed.
