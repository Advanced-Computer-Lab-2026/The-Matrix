# Summer QA database preparation — approval required

No database writes were performed. Inspection used the raw MongoDB driver, without importing application models, starting the application, creating collections/indexes, running jobs, or executing setup/seed scripts. Observed commands were only `hello`, `listCollections`, `listIndexes`, `find`, `getMore`, and read-only counting aggregates. Existing passwords and tokens were not selected. Connection credentials were not printed or changed.

## Review artifacts

- [Exact record-by-record operations, IDs and fields](summer-qa-exact-operations.csv): every proposed insertion, plus the separately controlled future synthetic result update.
- [Complete proposed manifest](summer-qa-proposed-manifest.json): all 202 documents, references, expected demand, approved-test profile proposals and account details. This is a plan, not an executed seed.
- [Testing account matrix and proposed credentials](summer-qa-account-matrix.md): 12 student accounts and three dedicated staff accounts. None exists yet.
- [Read-only database inspection](summer-database-inspection.json): existing students, staff, catalog, records, terms, offerings, plans, schedules and indexes; excludes existing passwords/tokens.
- [Prepared targeted rollback script](rollback-summer-qa.cjs): not executed; explicit approval required for its write mode.

The generator `prepare-summer-qa-plan.cjs` is offline: it reads only the inspection file, uses pure academic policy helpers and writes local planning files. It does not connect to MongoDB. Do not regenerate the manifest after approval without reviewing the changed credentials/hash and freezing the replacement manifest.

## Inspected target and current data

Inspected at **7 December 2026, 02:57 Cairo time**. Target database: **`test`**, remote Atlas replica set **`atlas-i3nwq9-shard-0`**. The topology advertises transaction support. **Its classification as development/test rather than production is not independently established.** Confirm this exact target explicitly before any future write. A database named `test` is insufficient evidence by itself.

| Collection/data | Existing count | Findings |
|---|---:|---|
| users | 31 | 1 administrator, 1 coordinator, 5 advisors, 16 advising students, 8 normal students; active accounts |
| students | 24 | CSEN, DMET and undeclared majors; good-standing and probation cases; detailed IDs and academic situations in inspection |
| courses | 79 | Credit hours range across existing catalog; prerequisites retained; **only COMM401 is Summer-authorized** |
| academicrecords | 722 | 516 completed, 119 failed, 72 current, 15 unattended attempts |
| academicterms | 19 | 5 Summer terms; active term is Winter 2026/2027; no Summer 2027/2028 term |
| courseofferings | 156 | One existing published Summer COMM401 offering, which will be preserved |
| graduationplans | 10 | Draft, Submitted and Accepted plans; no accepted Summer plan found for the proposed test scenario |
| schedules | 22 | Existing schedules will not be changed |
| six summer feature collections | 0 | All six are absent |

Existing staff available, without resetting or disclosing passwords:

| Role | Existing record ID | Login |
|---|---|---|
| Administrator | `6ac02219a070c4df2c1c2e16` | omar.elsherif@guc.edu.eg |
| Coordinator | `6ac02219a070c4df2c1c2e17` | mariam.abdelrahman@guc.edu.eg |

Existing academic records already contain realistic passes, failures, probation and near-completion situations. However, altering those accounts would interfere with other features and existing passwords are unknown. Dedicated synthetic accounts are proposed instead. Existing course and term references are reused wherever possible.

Reuse without changes:

- COMM401, 6 hours, `6ac0221da070c4df2c1c2e3c`, prerequisite MATH103.
- MATH103, 8 hours, `6ac0221da070c4df2c1c2e28`.
- CSEN102, 6 hours, `6ac52ba684dd61e31dfe65d6`.
- Summer 2026/2027, `6ac0221da070c4df2c1c2e89`, for the clean workflow.
- Winter/Spring/Summer 2025/2026 and Winter 2026/2027, for the synthetic records' historical/current terms. Exact IDs are in `manifest.reused`.
- Published COMM401 offering `6b075b154a4ca54c557ee216`: never updated or overwritten. It supplies the published-offering transfer rejection case.

Some existing term dates are internally inconsistent (for example a teaching end after its term end). They are outside this plan and will not be repaired. They are not used as the new synthetic record history where avoidable.

## Exact proposed database operations

**Initial preparation: 202 inserts, zero existing-record updates, zero deletions.** Exact proposed ObjectIds and every field/value are frozen in the linked CSV/JSON. All existing-record identifiers for insertion operations are “none,” and all previous values are “record absent.” There are no hidden updates to existing grades, curricula, credit hours or passwords.

| Collection | Operation | Count | Exact fields / purpose | Coverage | Existing functionality impact | Reversible? |
|---|---|---:|---|---|---|---|
| users | Insert | 15 | `_id,fullName,email,password,role,enrollmentStatus,isInAdvisingSystem`; 12 students and dedicated coordinator/admin/advisor | Identity, role isolation, US-01–29 | Adds visibly named SUMMER QA accounts to staff/user lists | Yes, owned IDs only |
| students | Insert | 12 | `_id,user,studentId,studentType,faculty,major,currentSemester,studyGroup,gpa,academicStanding,assignedAdvisor,advisorHistory,advisingReasons,completedCreditHours,walletBalance,workflowStatus,blockingStep,advisingRevision,makeupSelectionRevision` | Eligibility, both roles, majors, credit limits, graduation evidence | New students only; assigned solely to synthetic advisor | Yes |
| courses | Insert | 7 | `_id,code,name,creditHours,courseType,faculty,majors,recommendedSemester,offeringSeasons,prerequisites`; SUMQA electives below | Multiple choices, limits, major/prerequisite checks, excluded/zero-demand courses | **Synthetic electives may appear in other catalog/elective-choice screens.** They do not add mandatory core requirements. This shared-catalog visibility requires approval | Yes, unless other users begin referencing them |
| academicrecords | Insert | 83 | `_id,student,course,term,assessmentPeriod,status,grade,attemptNumber,creditHoursEarned` | Pass/fail/current/remaining prerequisites, near-completion | Only new synthetic students; no original record changed | Yes |
| academicterms | Insert | 1 | `_id,academicYear,season,termStart,termEnd,teachingStart,teachingEnd,advisingDeadline,swapDeadline,isActive`; Summer 2027/2028, inactive | Independent showcase period; uniqueness | Appears as an additional inactive term; does not switch active term | Yes, if no foreign references |
| summerrequestperiods | Insert | 2 | `_id,term,status,policy,createdBy,revision,requestsOpen,requestsClose,confirmationOpen,confirmationClose`; showcase also `publishedAt` | Clean Draft and prepared Confirmation; full sequential lifecycle | Test-audience restriction required before activation | Yes |
| summercourselistings | Insert | 8 | `_id,period,course,included,proposal,decision,offering`; showcase only | US-16,17,20,26,27 | Seven authorized, one excluded; no clean-period listings pre-created | Yes |
| summercourserequests | Insert | 23 | `_id,period,student,course,listing,status,preference,intentAt,firstSubmittedAt,confirmedAt` where applicable, `eligibility` | Confirmed/declined/withdrawn/unconfirmed/invalid demand | Synthetic accounts/period only | Yes |
| summerrequestaccounts | Insert | 12 | `_id,period,student,revision` | Serialization and duplicate/credit enforcement | Summer-only; no Student model change | Yes |
| summerrequestactivities | Insert | 25 | `_id,period,actor,student/listing` where relevant, `action,details,at` | US-29 | Explicitly labeled fixture preparation, not fabricated claims of real student actions | Yes |
| summernotificationevents | Insert | 12 | `_id,key,period,recipient,title,message,deliveredAt:null` | US-09,12,14; idempotent dispatch | Recipients are **only the 12 new students** | Yes, until dispatch; runtime notification IDs must then be recorded |
| courseofferings | Insert | 1 | `_id,course,term,instructors,eligibleMajors,eligibleSemesters,isPublished:false,slots:[]` | US-28 existing-unpublished preservation | New SUMQA301 draft only; original 156 offerings untouched | Yes |
| graduationplans | Insert | 1 | `_id,student,advisor,status,submittedAt,acceptedAt,plannedTerms,exitExamRequest,decisionHistory` | US-24,25 supporting evidence | New Mira account only; explicitly synthetic accepted planning fixture, not a graduation certification | Yes |
| notifications | Initial insert/update | 0 | Delivery occurs later through the existing service, only after approved recipient safeguards | Notifications | No unrelated recipients permitted | Runtime IDs added to ownership ledger |
| All other collections | None | 0 | No operation authorized or proposed for preparation | Regression protection | No intended change | N/A |

The schema setup also requires **six new collections and nine secondary indexes**, plus the six automatic `_id` indexes:

| New collection | Secondary indexes |
|---|---|
| summerrequestperiods | unique `{term:1}` |
| summercourselistings | unique `{period:1,course:1}` |
| summercourserequests | unique `{period:1,student:1,course:1}`; unique `{period:1,student:1,preference:1}` with partial filter `{preference:{$type:"number"}}`; `{period:1,listing:1,status:1}` |
| summerrequestaccounts | unique `{period:1,student:1}` |
| summerrequestactivities | `{period:1,at:-1}` |
| summernotificationevents | unique `{key:1}`; `{deliveredAt:1,createdAt:1}` |

No existing index is modified or dropped. Existing user-email, student-user/studentId, course-code, term-year/season, single-active-term, academic-attempt and course-offering uniqueness indexes were observed. Setup must also verify the existing notification dedupe index before dispatch; this inspection did not fetch notification index metadata. Collection/index creation is not authorized yet. Empty new collections/indexes can be retained after record rollback; dropping them requires separate approval and proof that no teammate has used them.

### Proposed new catalog electives

| Code | Hours | Major | Prerequisite | Showcase purpose |
|---|---:|---|---|---|
| SUMQA201 | 2 | CSEN/DMET | None | Shared demand, exact loads, conflicting schedule |
| SUMQA301 | 3 | CSEN | None | Major exclusion; 2+3 probation boundary; preserved unpublished draft |
| SUMQA401 | 4 | DMET | None | Different personalized list; unconfirmed demand |
| SUMQA402 | 4 | CSEN | Existing MATH103 | Missing/current/passed prerequisites; stale invalid confirmation; overlap |
| SUMQA403 | 3 | CSEN/DMET | Existing CSEN102 | Low confirmed demand; unknown schedule/fees |
| SUMQA499 | 1 | CSEN/DMET | None | Generated but excluded; backend unauthorized-listing rejection |
| SUMQA405 | 2 | CSEN/DMET | None | Authorized with zero requests and unavailable details |

All seven have `courseType:elective`, `faculty:engineering`, `recommendedSemester:6`, and `offeringSeasons:["Summer"]`. Names begin with “Summer QA.” No real course's season, hours, prerequisites or curricula are altered.

The proposed test policy profiles use **8 good-standing hours and 5 probation hours** solely to exercise 6+2 and 2+3 boundaries. They are explicitly synthetic, not university regulations. One profile allows both student types; the other allows advising students only. Both use `major_requirements` and `conditional_current`. Proposed file: `summer-qa-proposed-policies.json`; it is not installed in the institution's real policy registry. Source/runtime activation needs separate approval; existing environment files remain untouched.

## Student scenarios and expected demand

The full account matrix includes login identifiers, proposed credentials, student IDs, role/major, academic situation, eligible/ineligible courses and reasons, hours and period participation. No existing account credentials are exposed or reset. Academic eligibility is calculated offline using the existing helper; it is not a claim of live frontend acceptance. Credit limits remain an additional selection restriction: for example Ola's academically eligible 6-hour COMM401 cannot be requested under her 5-hour test limit.

Mira has 251 synthetic earned hours, all existing CSEN non-electives except COMM401 completed, and one elective slot remaining. Her accepted test plan references the clean Summer 2026/2027 term with COMM401 plus SUMQA201. It provides supported planning evidence only; no claim that a real student's graduation will be delayed.

Expected showcase counts before testers change anything:

| Course | Historical initial | Confirmed eligible | Declined | Withdrawn | Unconfirmed eligible | Academically invalid |
|---|---:|---:|---:|---:|---:|---:|
| COMM401 | 8 | 5 | 1 | 0 | 0 | 2 |
| SUMQA201 | 9 | 4 | 1 | 1 | 3 | 0 |
| SUMQA301 | 2 | 1 | 0 | 0 | 1 | 0 |
| SUMQA403 | 1 | 1 | 0 | 0 | 0 | 0 |
| SUMQA401 | 1 | 0 | 0 | 0 | 1 | 0 |
| SUMQA402 | 2 | 0 | 0 | 0 | 1 | 1 |
| SUMQA405 | 0 | 0 | 0 | 0 | 0 | 0 |

The two unresolved current MATH103 prerequisites do not count in final demand. Rami's stale CSEN-only confirmed request is deliberately ineligible under his current DMET major; it is a synthetic revalidation fixture, not a real major change. Confirmed preference distribution should be COMM401 `#1:5`; SUMQA201 `#1:3,#2:1`; SUMQA301 `#2:1`; SUMQA403 `#2:1`.

Laila has already completed COMM401; SUMQA201 is confirmed and SUMQA402 awaits confirmation. Their Sunday sessions overlap, so confirming SUMQA402 must fail. SUMQA403/405 intentionally lack schedules/fees. Nader has a failed COMM401 and declined interest. Amina has failed CSEN202 as a remaining mandatory course. Fadi covers both normal-student success in the showcase and participation rejection in the advising-only clean period.

### Explicit future synthetic-only result update

Initial preparation does not update an existing record. A separate, conditional step is proposed **after Salma requests COMM401 while MATH103 is current**:

| Collection/ID | Before | Proposed after | Why / approval |
|---|---|---|---|
| academicrecords; exact `_id` in `manifest.futureUpdates[0]` | `status:"current",grade:null,creditHoursEarned:0` | `status:"failed",grade:"F",creditHoursEarned:0` | Demonstrate loss of conditional eligibility before confirmation. This is one newly introduced synthetic record only, must match its before values, and requires explicit approval for this step. |

No existing student grade, completed hours, major, curriculum or password is proposed for change. Reversal of the optional synthetic update must restore only these fields and only if the expected after values still match. Initial fixture rollback instead removes that owned synthetic record.

## Lifecycle and clean manual workflow

Two periods reference two distinct Summer terms, preserving one-period-per-term uniqueness:

1. **Clean period:** existing Summer 2026/2027; starts DRAFT with no listings, requests, accounts, decisions or final snapshots pre-created. Coordinator generates candidates, excludes SUMQA499, authorizes courses, publishes, and students complete the workflow normally.
2. **Showcase period:** new inactive Summer 2027/2028; begins CONFIRMATION_OPEN with the prepared states above. It is an early synthetic demand exercise, not an official timetable or enrollment period. All listing decisions remain Pending. After its deadline, manually advance to UNDER_REVIEW, decide every included listing and FINALIZED. Nothing is pre-finalized.

Proposed fixed manual session: **7 December 2026**. Values are UTC in the manifest, displayed below in Cairo time:

| Window | Clean | Showcase |
|---|---|---|
| Submission | 10:05–11:00 | Synthetic prior window: 6 December, 10:00–22:00 |
| Confirmation | 11:05–12:30 | 10:00–12:30 |
| Review/finalization | After 12:30 | After 12:30 |

Preparation is proposed at 10:00 Cairo. **If approval or testing happens after these windows, revise and approve the manifest timestamps before applying it.** Do not alter a published period's deadlines, change the system clock, or bypass transition checks. Each period must pass through REQUESTS_CLOSED after its submission deadline. The two sequential journeys cover all six lifecycle states without six competing fixture periods.

During the clean journey: Amina requests COMM401+SUMQA201 for exactly 8 hours; a further course must fail. Test duplicate retries, withdrawal and preference swaps before 11:00. Ola requests SUMQA201+SUMQA301 for exactly 5 hours and tests exceeding that limit. Salma tests conditional prerequisites and the separately approved result-change step. Test normal-student Fadi's participation rejection. After confirmation closes, leave some requests unanswered, inspect authoritative counts/preferences/evidence, reject with a reason, approve selected listings, and finalize. Transfer SUMQA301 to its preserved draft, SUMQA201 to a new draft, and COMM401 to verify rejection of an already published offering.

Duplicate submission, unauthorized listing, academically ineligible submission and hidden-statistics access cannot all be initiated from a correctly restricted UI. Verify hidden controls through the frontend and use authenticated browser DevTools requests for the backend negative cases; do not introduce student listing-management buttons to make them testable. Timed-out, early/late and unconfirmed scenarios use the fixed windows rather than editing dates afterward.

## Mandatory safeguards before any approved activation

The current code publishes opening notices to **all active students** and reminder jobs also discover all students. Database fixture values alone cannot safely restrict these recipients. Therefore the following separate source/runtime changes are proposed for approval; **none has been made during this planning task**:

1. A test-audience guard scoped to the two exact period IDs and the 15 exact new user IDs in `manifest.runtimeAudience`. Filter period visibility, student reads/writes and all summer notification event/reminder recipients. Existing users must not access the test periods or receive their notifications. Default behavior outside explicit test mode must remain unchanged.
2. An approved QA launch wrapper that sets Mongoose `autoCreate:false` and `autoIndex:false` **before loading the server**, so startup cannot alter unrelated collections/indexes. Existing connection credentials/settings and `.env` are not changed.
3. Disable the general scheduled job runner in the dedicated QA process and provide a controlled summer-only reminder/dispatch action using the exact audience. Do not run unrelated advising, swaps, probation or financial jobs as part of the test session. Other processes using this database must be coordinated before testing; this inspection did not establish whether any are currently running.
4. Load the separately labeled synthetic policy file only in the approved QA process. Enable the summer routes only after explicit additive schema setup and fixture approval. Verify audience restrictions before queueing/delivering any test notification.

The test policy and new elective choices may affect other screens on this shared database. Approval must explicitly accept that bounded visibility, or testing should use an isolated clone instead. No attempt will be made to conceal this effect by silently changing unrelated academic logic.

## Backup, idempotency, rollback and verification

Before approved writes:

1. Confirm database `test` on replica set `atlas-i3nwq9-shard-0` is the intended development/test target, not production. Recheck topology and the current collection/index inventory without models or jobs. Approval of the database name alone is insufficient.
2. Freeze the exact manifest and its SHA-256; keep the proposed credentials private. Recheck all proposed IDs, emails, student IDs, course codes, year/season and period/term uniqueness against current data. Stop on any collision or drift. Never upsert over an existing record.
3. Take a protected BSON/Extended-JSON backup of affected pre-existing collections' metadata and relevant referenced records, including an identity/hash inventory of their existing records. Existing record updates are zero, so no existing password/grade needs restoration. Do not use this read-only projection file as a complete database backup.
4. Create only the six named summer collections and nine secondary indexes, after approval. Do not call `syncIndexes`, drop indexes, reset or reseed. Record which collections/indexes were absent before creation.
5. Apply only manifest inserts in an explicit transaction using the approved target. Convert the manifest's reference IDs to BSON ObjectIds and date fields to BSON Dates. Validate documents first. Write an external ownership ledger with exact inserted IDs and full fingerprints. On rerun, identical owned records are skipped; any nonidentical existing record stops the operation. No password resets, replacement documents or duplicate records.
6. Keep a second ownership ledger for records created during frontend testing, including notifications, activities, requests, generated listings, new offering drafts and any session revocation IDs. Verify new notification recipients against the allowlist before dispatch.

The prepared `rollback-summer-qa.cjs` defaults to a local manifest summary with **no database connection**. Its write mode requires the explicit batch approval flag, development/test classification, exact database and replica-set match, transaction support, and ownership/reference checks. It deletes only exact proposed IDs, in dependency order, and is harmless when those IDs are already absent. It refuses to proceed if unrelated records reference the synthetic fixtures or unrecorded frontend-generated rows/notifications exist. No existing records are restored or deleted and no collections/indexes are dropped.

**Scope limitation:** the prepared script handles the initial 202-row manifest. After frontend testing creates additional rows, extend and review the exact ownership ledger before rollback; the script deliberately stops instead of deleting by a broad name/date prefix. A final runtime cleanup manifest/script must enumerate those actual IDs. This is a safety requirement, not a claim that unobserved runtime rows can already be removed safely. Any optional result update is confined to a new owned record; no full database snapshot restoration is proposed.

After preparation and after rollback, verify pre-existing record IDs and protected-field hashes are unchanged; original 156 offerings and 722 academic records remain untouched; the original active term remains active; no old student's grade, hours, major or password changed; existing index definitions are unchanged; no unrelated notification recipient received a test notice. Test existing login, advising, graduation and offering reads without triggering background writes. Runtime effects and cleanup deltas must be reported separately from the fixed initial 202 inserts.

## Approval requested

Approval is required for: the exact remote target's development/test classification; the **202 insert-only fixture records** in the manifest; **six collections and nine secondary indexes**; the proposed audience/startup safeguards and test-only policy configuration; the bounded shared-catalog visibility; and the separately controlled Salma synthetic result update if desired. Future frontend actions and rollback must remain scoped to these synthetic accounts/periods and a reviewed ownership ledger.

No database modification, setup, seed, migration, rollback, application activation or source/schema change was executed during this task. Only local inspection/planning artifacts were created. Awaiting explicit approval.
