# Requirement 74 — Save and continue editing an incomplete draft

**Roles:** assigned active Advisor or Coordinator. **Original dependencies:** Requirements 26 and 61. The original sheet adds no further comments.

Use **Advising students → View student → Draft**, select the academic term, select any courses/teaching groups that can currently be selected, and choose **Create open draft** or **Save draft**. Return to the same student and term to retrieve and continue the saved work. Drafts can be empty, contain only some mandatory courses, have courses without assigned groups, or contain part of a multi-session group. Preferences are optional.

The existing shared draft service already uses `requireComplete: false` for draft saves. Missing mandatory courses and incomplete group selections are returned as completion reminders and do not require review/processing. Final completion checks still block sending incomplete work for review or processing. Eligibility, mandatory-first selection/removal protections, approved-hour limits, valid slot references, clashes, capacity, access/deadlines and concurrency checks remain in place.

Saving uses the existing GET/PUT `/api/students/:studentId/advising-draft` endpoints, Schedule model and transactional seat refresh. The same document retains its selections and advances its version when edited. Saving retains status Draft and does not create processing history. No new persistence path or final-validation prerequisite was introduced.

The UI now explicitly explains saving partial work. It restores selections only from a successful response matching the selected student and term. Loading or failed requests no longer replace local selections with an empty array; stale responses for another student or term cannot hydrate the editor.

## Verification

- Isolated `openDraft.database.test.js` Requirement 74 scenarios save one lecture of a multi-meeting lecture group while another mandatory course is missing, verify the document through an independent MongoDB client, retrieve it with a new staff session, continue editing as Coordinator/Advisor and check exact offering/slot IDs, version, status, occupancy and single-document persistence.
- Incomplete review/processing is rejected without changing the saved draft or creating processing history, and saving/editing remains possible afterward.
- Empty drafts and eligible offerings with no teaching groups save without preferences or processing.
- Existing role, deadline, stale edit, concurrent save, approved removal and bachelor-project suites protect shared behavior.
- Frontend tests verify exact partial selection restoration, empty drafts, mismatched student/term responses and incomplete-save guidance; production build.

All database writes for verification use temporary local test databases, never the team's Atlas database. No commits or pushes.
