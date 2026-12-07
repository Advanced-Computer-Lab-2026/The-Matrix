# Summer course requests — implementation and activation report

Startup/activation instructions below are historical. Standard startup is now enabled; use [SUMMER_STANDARD_STARTUP.md](SUMMER_STANDARD_STARTUP.md) for current configuration and testing instructions.

Report date: 7 December 2026.

The feature is implemented in source and tested with synthetic data. It is **disabled by default and has not been activated against the existing database**. Institutional policy configuration is intentionally empty. Graduation-delay detection remains unsupported; accepted graduation-plan evidence is displayed instead.

## Database protection

- No development, shared or production database was contacted or changed during implementation.
- No existing database models, connection settings, credentials or environment files were changed.
- No setup/migration/seed script or application server was run against the existing database.
- All database testing used newly created local `mongodb-memory-server` processes. The summer harness checks a `127.0.0.1` URI and a generated `summer_test_*` database name before connecting. It does not load `.env`, `MONGO_URI`, application startup or the setup script.
- Existing uncommitted changes in `tests/swaps.database.test.js` were preserved.
- Nothing was committed, pushed or merged.

## Implemented behavior

Coordinators prepare one period for an existing Summer term, select an institution-approved policy profile, set ordered submission/confirmation deadlines, generate candidates from Summer-authorized catalog courses and authorize the list. Students never create course listings. Academic policies, deadlines and inclusions lock at publication; proposed details lock when confirmation opens. No exceptional deadline extension is implemented.

The lifecycle is `DRAFT → REQUESTS_OPEN → REQUESTS_CLOSED → CONFIRMATION_OPEN → UNDER_REVIEW → FINALIZED`. Coordinators advance phases explicitly. Backend time-window checks remain authoritative even if a coordinator or background job is late. Early closure and skipped transitions fail. Finalization requires a decision for every included course.

Both student roles can view personalized eligible courses, declare intent, request or withdraw during submission, reorder active preferences, and confirm or decline existing requests during confirmation. Confirmation requires acknowledgement of proposed details and unavailable information. Course/prerequisite failures return clear explanations. Known proposed schedule overlaps, including an existing assigned Summer timetable, block confirmation. Unknown schedules, fees and dates are explicitly provisional.

The coordinator dashboard ranks by unique confirmed, currently eligible students. It separates historical initial submissions from active requests and current withdrawn/declined/unconfirmed/invalid outcomes. Confirmed preference distributions do not multiply demand. Decisions preserve their demand evidence in both activity history and listing snapshots; finalization preserves a fresh final snapshot and each decision's supporting snapshot.

Approved courses can be transferred after finalization into unpublished `CourseOffering` drafts. An existing unpublished draft is linked without changing its contents. Existing published offerings cause a conflict and remain unchanged. Administrators retain all official offering editing/publication authority. No registration, wallet changes, payments or penalties occur.

## Academic policy sources and missing authority

Reused sources:

- `models/User.js`: active account and student roles.
- `models/Student.js`: major, semester, student type and academic standing.
- `models/Course.js`: existing catalog, credit hours, majors, prerequisites and offering seasons.
- `models/AcademicRecord.js`: completed, current, failed and unattended attempts.
- `utils/academicHistory.js`: remaining requirements and elective slots.
- `services/mandatoryCourseCandidates.js`: term-scoped completions, uncertain completions and existing semester parity helper.
- `models/Schedule.js` and existing offerings: known assigned Summer timetable conflicts.
- Accepted `GraduationPlan` records: supporting planning evidence only.

The regular advising credit allowance is not treated as a summer allowance. The published offering requirement is not applied to preliminary demand collection. Existing advising behavior is unchanged.

`config/summerPolicies.json` contains an empty `policies` array. A deployment owner must supply institution-approved profiles before publication is possible. The optional `SUMMER_APPROVED_POLICIES_FILE` selects an operator-managed JSON file of the same shape; there is no API to write that file. A profile has:

```json
{
  "id": "institution-approved-identifier",
  "reference": "Authoritative institutional policy reference",
  "goodStandingHours": "REPLACE WITH AN APPROVED POSITIVE NUMBER",
  "probationHours": "REPLACE WITH AN APPROVED POSITIVE NUMBER",
  "participation": "both_student_types",
  "curriculum": "existing_progression",
  "prerequisites": "completed_only"
}
```

The strings above for hours are explanatory placeholders and intentionally fail validation. Do not use the synthetic profile under `tests/fixtures` for real students. Numeric limits have no default. Probation limits cannot exceed good-standing limits. Allowed options are:

| Field | Valid options |
|---|---|
| participation | `both_student_types`, `advising_only` |
| curriculum | `existing_progression` (existing progression/parity checks), `major_requirements` (outstanding major requirements) |
| prerequisites | `completed_only`, `conditional_current` |

Only options included in an approved profile can be selected by a coordinator. A submitted policy object or invented profile ID is rejected. Publication verifies that the saved complete policy exactly matches an approved profile. Published policy values remain frozen even if deployment configuration later changes.

Completed courses are blocked because the repository has no authoritative completed-course repetition authorization mechanism. Failed courses remain requestable when other requirements pass. With an approved conditional profile, currently studied prerequisites are conditional only if their term ends before Summer begins. They must become recorded completions before confirmation and final demand; unresolved conditions are excluded.

The repository does not establish authoritative summer limits, summer participation rules, summer applicability of parity/progression, or completed-course repetition authority. Those must not be inferred from test data. Accepted plans and remaining requirements cannot prove that withholding a course delays graduation; reliable urgency requires an authoritative graduation audit and future offering availability. US-25 is therefore partial.

## Concurrency, abuse prevention and privacy

- Existing `protect` checks authentication, revoked sessions and account activity; `authorize` isolates coordinator and student routes.
- Student identity comes from `req.user` and its `Student` record. Unexpected identity/body fields are rejected.
- Listing IDs must belong to the selected period and be included. Course IDs and demand totals are never accepted from students.
- `SummerRequestAccount` serializes mutations for one student/period using a transaction write. Different students write different accounts; student mutations do not increment the shared period revision.
- Transactions enforce academic eligibility, credit totals, remaining elective requirements, request uniqueness and preference updates together. Preference swaps clear positions transactionally before reassignment.
- Coordinator operations use a separate optimistic period revision. Immutable windows and disallowed early closures avoid a shared write on every student request.
- Time is checked after acquiring the student lock and immediately before returning to commit; a deadline reached during the transaction rolls back its writes.
- Unique indexes prevent duplicate requests, listings, accounts, periods, active preference positions and notification events. Missing required feature indexes cause mutations to fail before writing. Offering transfer separately verifies the existing unique course/term index.
- Demand is recalculated from request records, active users and current academic records at confirmation/review/decision/finalization. Final snapshots are immutable through the API.
- Student endpoints explicitly allowlist response fields. No dashboard counts, ranks, snapshots, activity history or other student identities are exposed to students.
- Student mutations and coordinator changes are limited to 30 per authenticated user per minute using the existing `express-rate-limit` package. Its default store is process-local; a shared rate-limit store is needed for a multi-instance deployment. Database integrity protections remain transaction-based across instances.
- Activity records are append-only through application APIs. Operators with direct database privileges remain outside application access controls.

These protections prevent technical abuse and improve demand reliability. They cannot prove that enrollment intentions are honest.

## Notifications and scheduling

Events for submission opening, confirmation opening, deadlines, detected eligibility loss and final course decisions use the existing notification collection and `notifyUsers` service. Rejection notices contain the reason. Summer notifications open the relevant summer period in the existing navigation.

`SummerNotificationEvent` is a durable delivery queue, not a second inbox. State-change events are saved transactionally. The existing hourly job creates deduplicated 7/3/1-day reminders and dispatches pending events. A delivery is marked complete only after its existing `Notification` dedupe key is found. Concurrent dispatches/retries cannot create duplicate inbox records. Failed deliveries remain retryable. Delivery can take up to the existing hourly interval; jobs must be enabled and the backend process running. A large backlog is drained in batches of 500 per run.

## Required additive database setup — NOT EXECUTED

The existing local URI has an explicit replica-set option according to a credential-free filesystem inspection. A URI option is not proof of topology, availability or permissions. No existing server was probed. No deployment manifests were found to establish deployment topology.

Every mutation checks `hello` for a replica set or mongos, logical session support and compatible wire version; otherwise it returns 503 without a nontransactional fallback. Use a supported MongoDB replica set or transaction-capable sharded cluster. The isolated tests use MongoDB 8.2.6 with a temporary single-node replica set. Any change to an existing deployment's topology needs separate DBA approval; this implementation does not change it.

The additive script `scripts/setupSummerRequests.cjs` creates only the following new collections/indexes. It never resets records, runs seeders or calls `syncIndexes`:

| Collection | Purpose | Indexes beyond `_id` |
|---|---|---|
| `summerrequestperiods` | Lifecycle, frozen policy and final/review snapshots | unique `term` |
| `summercourselistings` | Catalog authorizations, proposals, decisions and offering references | unique `(period, course)` |
| `summercourserequests` | Authoritative individual requests, intent and confirmation | unique `(period, student, course)`; unique `(period, student, preference)` where preference is numeric; `(period, listing, status)` |
| `summerrequestaccounts` | Per-student serialization without modifying Student | unique `(period, student)` |
| `summerrequestactivities` | Student/admin activity and decision evidence | `(period, at descending)` |
| `summernotificationevents` | Retryable, deduplicated delivery work | unique `key`; `(deliveredAt, createdAt)` |

Existing `CourseOffering` uniqueness `(course, term)` and `Notification` dedupe uniqueness are reused. No existing indexes or models are changed. References use existing Mongoose ObjectIds; MongoDB does not provide relational foreign keys, so services validate references and fail closed for missing academic/catalog data.

All new schemas disable automatic collection and index creation. The feature routes/jobs are mounted only when `SUMMER_REQUESTS_ENABLED=true`. Activation and normal feature use will write feature data, notifications and, on explicit transfer, offering drafts; **do not activate against the protected database without explicit approval**.

After database-owner approval, the exact setup command from `backend` is:

```powershell
# Documentation only. NOT executed during this implementation.
$env:SUMMER_SETUP_URI = '<explicitly approved MongoDB URI>'
$env:SUMMER_SETUP_DATABASE = '<explicitly approved database name>'
node scripts/setupSummerRequests.cjs --apply
```

The script requires both explicit settings and `--apply`; it never reads `.env` or `MONGO_URI`. It checks transaction capability before setup. Set `SUMMER_REQUESTS_ENABLED=true` in the separately approved runtime deployment after setup and policy configuration. No existing connection setting needs changing if its topology already supports transactions. No application startup is part of these instructions' execution here.

## API

Base: `/api/summer-requests`. All routes require the existing Bearer token. Student routes permit `normal_student` and `advising_student`; administrative summer routes permit `coordinator` only. General offering endpoints retain their existing roles.

| Method/path | Role | Body/result |
|---|---|---|
| GET `/policies` | Coordinator | Approved profile choices and limits |
| GET `/periods` | Student/coordinator | Published period summaries for students; configuration for coordinators |
| POST `/periods` | Coordinator | `{term}`; existing Summer term; returns `{period}` |
| GET `/periods/:id/me` | Student | Own personalized courses, proposals, eligibility, request states, credit totals and server time |
| PUT `/periods/:id/requests/:listingId` | Student | `{enrollmentIntent:true}`; idempotent submit/reactivation during submission |
| POST `/periods/:id/requests/:listingId/withdraw` | Student | `{}`; submission only |
| PATCH `/periods/:id/preferences` | Student | `{order:[listingId,...]}` containing every active request exactly once |
| POST `/periods/:id/requests/:listingId/confirmation` | Student | `{response:"confirm", enrollmentIntent:true, acknowledgeProposal:true}` or `{response:"decline"}` |
| GET `/periods/:id` or `/periods/:id/demand` | Coordinator | `{period,listings,demand}`; finalized demand uses the frozen snapshot |
| PATCH `/periods/:id` | Coordinator | `{revision,policyId,requestsOpen,requestsClose,confirmationOpen,confirmationClose}`; draft only |
| POST `/periods/:id/generate-candidates` | Coordinator | `{revision}`; draft only; catalog generation is idempotent |
| PATCH `/periods/:id/listings/:listingId` | Coordinator | `{revision,included}` and/or `{revision,proposal}`; inclusion draft-only; proposal before confirmation |
| POST `/periods/:id/transitions` | Coordinator | `{revision,status}`; next lifecycle state only |
| POST `/periods/:id/listings/:listingId/decision` | Coordinator | `{revision,decision:"Approved"}` or `{revision,decision:"Rejected",reason}`; review only |
| POST `/periods/:id/listings/:listingId/transfer` | Coordinator | `{revision}`; finalized and approved only |
| GET `/periods/:id/activity?page=1` | Coordinator | `{activities,total,page}`; 50 records per page |

Mutation responses contain a message; coordinator responses also return the period where applicable. Reload after success to obtain the next revision. Stale coordinator revisions return 409. Validation errors use 400, missing resources 404, academic/lifecycle conflicts 409, rate limiting 429, unavailable topology/setup 503; existing auth uses 401/403.

Dates are stored as UTC instants. Configuration and proposal date strings require `Z` or an explicit `±HH:MM` offset. Frontend deadlines use `Africa/Cairo`. A proposal accepts optional ordered `start`/`end`, nonnegative numeric `fee` with uppercase three-letter `currency`, and `sessions:[{day,startTime,endTime}]`. Sessions use English weekday names and 24-hour HH:MM. Unknown details remain absent; proposals are never copied directly into official offering slots.

## User story matrix

“Implemented” below describes source functionality validated through the tests listed below; it does not claim live deployment or browser acceptance testing.

| Story | Result | Implementation/evidence |
|---|---|---|
| US-01 | Implemented | Personalized academic eligibility and remaining requirements |
| US-02 | Implemented | Catalog code/name/hours/prerequisites in student view |
| US-03 | Implemented | Authorized listing requests; no student listing mutation |
| US-04 | Implemented | Required enrollment intent and timestamp |
| US-05 | Implemented | Used/remaining/allowed hours; transactional enforcement |
| US-06 | Implemented | Full-list atomic preference reorder and unique positions |
| US-07 | Implemented | My Summer Requests includes submitted/withdrawn/declined/confirmed records |
| US-08 | Implemented | Withdrawal, reactivation and reprioritization before deadline |
| US-09 | Implemented | Confirmation-opening event for existing non-withdrawn requests |
| US-10 | Implemented | Proposed dates, fees, sessions and unavailable-data notices |
| US-11 | Implemented | Confirm/decline existing requests only; fresh eligibility |
| US-12 | Implemented | Existing scheduler integration with deduplicated reminder windows |
| US-13 | Implemented | Request state, invalid/unconfirmed labels and separate offering decision |
| US-14 | Implemented | Final approval/rejection events with rejection reason |
| US-15 | Implemented | Backend academic reasons and frontend error states |
| US-16 | Implemented | Catalog-generated Summer candidates |
| US-17 | Implemented | Draft inclusion/exclusion and locked publication |
| US-18 | Implemented | Ordered windows; backend transitions and deadline enforcement |
| US-19 | Implemented with institutional prerequisite | Coordinator selects approved limits; registry intentionally empty pending authority |
| US-20 | Implemented | Validated proposal editor; immutable after confirmation begins |
| US-21 | Implemented | Coordinator demand dashboard with search/filtering |
| US-22 | Implemented | Historical initial count plus distinct current outcome buckets |
| US-23 | Implemented | Confirmed-eligible ranking and fresh review/final snapshots |
| US-24 | Implemented | Confirmed preference distribution and coordinator-only request details |
| US-25 | Partial | Accepted graduation-plan evidence shown; no unsupported claim of graduation delay |
| US-26 | Implemented | Explicit coordinator decisions; demand never auto-approves |
| US-27 | Implemented | Required rejection reason and notification content |
| US-28 | Implemented | Idempotent unpublished draft create/link; existing contents preserved |
| US-29 | Implemented | Paginated append-only application activity and decision evidence |

## Actual validation results

| Check | Pass | Fail | Skip | Notes |
|---|---:|---:|---:|---|
| Summer policy unit tests | 18 | 0 | 0 | Academic rules, conditions, windows, limits and proposal validation |
| Summer isolated database suite | 44 | 0 | 0 | Includes parent test; 43 subtests; real transactions/concurrency/API authorization/privacy/notifications |
| All frontend Node tests | 81 | 0 | 0 | Includes 11 new summer cases, including the render-test parent |
| Full backend default suite | 295 | 2 | 10 | 307 total; opt-in database suites skipped here |
| Existing graduation/swap/offering isolated suites | 13 | 10 | 0 | Graduation and swaps pass; offering fixture failures detailed below |
| Production Vite build | — | 0 | — | Successful; MUI directive and large-chunk warnings remain |
| Whitespace diff check | — | 0 | — | Successful |

The two default-suite failures reproduce in an untouched HEAD snapshot: bachelor-project test expects `/all credit hours/` but the existing error says `Requested hours must equal the course credit hours`; slot-change source test expects UI wording absent from the existing screen. The baseline comparison ran 21 tests: 19 passed, 2 failed.

The optional existing offering duplication suite fails nine fixture-dependent subtests plus its parent because its legacy session times fail current fixed-period model validation. An untouched HEAD snapshot reproduces the same 10 failures. No unrelated tests or models were changed to suppress these failures. The existing swap fixture changes already present in the workspace were preserved and its isolated suite passed.

Frontend tests/build initially encountered sandbox Vite file-access failures and were rerun with the required execution permission; the final results above are the successful reruns. No backend application was started for frontend testing. Rendering tests use synthetic mocked API resources, including the application's actual `ctx.api` contract. These are not browser click-through or screenshot tests.

Logs in the repository's `output` directory:

- `summer-policy-check.log`
- `summer-database-check.log`
- `summer-frontend-check.log`
- `summer-production-build.log`
- `summer-backend-regression.log`
- `summer-integration-regressions.log`
- `summer-baseline-check.log`
- `summer-baseline-offering-check.log`

The temporary baseline source copy was removed after comparison. Existing advising cannot be certified entirely green: the unrelated failures above remain. Tested graduation review, swaps/reminders, frontend regressions and the new summer paths passed; the protected live system was not exercised.

Safe summer test commands, from `backend` (do not substitute the application's URI):

```powershell
node --test tests/summerRequests.test.js
$env:MATRIX_SUMMER_DB_TEST = '1'
node --test tests/summerRequests.database.test.js
```

The second command creates its own disposable replica set and synthetic policy configuration; it never uses the protected database. The script uses a cached MongoDB binary where available. From `frontend`: `node --test src/*.test.mjs` and `npm run build`. These tests/builds do not require backend startup.

## Manual acceptance instructions — isolated environment only

These steps are provided for a future isolated test deployment. They have not been executed in a browser. Do not use the protected development/shared/production database. Prepare an independently approved disposable database with synthetic users, courses, academic records and a Summer term; use the additive setup script only against that explicitly verified disposable target. Supply a synthetic policy only in that test deployment. Use short but properly ordered real-time windows so lifecycle transitions can be tested without changing deadlines after publication.

1. Coordinator: open Requests → Summer requests; prepare the Summer period; select the approved test profile, save offset-qualified deadlines, generate candidates, exclude one course, authorize the others and publish. Confirm policies, deadlines and authorizations are then locked.
2. Student, both normal and advising roles: inspect personalized courses, prerequisites and totals; declare intent and request courses. Retry a request; verify one record. Try exceeding the limit, ranking courses, withdrawing and re-requesting. Verify no public statistics or listing-creation controls appear.
3. Coordinator: enter proposed sessions, dates and fees before confirmation. After submission closes, close requests; open confirmation during its window. Confirm the opening notice reaches requesting students and proposals are now locked.
4. Student: review provisional details, confirm one existing course, decline another and attempt a known conflicting confirmation. Verify there is no way to add a new course in this phase. Change synthetic academic data only in the disposable test database to verify eligibility-loss handling.
5. Coordinator: after confirmation closes, move to review. Inspect confirmed ranking, status buckets, preferences, accepted-plan evidence and activity pages. Reject without a reason (must fail), then reject with a reason; approve another. Finalization must fail until all included courses have decisions.
6. Finalize; verify student decision notices and frozen demand evidence. Transfer an approved course twice; inspect one unpublished draft. Repeat using an existing unpublished offering with teacher/slot data; verify all contents are preserved. A published offering must be rejected without changes.
7. Administrator: use the existing Course offerings page to complete and publish the draft through the normal workflow. Verify coordinators remain unable to use general administrator offering mutations.
8. Check the layout at desktop/mobile widths, keyboard navigation, confirmation dialogs, empty/loading/error states and Cairo timestamps. Stop the isolated environment afterward. Live-browser acceptance and responsive visual inspection remain pending.

## Source file inventory

Created:

- `backend/config/summerPolicies.json`
- `backend/models/SummerRequestPeriod.js`
- `backend/models/SummerCourseListing.js`
- `backend/models/SummerCourseRequest.js`
- `backend/models/SummerRequestAccount.js`
- `backend/models/SummerRequestActivity.js`
- `backend/models/SummerNotificationEvent.js`
- `backend/services/summerRequestPolicy.js`
- `backend/services/summerPolicyRegistry.js`
- `backend/services/summerRequests.js`
- `backend/services/summerNotifications.js`
- `backend/controllers/summerRequestController.js`
- `backend/routes/summerRequestRoutes.js`
- `backend/scripts/setupSummerRequests.cjs` (written, not executed)
- `backend/tests/fixtures/summerPolicies.json` (synthetic only)
- `backend/tests/summerRequests.test.js`
- `backend/tests/summerRequests.database.test.js`
- `frontend/src/summerRequests.jsx`
- `frontend/src/summerRequestPresentation.js`
- `frontend/src/summerRequestPresentation.test.mjs`
- `frontend/src/summerRequests.test.mjs`
- `backend/SUMMER_REQUESTS.md`

Modified:

- `backend/server.js`: explicit feature-flag route activation.
- `backend/services/scheduledJobs.js`: optional summer notification job.
- `frontend/src/App.jsx`: existing role navigation and page rendering.
- `frontend/src/notificationNavigation.js`: safe summer destinations.

`backend/tests/swaps.database.test.js` was already modified before this work and was not edited by this implementation. No existing model, package manifest, lockfile, environment file or connection configuration was modified. Build artifacts and validation logs were generated locally.

## Remaining limitations

Institution-approved policy data and explicit database activation approval are required before live use. Current deployment topology has not been verified through a database connection. Completed-course repetition and reliable graduation-delay calculation lack authoritative sources. Reminders depend on the existing process scheduler; rate-limit counters are process-local. Unknown proposals remain provisional, with no guarantee against later timetable or fee changes. Browser acceptance/visual testing has not been performed. The unrelated baseline regression failures remain unresolved.
