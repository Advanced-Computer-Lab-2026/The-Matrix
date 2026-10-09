# Frontend integration validation — 10 October 2026

## Fixed

The student workspace previously requested the staff-only student directory. Its authorization failure was displayed as a missing Student profile, although the API could be reached. Student roles now request `/api/profile/me`. The profile provides a separate Student ObjectId for preference requests and the university ID for schedule requests.

The frontend now uses the integrated wallet, notification, advisor, academic-history, transcript, term, and template endpoints. Staff detail pages fetch the full student record. Advisor pending-request filters query the backend, and advising reasons are included in the directory's public projection. Backend read routes support the screens' authorized roles; student ownership and administrator write restrictions remain enforced. Coordinators can view normal-student schedules, and staff can inspect drafts while students remain restricted by readiness.

Both frontend launch configurations default to backend port 5001. Vite explicitly loads `API_PROXY_TARGET` from its optional `.env`. The README and sample transcript wording now reflect the integrated API.

## Passed checks

- Final production build: `npm run build`, 31 modules transformed.
- Relevant backend and launcher/config syntax checks; whitespace checks on modified backend integration files.
- Existing authentication/profile checks: 29 passed. The exact profile-field whitelist assertion was updated to include the added public fields.
- Existing academic-history/transcript/advisor/notification checks against `WORKTREE`: 29 passed.
- Existing mocked wallet checks: 8 passed.
- Existing mocked catalogue/term checks: 37 passed.
- Existing workflow checks: 11 passed.
- New offline role/ownership/schedule regression tests: 6 passed. Run `node --test tests/frontendIntegration.test.js tests/requirement6.test.js` from `backend` (17 cases).
- Total across these offline suites: 120 checks passed. Model operations in integration checks are mocked; no database connection is created by the new tests.

## Browser checks with isolated synthetic responses

A temporary localhost server served the actual production frontend and synthetic API fixtures. Profile, academic-history, and transcript fixtures were constructed with the actual backend formatting utilities. The fixture server never imported MongoDB configuration or SMTP and did not connect to Atlas.

- All five role workspaces loaded using synthetic accounts.
- Normal student: own profile and correct university ID; weekly timetable and registered credits rendered; notification mark-as-read succeeded in memory.
- Advising student: stored preferences loaded using the Student ObjectId and term ID; a preference update and reload succeeded in memory; wallet balance and transaction ledger rendered; academic history, attended years, and transcript rendered using `me`.
- Intentional transcript PDF failure displayed a recoverable error instead of an unhandled rejection.
- Coordinator: real-route advisor listing, template listing, and populated editor selections for term, offering, sessions, and publication displayed correctly. No membership, assignment, or publication write was submitted.
- Advisor: pending slot-change filter sent the correct backend query; full student detail and academic-history pages rendered using the correct identifiers.
- Administrator: term and offering lists rendered from API responses. No management write was submitted.
- OTP request form advanced to the code-entry form against an in-memory response. No real email or password reset was submitted.
- Request-path inspection confirmed student roles made zero staff-directory requests and that preference, schedule, academic-history, and transcript requests used the expected IDs.

The saved screenshot is isolated fixture evidence, not proof of an Atlas-backed acceptance test.

## Live checks and classification

| Area | Status | Evidence / remaining check |
| --- | --- | --- |
| Student profile and identifier integration | Complete | Updated code, public-field checks and mocked browser flow |
| Current API wiring and role permissions | Complete | Offline regression suites and role-specific browser checks |
| Loading and API failure handling | Complete for tested paths | Profile failure handling and intentional PDF failure |
| Local backend/proxy connectivity | Complete | Read-only unauthenticated profile requests directly to port 5001 and through frontend port 5174 both returned the expected authentication error |
| Authenticated Atlas-backed acceptance testing | Partially implemented validation | Requires real-user read checks; real writes were intentionally excluded |
| SMTP delivery, real OTP reset, database transactions and management writes | Partially implemented validation | Mock checks exist, but no live write or email test was performed |

These classifications describe integration and validation scope; the application's checklist reports API availability, not certification of all 46 requirements. A successful unauthenticated API response proves routing connectivity, not database-record correctness. Restart Express if its process does not reload changed backend files, refresh the frontend, and sign in again to check the real account.

No commits, pushes, branches, merge finalization, seeders, migrations, credential changes, or shared-database writes were performed during this frontend integration.
