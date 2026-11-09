# Requirement 73 — View credit hours while building a schedule

The existing **Advising students → View student → Draft** editor now has a **Credit hours** panel showing:

- **Selected:** the credit hours of the selected courses, including mandatory courses.
- **Allowed:** the currently usable allowance for the selected courses, including only matching approved extra hours that are Paid or Deferred to Next Installment, subject to the existing total ceiling and probation policy.
- **Extra:** selected hours above the base allowance. Under Requirement 60, all bachelor-project companion hours are extra.
- **Remaining:** allowed minus selected, with a minimum of zero. An explicit warning shows any uncovered selected hours separately.

The base allowance and approved/settled extra hours applied are shown separately. Extra hours needed are never labelled as approved. Pending/rejected/withdrawn requests, approval awaiting settlement, failed/cancelled/refunded payments, other-term approvals and approvals for unrelated courses do not activate hours. A bachelor-project companion requires full-course settlement; a partial settlement does not activate its hours.

## Calculation and refresh

`advisingDraft.calculateCreditHours` is shared by backend read totals and the existing save validation. GET responses include fresh `creditHours` derived from saved course references, current catalogue hours and current approvals; cached Schedule totals are not trusted or modified by GET. `savedCourseDetails` keeps hours counted when a saved offering is no longer published. Missing course hours produce an explicit unavailable message rather than a fabricated zero.

Frontend display arithmetic uses course hours and the backend's filtered approved-hour metadata. It updates immediately after local selection/removal, and reloads the current policy and saved selections when the term changes, the Draft tab is reopened, a draft is saved, or **Reload draft and approvals** is used. This reload restores saved selections. External approval changes are reflected on the next reload; there is no background polling or automatic replacement of unsaved edits.

## Verification

- Backend unit tests in `tests/draftCreditHours.test.js`: all totals, additions/removals, approval and settlement statuses, course matching, duplicate approval records, probation bands, ceilings, companion settlement and stale/unavailable saved data.
- Isolated HTTP tests in `tests/openDraft.database.test.js`: saved selection/catalogue changes, unpublished offerings, missing courses, stale cached totals, approval transitions, term isolation and probation. Reads are verified not to write cached totals.
- Existing Member 4 mandatory removal/concurrency and Requirement 60 bachelor-project database suites.
- Frontend tests in `src/member3.test.mjs`: labelled totals, changing selections, explicit unapproved/uncovered hours, saved unavailable offerings, project companions and cross-stack arithmetic parity; production build.

Only temporary local test databases were written. No Atlas writes, seeds, migrations, commits or pushes.
