# Notification fixes

Refunds and deferred-charge cancellations notify the owning student after the transaction commits. Coordinator reversal alerts cover closed requests, orphaned charges, and late duplicate gateway payments; repeated checks use the existing notification deduplication keys. Rejected graduation plans retain their existing advisor-only visibility.

The hourly scheduler now runs probation warnings and financial-reversal reconciliation, independently of the deadline reminders and swap-expiry jobs. `SCHEDULED_JOBS_DISABLED=true` continues to disable background jobs.

## Probation history

Only consecutive **Winter and Spring** terms count toward the two-semester warning. Summer cannot add a semester; a confirmed recovery breaks a probation run. Missing history does not count as probation.

`StudentTermStanding` stores one GPA/standing observation per student and academic term. The job records the active term's current GPA (probation begins at 3.7) and uses saved observations for earlier terms. Existing students need **verified historical standings** before the job can establish an existing two-term run. Current GPA alone cannot establish their previous term's status. Historical imports should use the real student and term IDs, GPA, standing, observation date, and `source: historical_import`.

`ProbationWarning` records delivery attempts and one warning per probation run, with a delivery lock and retries after SMTP failure. As with SMTP generally, a process crash after acceptance but before the delivery record is saved can cause a retry; exactly-once email delivery is not guaranteed.

The inbox and bell share unread state, refresh every 30 seconds while visible, and refresh on focus. Switching accounts clears the displayed inbox and discards late responses from the previous account.

Validation uses mocked email and temporary or in-memory databases. No historical records were invented or written to the project database, and no real warning emails were sent.
