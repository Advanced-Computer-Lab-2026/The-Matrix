# The Matrix frontend

React workspace connected to the integrated Express API. The frontend calls the backend, which connects to MongoDB; it does not connect directly to Atlas.

## Run locally

Keep the existing backend running on port **5001**. Restart its process after backend changes if you are not using nodemon. Use the existing private backend configuration; launching the frontend does not require seeding.

```bash
cd frontend
npm run dev
```

Open the local URL Vite prints. If another frontend is running, Vite may choose 5174 or 5175. Restart an older frontend process after changing proxy settings. Both Vite and `start-preview.cjs` now default to `http://localhost:5001`. Set `API_PROXY_TARGET` to override the backend address. Vite can read the optional frontend `.env` described in `.env.example`; the Node preview reads process environment variables.

For the production preview:

```bash
npm run build
node start-preview.cjs
```

Sign in with an existing active account. Tokens stay in memory and disappear on refresh. Sample preview uses separate in-memory fixtures, clearly labeled in the workspace; live API failures never fall back to those fixtures.

## Integrated screens

| Feature | Live API |
| --- | --- |
| Login, logout, OTP password reset | `/api/auth/login`, `/logout`, `/forgot-password`, `/reset-password` |
| Own profile for every role | GET `/api/profile/me` |
| Staff student directory and full detail | GET `/api/students`, `/api/students/:studentObjectId` |
| Account activation/deactivation | PATCH `/api/users/:userObjectId/status` |
| Notifications and read status | GET `/api/notifications`, PUT `/api/notifications/:id/read` |
| Advisor membership | GET `/api/advisors`, POST `/api/advisors/add`, `/remove` |
| Advisor assignment | PATCH `/api/students/:studentObjectId/advisor` |
| Academic terms | GET `/api/terms`; administrator POST, PUT and DELETE |
| Course catalogue, CSV import, offerings and sessions | `/api/courses`, `/api/course-offerings` |
| Standard schedule groups and publication | GET/POST `/api/schedule-templates`, PATCH `/api/schedule-templates/:id` |
| Standard group assignment | PATCH `/api/students/:studentObjectId/standard-group` |
| Schedule and alternative groups | GET `/api/student-schedules/:universityStudentId`, `/alternatives` |
| Processed schedule PDF | GET `/api/student-schedules/:universityStudentId/download` |
| Scheduling preferences | GET/PUT `/api/students/:studentObjectId/scheduling-preferences` |
| Mandatory course candidates | GET `/api/students/:studentObjectId/mandatory-course-candidates` |
| Advising academic history | GET `/api/students/:studentReference/academic-history` |
| Transcript, attended years and PDF | GET `/api/students/:studentReference/transcript`, `/years`, `/pdf` |
| Advising wallet balance and ledger | GET `/api/wallet/me` |
| Extra-hours requests, coordinator filters/decisions, student itemized view and history, advisor withdrawal | `/api/workflow-requests/extra-hours` |

Student accounts retrieve their own profile instead of the staff directory. Profile responses supply the linked Student ObjectId separately from the human-readable university ID. Schedule routes use the university ID; preference and assignment routes use the Student ObjectId; account status uses the User ObjectId. An advising student uses `me` for academic-history and transcript requests.

Role and ownership checks are enforced by the backend. Administrators manage catalogues and terms. Coordinators manage advisors and standard groups. Advisors and coordinators view advising academic records. Student preference writes remain owner-only and deadline-controlled. Staff may view student schedules; alternatives and schedule PDF downloads remain student-owned routes.

The checklist lists the 46 Sprint 1 requirements from the workbook and reports API availability. It is not evidence that every requirement has passed a database-backed acceptance test. Extra-hours requirements 83–88, 95 and 96 are available separately in the advisor, coordinator and advising student workspaces; advisors submit from an assigned student's Extra-hours tab. See [extra-hours workflow details](../backend/EXTRA_HOURS.md).

## Validation

See [VALIDATION.md](VALIDATION.md) for tests, evidence, and outstanding live checks. No seeders, migrations, shared-database writes, real OTP requests, or real credential changes were used during this integration work.
