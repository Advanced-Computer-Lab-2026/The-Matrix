# Requirement 63 — Select mandatory courses

Use **Advising students → View student → Draft**, select the academic term, and use the existing course offering selector. The mandatory-course table shows failed/unattended candidates, credit hours, selection status and offering/eligibility blockers. The selector presents mandatory courses first; optional courses become available when all mandatory courses are selected. Incomplete mandatory selections can be saved and continued later.

The shared `mandatoryCourseCandidates` service supplies both the Requirement 61 endpoint and the shared draft policy. Completed retakes/makeups clear earlier failures; only approved removals in the selected term or legacy unscoped approvals waive a course. Pending/rejected removals do not. Existing Member 4 request, approval, cleanup, stale-editor and seat-release workflows are preserved.

Mandatory courses consume the same allowance as other courses. The editor shows selected, base, approved/settled allowance and remaining hours, and blocks additions that exceed that budget. Approval without payment/accepted deferral does not activate extra hours. The server repeats these checks for direct API requests. Bachelor-project companion proposals retain Requirement 60's existing unsettled draft flow; slots/review still require settlement.

Missing published offerings, prerequisites or major/semester eligibility are reported rather than bypassed. A mandatory course without an eligible offering can block optional selection; correct offering data or the existing approved-removal workflow is required.

## Verification

- `node --test tests/mandatorySelection.test.js`: candidate deduplication, completed makeups, removal scope/status, every semester/probation band, settled approval/course matching and invalid approvals.
- `MATRIX_OPEN_DRAFT_DB_TEST=1 node --test tests/openDraft.database.test.js`: Requirement 61/draft parity, mandatory-first direct requests, persisted/reopened selections, exact allowance, pending/approved/unpaid/paid/deferred extra hours, removal scope and unavailable offerings, plus Requirement 62 regressions.
- `MATRIX_MEMBER4_DB_TEST=1 node --test tests/member4.database.test.js` and `MATRIX_BACHELOR_DB_TEST=1 node --test tests/bachelorProject.database.test.js`: shared removal, concurrency and bachelor-project regressions.
- Frontend rendering/budget checks in `src/member3.test.mjs` and production build.

Database tests use their own temporary local replica sets and do not load `.env` or access Atlas. Payment statuses are simulated in test data; existing payment gateway/accounting completion remains a teammate dependency.
