# Back on Track (Sprint 3 extra feature)

Advisor support for struggling students. The AI monitor or an advisor offers support; if the
student accepts, an academic advisor meets them, records what is getting in the way and builds a
study plan with them. The full scenarios (UC-1 to UC-19) are in the team's use-case doc.

## Who supports the student

- **Advising student:** their own assigned advisor (if active and in the advising system).
- **Normal student**, or an advising student whose advisor is unavailable: the active advisor in
  the advising system with the fewest open Back on Track cases.
- An **Administrator** can change a student's Back on Track advisor under
  **Back on Track → Student assignments**. That also opens a case if the student has none.

No new role and no new accounts: everything runs on the existing advisors.

## Meetings

Meetings use **Advising appointments**. The booking link in Back on Track opens the current
case advisor's availability. Standard appointment booking still prefers the academic advisor
and falls back to the case advisor when necessary. Existing bookings stay with their original
advisor after reassignment. The advisor records attendance after the meeting ends, and both
the student and advisor see progress based on recorded attendance.

Students can defer an offer for one week and receive an in-app reminder, or decline it.
Advisors can edit plan steps, set optional deadlines and change the order of the plan.
Students without an open case or pending offer can request support directly. Those requests
use the existing advisor assignment rules. The student dashboard includes a recent-activity timeline for the
current or most recent case. The timeline does not include private meeting notes.

## Setup

Add to your private `backend/.env` (never commit it):

```
# Google AI Studio key. Leave empty to always use the built-in email template.
GEMINI_API_KEY=
# Optional, defaults to gemini-3.5-flash
GEMINI_MODEL=
# Optional second model to try when the first is busy
GEMINI_FALLBACK_MODEL=
# Optional pause between warning emails, to stay under the free-tier rate limit (default 1500 ms)
BACK_ON_TRACK_EMAIL_DELAY_MS=
```

Warning emails go through the existing `utils/sendEmail.js`, so the SMTP settings from
`EMAIL_SETUP.md` are needed for real delivery. Without them the in-app offer still appears.

## Demo data

The demo seed creates **no users**. It adds the support catalog (entries ending in "(demo)") and,
for every active advisor that has no office hours yet, Sunday and Tuesday 12:00–14:00 office hours
for the next 4 weeks (30-minute slots, location "Advisor's office (Back on Track demo)").

```
node seed/backOnTrackDemo.js            # add (safe to run again)
node seed/backOnTrackDemo.js --remove   # remove only what it added; booked meetings are kept
```

It writes to the database in `MONGO_URI`, so on the shared Atlas database everyone sees it.

Demo: log in as an Administrator or Coordinator, open **Back on Track → AI monitor** and run it.
Preview the run in **Academic monitoring**, then confirm to send offers and emails. Previewing
does not contact students or advisors. Confirmed runs recheck the previewed candidates and
record their progress and results in run history.

## How the AI monitor decides (UC-4)

A student is flagged if any one is true (GUC scale: higher is worse):

1. **Slipping:** the latest term GPA is at least 15% **and** at least 0.3 points worse than the
   average of their earlier terms.
2. **Failed course** last term (a makeup pass in the same term cancels it).
3. **Close to probation:** cumulative GPA 3.30 or worse.

Each student gets at most one AI offer per term. Students who already have a case are not
emailed; their case advisor is notified instead. Gemini only receives grades, course codes and the
reasons above, never a name, ID or email; if Gemini fails, a template is used.

## Academic only

The check-in options and the advisor's assessment (root causes) are academic only, for example
course material, study habits, time management, credit load, exams, language or choice of major.

## Privacy

Check-in answers, the assessment and the plan are returned only to the student and their current
case advisor. Meeting notes are returned only to the advisor who wrote them, so a new advisor
after a reassignment does not see the old advisor's notes. Coordinators and Administrators get the
case status, the advisor's name, case loads and anonymous counts (1–2 shown as "fewer than 3").
This is enforced in `controllers/backOnTrackController.js`.

## Pages

| Role | Page |
| --- | --- |
| Students | **Back on Track**: offer, journey steps, private check-in, plan, path back to normal status |
| Advisor | **Back on Track**: my cases → case (overview, meetings, plan, close); student record → *Back on track* tab (offer support, clear transfer) |
| Coordinator | **Back on Track**: overview statistics, AI monitor, advisors' case loads, catalog (read-only) |
| Administrator | Same as Coordinator, plus editing the catalog and changing a student's Back on Track advisor |

## API

All routes are under `/api/back-on-track` (see `routes/backOnTrackRoutes.js`).

## Tests

```
node --test tests/backOnTrackRules.test.js   # rules, path tracker, Gemini writer (no database)
npm run test:backontrack:db                  # end to end on a temporary MongoDB replica set (never your real database)
```
