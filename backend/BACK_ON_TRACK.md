# Back on Track (Sprint 3 extra feature)

Counseling support for struggling students. A student-success counselor finds out why a
student is struggling and connects them with the right help. The full scenarios (UC-1 to
UC-19) are in the team's use-case doc.

## Setup

Add to your private `backend/.env` (never commit it):

```
# Google AI Studio key. Leave empty to always use the built-in email template.
GEMINI_API_KEY=
# Optional, defaults to gemini-3.5-flash
GEMINI_MODEL=
# Optional pause between warning emails, to stay under the free-tier rate limit (default 1500 ms)
BACK_ON_TRACK_EMAIL_DELAY_MS=
```

Warning emails go through the existing `utils/sendEmail.js`, so the SMTP settings from
`EMAIL_SETUP.md` are needed for real delivery. Without them the in-app offer still appears.

## Demo data

After the normal seed:

```
node seed/backOnTrackDemo.js            # create (re-running replaces it)
node seed/backOnTrackDemo.js --remove   # delete everything it created
```

All demo passwords are `Password123!`:

| Account | Role |
| --- | --- |
| nour.elsayed@guc.edu.eg | Counselor |
| hany.fouad@guc.edu.eg | Counselor |
| omar.backontrack@student.guc.edu.eg | Advising student 99-81001 (grades fell, probation, advisor Ahmed Hassan) |
| mona.backontrack@student.guc.edu.eg | Normal student 99-81002 (failed a course) |

Then log in as an Administrator or Coordinator, open **Back on Track** and click
**Run AI monitoring now**.

## How the AI monitor decides (UC-4)

A student is flagged if any one is true (GUC scale: higher is worse):

1. **Slipping:** the latest term GPA is at least 15% **and** at least 0.3 points worse than the
   average of their earlier terms.
2. **Failed course** last term (a makeup pass in the same term cancels it).
3. **Close to probation:** cumulative GPA 3.30 or worse.

Each student gets at most one AI offer per term. Students who already have a counselor are not
emailed; their counselor is notified instead. Gemini only receives grades, course codes and the
reasons above, never a name, ID or email; if Gemini fails, a template is used.

## Privacy

Check-in answers, the root cause and the support plan are returned only to the student and their
current counselor. Session notes are returned only to the counselor who wrote them. Advisors,
Coordinators and Administrators get referral statuses, counselor recommendations and anonymous
counts (below 3 shown as "fewer than 3"). This is enforced in `controllers/backOnTrackController.js`.

## API

All routes are under `/api/back-on-track` (see `routes/backOnTrackRoutes.js`).

## Tests

```
node --test tests/backOnTrackRules.test.js   # rules, path tracker, Gemini writer (no database)
npm run test:backontrack:db                  # end to end on a temporary MongoDB (never your real database)
```
