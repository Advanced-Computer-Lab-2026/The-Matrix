# The Matrix — Sprint 3 live demo guide

Use alongside `The_Matrix_Sprint3_Bonus_Features.pptx` and `Sprint3_Presenter_Script.md`. Source: `backend/SPRINT3_DEMO_READINESS.md`, 12 December 2026.

Allow **1–2 minutes per feature**, plus about 6 minutes of narration. Rehearse with separate student and staff browser profiles, pre-opened pages, and isolated demonstration data. Creating accounts, publishing periods, booking appointments and changing statuses are demonstration actions to prepare later; creating this presentation did not modify application source or any database.

## Before presenting

- Use authorized demonstration accounts on a rehearsed local/test deployment. Never display passwords, tokens, environment files or connection strings.
- Confirm that backend/frontend connectivity, transaction-capable MongoDB and the required feature indexes work on that deployment.
- Keep the appointment backend running. Scheduled jobs must be enabled for automatic completion; `APPLICATION_PROTECTED_TESTING=true` disables those jobs and email.
- Decide beforehand whether to show mocked email-test evidence or a separately rehearsed mailbox. SMTP configuration passed local format checks; real authentication and delivery were not tested. Do not trigger outreach to real students during a rehearsal.
- Prepare future-dated opportunities/events and appointments. Synthetic screenshots may contain 2090/2091 dates; explain that these are test fixtures, not university dates.
- For Summer, label the policy as a demonstration profile. The slides show a synthetic test profile; neither it nor the checked-in temporary QA limits are official regulations. Graduation urgency remains unavailable.
- Confirm the five items against the official Sprint 1/Sprint 2 sheet before claiming their formal bonus classification; that full sheet was unavailable to the repository audit.

Screenshot panels in the deck are actual captures of the implemented React frontend with synthetic data. Back on Track and the Summer demand panel were captured using mocked API responses without a backend or database. Other screenshots come from the verified isolated test runs. They are an honest fallback if the demo deployment is unavailable, not proof that the shared deployment works. The existing frontend's Linear wordmark is retained in captures; the deck uses The Matrix project name.

## 1. Academic Advising Appointment Booking — 90 seconds

**Log in as:** an active advisor in the advising system and a student assigned to that advisor. Both student roles can participate with an eligible assignment.

**Prepare:** recurring office hours with a free future slot; one additional appointment that will finish during the presentation; a second student only if showing contention. Keep the worker enabled. Use a processed schedule if demonstrating class conflicts.

| Time | Role / page | Action | Expected result |
| --- | --- | --- | --- |
| 0:00–0:20 | Advisor → Advising appointments → Set availability | Show a recurring office-hours entry and its 20-minute duration. | Real future slots are generated. |
| 0:20–0:45 | Student → Advising appointments | Select a slot, enter a reason, confirm. | Immediate Confirmed booking; no approval step. |
| 0:45–1:10 | Advisor → calendar → meeting details | Attempt cancellation without a reason, then provide one. | Empty reason is blocked; future confirmed meeting becomes Cancelled. |
| 1:10–1:30 | Student → appointment history | Open the cancelled meeting and its reason. | Reason remains visible. Explain mocked confirmation/cancellation/reminder evidence. |

**Return later:** show the different prepared appointment changing to Completed after the first clock minute following its end: 08:20 end → 08:21 completion. Do not wait 20 minutes live or change the system clock. Completion works without a website being open; restart catch-up and cancelled-meeting exclusion have automated coverage. Completed means elapsed time, not attendance.

**Email wording:** “Both-party booking and eligible 24-hour reminder queues, student cancellation messages, retries and duplicate prevention passed mocked tests. Real delivery still needs rehearsal.” Last-minute bookings do not get a 24-hour reminder. SMTP does not guarantee exactly-once delivery through every crash scenario.

**Fallback:** show the two appointment screenshots on slide 3 and cite the worker/concurrency test evidence. Do not simulate a delivered email.

## 2. Back on Track — 90 seconds

**Log in as:** a student and their case advisor; coordinator is optional for the monitoring preview.

**Prepare:** a pending support offer or open case; a student history satisfying an existing rule if showing monitoring; a private check-in and two plan steps. If recording attendance, use a meeting that has already ended and belongs to the case.

| Time | Role / page | Action | Expected result |
| --- | --- | --- | --- |
| 0:00–0:20 | Student → Back on Track | Open a prepared support offer and accept. Point out Decline and Remind me later. | Acceptance opens/uses the student's support case with the intended advisor. |
| 0:20–0:40 | Student → private check-in | Select an academic difficulty and save. | The check-in is retained for the authorized case workflow. |
| 0:40–1:05 | Case advisor → Back on Track → case → plan | Show the assessment and add/review a study step. | The student has a concrete support plan. |
| 1:05–1:30 | Student → plan | Change one step to In progress or Done. | Progress and recovery activity update. |

**Optional replacement:** coordinator → Back on Track → Academic monitoring → Preview monitoring. Show the rule-based signal summary without confirming an outreach run. Preview does not send email. Do not spend the whole live slot waiting for provider calls.

**Accuracy:** risk detection is rule-based, not AI prediction. Gemini optionally writes email text and has a template fallback. A higher numeric GUC GPA is worse. Recovery material is role/ownership protected; private meeting-note text is visible only to its author. Appointments reuse Feature 1 and are not a sixth feature.

**Fallback:** use slide 4's actual React capture and explain that it uses mocked synthetic data.

## 3. Campus Opportunities — 90 seconds

**Log in as:** an eligible student and a coordinator (administrators can also manage recruitment).

**Prepare:** an Open Junior TA opportunity with a future deadline, application questions and matching recorded course completion/grade/GPA/semester. A prepared application can shorten role switching. Have an interview time/location ready. For warnings, prepare an active term with teaching dates and a processed timetable.

| Time | Role / page | Action | Expected result |
| --- | --- | --- | --- |
| 0:00–0:20 | Student → Campus Opportunities | Open the prepared role and its academic eligibility checks. | Criteria reflect the stored record; backend enforces them again on submission. |
| 0:20–0:45 | Student → Apply now → My applications | Answer required questions and submit. | One application is saved; duplicate applications are prevented. |
| 0:45–1:10 | Coordinator → opportunity → applicants | Review the application and invite to a future interview. | Time, duration, location and decision are saved; student receives an in-app update. |
| 1:10–1:30 | Student → My applications | Confirm attendance or request rescheduling. | Response and history update. |

**Accuracy:** Open is the existing publication state. Junior TA and usher roles count as one recruitment feature. Timetable compatibility may be Unknown when data is missing; a warning is not a claim that every conflicting application is automatically blocked. Do not invent grade thresholds.

**Fallback:** use slide 5 and the existing isolated browser/API verification. External calendar behavior used a fake local provider, not live Google certification.

## 4. Campus Events — 90 seconds

**Log in as:** coordinator and student. Advisors can optionally demonstrate the Everyone audience.

**Prepare:** a future Draft event with a valid small PNG/JPEG/WebP poster, venue or meeting link, organizer, dates and appropriate audience. Have a safe external registration URL. Use a separate prepared event for archive/cancellation if preserving the main display matters.

| Time | Role / page | Action | Expected result |
| --- | --- | --- | --- |
| 0:00–0:20 | Coordinator → Events → Manage | Show the draft and publish it. | Published event becomes visible to the correct audience; drafts were hidden from students. |
| 0:20–0:45 | Student → Events | Open it, inspect the poster, save a favorite. | Favorite indicator updates. |
| 0:45–1:05 | Student → Favorites | Refresh, then remove the favorite and refresh again. | Saving and removal persist. |
| 1:05–1:30 | Coordinator → event management; student → event | Cancel the event and reload the student view. | Cancelled status is visible; archiving hides ordinary discovery. |

**External link:** point to or open Register if time permits. State clearly that it opens the organizer's external page; there is no claimed internal event booking, tickets or attendance system.

**Fallback:** slide 6 shows the implemented React event feed with synthetic test records, including real poster rendering.

## 5. Summer Course Petitions — 120 seconds

**Log in as:** student and coordinator. An administrator is needed only if continuing to ordinary official-offering publication.

**Prepare:** a Summer term; an outstanding eligible course; prerequisite records; an explicitly labeled demo policy; required Summer collections/indexes; one course to approve and one to reject. To stay within two minutes, prepare isolated periods at submission, confirmation and review/final stages, and clearly announce switching between them. Alternatively use the existing QA clock only in an explicitly isolated rehearsal process. Do not bypass production windows or change real university policy.

| Time | Role / page | Action | Expected result |
| --- | --- | --- | --- |
| 0:00–0:25 | Student → Summer requests, submission-stage period | Select eligible courses, show the allowance, acknowledge intent and submit. | Saved requests reflect eligibility and configured limits; this is not registration. |
| 0:25–0:45 | Coordinator → Student requests | Show Initial, Active and Confirmed eligible counts. Open Courses and decisions to show proposed details. | Demand buckets remain distinct; unconfirmed interest is not counted as confirmed eligible demand. |
| 0:45–1:05 | Student → prepared confirmation-stage period | Review proposed details, confirm one request or decline another. | Confirmation records intention; unknown details stay provisional. Review confirmation choices remains available within the window. |
| 1:05–1:35 | Coordinator → prepared Under review period → Courses and decisions | Approve a course and reject another with a reason, then finalize after all included courses are decided. | Backend enforces the state machine, deadlines and required decisions. |
| 1:35–2:00 | Coordinator → finalized course / Student requests / Activity history | Transfer an approved course, show Draft linked and final demand evidence. | One unpublished offering draft is linked; snapshots/history remain visible. |

**Full lifecycle:** Draft → Requests open → Requests closed → Confirmation open → Under review → Finalized → transfer into an unpublished offering draft. Transfer is an action after finalization, not a new petition state. The administrator retains official offering publication authority. Retry does not duplicate the draft; published offerings are protected.

**Required wording:** “These are demonstration credit limits, not official regulations. Graduation urgency is unavailable because accepted plans do not prove graduation delay or future course availability. Approval does not register students or charge fees.”

**Fallback:** show slide 7, explain its synthetic data, and use the verified full-lifecycle browser-run evidence. Do not manufacture a phase transition during the presentation.

## Technical evidence and final handoff

On slide 8, report the documented runs separately:

- Backend default: **362 passed**, **14 opt-in suites skipped**, zero failures.
- Frontend: **107 passed**, zero failures.
- Selected isolated database/API run: **88 passed**, zero failures; do not add these to the default numbers as a total of unique tests.
- Production build, syntax checks and whitespace checks passed. Existing bundle/dependency warnings remain.
- Appointment/recovery browser checks used mocked APIs; opportunities/events/summer also used authenticated APIs and disposable MongoDB.

Say: “This is automated verification with isolated data. Rehearsing the actual deployment and real email delivery is separate.” No production data or real email was used in those tests. The screenshots and final presentation are not a new test run and do not change the report's counts.

Before slide 9, return briefly to the prepared elapsed appointment if its Completed status is ready. End with university value and invite questions; do not claim measured gains in grades, efficiency, recruitment outcomes or graduation rates.
