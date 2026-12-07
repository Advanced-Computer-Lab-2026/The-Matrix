# Summer feature: standard startup

Summer is now enabled by `config/summerFeature.json` during the normal `server.js` bootstrap. No separate QA backend or output-directory files are required. Existing port, database credentials, frontend integration, authentication and ordinary job/schema initialization defaults are unchanged.

No shared database was connected to or modified during this integration. No setup/seed script ran, no period was recreated and no environment file was edited. The prepared shared period remains outside the test harness: `55943345cace08ba17d9c028`. Its last verified state was DRAFT; this integration deliberately did not probe or update it.

## Start normally

Backend terminal:

```powershell
cd C:\Users\hossa\Desktop\The-Matrix\backend
npm run dev
```

`npm start` also works. Frontend terminal:

```powershell
cd C:\Users\hossa\Desktop\The-Matrix\frontend
npm run dev
```

Use the Vite URL printed in the terminal, normally http://localhost:5173. The frontend's existing default proxy targets backend port 5001. No required local configuration edits. If you previously set `SUMMER_REQUESTS_ENABLED=false` or an alternate `SUMMER_APPROVED_POLICIES_FILE` in your shell, remove that override or select the intended configuration before starting.

Do not run the old QA launcher simultaneously. Normal startup uses real server time. A leftover `SUMMER_QA_CONFIG_FILE` alone no longer enables clock controls. Explicit clock opt-in additionally requires `SUMMER_QA_CLOCK_ENABLED=true` and is rejected when `NODE_ENV=production`; neither is enabled by standard configuration.

## Configuration

- `config/summerFeature.json`: enables Summer and selects the temporary project testing policy file. An explicit `SUMMER_REQUESTS_ENABLED=false` override still disables the feature.
- `config/summerTestingPolicies.json`: the approved temporary 10-hour good-standing / 6-hour probation profile, both student types, remaining-major requirements, completed-course restrictions, conditional current prerequisites and final revalidation. Its reference explicitly says temporary QA only, not university regulations. This profile matches the one saved in the prepared Draft.
- `config/summerPolicies.json`: the separate institutional registry remains unchanged. Replace/select an institution-approved policy before real operational use; the testing profile is not an official regulation.
- `SUMMER_APPROVED_POLICIES_FILE`: optional explicit policy-file override, still supported.
- `APPLICATION_PROTECTED_TESTING=true`: optional standard-startup protection that disables automatic collection/index creation, general jobs and external email for that process. It is **off by default** and is not a blanket authorization/write guard for interactive actions. Leave it unset for ordinary application behavior. Because it disables the scheduler, it also pauses automatic Summer notification dispatch.
- Existing `SCHEDULED_JOBS_DISABLED` behavior is preserved. Advising, probation, financial, swap and other jobs are not permanently disabled. Normal startup may perform their usual writes, so shared-database startup was not used for verification.

The prepared period's persisted five-student audience remains enforced regardless of launch mode. Unrelated students cannot see or request that period or receive its Summer notifications. Other Summer periods without that audience are not restricted to these five accounts.

## Test through the frontend

Use existing known passwords; none was reset or disclosed.

1. Log in as coordinator **mariam.abdelrahman@guc.edu.eg**. Open Requests → Summer requests and select period `55943345cace08ba17d9c028`. Do not create another period.
2. Select the profile labeled **USER-APPROVED TEMPORARY QA ONLY**. Configure submission opening now/recently, a submission deadline several minutes ahead, confirmation opening after that deadline and confirmation closing later. Enter ISO timestamps with `Z` or an explicit timezone offset; the interface displays Cairo time. Save while Draft. Real time must reach each window—normal operation has no clock shortcuts.
3. Generate candidates; verify COMM401, CSEN202, MATH401, CSEN403, CSEN603 and DMET601. Review inclusion/exclusion and include the courses needed below. Publish to Requests open. Inclusion, policy and deadlines then lock.
4. Log in as **Abdullah**: `abdullah.reda@student.guc.edu.eg`, ID **61-10003**. His existing failed CSEN202 (6h) + MATH401 (4h) reaches exactly 10 hours. Retry a request: count/hours must not increase. A further course must fail the load check. CSEN403 must be excluded because prerequisite CSEN202 is not completed. Exercise ranking and withdrawal before the deadline.
5. Log in as **Hana**: `hana.abdelhalim@student.guc.edu.eg`, ID **61-10002**. COMM401 (6h) reaches her probation limit. Adding a 4-hour course must fail. CSEN603 is wrong-major; DMET601 and CSEN403 can instead be tested as eligible individual choices.
6. Log in as **Fares**: `fares.abdelgawad@student.guc.edu.eg`, ID **61-10001**. CSEN403 and CSEN603 are eligible; completed CSEN202 is blocked. Fares and Hana can both request CSEN403 for shared demand (Hana must first free enough requested hours).
7. Log in as **Amr**: `amr.obaia@student.guc.edu.eg`, ID **61-10004**, or **Eman**: `eman.abdelbary@student.guc.edu.eg`, ID **61-10005**. COMM401 is conditional because MATH103 is current. Its request may be recorded, but confirmation/final demand requires a recorded pass. Do not modify grades to make this test pass.
8. Before confirmation starts, enter proposed sessions/fees/dates as available. After the real submission deadline, coordinator advances to Requests closed; after confirmation opening, advance to Confirmation open. Students reload, review the proposed details, confirm/decline existing requests and leave one unanswered. New requests must fail during confirmation.
9. After confirmation closes, coordinator advances to Under review. Inspect counts and preference distributions: only confirmed academically eligible students count. Reject a course with a reason and approve another; all included courses need decisions before finalization.
10. Finalize and inspect student notifications. The existing scheduler dispatches queued Summer notices on its startup run (about 15 seconds) and hourly afterward; delivery is not guaranteed immediately after a manual action. Unrelated students must receive none for this period.
11. Transfer an approved course other than COMM401 to an unpublished offering draft. Retry to verify no duplicate. COMM401's existing published offering must remain unchanged. Administrator **omar.elsherif@guc.edu.eg** retains the ordinary offering workflow.

## Actual verification

- **79 targeted backend cases passed**, zero failed: configuration, policies, concurrency/security, persisted audiences, notifications and the real `server.js` startup against a disposable replica set.
- The startup harness used a synthetic copy of the prepared period ID in its own local database. It verified coordinator Draft access, temporary profile selection, real-time configuration/publication, authorized student participation, duplicate prevention, existing profile authentication, unchanged student records, outsider rejection and disabled QA clock controls. It did not test the shared database or real passwords.
- **82 frontend tests passed**, zero failed; production build passed with existing dependency/chunk warnings.
- Full default backend regression: **300 passed, 2 failed, 11 skipped** (313 total). The two failures are the previously confirmed unrelated bachelor-project error-wording and slot-change UI-wording assertions. Do not interpret the targeted passes as all legacy tests being green.

Logs: `output/summer-standard-startup-tests.log`, `summer-standard-frontend-tests.log`, `summer-standard-build.log`, `summer-standard-regression.log`.

Files changed for this integration: `server.js`, new `config/summerFeature.json`, new `config/summerTestingPolicies.json`, new `services/summerConfiguration.js`, `services/summerPolicyRegistry.js`, `services/summerQa.js`, optional legacy `scripts/startSummerQa.cjs`, new `tests/summerConfiguration.test.js`, new `tests/summerStandardStartup.database.test.js`, `tests/summerRequests.database.test.js`, and this document. No existing database model, connection configuration, package script, frontend source or environment file changed in this integration. No commit/push/merge was performed.
