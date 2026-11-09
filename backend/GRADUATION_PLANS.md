# Graduation plan review (110–114)

| Req. | Who | What |
| --- | --- | --- |
| 110 | Advisor / Coordinator | View submitted graduation plans and their statuses. An Advisor sees only the plans they created and submitted (including ones the Coordinator rejected back to them). A Coordinator sees every submitted and accepted plan. Private drafts are never visible to anyone but their creating Advisor. |
| 111 | Coordinator | Filter submitted plans by status (`Submitted`, `Accepted`), Advisor and submission date (from / through, UTC days). Filters combine with each other and with search. |
| 112 | Coordinator | Search by student ID, Advisor name or GUC email (Advisor's or student's). Case-insensitive, partial match. |
| 113 | Coordinator | Accept or reject a `Submitted` plan with a required response note. Acceptance also requires confirming that the student can finish within one year. |
| 114 | Advising Student | View their accepted graduation plan. Nothing is shown until the Coordinator accepts. |

## Rules enforced by the server

- **Statuses.** `Draft`, then `Submitted`, then `Accepted`. A rejection puts the plan back to `Draft` and adds a `Rejected` entry to `decisionHistory`. Lists show such a plan as **Rejected** (returned to draft) to its Advisor only.
- **Hidden drafts.** If a Coordinator, another Advisor or a student asks for a plan they can't see, the server returns 404, not 403, so it doesn't even reveal that a private draft exists.
- **Accepting a plan requires all of the following:**
  - `confirmOneYear: true`.
  - Every planned term falls within one year (the next Winter, Spring and Summer terms).
  - Any exit-exam request on the plan is `Approved` and belongs to the same student.
- **Rejecting a plan** only needs a response note, so the Coordinator can return any plan for correction.
- **One decision per plan.** Decisions are atomic: if two arrive at the same time, only one succeeds and the other gets a 409. An already accepted plan can't be decided again.
- **Read-only plans.** `PUT /api/graduation-plans/:id` now accepts only the creating Advisor's `Draft` plans. Submitted and accepted plans can't be edited.
- **Notifications** (`graduation_plan_decided`): the Advisor is notified of every decision, and the student is notified only when their plan is accepted.

## API (`/api/graduation-plans`, authentication required)

| Method | Path | Roles | Purpose |
| --- | --- | --- | --- |
| GET | `/` | advisor, coordinator | Scoped list. Query: `status`, `advisor`, `from`, `to`, `date`, `search`, `page` (50 per page) |
| GET | `/my` | advising_student | The latest accepted plan, or `{ "graduationPlan": null }` |
| GET | `/:id` | advisor, coordinator, advising_student | Plan details, subject to the visibility rules above |
| PATCH | `/:id/decision` | coordinator | `{ "decision": "Accepted" \| "Rejected", "responseNote": "...", "confirmOneYear": true }` |

## Test data

```bash
npm run seed              # base users, students, courses, terms
npm run seed:graduation   # graduation plans for 64-10001 … 64-10005 (safe to re-run)
```

Each plan is created for the student's **currently assigned advisor**. The script prints which advisor that is. On the shared team database, that's Noha Hamid for 64-10001 and 64-10004, Sara Mohamed for 64-10002 and 64-10003, and Yasmine Khaled for 64-10005.

| Plan | Student | State | Use it to test |
| --- | --- | --- | --- |
| A | 64-10001 | Submitted today | Accepting a plan. Fares can then see it (114). |
| B | 64-10001 | Private draft | Must never show up for the Coordinator or other Advisors. |
| C | 64-10002 | Submitted 3 days ago, approved exit exam | Can be accepted. Good for testing a rejection. |
| D | 64-10003 | Accepted | The student can see it immediately. Abdullah's account is inactive on the shared database, so he can't log in there. |
| E | 64-10004 | Submitted, spans 4 terms | Acceptance blocked by the one-year rule. |
| F | 64-10005 | Submitted, pending exit exam | Acceptance blocked by the exit exam. |

All seeded passwords are `Password123!`.

## Automated test

```bash
npm run test:graduation:db
```

This starts its own temporary MongoDB and never touches your database. It covers every rule above, including concurrent decisions.
