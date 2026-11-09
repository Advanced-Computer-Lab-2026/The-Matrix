# Requirement 60: bachelor project

Assigned active Advisors and Coordinators open an advising student's **Bachelor Project** tab, select an existing Winter or Spring term, then add the project. The tab shares requirement 59's eligibility calculation, including its explicit unknown result when academic data is missing. Unknown and ineligible results both block adding the project. Administrators retain read-only schedule access.

The project is an optional `Schedule.bachelorProject` object containing `season`, `addedBy`, and `addedAt`. It belongs to the schedule's term; no catalogue course, offering, teaching groups, or unspecified project credit hours are invented. Existing schedules need no migration. Adding a project creates a Draft or preserves the current Draft's course selections. Reviewed/processed schedules must be reopened first. Version and student policy revision checks prevent stale saves and duplicate concurrent additions.

Use **Edit companion courses** to open the existing shared draft editor in the selected project term. The same server eligibility calculation still enforces published term offerings, major/semester progression, completed courses, prerequisites, mandatory-first selection, and approved mandatory removals. Project rules additionally allow at most four companions: two core courses and two humanities. The workbook defines humanities as German courses, Seminar, Introduction to Management, and Project Management, regardless of those courses' catalogue type. Other huma courses and electives are excluded.

Companion selections may be saved as incomplete, student-hidden proposals without assigned groups. All companion hours are extra hours, even below the usual standard allowance. The assigned Advisor requests their full course hours through the existing Extra-Hours tab; the Coordinator approves using the existing request workflow. Repeated/new rates remain EGP 1,000/800 per hour. Existing total-hour ceilings and probation restrictions remain enforced. Probation students may take an eligible project alone, but cannot add companions.

Approval alone does not activate companions. Teaching-group assignment, student review/confirmation, and processing require full-course approval plus `Paid` or `Deferred to Next Installment` settlement. For approved project requests, the student's existing Extra-hours request details expose installment confirmation through the existing settlement-choice endpoint. Partial paid approvals, failed/cancelled/refunded settlements and client-supplied flags cannot bypass the checks. Removal approval recalculates project companion totals and preserves project metadata. An eligible project alone can complete review and processing without teaching groups.

## API

Under `/api/student-schedules`, authenticated Advisor/Coordinator routes accept university or MongoDB student IDs:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/:studentId/bachelor-project?termId=...` | Eligibility, missing information, companion counts, settlement state, `version`, `policyVersion`, `canAdd` |
| POST | `/:studentId/bachelor-project` | Add with `{termId, season, version, policyVersion}` from GET |

The existing advising-draft, slot, review, confirmation, processing, and extra-hours endpoints remain the editing and approval paths.

## Verification

`node --test tests/*.test.js` runs offline policy/regression tests. `npm run test:member3:db` includes the opt-in project suite; it creates its own disposable MongoDB replica set and never reads `.env` or `MONGO_URI`. An installed binary can be supplied with `MONGOMS_SYSTEM_BINARY`; otherwise mongodb-memory-server downloads its test binary. No Atlas seeding, index creation, migration, or test writes are needed.

Frontend checks: `node --test src/member3.test.mjs src/offeringForm.test.mjs` and `npm run build` from `frontend`.

## Teammate dependency

This implementation consumes the existing extra-hours approval/settlement records. The branch contains a settlement-choice endpoint, including installment deferral, but wallet/gateway payment execution, real deferred-charge creation, receipts, and reversals remain the financial workflow owner's work. Tests use the existing deferral endpoint and simulate persisted payment-provider results on the isolated database; they do not claim to execute a real wallet or gateway payment.
