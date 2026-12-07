# Revised summer testing plan — reuse existing fixtures

This replaces the previous 202-insert proposal. Do not execute the old manifest. **No database changes have been made.** This revision uses the saved read-only inspection and checks the selected identities against `backend/seed/data/students.js`, `users.js`, `academicRecords.js` and `backend/seed/graduationPlans.js`. Matching is by student ID and login, not by name alone. Only these repository fixture accounts are proposed for testing; no other student is proposed for modification.

## Existing students; no academic edits required

“Failed” below means an unresolved failure with no completed attempt for that course. A course currently being retaken is identified separately; a historical failure later passed is not treated as a remaining failed requirement.

| Existing student / ID | Current situation | Unresolved failed courses | Additional failures / exact old → proposed academic values | Dependent fields | Expected Summer behavior after catalog changes | Other-feature impact / rollback |
|---|---|---|---|---|---|---|
| Fares Abdelgawad — 61-10001 | CSEN, semester 3, good standing | AS102, DE101, MATH203; AS102/DE101 currently retaken | None; all academic records unchanged | GPA 2.35, completed hours 52, standing, IDs and roles unchanged | COMM401, CSEN403, CSEN603 academically eligible under the approved remaining-major test profile; CSEN202 already passed and blocked | No transcript/makeup/removal/schedule/plan edits; no academic rollback needed |
| Hana Abdelhalim — 61-10002 | DMET, semester 4, probation | CHEMP102, PHYS202, ELCT201, PHYSP301, ELCT301; several currently retaken | None; unchanged | GPA 3.82, hours 64 and probation unchanged | COMM401, CSEN403, DMET601 eligible; CSEN603 excluded by major; probation load restriction tested | Same protection; no academic rollback needed |
| Abdullah Reda — 61-10003 | CSEN, semester 5, good standing | CHEMP102, CSEN202, MATH401; CHEMP102 currently retaken | None. In particular MATH401 `6ac54a926ead8826b098b4c9` stays `{status:"failed",grade:"5.0",creditHoursEarned:0}` | GPA 2.71, hours 76 and standing unchanged | **Two outstanding failed courses requestable:** CSEN202 (6h), MATH401 (4h). COMM401/CSEN603 also eligible. CSEN403 blocked by failed prerequisite CSEN202 | Existing makeup/removal/graduation data preserved; no academic rollback needed |
| Amr Obaia — 61-10004 | DMET, semester 5, good standing | EDPT201, DE101, ELCT301; currently retaken | None; unchanged | GPA 3.12, hours 70 and standing unchanged | COMM401 conditional on current MATH103 result; DMET601 eligible; completed CSEN403 blocked; CSEN603 wrong major | Existing processed timetable and draft graduation plan preserved; no academic rollback needed |
| Eman Abdelbary — 61-10005 | CSEN, semester 6, good standing | MATH103, CHEMT102, ENGD301, ELCT301, CSEN301, DE303; several currently retaken | None; unchanged | GPA 2.94, hours 158 and standing unchanged | COMM401 conditional on current MATH103; CSEN603 eligible; completed CSEN202/CSEN403 blocked | Existing draft timetable and accepted graduation plan preserved; no academic rollback needed |

MATH401's prerequisites are already completed for Abdullah, including MATH203 passed after makeup. Amr and Eman have current, not completed, MATH103 records; their conditional requests must not count as confirmed eligible demand until authoritative results exist. No artificial passes/failures or dependent-field recalculations are needed.

Eligibility above assumes an explicitly approved test profile that permits remaining-major requirements and conditional current prerequisites. Keeping regular semester progression/parity would exclude some of these candidates. Summer limits are not established by the repository: select approved limits before publication. **10 hours for good standing and 8 for probation could be explicitly approved as synthetic test values only**, allowing Abdullah's 6+4 and Hana's 4+4 exact-limit tests. They are not university regulations or defaults.

## Existing course availability changes proposed for approval

Only `offeringSeasons` changes. All five currently equal `["Spring"]`; proposed value is `["Spring","Summer"]`.

| Course | Existing ID | Hours | Reason |
|---|---|---:|---|
| CSEN202 | `6ac0221da070c4df2c1c2e2f` | 6 | Abdullah's existing failure; passed-course rejection for others |
| MATH401 | `6ac0221da070c4df2c1c2e37` | 4 | Second requestable failure for Abdullah; exact 6+4 load |
| CSEN403 | `6ac0221da070c4df2c1c2e38` | 4 | Shared eligible demand; Abdullah's missing prerequisite; passed-course rejection for Amr/Eman |
| CSEN603 | `6ac0221da070c4df2c1c2e48` | 4 | CSEN-only personalization |
| DMET601 | `6ac0221da070c4df2c1c2e4a` | 4 | DMET-only personalization |

Reuse COMM401 (6h), already `["Spring","Summer"]`, without modification. Its existing published Summer offering is preserved and supplies the duplicate/published-offering transfer rejection case. Other approved courses can create new unpublished offering drafts through the feature.

**Shared-data impact:** adding Summer changes availability for every applicable student and can affect graduation-planning placement, exit-exam feasibility and future registration/offering choices. It does not change completed credits or create new makeup attempts/removal permissions. These five catalog changes therefore require teammate coordination and explicit test-only authorization, or actual institutional authorization for permanent use. No credit hours, prerequisites, major memberships or curriculum requirements change. Do not automatically resubmit/recalculate existing plans or schedules.

Course rollback: back up each full document first; restore only `offeringSeasons` to `["Spring"]` if its current value is still exactly the approved after-value and no dependent test offering/request needs it. If teammates have changed it, stop and review instead of overwriting. Keep original `updatedAt`/version preimages if the approved writer changes them. No whole-database restore.

## Minimal setup and manual sequence

- **Zero new accounts, students, courses, terms or academic records; zero academic-record edits.** Reuse coordinator `mariam.abdelrahman@guc.edu.eg` and administrator `omar.elsherif@guc.edu.eg`; preserve all existing passwords and identities.
- **Five existing course updates**, exactly as above.
- Keep the required **six Summer collections and nine secondary indexes**, plus automatic `_id` indexes. Never alter existing indexes or reseed.
- Create **one Draft period** for existing Summer 2026/2027 (`6ac0221da070c4df2c1c2e89`). No prefilled votes, approvals, final snapshots or separate showcase term. Generate its six candidates through the coordinator UI. Test exclusion/re-inclusion while still Draft, then publish the intended list.
- Let the five accounts create their own requests. Fares/Hana request CSEN403; Fares/Hana/Abdullah request COMM401 where load permits. Vary confirmations/declines and leave one unanswered to produce rankings. Withdraw and reorder during submission. Abdullah supplies two failed-course choices; Amr/Eman supply unresolved current-prerequisite cases. A nonauthorized catalog course must remain unavailable and fail backend submission.
- Advance the same period sequentially through all phases using newly agreed timestamps, without changing published deadlines. Approve one course, reject another with a reason, finalize, transfer an approved course into an unpublished draft, then let the existing administrator complete it normally. User-generated Summer rows and new offering drafts are expected test effects, not pre-seeded data.

## Required safeguards and rollback

Before activation, restrict the test period and Summer notifications to these five fixture users plus the existing coordinator/admin as appropriate. The current publication/reminder behavior can reach other active students; that safeguard remains a prerequisite, not an executed change. Disable unrelated scheduled jobs and automatic collection/index creation in the QA runtime. Do not change credentials or existing environment files. Confirm that Atlas database `test` is the intended non-production target and recheck the saved data immediately before any approved write.

Back up the five changed course documents and inventory exact IDs of all Summer rows, notifications and newly created offering drafts. Rollback removes only those recorded test-created rows, preserves existing offerings and academic records, then conditionally restores the five availability arrays. Stop if unrelated users or teammates reference the test artifacts. The previous 202-row rollback script does **not** apply to this revised plan; prepare its smaller replacement only after this scope is approved.

**Approval requested:** five availability updates, one clean period, required Summer schema setup, an approved test policy and the scoped notification/runtime safeguard. No database edits or application activation have been executed.
