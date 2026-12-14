# Convex Cost Model

This is an estimate for one teacher, not a measured bill. Convex published prices and limits change. Verify the current figures at https://www.convex.dev/pricing and https://docs.convex.dev/production/state/limits before buying anything.

## 1. Assumed workload

| Assumption                        | Value                                           |
| --------------------------------- | ----------------------------------------------- |
| Teachers / deployments            | 1                                               |
| Classes per term                  | 1–3                                             |
| Learners per class                | 40–60                                           |
| Subjects per class                | 6 (configuration supports more)                 |
| Assessment components per subject | 5                                               |
| Terms per year                    | 3                                               |
| Marks per class-term              | 50 × 6 × 5 = 1,500                              |
| Edits per school day              | 50–300 mark writes, debounced into sync batches |
| Devices                           | 1–2                                             |

## 2. Storage estimate

| Data                                    | Rows (one class-term) | Estimate               |
| --------------------------------------- | --------------------- | ---------------------- |
| Marks                                   | 1,500                 | ~0.5–1 MB with indexes |
| Subject results                         | 300                   | ~0.1 MB                |
| Overall results                         | 50                    | small                  |
| Learners, subjects, schemes, components | ~350                  | small                  |
| Audit records                           | capped growth         | ~0.2–1 MB              |
| Performance snapshots                   | 50 per finalized term | ~0.1 MB                |

For nine class-terms and two devices, expect roughly **10–50 MB**, well below the Free plan's 0.5 GB database allowance. Database I/O is small because sync is debounced and pulls are infrequent.

## 3. Function-call estimate

| Source                           | Monthly estimate |
| -------------------------------- | ---------------- |
| Sync pushes (batched)            | 2,000–10,000     |
| Queries and subscription updates | 20,000–150,000   |
| Auth/bootstrap                   | < 1,000          |
| Analytics queries                | < 10,000         |

Expected total: **under 200,000 calls/month**, against 1,000,000 on the Free plan. A class of 500 learners on many devices would move this, but the architecture is not designed for that scale yet.

## 4. Other resources

- **File storage:** 0 on Convex. Google Drive stores backups.
- **Action compute:** 0 for this design; it uses queries and mutations only.
- **Data egress:** small JSON responses and HTML/JS assets from GitHub Pages.
- **Search:** not used.

## 5. Plan conclusion

**Free plan is expected to be sufficient.** The Starter pay-as-you-go plan would only matter after the Free allowances are exceeded. Professional ($25/developer/month at the time checked) is not justified for one teacher.

EU/Ireland and other regions are priced at 1.3× the US rates if overages apply.

## 6. Backup and portability

- The full workspace can be exported as JSON from the app.
- Convex stores the normalized records; `sync.pullWorkspace` rebuilds the portable workspace JSON.
- Keep independent JSON backups in Google Drive or on a private device.
- Any Convex backup or export feature depends on the current plan; do not assume one exists until the owner checks the deployed plan.

## 7. Owner decision

- [ ] Approve Free plan only
- [ ] Approve Starter if limits are reached
- [ ] Approve a different region
- [ ] Approve Sentry or other monitoring

**Billing is not activated.**
