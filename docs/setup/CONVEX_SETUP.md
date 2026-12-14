# Convex Setup

**Owner action required.** No Convex deployment exists in this workspace. Nothing has been deployed, and no billing has been activated.

## 1. What is already implemented

- `convex/schema.ts` with normalized tables for users, profiles, settings, academic years, terms, classes, memberships, invitations, learners, schemes, components, subjects, teaching assignments, marks, subject/overall results, finalizations, interventions, observations, risk acknowledgements, performance snapshots, audit records, sync operations/metadata and backup records.
- `convex/auth.config.ts` trusting Google OpenID Connect ID tokens, with the audience set to the Google Web OAuth client ID.
- Server-side authorisation in `convex/lib/authz.ts`.
- Authoritative assessment calculations in `convex/lib/assessment.ts`.
- Functions in `convex/users.ts`, `academic.ts`, `classes.ts`, `learners.ts`, `subjects.ts`, `marks.ts`, `results.ts`, `analytics.ts`, `interventions.ts`, `invitations.ts`, `sync.ts` and `backups.ts`.
- Backend tests in `convex/masba.test.ts` using `convex-test`.

## 2. What the owner must do

### 2.1 Create the Convex project

1. Create an account at https://convex.dev and a team.
2. From the repository root, run:

```bash
npx convex dev
```

3. Sign in in the browser and create a **development** deployment.
4. Keep the development deployment separate from production. Convex supports multiple deployments per project.

No paid plan is needed to start. See `CONVEX_COST_MODEL.md`.

### 2.2 Generate the real API types

`convex/_generated/` currently contains hand-written local stand-ins because code generation needs a deployment. `npx convex dev` will replace them. Commit the generated files.

### 2.3 Configure Google identity

1. Complete `GOOGLE_CLOUD_SETUP.md` first and obtain the Web OAuth client ID.
2. Set the audience on the Convex deployment:

```bash
npx convex env set GOOGLE_CLIENT_ID <your-web-client-id>.apps.googleusercontent.com
```

3. `convex/auth.config.ts` reads this value. Never put a client secret in it.
4. The frontend obtains a Google **ID token** through Google Identity Services and sends it to Convex. Convex verifies signature, issuer, audience and expiry. Access to Drive uses a separate OAuth access token and is never accepted as identity.

### 2.4 Deploy functions

For development, `npx convex dev` keeps functions in sync. For production, the owner must explicitly approve and run:

```bash
npx convex deploy
```

Do not put `CONVEX_DEPLOY_KEY` in the frontend or repository. If CI deploys, store it as a protected GitHub environment secret.

### 2.5 Configure the frontend

In `.env.local`:

```bash
VITE_CONVEX_URL=https://<deployment>.convex.cloud
VITE_GOOGLE_CLIENT_ID=<web-client-id>.apps.googleusercontent.com
```

Restart Vite. Without `VITE_CONVEX_URL`, MaSBA runs offline on this device and shows **local-only** cloud status.

## 3. Verify

1. Open MaSBA and sign in with Google.
2. Settings → Cloud sync should show the deployment status, not `local-only`.
3. Create a class, a subject and a learner.
4. Enter a mark, wait for sync, reload, and confirm it returns from Convex.
5. Make a change in two browser profiles and confirm the conflict workflow appears instead of a silent overwrite.
6. Sign in as a second test user and confirm the first user's class ID is not accessible.
7. Run `npx convex dashboard` to inspect function logs and data.

## 4. Security notes

- Convex functions deny by default through `assertClassPermission` and `assertSubjectPermission`.
- A Google OAuth client ID alone is not proof of identity. Only an ID token verified by Convex is accepted.
- Invitations must be accepted before access. Knowing a class ID grants nothing.
- Teaching assignments are per subject. A member without an assignment cannot enter marks.
- Do not disable these checks to make a demo work.

## 5. Troubleshooting

| Symptom                                | Cause                         | Fix                                                        |
| -------------------------------------- | ----------------------------- | ---------------------------------------------------------- |
| `Unauthenticated`                      | No ID token or wrong audience | Set `GOOGLE_CLIENT_ID` on the deployment and sign in       |
| `Class not found or not accessible`    | No active membership          | Accept the invitation or use the owning account            |
| `You are not assigned to this subject` | No teaching assignment        | The owner assigns the subject in Classes → Manage subjects |
| `CONFLICT` on sync                     | Cloud revision is newer       | Pull or resolve the conflict; never force blindly          |
| Type errors in `convex/_generated`     | Stale stand-ins               | Run `npx convex dev` to regenerate                         |
| Frontend says `local-only`             | `VITE_CONVEX_URL` missing     | Add it and restart Vite                                    |

## 6. Status

| Item                         | Status                                                 |
| ---------------------------- | ------------------------------------------------------ |
| Schema and functions written | **VERIFIED** locally by typecheck and 12 backend tests |
| Live Convex deployment       | **BLOCKED** — owner credentials                        |
| Google ID token end-to-end   | **BLOCKED** — owner OAuth client                       |
| Production deployment        | **NOT DONE**                                           |
| Billing                      | **NOT ACTIVATED**                                      |

## Development deployment evidence

The CLI version used was 1.51.2. `npx convex dev --once --env-file .env` deployed to a development deployment (`dev/saviour-amegayie`, host `fast-meerkat-264.convex.cloud`). Schema, indexes and functions were accepted. `GOOGLE_CLIENT_ID` was set on that deployment only. An unauthenticated `users:bootstrap` and `collab:classesForMe` call each returned `UNAUTHENTICATED`, confirming live server-side enforcement. Production deployment, billing and frontend deployment were not performed.
