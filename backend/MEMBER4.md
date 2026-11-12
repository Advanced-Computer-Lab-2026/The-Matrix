# Sprint 2 Member 4 handoff

Implemented requirements 64–69 and 71–72 in the existing Express/React app.

## UI

- Advisor: open an assigned advising student, then **Draft**. Select the term,
  add eligible courses, optionally choose sessions, and **Save draft**. The same
  page contains the mandatory-removal request form.
- Coordinator: **Removal requests** opens the searchable/filterable inbox and
  request details, including approval/rejection with a required response note.
  Coordinators can also edit an advising student's **Draft**.
- Existing academic-information read access is unchanged. Draft management is
  limited to the assigned active advising-system advisor or a coordinator.

## Routes and IDs

- `GET/PUT /api/students/:studentId/advising-draft`: university student ID or
  MongoDB student ID, resolved using the existing `loadAccessibleStudent` middleware.
- `POST /api/workflow-requests/mandatory-removals/:studentId`: same student IDs.
- `GET /api/workflow-requests/mandatory-removals`: coordinator list. Query fields:
  `search`, `advisor` (MongoDB user ID), `status`, `from`, `to`, optional `term`
  (MongoDB term ID), and `page` (50 results per page). Date ranges are inclusive
  UTC calendar days.
- `GET/PATCH /api/workflow-requests/mandatory-removals/request/:requestId`:
  MongoDB request ID.
- The existing `mandatory-course-candidates` route still expects a MongoDB
  student ID; optional `term` selects a MongoDB term ID, otherwise the active term.
- Request creation takes `{term, course, removalCase, reason}`. Cases are
  `first_makeup`, `second_makeup`, `deferral_hours`, and `restricted_pair`.
  Restricted-pair requests also require `pairedCourse`, selected from the draft
  response's `mandatoryCourses[].restrictedPairs`. Each mandatory course includes
  `removalCases` so the form lists only currently supported reasons.
- Decisions take `{status, responseNote}`. Legacy pending requests without a
  term additionally require an explicit `term`; their details UI offers this.
- Draft saves take `{term, version, policyVersion, courses}`. Obtain both version
  fields from the draft GET. Courses contain `{offering, selectedSlots}`. Client
  mandatory flags are ignored; policy determines them on every save.

## Policy and integration

The shared `advisingDraft.courseIssues` logic powers the course picker and server
validation (requirement 70 integration). No separate eligibility implementation
was added. Partial drafts can be built incrementally, but replacement arrays,
including `[]`, cannot remove an already selected mandatory course. Non-mandatory
courses require all mandatory courses to be selected first.

First makeup is available until a makeup record exists for the latest course
attempt, with no subject-count cap. Second makeup requires that same student's
failed First Makeup record for the latest course attempt and no Second Makeup
record for that attempt. Eligibility counts all distinct failed First Makeup
courses for the same student and academic term, using each course's latest
attempt in that term. Attempt numbers are per course and need not match across
different courses. Exactly one or
two failures qualify; three or more disqualify the entire group, even when only
one or two courses are requested. All recorded First Makeup results in the group
must be final (`failed` or `completed`); current, unattended, missing or unknown
statuses block the decision. Passed and never-taken courses do not qualify.
The existing schema has no separate makeup participation roster: a participation
record must exist to detect a pending/missing result, and entirely absent records
cannot establish participation. Academic term is the available grouping key;
multiple separate makeup sessions within one term would need a clarified mapping.
The draft supplies this eligibility and its explanation to the removal form.
In addition, at most two
distinct subjects may have pending or approved Second Makeup removal requests
for a student in the selected advising term. Rejected requests do not reserve a
slot. Transactions serialize concurrent submissions using `makeupSelectionRevision`.
Eligibility and the cap are rechecked at approval. The draft API supplies the
selection count and filters unavailable reasons; the frontend updates its count
after each submission without discarding unsaved draft edits. Legacy termless
active requests conservatively count toward the limit. This app has per-course
Advisor removal requests, not a separate student makeup-registration workflow;
bulk course payloads are rejected rather than partially accepted. Term chronology,
assessment period and attempt data come from existing academic records. Completed
courses are excluded. Hour-based deferral requires **strictly more than 157**
completed hours. Following the supplied TA clarification, two CS courses, two Math
courses, or two Physics courses form restricted pairs, except Physics III theory
and practical (PHYST301/PHYSP301). The user's additional rule also matches course
names that differ only in sequence numbers (Roman, Arabic, or one through ten),
such as Electric Circuits I/II. Different course codes are required. Unrelated
courses are not grouped merely because they share a department outside CS/Math/Physics.
Both courses must be relevant to the selected term: saved in its draft, or still
mandatory with published offerings in that term. The removal target must remain
mandatory. Catalogue membership alone is insufficient. Save unsaved draft changes
before requesting removal against an optional partner. Pair validity is rechecked
transactionally before approval; no 157-hour threshold applies to this reason.

New requests and approvals are term-scoped. Existing approved legacy requests
without a term retain their previous global effect; no historical records were
migrated. Newly decided legacy requests receive the explicitly selected term.

Approval and cleanup share a transaction. Only this student's advising schedule
in the request term is changed; any unprocessed review state returns to Draft,
and processed schedules remain untouched. Credit totals, mandatory flags,
schedule version and affected seat counters are recalculated. Rejection changes
only the request. A shared student `advisingRevision` write prevents concurrent
approval/save write skew, including when no schedule exists. Offering writes
serialize final-seat reservations. A stale editor receives HTTP 409 and must
reload. MongoDB must run as a replica set or transaction-capable cluster.

## Verification commands

From the workspace root:

```
node --test backend/tests/*.test.js frontend/src/offeringForm.test.mjs
npm run test:member4:db --prefix backend
npm run build --prefix frontend
```

The database suite is opt-in and starts a disposable local MongoDB replica set
using `mongodb-memory-server`. It never loads `.env` or uses `MONGO_URI`; all
records are synthetic. The first run downloads MongoDB into ignored `.cache/`.
The normal offline suite intentionally skips that database test.

The pre-existing draft service/controller were extended in place. Untracked
`studyGroup.js` and the root lockfile were left unchanged. Nothing was committed
or pushed.

Verified for the clarified makeup eligibility correction: 219 offline tests
passed, with 8 opt-in database suites skipped by the offline command; all 24
isolated Member 4 HTTP/database workflow checks passed (25 including the parent
test); the frontend production build passed. Offline tests cover all 11 supplied
TA examples, incomplete results, student/term/attempt isolation and unlimited
First Makeup. Database checks include subset bypass rejection, full-pool
revalidation at approval, policy
boundaries, role restrictions, list/detail search and filters, legacy term
selection, approval versus rejection, rollback, stale saves, simultaneous
approval/save, and final-seat contention. Browser interaction and production
database deployment were not exercised.

Each database run uses `member4_test_<random UUID>` on its own disposable local
replica set, then stops and removes that instance and its data. No test URI or
generated database suffix is retained.
