# Requirement 62: create an open draft

From the existing student directory, an assigned active Advisor or a Coordinator opens the student's **Draft** tab and selects an existing academic term. When no saved schedule exists, the editor displays **No saved draft** and **Create open draft**. Creation can leave courses and teaching groups empty; missing mandatory courses or required groups remain validation issues to resolve before review, not barriers to saving an open draft. After creation the action becomes **Save draft**.

The editor shows the selected term's latest submitted preferences, priority order, course context, note, and last update time. With no preferences it explicitly says that creation and editing remain available. Draft creation never writes or fabricates preference records. The Bachelor Project tab does not contain the scheduling-preferences section.

The implementation reuses `GET/PUT /api/students/:studentId/advising-draft`, the existing student and term models, the shared draft policy, seat handling, and Member 4's add/remove workflows. No new schedule model or parallel persistence path is introduced. GET previews the editor without creating a record. PUT takes `{term, courses, version, policyVersion}` and creates or updates the same term-specific schedule as **Draft**. The response retains its HTTP 200 status and adds `created: true/false` plus a matching message. Reloading GET restores the saved selections and current preferences.

Assigned-advisor access, enrollment status, advising deadlines, optimistic versions, policy revisions and transactions still apply. Students and Administrators cannot create/edit drafts. Reviewed/processed schedules must be reopened through the existing workflow. Concurrent creation or stale saves return HTTP 409 instead of overwriting a schedule. Incomplete drafts remain hidden from the student.

## Verification

Run `node --test tests/*.test.js` for backend policy/regression tests, and `npm run test:member3:db` for isolated database/API scenarios including requirement 62. The latter creates disposable local MongoDB processes and never reads `.env` or `MONGO_URI`. Set `MONGOMS_SYSTEM_BINARY` to an installed `mongod` to avoid a binary download.

From `frontend`, run `node --test src/member3.test.mjs src/offeringForm.test.mjs` and `npm run build`.

Requirement 62 database checks cover empty creation without preferences, latest preference retrieval, persistence/reopening/editing, missing mandatory courses, role/ownership restrictions, terms, deadlines, reviewed schedules, concurrent creation and stale edits. Member 4 and bachelor-project database suites verify the shared-service integrations remain functional. No team Atlas data is seeded or migrated.
