# The Matrix — Sprint 3 presenter script

Source: `backend/SPRINT3_DEMO_READINESS.md`, 12 December 2026. Nine slides. Allow about 6 minutes of narration plus 8–9 minutes for live demonstrations. The same script and accuracy cues are embedded in the PowerPoint speaker notes.

All screenshot panels are real captures of the implemented React frontend using synthetic test data. Some captures use mocked API responses and others come from disposable-database browser tests. They are not fictional UI, live deployment evidence, or a claim of real provider delivery.

## Slide 1 — The Matrix: Sprint 3 Bonus Features

**Timing:** 20 seconds

Today we are presenting five additional workflows in The Matrix, our university scheduling system for Advanced Computer Lab. They connect advising, academic recovery, campus recruitment, events and summer course planning. We will focus on what users can actually do, then show the evidence behind those workflows.

**Presenter cues and accuracy notes**

Open on the title slide. Use The Matrix project name; existing frontend screenshots retain their current Linear wordmark. No team member names have been invented. The cover campus photograph is the existing website asset frontend/public/sign-in-campus.webp, converted to PNG without changing its content.

## Slide 2 — Five features. One connected campus.

**Timing:** 35 seconds

These five features address different needs. Appointments make advisors easier to reach. Back on Track turns academic warning signs into a recovery plan. Campus Opportunities supports recruitment and interviews. Events helps students discover and save activities. Summer Petitions gives coordinators structured demand before creating official offerings. Each is one complete feature; reminders, favorites and individual job types are supporting capabilities.

**Presenter cues and accuracy notes**

Treat the features as five candidates selected by the team. The original complete Sprint 1/Sprint 2 requirements document was unavailable during the audit; confirm their bonus classification with the official sheet. Do not present Google timetable synchronization, standard payments, graduation plans or mandatory scheduling as additional bonuses.

## Slide 3 — Academic Advising Appointment Booking

**Timing:** 40 seconds, then a 90-second live demo

Students should not need a chain of emails just to find a time with their advisor. Advisors publish recurring office hours and appointment durations. Students choose an available slot and receive immediate confirmation, while the backend prevents competing bookings from reserving the same time. An advisor must give a reason when cancelling. A background worker completes appointments on the first clock minute after the scheduled end: an eight-twenty finish becomes Completed at eight-twenty-one. This helps the university coordinate advising with less manual administration.

**Presenter cues and accuracy notes**

Roles: normal/advising students with an eligible advisor assignment, and advisors. DEMO: publish availability; book as a student; show advisor view; cancel with a required reason. Prepare a different appointment ending during the presentation for automatic completion. The worker runs without a website being open and catches overdue confirmed meetings after restart. Cancelled meetings are excluded. Completion indicates elapsed time, not attendance. Confirmation emails are queued for both parties, cancellations for the student, and reminders for eligible bookings 24 hours before start. Late bookings receive no 24-hour reminder. Mocked email tests passed; real SMTP authentication/delivery was NOT verified and needs separate rehearsal. Do not promise exactly-once provider delivery. Screenshots are the actual React UI from prior synthetic tests: appointments-advisor.png and appointments-confirmation.png.

## Slide 4 — Back on Track

**Timing:** 40 seconds, then a 90-second live demo

A timetable alone cannot resolve academic difficulties. Back on Track identifies warning signs using the existing academic rules, then offers students a choice of support. Students can accept, decline or defer, complete a private check-in, and follow a plan created by their case advisor. They can update each step and see progress. The value is a practical path from an academic concern to an action the student can take.

**Presenter cues and accuracy notes**

Roles: both student roles, advisors, coordinators and administrators. DEMO: open a prepared offer, accept, show the private check-in, add or review a plan as the case advisor, then update progress as the student. Rule-based signals include GPA deterioration meeting both thresholds, latest-term failed courses, and cumulative GPA near probation. Higher GPA numbers are worse on the GUC scale. Do NOT call this AI prediction. Gemini optionally writes outreach text; detection remains rule-based and a template is available if Gemini is unavailable. No real Gemini or email service was contacted during verification. Student/case-advisor ownership controls protect recovery material; private meeting-note text is visible only to its author. Appointments are reused from Feature 1 and are not counted twice. Screenshot back-on-track-react.png was captured from the unchanged real React component using synthetic mocked API responses, with no backend or database.

## Slide 5 — Campus Opportunities

**Timing:** 35 seconds, then a 90-second live demo

Students can discover Junior TA and event-usher roles in the same portal. Configured academic criteria are checked by the backend when a student applies. Staff review the answers, invite students to interviews, and record decisions. Students can confirm their interview or request another time and track the history. This gives the university a traceable recruitment workflow instead of scattered forms and messages.

**Presenter cues and accuracy notes**

Roles: normal/advising students; coordinators and administrators manage recruitment. DEMO: choose a prepared Junior TA opportunity, show eligibility, submit, review as coordinator, schedule an interview, then confirm or request rescheduling as the student. Open is the existing published job state; do not invent a separate publish state. Saved jobs and both job types belong to this one feature. Duplicate applications are prevented. Eligibility uses the actual configured course completion, grade, GPA and semester criteria; do not invent thresholds. Timetable checks warn about clashes when a processed schedule and teaching dates are available, otherwise report Unknown. Do not claim clash warnings always block applications. The screenshot opportunities.png is actual authenticated React UI from disposable database browser tests with synthetic data; the screenshot itself correctly shows unavailable timetable compatibility for its example.

## Slide 6 — Campus Events

**Timing:** 35 seconds, then a 90-second live demo

Campus events become easier to discover when the university publishes them in one place. Coordinators create drafts, choose an audience, add a poster and publish the event. Students browse the appropriate events and save personal favorites that persist after refreshing. Cancellation and archiving keep the information current. Registration links connect students to the organizer’s external destination.

**Presenter cues and accuracy notes**

Roles: coordinators/administrators publish; both student roles browse/save; advisors can view events addressed to everyone. DEMO: show a prepared draft as coordinator, publish it, save it as a student, refresh Favorites, then show cancellation. Draft and archived events remain hidden from ordinary students. Posters accept supported validated formats. The Register action opens an external URL. No internal booking, tickets, capacity reservation or event-attendance system is claimed. Event publishing/discovery is distinct from the job application workflow even though events may link to usher jobs. events.png is actual React UI from isolated synthetic database browser testing.

## Slide 7 — Summer Course Petitions

**Timing:** 45 seconds, then a 120-second live demo

Summer planning begins before an official course offering exists. Students request eligible courses within the configured allowance and confirm their interest after reviewing proposed details. Coordinators see confirmed eligible demand, review the evidence, approve or reject courses and transfer approved courses into unpublished offering drafts. Final snapshots and activity history keep decisions traceable. This supports better-informed summer planning while keeping official registration separate.

**Presenter cues and accuracy notes**

Roles: both student roles and coordinators; administrators retain ordinary offering completion/publication authority. DEMO: use prepared isolated periods to show submission, confirmation, review/decision and draft transfer within two minutes. The complete state machine is Draft → Requests open → Requests closed → Confirmation open → Under review → Finalized. Transfer happens only after finalization. Backend deadlines still apply; do not skip windows. Use pre-staged periods or the existing QA clock only in an explicitly isolated rehearsal process. Credit-hour profiles are demonstration/QA settings, NOT official university regulations. The screenshot uses a synthetic 5/3-hour test profile; the checked-in temporary QA profile uses different demonstration limits. Neither should be quoted as official. Graduation urgency is explicitly unavailable because accepted plans do not prove graduation delay or future course availability. Approval neither enrolls students nor charges fees. summer-demand-react.png is the actual unchanged coordinator component with mocked synthetic final-state responses; summer-outcomes-mobile.png comes from the previously verified disposable-database browser run.

## Slide 8 — Built on MERN. Checked at every layer.

**Timing:** 60 seconds

The frontend is React, the API uses Express and Node.js, and MongoDB stores the workflows. Authentication and ownership checks protect role-specific actions. Transactions protect appointment bookings and summer changes. Notifications and background jobs support follow-up and appointment completion. The reported regression results are 362 backend tests passed, 107 frontend tests passed and 88 selected isolated database/API checks passed. Fourteen opt-in backend suites were skipped in the default run. The production build passed, and browser testing covered all five features at the levels documented in our report.

**Presenter cues and accuracy notes**

Verification source: backend/SPRINT3_DEMO_READINESS.md, dated 12 December 2026. Backend default: 376 total, 362 passed, 14 skipped, zero failures. Frontend: 107 passed, zero failures. Selected isolated database/API run: 88 passed, zero failures, zero skipped; it includes four suites that are opt-in in the default run, so these counts are different test runs and are NOT a single count of unique tests. Other opt-in suites were not run. Appointment/recovery browser checks used mocked APIs; opportunities/events/summer also had real authenticated APIs and disposable MongoDB browser checks. Mocked email, fake external calendar provider and synthetic data are automated evidence, not live-provider or deployment certification. SMTP format validation is not authentication/delivery verification. Existing bundle-size and dependency-directive build warnings remain. No production data or real email was used.

## Slide 9 — Less friction. More student progress.

**Timing:** 30 seconds

These features extend the value around university scheduling: easier access to advisors, structured recovery support, clearer campus recruitment, better event discovery and evidence for summer planning. They reuse the existing roles and architecture while adding useful workflows students and staff can demonstrate. Our implementation is backed by automated checks, with deployment and real email rehearsal kept as explicit final presentation steps. Thank you; we are ready to show the workflows and discuss the design.

**Presenter cues and accuracy notes**

Close with user value rather than a list of technical components. Invite questions. Do not claim measured reductions in administration, improved grades, recruitment success rates or graduation outcomes; those impacts have not been measured. The five items remain subject to the official bonus-scope comparison noted in the verification report. If asked about readiness: tested in isolation, with actual-deployment rehearsal and real email delivery still separate. No official summer credit policy or graduation-urgency calculation is claimed.
