# Staging collaboration queue acceptance — rejected operations evidence

**Date:** 16 December 2026
**Scope:** read-only analysis of the completed staging queue run. No queue operation was submitted, replayed, cleared or modified. No membership, role, Convex record, deployment or production setting was changed. One local source guard was added (below) and is not published.

## 1. Backend evidence (read-only Convex queries)

Development deployment operation records for 16 December 2026:

| Status   | Count | Note                                                                                  |
| -------- | ----: | ------------------------------------------------------------------------------------- |
| applied  | 1,320 | 1,317 to class `ONE`; 3 from an earlier synthetic verification in the QA class        |
| rejected |    11 | 10 from the owner's backlog in `ONE`; 1 from synthetic verification (`class_missing`) |

Total records on the deployment: 1,341 (1,329 applied, 11 rejected, 1 older conflict). The 1,317 applied operations in `ONE` comprise 1,316 marks and 1 learner update. No claim of success is made merely because the local queue reached zero; the 1,317 server `applied` records are the evidence.

## 2. The ten rejected owner operations

All ten target class `class_ae0e42f0-ed0f-440b-b153-0262cb1f6a6a` (`ONE · FIRST TERM`). Nine target subject `subject_675d41f8-3844-4b8b-96b8-fbd5de839080` (`ENGLISH LANGUAGE`, ENG), component `component_72aac5c5-dd22-4ac8-ad12-89a9e941da35` (`Test 1`), with error `Test 1: Use at most 2 decimal places.` One targets subject `subject_e747c4c2-7f7e-40dd-b42c-b8f5e363cff7` (`MATHEMATICS`, MAT), component `component_881b370c-5ab9-42f9-b8d4-3d2129d6d6a2`, with error `Subject results are finalized. Reopen them first.`

| #   | Operation ID                           | Record ID (subject::learner::component)                                                                                                      | Reason            |
| --- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| 1   | `073ba4fe-2889-460b-9220-5d9bf5a9b127` | `subject_675d41f8-3844-4b8b-96b8-fbd5de839080::learner_c1598888-b060-49f8-b7d7-e7c9aca5e10f::component_72aac5c5-dd22-4ac8-ad12-89a9e941da35` | 2 decimals        |
| 2   | `3d3895a5-957d-4dbc-b2bc-e7c301233a60` | `subject_675d41f8-3844-4b8b-96b8-fbd5de839080::learner_bc2ea37b-6d24-4e03-89a3-22471933ac18::component_72aac5c5-dd22-4ac8-ad12-89a9e941da35` | 2 decimals        |
| 3   | `3d480cfb-31fa-437c-aa7f-eb4e546fda3b` | `subject_675d41f8-3844-4b8b-96b8-fbd5de839080::learner_955eba5c-30fc-4caa-94b2-0a57c755eec4::component_72aac5c5-dd22-4ac8-ad12-89a9e941da35` | 2 decimals        |
| 4   | `8c585ebd-8485-4540-aec0-5adc01479f24` | `subject_675d41f8-3844-4b8b-96b8-fbd5de839080::learner_8a19ad85-ee01-4a6e-b9a3-e826ec6adf32::component_72aac5c5-dd22-4ac8-ad12-89a9e941da35` | 2 decimals        |
| 5   | `94c81755-47da-4edf-8dd7-664321df378f` | `subject_675d41f8-3844-4b8b-96b8-fbd5de839080::learner_91e3860c-cf98-41ae-a934-b3e46a39e3bd::component_72aac5c5-dd22-4ac8-ad12-89a9e941da35` | 2 decimals        |
| 6   | `b8751423-212a-4619-abec-46c5b4d83ae1` | `subject_675d41f8-3844-4b8b-96b8-fbd5de839080::learner_58beadb7-d798-4f4c-aad3-8353f4b33ddb::component_72aac5c5-dd22-4ac8-ad12-89a9e941da35` | 2 decimals        |
| 7   | `b9c02780-527d-4db0-88c7-0dffea4818f4` | `subject_675d41f8-3844-4b8b-96b8-fbd5de839080::learner_08279a59-e7a1-4a13-9a46-804ac0ec8e76::component_72aac5c5-dd22-4ac8-ad12-89a9e941da35` | 2 decimals        |
| 8   | `d1bb35ad-2ecc-42f0-bd87-22ddb91e0c0a` | `subject_675d41f8-3844-4b8b-96b8-fbd5de839080::learner_78aa1612-ba1b-44f6-bccd-63a656e5ea7f::component_72aac5c5-dd22-4ac8-ad12-89a9e941da35` | 2 decimals        |
| 9   | `f984800a-eb19-4f31-999f-f2817dd8b9a2` | `subject_675d41f8-3844-4b8b-96b8-fbd5de839080::learner_63afaf13-b6e6-4a61-a57e-7265abf8fd53::component_72aac5c5-dd22-4ac8-ad12-89a9e941da35` | 2 decimals        |
| 10  | `cb02d37f-2c27-4590-b88c-980e14b775f1` | `subject_e747c4c2-7f7e-40dd-b42c-b8f5e363cff7::learner_a35e8b67-97d1-4899-bc29-dd07b751230f::component_881b370c-5ab9-42f9-b8d4-3d2129d6d6a2` | Subject finalized |

No learner names or mark values are included. Active finalizations in `ONE` are ENGLISH LANGUAGE, MATHEMATICS and HISTORY.

## 3. Local copies

**BLOCKED for direct verification:** the owner's IndexedDB cannot be read from this environment. Code evidence: rejected operations are never deleted by the engine (`src/offline/collabEngine.ts`); a server rejection leaves the local workspace untouched. The staging screen reports local copies retained. Owner should confirm via the redacted diagnostic or a private fresh Recovery Export.

## 4. Disposable or important?

The owner identifies `ONE` as imported workbook staging test data. All ten rejections are in that class; nine are imported decimal values the server correctly refuses, one is a mark change against a finalized subject. Strong indication of disposable staging edits, but values are not available here, so importance cannot be independently proven. **Owner confirmation required.**

## 5. Why invalid values were queued

`MarksEntryPage.parseMarkInput` enforced 2 decimals for manual entry, but `excelImport.parseNumber` accepted any finite number, and `src/domain/validation.ts` only checked finite, non-negative and component maximum. Therefore imported values bypassed the client-side decimal rule and were queued. The server rule (`convex/lib/assessment.ts:validateMarkValue`) correctly rejected them.

Local, unpublished correction: `parseNumber` now reports “Use at most 2 decimal places” as an import issue and blocks commit until resolved; `planCollabOperations` validates every changed mark before queueing and records `invalidMarks` keys; `SyncContext` shows a toast when changes are withheld. No server validation was weakened. Tests: 274 unit/backend pass; Playwright 93 pass / 9 documented skips.

## 6. Finalization protection

Verified from backend code: a real mark change on a finalized subject returns `LOCKED` and is preserved locally (the MAT rejection is live evidence). Reopening calls `assertClassPermission(...,'finalize')` and requires a non-empty audit note. Note: for subject finalization, the current model grants `finalize` to the Class Teacher **and** to an assigned Subject Teacher with finalize permission; strict Class-Teacher-only reopening is not currently enforced. No change was made.

## 7. Safe cleanup proposal (not executed)

1. Download and keep a fresh Recovery Export.
2. Confirm the ten edits are disposable.
3. Add a guarded UI action that deletes **only** the ten listed operation IDs from `collabOutbox`, after showing their IDs and reasons, with a typed confirmation. Do not clear the queue or use a bulk reset.
4. Leave all finalization records, marks, learners, subjects, and resolved conflicts untouched.
5. Re-export and verify counts.

Do not execute until the owner explicitly approves.

## 8. Next two-account acceptance test

Account A (Class Teacher) and Account B (assigned Subject Teacher) on staging:

1. Both export a Recovery Export and record baseline counts.
2. A changes a mark in an assigned subject → explicit Sync queued changes → B pulls → B sees the same value; confirm server record status `applied`.
3. B changes a different subject's mark → A pulls → A sees the same value.
4. B attempts an edit in an unassigned subject or a viewer attempt → server rejects and local copy stays visible.
5. Attempt a mark change in a finalized subject → `LOCKED`; attempt reopen without authority → rejected; Class Teacher reopen with a note → allowed and audited.
6. Compare learner, subject, mark and audit counts before/after. No learner or mark may disappear.
7. Report operation IDs/statuses only; no learner names or mark values in chat or docs.

Production, deployment, permission changes and data migration remain excluded.
