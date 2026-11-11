# Schedule activity history (123–126)

| Req. | Who | What |
| --- | --- | --- |
| 123 | Coordinator / Administrator | View the automatically recorded history of advising schedule **processing** and **reopening**. There are two places to view it: the **Schedule activity** page in the top menu (all advising students) and the **Schedule activity** tab inside an advising student's details (that student only). |
| 124 | Coordinator / Administrator | Filter by action type (`Processed` / `Reopened`) and by a date range (from / through, UTC days, both ends inclusive). |
| 125 | Coordinator / Administrator | Search by student ID or by the staff member's name or GUC email. Partial matches work and case is ignored. |
| 126 | Coordinator / Administrator | **Export CSV** downloads every entry matching the current filters and search, across all pages, not just the 50 shown on one page. |

## How entries are recorded

You never add entries by hand. When an Advisor or Coordinator processes or reopens an advising schedule (`PATCH /api/student-schedules/:studentId/status`), the same database transaction also saves a `ScheduleActivity` entry. It stores:
- the student
- the action
- the new schedule version
- the staff member's full name, GUC email and role, as they were at that moment
- the date and time
- the reopening reason (for reopenings)

This recording already existed. The new code only reads it. Normal students' standard-group assignments are not part of this history.

Each entry shows the student ID, action, schedule version (and term), staff full name, GUC email and role, date and time, and the reopening reason when there is one.

## API (`/api/schedule-activities`, coordinator and administrator only)

| Method | Path | Query parameters |
| --- | --- | --- |
| GET | `/` | `student` (student ID or Mongo ID), `action`, `from`, `to` (YYYY-MM-DD), `search`, `page` (50 per page) |
| GET | `/export` | Same filters. Returns a CSV attachment, up to 10,000 rows. |

The CSV opens correctly in Excel (UTF-8 with BOM). Every cell is quoted. A cell that starts with `=`, `+`, `-` or `@` gets a leading `'`, so Excel can't run it as a formula.

## Test data

```bash
npm run seed:activity
```

This adds 2–4 sample entries per advising student. The entries have fixed IDs, so re-running it replaces only its own entries. They point at placeholder schedule IDs, so they never change a student's displayed workflow status, and their **Term** column is empty. Real entries, created by processing or reopening a schedule, show the term.

## Automated test

```bash
npm run test:activity:db
```

This starts its own temporary MongoDB. It covers access control, automatic recording through a real reopen, the per-student and global views, every filter and search field, and the CSV content.
