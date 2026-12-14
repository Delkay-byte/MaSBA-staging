# Incident Response

**Scope:** MaSBA data, Google Drive file, device cache, exports, OAuth access, source and deployment.
**Status:** procedure prepared. RTO/RPO and notification obligations are owner decisions.

## 1. Roles

| Role                | Responsibility                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------- |
| Incident owner      | Repository owner / BloomCore product owner. Decides severity, containment and notification. |
| Data operator       | The teacher using MaSBA. Reports symptoms and preserves the device state.                   |
| Technical responder | BloomCore engineering. Investigates code, Drive file and logs.                              |
| Account holder      | The teacher's Google account owner. Revokes access and changes account credentials.         |
| School authority    | Decides what the school and parents must be told, with legal advice.                        |

Contact details are not committed. Use the owner's private contact channel.

## 2. Severity

| Level    | Examples                                                                                                         |
| -------- | ---------------------------------------------------------------------------------------------------------------- |
| Critical | Learner data publicly exposed; Google account compromised; ransomware; deployed site altered to exfiltrate data. |
| High     | Drive file accidentally shared; device lost with active session; corrupt live data; token leaked.                |
| Medium   | Repeated save failures; bad import; wrong backup restored.                                                       |
| Low      | UI defect; local-only crash with no data loss.                                                                   |

## 3. First 30 minutes

1. **Stop the harm, do not delete evidence.**
2. If the device is lost or the account may be compromised:
   - change the Google account password;
   - revoke MaSBA's Google access at `https://myaccount.google.com/permissions`;
   - rotate Convex deploy keys if CI or a developer device is involved;
   - sign out other sessions;
   - in MaSBA, use Settings → sign out and clear device cache (if the device is available).
3. If the Drive backup folder was shared accidentally, remove the share in Google Drive and record who had access. Check Convex sharing/team access too.
4. If data was corrupted or wrongly synced, stop editing. Do not push again. Preserve the outbox and current server revision.
5. Preserve: Convex audit records, syncOperations, the local outbox, Drive version history, backup files, browser console text (without tokens), and timestamps.
6. Notify the incident owner in writing.

## 4. Scenario playbooks

### 4.1 Lost or stolen device

- Revoke Google access and change the account password.
- Remote-wipe the device if the organisation supports it.
- Assume IndexedDB learner data was exposed unless disk encryption and a lock are verified.
- Sign in on a new device, connect Google, and confirm the Drive data file is intact.
- Decide whether to change learner data or notify the school.

### 4.2 Google account compromise

- Revoke third-party access, reset the password and enable MFA.
- Review Drive sharing and file versions for unauthorised changes.
- Restore a known-good backup if marks or learners changed.
- Do not reuse a token. Reconnect only after the account is secured.

### 4.3 Accidental public sharing of the data file

- Remove public/anyone links immediately.
- Record the exposure window and who could have accessed it.
- Preserve evidence, then decide notification with the school and counsel.
- Consider that search engines may have cached a public file. Google may need to be contacted.

### 4.4 Corrupt or wrong data

- Stop edits.
- Download the current Drive state or the latest JSON backup if possible.
- Compare with a prior backup.
- Restore only through Archives → Restore backup, which validates and snapshots the current workspace.
- If the live file is unusable, create a fresh file only after preserving a copy of the old one.

### 4.5 Bad import

- Use undo immediately, or reopen the affected term/class history and correct the imported records.
- If import created a new class, use a prior backup to restore, or mark the wrong class inactive and keep it for evidence.
- Do not silently delete marks.

### 4.6 Malicious workbook

- Close the tab.
- Check whether anything was committed (the preview requires confirmation).
- Do not reuse the file.
- Report the file to the owner. If a parser vulnerability is suspected, record the SheetJS version and update it.

### 4.7 Deployed-site compromise

- Block the deployment, roll back to the last known-good commit, revoke CI tokens.
- Review the repository, workflow permissions and dependencies.
- Preserve artifacts and logs.
- Do not redeploy until the cause is fixed and the owner approves.

### 4.8 Convex backend compromise or abuse

- Revoke and rotate Convex deploy keys.
- Inspect the Convex dashboard: deployments, team members, function logs, audit records and sync operations.
- If unauthorised records exist, preserve evidence before deleting anything.
- Restore a known-good backup after the owner approves.
- Check `classMemberships`, `invitations` and `teachingAssignments` for unexpected access.
- Re-run cross-user authorisation tests after remediation.

### 4.9 Offline outbox loss or bad push

- Preserve the browser profile and IndexedDB if possible.
- Export any remaining backup first.
- Compare the outbox base revision with the Convex server revision.
- Resolve conflicts explicitly. Never force a stale workspace over newer confirmed marks.
- If the outbox is lost, recover from Convex or the latest JSON backup.

## 5. Recovery

1. Restore the last verified backup or Drive version.
2. Verify learner count, subject count, marks count and a sample of totals against the independent calculation.
3. Confirm finalizations are correct.
4. Rotate any credential that could have been exposed.
5. Monitor for repeated symptoms.

## 6. Notification decision

The incident owner, with the school authority and counsel, decides whether the Ghana Data Protection Commission, affected parents/guardians or the teacher must be notified. MaSBA cannot determine this. Record the decision and its reasons.

Do **not** claim that a breach is reportable or not reportable in an engineering document.

## 7. Post-incident

Write a short review: what happened, impact, root cause, what worked, corrective actions with owners and dates, and a regression test. Add security findings to `docs/security/SECURITY_FINDINGS.md`.

## 8. Evidence rules

- Never copy access tokens, passwords, client secrets or full learner records into an incident report.
- Use learner IDs or redacted names.
- Record times in ISO 8601 and the timezone.

## Phase 3 incident notes

- Suspected revoked teacher still writing: revoke membership in Convex; the server rejects deferred operations at apply time. Review retained local outbox items and `syncOperations` audit rows.
- Lost recovery passphrase: do not attempt to bypass encryption. Restore from an authoritative cloud or Drive backup after verifying its checksum.
- Suspected token exposure: tokens are memory-only; ask the owner to revoke Google grants and rotate the affected OAuth client. Never paste tokens into issues.
- Sentry is not yet live; until a DSN is configured, use in-app messages, Convex logs and the audit trail for diagnosis.
