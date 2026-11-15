# Requirement 70 — View eligible courses

Open **Advising students → View student → Draft**, select a term and use **Eligible course offering**. The existing selector displays all academically eligible, unselected offerings, with mandatory courses first. Other courses remain visible while mandatory selection is pending. The Add course action still enforces mandatory-first selection, credit-hour approvals and bachelor-project companion limits. Reviewed schedules allow viewing the selector without editing the saved schedule.

## Shared eligibility

`advisingDraft.courseIssues` remains the single academic eligibility calculation for the selector response and direct draft saves. It checks recorded completion, course prerequisites, course season, course major, the major-specific curriculum semester (falling back to the shared semester), and published offerings for the selected term with the correct major and semester. Missing progression data does not establish eligibility. Existing mandatory retake progression behavior is preserved.

Completed results are scoped to the selected academic term. Future completions cannot exclude a course or satisfy a prerequisite. Completion records with missing academic-term information are not treated as proof; affected courses are excluded with an explanation. The shared Requirement 61/63 mandatory helper uses the same scoped records so future completions cannot silently waive mandatory selection. Missing course references no longer crash the eligibility response.

`eligibilitySummary` reports catalogue/published/eligible totals and exclusion reasons. It reuses the same `courseIssues` result and evaluates catalogue courses without a published offering using that function. Counts can overlap because a course may fail multiple checks. Frontend code uses these server results and does not calculate academic eligibility independently. There is no pagination limit or teaching-group requirement on the eligibility query; an incomplete draft may select an eligible offering without slots.

## Read-only sample-data findings

Winter 2026/2027 has 22 published offerings. The five existing sample advising students (61-10001 through 61-10005) had zero additional nonmandatory eligible offerings at the time of the read-only audit. Their eligible offerings were mandatory or already selected. Other offerings were excluded by completed results, prerequisites, curriculum progression, season and/or offering major/semester restrictions. Some mandatory courses also lack a published eligible offering. These data conditions are surfaced rather than bypassed; no sample or live academic data was changed to populate the list.

## Verification

- `node --test tests/eligibleCourses.test.js`: shared view/save results, every exclusion, curriculum overrides, missing metadata, future/current results, makeup completion, missing publications and orphan course references.
- `MATRIX_OPEN_DRAFT_DB_TEST=1 node --test tests/openDraft.database.test.js`: authenticated HTTP view/save parity, 32 eligible offerings returned without pagination, incomplete offerings, selected-term isolation, missing/future academic data, and Requirement 62/63 persistence regressions.
- Member 4 removal/concurrency and Requirement 60 bachelor-project integration suites on temporary local MongoDB replica sets.
- Frontend selector visibility, mandatory-first addition, companion limits and empty-list explanations in `src/member3.test.mjs`; production build.

Database tests create their own temporary databases and never load `.env` or connect to Atlas. The live-data audit performs raw reads and authenticated GET requests only. No migrations, seeds, commits or pushes were performed.
