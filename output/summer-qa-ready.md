# Summer QA — prepared for manual testing

## Preparation performed

Approved target verified against the reviewed configuration and fixture identities: Atlas database `test`, replica set `atlas-i3nwq9-shard-0`. Preparation committed on 7 December 2026 at 03:25 Cairo time. No requests, listings, preferences, confirmations, withdrawals, decisions, activities or notification events were seeded.

Period: **`55943345cace08ba17d9c028` — DRAFT**. Existing term: Summer 2026/2027, `6ac0221da070c4df2c1c2e89`; active term unchanged.

| Existing course | Before | After |
|---|---|---|
| CSEN202 | `["Spring"]` | `["Spring","Summer"]` |
| MATH401 | `["Spring"]` | `["Spring","Summer"]` |
| CSEN403 | `["Spring"]` | `["Spring","Summer"]` |
| CSEN603 | `["Spring"]` | `["Spring","Summer"]` |
| DMET601 | `["Spring"]` | `["Spring","Summer"]` |

Raw conditional updates changed only those arrays, preserving `updatedAt`, versions and every other course field. COMM401 was not modified. No accounts, students, courses, terms or academic records were inserted. Original course documents and protected collection hashes are saved in `summer-qa-approved-backup.json`. Exact executed changes are in `summer-qa-preparation-result.json`.

Created six feature collections, each with its automatic `_id` index:

| Collection | New secondary indexes |
|---|---|
| summerrequestperiods | unique `term_1` |
| summercourselistings | unique `period_1_course_1` |
| summercourserequests | unique `period_1_student_1_course_1`; unique `period_1_student_1_preference_1` for numeric preferences; `period_1_listing_1_status_1` |
| summerrequestaccounts | unique `period_1_student_1` |
| summerrequestactivities | `period_1_at_-1` |
| summernotificationevents | unique `key_1`; `deliveredAt_1_createdAt_1` |

Nine secondary indexes total; no existing index was changed. One period document was inserted; the other five feature collections were left empty.

## Important concurrent-process finding

Before/after hashes matched for users, students, academic records, existing offerings, schedules, graduation plans and existing indexes. A regular backend/nodemon process was already running; during preparation, hashes changed in `probationwarnings` and `studenttermstandings`, which its probation service updates. Counts and indexes in those collections stayed unchanged. These concurrent changes were not restored or overwritten. The verified regular project nodemon PID 14676 and backend PID 3776 were stopped to prevent further background writes; the frontend was left running. No QA backend has been launched by this preparation.

Do not start the ordinary backend alongside the QA backend. Other computers/processes using this shared database must also be kept from running unrelated jobs during the session. The QA launcher's protections apply to its own process; they cannot disable a different teammate's process.

Final read-only verification completed at **03:31 Cairo time**, recorded in `summer-qa-post-verification.json`. It verified all five complete course documents against their expected changes, the existing notification dedupe index, unchanged user/student/academic-record collections and original offerings/schedules/plans/indexes, one Draft period and zero rows in the other five Summer collections. The two concurrent differences are explicitly disclosed rather than treated as unchanged data. An initial verification process terminated unexpectedly; it was read-only and did not add database changes.

## Accounts — use existing known passwords

No password was reset, exposed or verified as a current login password. Use the credentials already known for these existing project fixture accounts. A seed-file password is not evidence that a current password still matches it.

| Role/name | Existing login | Student ID |
|---|---|---|
| Coordinator | mariam.abdelrahman@guc.edu.eg | — |
| Administrator | omar.elsherif@guc.edu.eg | — |
| Fares | fares.abdelgawad@student.guc.edu.eg | 61-10001 |
| Hana | hana.abdelhalim@student.guc.edu.eg | 61-10002 |
| Abdullah | abdullah.reda@student.guc.edu.eg | 61-10003 |
| Amr | amr.obaia@student.guc.edu.eg | 61-10004 |
| Eman | eman.abdelbary@student.guc.edu.eg | 61-10005 |

The period's persisted audience permits only these five students to view/participate and only the existing coordinator to manage it. Unrelated student accounts cannot see it in period lists or access it directly. The administrator retains the normal offering workflow, not coordinator controls. The temporary profile allows both student types, but the five approved participants are all advising students; no extra normal-student participant was added.

Verified against the live records using the existing academic eligibility helper (individual eligibility remains subject to the aggregate credit limit):

| Student | Limit | Eligible courses | Conditional eligible course | Key exclusions |
|---|---:|---|---|---|
| Fares | 10 | COMM401, CSEN403, CSEN603 | None | CSEN202 completed; MATH401 missing MATH203/MATH301; DMET601 wrong major |
| Hana | 6 | COMM401, MATH401, CSEN403, DMET601 | None | CSEN202 completed; CSEN603 wrong major |
| Abdullah | 10 | COMM401, CSEN202, MATH401, CSEN603 | None | CSEN403 missing CSEN202; DMET601 wrong major |
| Amr | 10 | DMET601 | COMM401 pending MATH103 | CSEN202/CSEN403 completed; MATH401 has other missing prerequisites; CSEN603 wrong major |
| Eman | 10 | CSEN603 | COMM401 pending MATH103 | CSEN202/CSEN403 completed; MATH401 has other missing prerequisites; DMET601 wrong major |

## Launch

Backend, in a PowerShell terminal:

```powershell
Set-Location 'C:\Users\hossa\Desktop\The-Matrix\backend'
$env:PORT = '5001'
node scripts/startSummerQa.cjs
```

This launcher verifies the target again, disables automatic collection/index creation and all general scheduled jobs, blocks writes to protected project models, blocks existing offering changes, and disables external email. It loads the temporary QA profile from `output/summer-qa-runtime-policies.json`; the institutional default registry and all `.env` files remain unchanged. It refuses a conflicting inherited database URI. Do not use `npm run dev`/`node server.js` for this QA backend session.

The existing frontend can be reused if it proxies to port 5001. Otherwise, in a second terminal:

```powershell
Set-Location 'C:\Users\hossa\Desktop\The-Matrix\frontend'
$env:API_PROXY_TARGET = 'http://127.0.0.1:5001'
npm run dev -- --host 127.0.0.1
```

Open the local URL Vite prints (normally http://127.0.0.1:5173). If another frontend already occupies that port, reuse it or stop it before restarting; no frontend process was stopped here.

## Manual workflow and expected outcomes

1. **Coordinator:** log in and open Requests → Summer requests. Select the existing Draft period; do not create another. Choose the profile labeled **temporary QA only**, with **10 hours good standing / 6 hours probation**. These are user-approved synthetic test values, not university rules.
2. **Configure:** the Draft has convenient default boundaries on 1–4 June 2027. You may edit them before publication, but keep them future-dated and ordered, then save. You will move a QA-only clock to each boundary instead of waiting. The system clock, stored deadline rules and normal production validation are unchanged.
3. **Generate candidates:** six existing courses should appear: COMM401 and the five courses above. Exercise inclusion/exclusion before publishing, then include all six for the full scenario. All decisions remain Pending. No student listing-creation controls exist.
4. **Publish:** use “Continue to requests open.” Policies, deadlines and inclusions lock. In the **QA testing clock** panel, click **Move to submission opening**. This only changes the in-process QA clock; it does not change the lifecycle state or deadlines. Use **Deliver QA notifications and reminders** to dispatch opening/reminder events to the approved students only. No external emails are sent.
5. **Student requests:** log in using separate browser profiles or log out/switch accounts. Reload after the coordinator changes the QA clock. Fares can request CSEN403 (4h) and CSEN603 (4h); adding COMM401 (6h) exceeds 10. Hana can request COMM401 for exactly her 6-hour limit; adding a 4-hour course must fail. Abdullah can request his failed CSEN202 (6h) and MATH401 (4h) for exactly 10 hours. A retry must not create another request or increase demand.
6. **Academic differences:** Fares/Hana can request shared CSEN403; Abdullah cannot because CSEN202 is not completed. Completed courses must remain unavailable. DMET students cannot request CSEN603; CSEN students cannot request DMET601. Amr and Eman can express conditional COMM401 interest while MATH103 is current. They cannot confirm it or contribute final valid demand without a recorded pass; preparation does not change their results.
7. **Manage preferences:** withdraw an active request before the submission deadline, check that hours are released, reactivate it if desired, and move preferences up/down. Only own data should appear. Use a forged browser DevTools request if testing backend duplicate or unauthorized-listing rejection; do not add student course-management UI.
8. **Close submissions:** coordinator clicks **Move past submission deadline**, then the normal **Continue to requests closed** action. Submission/withdrawal must now fail. Next click **Move to confirmation opening**, then **Continue to confirmation open**. Proposed fees/dates/schedules must be entered before this transition; they become locked afterward. Leave some details absent to test provisional-information notices.
9. **Confirm/decline:** deliver QA notifications, switch to students and reload. Confirm valid requests, decline others and leave at least one unanswered. No new course may be added during confirmation. Students with unresolved prerequisites receive a clear rejection when attempting confirmation. To test overlaps, configure overlapping proposals for two courses requested by the same eligible student before opening confirmation.
10. **Review:** coordinator clicks **Move past confirmation deadline**, then **Continue to under review**. Only unique confirmed eligible requests contribute to demand; declined, withdrawn, unanswered and invalid requests do not. Inspect preference distributions and activity history. Existing graduation plans are preserved; no new graduation evidence was fabricated.
11. **Decide:** approve selected courses and reject others with reasons. Rejection without a reason must fail. Decide every authorized course before finalizing. Finalize, then deliver QA notifications and inspect the affected students' inboxes. All notifications stay within the five-student audience; delivery is retry-safe.
12. **Transfer:** transfer an approved CSEN202/MATH401/CSEN403/CSEN603/DMET601 course to an unpublished offering draft. Retry: no duplicate. Approved COMM401 transfer should fail because an existing published Summer offering is preserved. The administrator can inspect the newly created draft in Course offerings. The QA runtime permits updates only to new QA-linked offerings, not the original offerings.

QA clock movement is forward-only and does not itself advance lifecycle states. Controls are coordinator-only and unavailable through normal production startup. Offsets are process-local: after a restart, use the controls to move forward to the phase-appropriate boundaries again. Avoid restarting while a student is submitting. Normal production deadline validation is not weakened.

## Validation results

- After preparation: **65 backend summer tests passed** (18 policy + 47 isolated database cases, including parent case); zero failed.
- After preparation: **82 frontend tests passed**; zero failed.
- Production frontend build passed. Existing MUI directive/large-chunk warnings remain.
- Isolated tests verify persisted audience restrictions without the QA runtime flag, filtering of both queued and dispatched notifications, coordinator-only QA clock access, normal production deadline checks, and protected model-write rejection. No live requests, notifications or decisions were created to test these safeguards.
- Live browser login/click-through is intentionally left to you. No real password validation or live student workflow was performed.
- Previously documented unrelated baseline regression failures were not fixed or claimed green by this preparation.

Logs: `summer-qa-post-preparation-tests.log`, `summer-qa-frontend-tests.log`, `summer-qa-build.log`. Actual preparation result/schema ledger/backup are in the same output directory. The old 202-record proposal and its rollback script do not apply.

## Targeted rollback — not executed

Stop the QA backend first. Before manual workflow data exists, from the repository root:

```powershell
node backend/scripts/prepareApprovedSummerQa.cjs --rollback-preparation
```

This checks the same target and ownership, refuses a non-Draft or populated period, verifies all five current course documents still exactly match the expected after-values, restores only the five original season arrays, and deletes only period `55943345cace08ba17d9c028` in a transaction. It leaves empty new collections/indexes in place and never restores the full database. It does not restore or overwrite the concurrently changed probation observations.

After you create listings, requests, notifications or offering drafts through the UI, that command deliberately refuses cleanup. First prepare/review an exact runtime ownership ledger and scoped cleanup for the new rows; existing offerings and other users' data must be retained. Do not execute the old 202-row rollback script. No rollback was run during preparation.
