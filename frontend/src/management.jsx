import React, { useEffect, useId, useState } from "react";
import { Box, Button, CircularProgress, Stack, Typography } from "@mui/material";
import {
  OfferingChoices, OfferingDialog,
  OfferingError, OfferingField, OfferingNotice, OfferingSelect, OfferingStatus,
  OfferingTable,
} from "./offeringUi.jsx";
import {
  ActionIconButton,
  Badge,
  Confirm,
  DetailScreen,
  Empty,
  ErrorBox,
  Field,
  FilterBar,
  Loading,
  Modal,
  Notice,
  Panel,
  Pagination,
  Select,
  Table,
  date,
  idOf,
  pretty,
  useDetailSelection,
  useResource,
} from "./components.jsx";
import { PageTitle } from "./App.jsx";
import { DAYS, termsFrom, useTerms } from "./students.jsx";
import { offeringPayload, slotPayload, remainingCapacity } from "./offeringForm.js";
import { TEACHING_PERIODS, teachingPeriodForSlot } from "./scheduleDays.js";
import { OfferingDuplication } from "./OfferingDuplication.jsx";
import { FinancialRecordsManagement } from "./FinancialRecordsManagement.jsx";
import { PendingWorkDashboard } from "./PendingWorkDashboard.jsx";
function Choices({ label, options, value, onChange }) {
  return (
    <fieldset className="choices">
      <legend>{label}</legend>
      {options.map((o) => {
        const key = typeof o === "string" ? o : o.value;
        return (
          <label key={key}>
            <input
              type="checkbox"
              checked={value.includes(key)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...value, key]
                    : value.filter((v) => v !== key),
                )
              }
            />
            {typeof o === "string" ? o : o.label}
          </label>
        );
      })}
    </fieldset>
  );
}
function Editor({ title, description, onClose, onSave, children, valid = true, backLabel }) {
  const formId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function save(event) {
    event.preventDefault();
    if (busy || !valid) return;
    setBusy(true);
    setError(null);
    try {
      await onSave();
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const saveButton = <Button type="submit" form={formId} variant="contained" loading={busy} disabled={!valid}>
    {backLabel ? "Save offering" : "Save"}
  </Button>;
  const errorMessage = error && <ErrorBox error={error} />;
  const form = <form id={formId} onSubmit={save}>
    {children}
    {!backLabel && errorMessage}
  </form>;

  if (backLabel) {
    return <div className="offering-editor">
      <DetailScreen title={title} backLabel={backLabel} onBack={onClose} busy={busy}>
        <PageTitle title={title} description={description} />
        {form}
        <div className="form-actions offering-editor-actions">{errorMessage}{saveButton}</div>
      </DetailScreen>
    </div>;
  }

  return <Modal title={title} onClose={onClose} busy={busy} actions={<>
    <Button type="button" disabled={busy} onClick={onClose}>Cancel</Button>
    {saveButton}
  </>}>
    {form}
  </Modal>;
}

const courseBlank = {
  code: "",
  name: "",
  creditHours: 3,
  courseType: "core",
  faculty: "engineering",
  majors: ["CSEN"],
  recommendedSemester: 1,
  offeringSeasons: ["Winter"],
  prerequisites: [],
};

export function Courses({ ctx }) {
  const r = useResource((signal) => ctx.api("/courses", { signal }), [ctx.api]);
  const courses = r.data?.data || [];
  const [search, setSearch] = useState("");
  const [coursePage, setCoursePage] = useState(1);
  const coursePageSize = 10;
  useEffect(() => { setCoursePage(1); }, [search]);
  const [editing, setEditing] = useState(null);
  const [details, setDetails] = useState(null);
  const [remove, setRemove] = useState(null);
  const [csv, setCsv] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvError, setCsvError] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const filtered = courses.filter((c) =>
    `${c.code} ${c.name}`.toLowerCase().includes(search.toLowerCase()),
  );
  const currentCoursePage = Math.min(coursePage, Math.max(1, Math.ceil(filtered.length / coursePageSize)));
  const visibleCourses = filtered.slice((currentCoursePage - 1) * coursePageSize, currentCoursePage * coursePageSize);
  return (
    <div className="course-catalogue">
      <PageTitle
        title="Course catalogue"
        description="Select a course name to view its details. Use the row actions to edit or delete it."
        action={
          <div className="catalogue-main-actions">
          <Button variant="outlined" type="button" aria-haspopup="dialog" onClick={() => setImportOpen(true)}>
            Import CSV
          </Button>
          <Button variant="contained" type="button"
            startIcon={<span aria-hidden="true">+</span>}
            onClick={() => setEditing({ ...courseBlank })}
          >
            Add course
          </Button>
          </div>
        }
      />
      <ErrorBox error={r.error} retry={r.reload} />
      <FilterBar label="Course catalogue filters" activeCount={Number(Boolean(search.trim()))} onClear={() => setSearch("")}>
      <Field label="Search by course code or name">
        <input
          type="search"
          placeholder="For example, CSEN701 or Embedded System Architecture"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </Field>
      </FilterBar>
      {!r.loading && <p className="catalogue-result-count" role="status">
        <strong>{filtered.length} {filtered.length === 1 ? "course" : "courses"}</strong>
        {filtered.length > 0 && <span>Showing {(currentCoursePage - 1) * coursePageSize + 1}–{Math.min(currentCoursePage * coursePageSize, filtered.length)}</span>}
      </p>}
      {r.loading ? (
        <Loading />
      ) : (
        <section aria-label="Course catalogue results">
          <Table label="Course catalogue"
            rows={visibleCourses} paginate={false} onOpenRow={setDetails}
            columns={[
              {
                label: "Course",
                render: (c) => (
                  <button
                    className="student-link"
                    aria-haspopup="dialog"
                    onClick={() => setDetails(c)}
                  >
                    <b>{c.code}</b>
                    <small>{c.name}</small>
                  </button>
                ),
              },
              { label: "Credits", key: "creditHours" },
              { label: "Type", render: (c) => <span className="catalogue-course-type">{pretty(c.courseType)}</span> },
              { label: "Major", render: (c) => (c.majors || []).join(", ") },
              {
                label: "Semester",
                render: (c) => c.recommendedSemester || "See details",
              },
              {
                label: "Season",
                render: (c) => (c.offeringSeasons || []).join(", "),
              },
              {
                label: "Actions",
                render: (c) => (
                  <div className="inline-actions">
                    <ActionIconButton icon="edit" label={`Edit course ${c.code}`} size="small" aria-haspopup="dialog"
                      onClick={() => setEditing({
                        ...c,
                        prerequisites: (c.prerequisites || []).map(idOf),
                      })} />
                    <ActionIconButton icon="delete" label={`Delete course ${c.code}`}
                      size="small" color="error" aria-haspopup="dialog" onClick={() => setRemove(c)} />
                  </div>
                ),
              },
            ]}
            empty={search ? "No courses match your search. Try another course code or name." : "Add your first course to the catalogue."}
          />
          <Pagination page={currentCoursePage} total={filtered.length} pageSize={coursePageSize}
            onPageChange={setCoursePage} noun="courses" />
        </section>
      )}
      {importOpen && <Modal title="Import courses from CSV" className="catalogue-import-dialog" busy={csvBusy} onClose={() => setImportOpen(false)}>
        <div className="catalogue-import-content">
        <p>
          Import new courses or update existing course codes. Invalid rows
          prevent the import.
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setCsvBusy(true);
            setCsvError(null);
            setImportResult(null);
            try {
              const body = new FormData();
              body.append("file", csv);
              const result = await ctx.api("/courses/import/csv", {
                method: "POST",
                body,
              });
              setImportResult(result);
              r.reload();
              ctx.notify("CSV import completed.");
            } catch (e) {
              setCsvError(e);
            } finally {
              setCsvBusy(false);
            }
          }}
        >
          <Field
            label="Course CSV file"
            hint="Required columns: code, name, creditHours, courseType, faculty, majors, recommendedSemester, offeringSeasons, prerequisites. Use | between multiple values."
          >
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                setCsv(e.target.files[0] || null);
                setCsvError(null);
                setImportResult(null);
              }}
            />
          </Field>
          <ErrorBox error={csvError} />
          {importResult && (
            <Notice kind="success">
              {importResult.message} · {importResult.importedCount ?? 0} rows
              imported.
            </Notice>
          )}
          {ctx.demo && (
            <small>
              Sign in to import courses.
            </small>
          )}
          <div className="catalogue-import-actions">
          <Button component="a" variant="outlined" href="/course-import-example.csv" download>
            Download example CSV
          </Button>
          <Button variant="contained" type="submit" disabled={!csv || csvBusy || !!ctx.demo}>
            {csvBusy ? "Validating and importing…" : "Validate and import"}
          </Button>
          </div>
        </form>
        </div>
      </Modal>}
      {editing && (
        <CourseEditor
          record={editing}
          courses={courses}
          onClose={() => setEditing(null)}
          onSave={async (body) => {
            await ctx.api("/courses" + (editing._id ? "/" + editing._id : ""), {
              method: editing._id ? "PUT" : "POST",
              body,
            });
            r.reload();
            ctx.notify("Course saved.");
          }}
        />
      )}
      {details && (
        <Modal
          title={details.code + " · " + details.name}
          onClose={() => setDetails(null)}
        >
          <div className="detail-grid">
            {[
              ["Credit hours", details.creditHours],
              ["Type", pretty(details.courseType)],
              ["Faculty", details.faculty],
              ["Major", (details.majors || []).join(", ")],
              [
                "Semester",
                details.recommendedSemester ||
                  JSON.stringify(details.recommendedSemestersByMajor),
              ],
              ["Offering seasons", (details.offeringSeasons || []).join(", ")],
              [
                "Prerequisites",
                (details.prerequisites || [])
                  .map((p) =>
                    typeof p === "object"
                      ? p.code
                      : courses.find((c) => c._id === p)?.code || p,
                  )
                  .join(", ") || "None",
              ],
            ].map(([l, v]) => (
              <div key={l}>
                <small>{l}</small>
                <b>{v}</b>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {remove && (
        <Confirm
          title="Delete course?"
          confirmLabel="Delete course"
          text={`Delete ${remove.code} from the course catalogue?`}
          onClose={() => setRemove(null)}
          onConfirm={async () => {
            await ctx.api("/courses/" + remove._id, { method: "DELETE" });
            r.reload();
            ctx.notify("Course deleted.");
          }}
        />
      )}
    </div>
  );
}
function CourseEditor({ record, courses, onClose, onSave }) {
  const [c, setC] = useState({ ...courseBlank, ...record });
  const set = (k, v) => setC({ ...c, [k]: v });
  return (
    <Editor
      title={record._id ? "Edit course" : "Add course"}
      onClose={onClose}
      valid={c.majors.length > 0 && c.offeringSeasons.length > 0}
      onSave={() => {
        const { _id, createdAt, updatedAt, __v, prerequisiteCodes, ...body } =
          c;
        return onSave({
          ...body,
          creditHours: Number(c.creditHours),
          recommendedSemester: Number(c.recommendedSemester),
          prerequisites: c.prerequisites.map(idOf),
        });
      }}
    >
      <div className="form-grid">
        <Field label="Course code">
          <input
            required
            value={c.code}
            onChange={(e) => set("code", e.target.value.toUpperCase())}
          />
        </Field>
        <Field label="Course name">
          <input
            required
            value={c.name}
            onChange={(e) => set("name", e.target.value)}
          />
        </Field>
        <Field label="Credit hours">
          <input
            type="number"
            min="0"
            required
            value={c.creditHours}
            onChange={(e) => set("creditHours", e.target.value)}
          />
        </Field>
        <Select
          label="Course type"
          required
          value={c.courseType}
          onChange={(v) => set("courseType", v)}
          options={["core", "elective", "huma"]}
        />
        <Field label="Recommended semester">
          <input
            type="number"
            min="1"
            max="10"
            required
            value={c.recommendedSemester || 1}
            onChange={(e) => set("recommendedSemester", e.target.value)}
          />
        </Field>
        <Field label="Faculty">
          <input value="Engineering" readOnly />
        </Field>
      </div>
      <Choices
        label="Majors"
        options={["CSEN", "DMET"]}
        value={c.majors}
        onChange={(v) => set("majors", v)}
      />
      <Choices
        label="Offering seasons"
        options={["Winter", "Spring", "Summer"]}
        value={c.offeringSeasons}
        onChange={(v) => set("offeringSeasons", v)}
      />
      <Choices
        label="Prerequisites"
        options={courses
          .filter((x) => x._id !== c._id)
          .map((x) => ({ value: x._id, label: x.code }))}
        value={c.prerequisites.map(idOf)}
        onChange={(v) => set("prerequisites", v)}
      />
    </Editor>
  );
}

const blankSlot = (type = "lecture") => ({
  type,
  groupNumber: "1",
  day: "Sunday",
  startTime: "",
  endTime: "",
  room: "",
  maximumCapacity: 40,
});
function SlotFields({ slot, onChange }) {
  return (
    <div className="form-grid">
      <OfferingSelect
        label="Group type"
        value={slot.type}
        onChange={(v) => onChange({ ...slot, type: v })}
        required
        options={["lecture", "tutorial", "lab"]}
      />
      <OfferingField label="Group number">
        <input
          required
          value={slot.groupNumber}
          onChange={(e) => onChange({ ...slot, groupNumber: e.target.value })}
        />
      </OfferingField>
      <OfferingSelect
        label="Day"
        value={slot.day}
        onChange={(v) => onChange({ ...slot, day: v })}
        required
        options={DAYS}
      />
      <OfferingField label="Room">
        <input required value={slot.room}
          onChange={(e) => onChange({ ...slot, room: e.target.value })} />
      </OfferingField>
      <OfferingSelect label="Teaching period" required
        value={String(teachingPeriodForSlot(slot)?.number || "")}
        onChange={value => {
          const period = TEACHING_PERIODS.find(period => String(period.number) === value);
          onChange({ ...slot, startTime: period?.start || "", endTime: period?.end || "" });
        }}
        options={TEACHING_PERIODS.map(period => ({ value: String(period.number), label: `Slot ${period.number} · ${period.start}–${period.end}` }))}
      />
      <OfferingField label="Maximum capacity">
        <input
          type="number"
          step="1"
          min={Math.max(1, slot.assignedStudentCount || 0)}
          required
          value={slot.maximumCapacity}
          onChange={(e) =>
            onChange({ ...slot, maximumCapacity: Number(e.target.value) })
          }
        />
      </OfferingField>
      {slot._id && <dl className="offering-slot-capacity">
        <div><dt>Assigned students</dt><dd>{slot.assignedStudentCount || 0}</dd></div>
        <div><dt>Remaining capacity</dt><dd>{Math.max(0, Number(slot.maximumCapacity || 0) - Number(slot.assignedStudentCount || 0))}</dd></div>
      </dl>}
    </div>
  );
}
function teachingSlotColumns(actions) {
  return [
    { label: "Session", render: slot => <>
      {`${pretty(slot.type)} · Group ${slot.groupNumber}`}
      <small className="offering-slot-mobile">{slot.assignedStudentCount || 0} assigned · {remainingCapacity(slot)} of {slot.maximumCapacity} seats available</small>
    </> },
    { label: "Day and time", render: slot => <>
      {slot.day}<small>{slot.startTime}–{slot.endTime}</small>
      <small className="offering-slot-mobile">{slot.room}</small>
    </> },
    { label: "Room", key: "room", hideOnMobile: true },
    { label: "Maximum capacity", key: "maximumCapacity", hideOnMobile: true },
    { label: "Assigned students", render: slot => slot.assignedStudentCount || 0, hideOnMobile: true },
    { label: "Remaining capacity", render: remainingCapacity, hideOnMobile: true },
    ...(actions ? [{ label: "Actions", render: actions }] : []),
  ];
}
export function Offerings({ ctx }) {
  const r = useResource(
    (signal) => ctx.api("/course-offerings", { signal }),
    [ctx.api],
  );
  const cr = useResource(
    (signal) => ctx.api("/courses", { signal }),
    [ctx.api],
  );
  const courses = cr.data?.data || [];
  const offerings = r.data?.offerings || [];
  const termResource = useTerms(ctx);
  const terms = termResource.terms;
  const [filter, setFilter] = useState("");
  const [offeringPage, setOfferingPage] = useState(1);
  const offeringPageSize = 10;
  const filteredOfferings = offerings
    .filter(o => !filter || idOf(o.term) === filter)
    .sort((a, b) => Number(Boolean(b.isPublished)) - Number(Boolean(a.isPublished)));
  const currentOfferingPage = Math.min(offeringPage, Math.max(1, Math.ceil(filteredOfferings.length / offeringPageSize)));
  const visibleOfferings = filteredOfferings.slice((currentOfferingPage - 1) * offeringPageSize, currentOfferingPage * offeringPageSize);
  useEffect(() => { setOfferingPage(1); }, [filter]);
  const [editing, setEditing] = useDetailSelection(null);
  const [duplicating, setDuplicating] = useState(false);
  const [selectedDetail, setDetail] = useState(null);
  const detailResource = useResource(
    (signal) => selectedDetail
      ? ctx.api(`/course-offerings/${selectedDetail._id}`, { signal })
      : Promise.resolve(null),
    [ctx.api, selectedDetail?._id],
  );
  const loadedDetail = detailResource.data?.offering || detailResource.data;
  const detail = selectedDetail && (loadedDetail?._id === selectedDetail._id ? loadedDetail : selectedDetail);
  const [slotEdit, setSlotEdit] = useState(null);
  const [remove, setRemove] = useState(null);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState("");
  const [publicationMessage, setPublicationMessage] = useState("");
  return (
    <Box className="offering-list-page" sx={{ color: "text.primary" }}>
      <div hidden={Boolean(editing)}>
      <PageTitle
        title="Course offerings"
        description="Filter offerings by academic term. Select an offering row to view its details."
        action={
          <Stack className="offering-list-toolbar" direction={{ xs: "column", sm: "row" }} spacing={1}>
            {ctx.role === "administrator" && <Button
              variant="outlined"
              onClick={() => setDuplicating(true)}
              disabled={duplicating}
            >
              Duplicate offerings from previous term
            </Button>}
            <Button
              variant="contained"
              onClick={() =>
                setEditing({
                  course: "",
                  term: filter,
                  instructors: [{ name: "", email: "" }],
                  eligibleMajors: ["CSEN"],
                  eligibleSemesters: [1],
                  slots: [blankSlot()],
                })
              }
            >
              Create offering
            </Button>
          </Stack>
        }
      />
      <OfferingError error={r.error || cr.error || termResource.error || error} retry={() => { r.reload(); cr.reload(); termResource.reload(); }} />
      {publicationMessage && <OfferingNotice severity="success">{publicationMessage}</OfferingNotice>}
      <FilterBar label="Course offering filters" activeCount={Number(Boolean(filter))} onClear={() => setFilter("")}>
        <OfferingSelect
          label="Academic term"
          empty="All terms"
          value={filter}
          onChange={setFilter}
          options={terms.map((t) => ({
            value: t._id,
            label: t.season + " " + t.academicYear,
          }))}
        />
      </FilterBar>
      {r.loading ? (
        <Stack direction="row" spacing={1.5} alignItems="center" role="status" sx={{ py: 3 }}>
          <CircularProgress size={20} aria-hidden="true" />
          <span>Loading course offerings…</span>
        </Stack>
      ) : (
        <>
          <OfferingTable label="Course offerings"
            rows={visibleOfferings} paginate={false} onOpenRow={setDetail}
            columns={[
              {
                label: "Course",
                render: (o) => (
                  <Box>
                    <Button variant="text" className="offering-course-link" disableRipple aria-label={`View details for ${o.course?.code}: ${o.course?.name}`} sx={{ display: "block", textAlign: "left", p: 0, whiteSpace: "normal", "&:hover": { backgroundColor: "transparent" }, "& small": { display: "block", color: "text.secondary" } }} onClick={() => setDetail(o)}>
                      <b>{o.course?.code}</b>
                      <small>{o.course?.name}</small>
                    </Button>
                    <Box sx={{ display: { xs: "block", md: "none" }, mt: 1 }}>
                      <Typography variant="caption" component="div">{o.term?.season} {o.term?.academicYear}</Typography>
                      <Typography variant="caption" component="div" sx={{ mb: 0.5 }}>
                        {(o.eligibleMajors || []).join(", ")} · Sem {(o.eligibleSemesters || []).join(", ")}
                      </Typography>
                      <OfferingStatus>{o.isPublished ? "Published" : "Draft"}</OfferingStatus>
                    </Box>
                  </Box>
                ),
              },
              {
                label: "Term",
                hideOnMobile: true,
                render: (o) =>
                  `${o.term?.season || ""} ${o.term?.academicYear || ""}`,
              },
              {
                label: "Eligible",
                hideOnMobile: true,
                render: (o) =>
                  `${(o.eligibleMajors || []).join(", ")} · Sem ${(o.eligibleSemesters || []).join(", ")}`,
              },
              {
                label: "Publication",
                hideOnMobile: true,
                render: (o) => (
                  <OfferingStatus>{o.isPublished ? "Published" : "Draft"}</OfferingStatus>
                ),
              },
              {
                label: "Actions",
                render: (o) => (
                  <div className="offering-row-actions">
                    <Button
                      size="small"
                      variant={o.isPublished ? "outlined" : "contained"}
                      disabled={pending === o._id}
                      onClick={async () => {
                        setPublicationMessage("");
                        setPending(o._id);
                        setError(null);
                        try {
                          await ctx.api(
                            `/course-offerings/${o._id}/publication`,
                            {
                              method: "PATCH",
                              body: { isPublished: !o.isPublished },
                            },
                          );
                          r.reload();
                          setDetail(null);
                          setPublicationMessage(o.isPublished ? "Offering unpublished. It is now a draft." : "Offering published and available for scheduling.");
                        } catch (e) {
                          setError(e);
                        } finally {
                          setPending("");
                        }
                      }}
                    >
                      {pending === o._id ? "Updating…" : o.isPublished ? "Unpublish" : "Publish"}
                    </Button>
                    <ActionIconButton icon="edit" label={o.course?.code ? `Edit offering ${o.course.code}` : "Edit offering"}
                      size="small" onClick={() => setEditing(o)} />
                    <ActionIconButton icon="delete" label={o.course?.code ? `Delete offering ${o.course.code}` : "Delete offering"}
                      size="small" color="error" aria-haspopup="dialog"
                      onClick={() => setRemove({ offering: o })} />
                  </div>
                ),
              },
            ]}
            empty={filter ? "No offerings for this term. Choose another term or create an offering." : "No course offerings yet. Select Create offering to get started."}
          />
          <Pagination page={currentOfferingPage} total={filteredOfferings.length}
            pageSize={offeringPageSize} onPageChange={setOfferingPage} noun="offerings" />
        </>
      )}
      </div>
      {duplicating && <OfferingDuplication
        ctx={ctx}
        terms={terms}
        onClose={() => setDuplicating(false)}
        onComplete={(target) => { setFilter(target); r.reload(); }}
        onReview={(offering) => {
          setDuplicating(false);
          setDetail(offering);
          detailResource.reload();
        }}
      />}
      {editing && (
        <OfferingEditor
          record={editing}
          courses={courses}
          terms={terms}
          onEditSlot={(slot) => setSlotEdit({ offering: editing, slot })}
          onAddSlot={(type) => setSlotEdit({ offering: editing, slot: blankSlot(type) })}
          onClose={() => setEditing(null)}
          onSave={async (body) => {
            await ctx.api(
              "/course-offerings" + (editing._id ? "/" + editing._id : ""),
              { method: editing._id ? "PUT" : "POST", body },
            );
            r.reload();
            ctx.notify("Offering saved.");
          }}
        />
      )}
      {detail && (
        <OfferingDialog
          title={`${detail.course?.code} · ${detail.course?.name || "Offering details"}`}
          onClose={() => setDetail(null)}
        >
          <OfferingError error={detailResource.error} retry={detailResource.reload} />
          {detailResource.loading && <p role="status">Refreshing offering details…</p>}
          <dl className="offering-slot-capacity offering-details-summary">
            <div><dt>Academic term</dt><dd>{detail.term?.season} {detail.term?.academicYear}</dd></div>
            <div><dt>Publication</dt><dd><OfferingStatus>{detail.isPublished ? "Published" : "Draft"}</OfferingStatus></dd></div>
            <div><dt>Eligible majors</dt><dd>{(detail.eligibleMajors || []).join(", ") || "—"}</dd></div>
            <div><dt>Eligible semesters</dt><dd>{(detail.eligibleSemesters || []).join(", ") || "—"}</dd></div>
          </dl>
          {!detail.isPublished && <p className="offering-field-help">Publish from Course offerings to make this draft available for scheduling.</p>}
          <Panel title="Instructors" className="offering-form-section">
            {detail.instructors?.length ? <ul className="offering-detail-instructors">
              {detail.instructors.map(instructor =>
                <li key={instructor._id || instructor.email}><strong>{instructor.name}</strong><span>{instructor.email}</span></li>)}
            </ul> : <p className="offering-field-help">No instructors assigned.</p>}
          </Panel>
          <Panel title="Teaching slots" className="offering-form-section">
            <OfferingTable label="Teaching slots"
              rows={detail.slots || []}
              columns={teachingSlotColumns()}
              empty="This offering has no lecture, tutorial or lab slots."
            />
          </Panel>
          <div className="form-actions">
            <Button type="button" variant="contained" disabled={detailResource.loading || Boolean(detailResource.error)}
              onClick={() => {
                setEditing(detail);
                setDetail(null);
              }}>Edit offering</Button>
          </div>
        </OfferingDialog>
      )}
      {slotEdit && (
        <SlotEditor
          item={slotEdit}
          onClose={() => setSlotEdit(null)}
          onSave={async (slot) => {
            const isNew = !slotEdit.slot._id;
            const result = await ctx.api(
              `/course-offerings/${slotEdit.offering._id}/slots${isNew ? "" : "/" + slotEdit.slot._id}`,
              { method: isNew ? "POST" : "PUT", body: slot },
            );
            const saved = result.slot;
            setEditing(current => current?._id === slotEdit.offering._id ? {
              ...current,
              slots: isNew ? [...current.slots, saved] : current.slots.map(s => s._id === saved._id ? saved : s),
            } : current);
            r.reload();
            ctx.notify(isNew ? "Teaching slot added." : "Session updated.");
          }}
        />
      )}
      {remove && (
        <Confirm
          confirmLabel={remove.slot ? "Delete slot" : "Delete offering"}
          title={remove.slot ? `Delete ${remove.slot.type} group ${remove.slot.groupNumber}?` : `Delete offering ${remove.offering.course?.code || ""}?`}
          text={remove.slot
            ? `Only this ${remove.slot.type} slot will be deleted. The offering and its other slots will remain. Deletion is blocked while students or schedule templates use this slot.`
            : `Are you sure you want to delete ${remove.offering.course?.name || "this course offering"}? This permanently removes the offering and all its lecture, tutorial and lab slots and cannot be undone. The catalogue course remains. Deletion is blocked while schedules or templates use the offering.`}
          onClose={() => setRemove(null)}
          onConfirm={async () => {
            await ctx.api(
              `/course-offerings/${remove.offering._id}${remove.slot ? "/slots/" + remove.slot._id : ""}`,
              { method: "DELETE" },
            );
            r.reload();
            if (remove.slot) {
              setDetail(remove.offering);
              detailResource.reload();
            }
            ctx.notify(remove.slot ? `${pretty(remove.slot.type)} slot deleted.` : "Course offering deleted.");
          }}
        />
      )}
    </Box>
  );
}
function OfferingEditor({ record, courses, terms, onClose, onSave, onEditSlot, onAddSlot }) {
  const [o, setO] = useState({
    ...record,
    course: idOf(record.course),
    term: idOf(record.term),
  });
  const set = (key, value) => setO(current => ({ ...current, [key]: value }));
  const editing = Boolean(record._id);
  const courseLabel = [record.course?.code, record.course?.name].filter(Boolean).join(" · ");
  const termLabel = [record.term?.season, record.term?.academicYear].filter(Boolean).join(" ");

  return (
    <Editor
      title={editing ? "Edit offering" : "Create offering"}
      description={editing ? [courseLabel, termLabel].filter(Boolean).join(" / ") : undefined}
      backLabel="Back to course offerings"
      onClose={onClose}
      onSave={() => onSave(offeringPayload(o, editing))}
    >
      {!editing && <Panel title="Course and academic term" className="offering-form-section">
        <div className="form-grid">
          <OfferingSelect label="Course" value={o.course} onChange={value => set("course", value)} required
            options={courses.map(course => ({ value: course._id, label: `${course.code} · ${course.name}` }))} />
          <OfferingSelect label="Academic term" value={o.term} onChange={value => set("term", value)} required
            options={terms.map(term => ({ value: term._id, label: `${term.season} ${term.academicYear}` }))} />
        </div>
      </Panel>}

      <div className="offering-form-columns">
        <Panel title="Eligibility" className="offering-form-section">
          <OfferingChoices label="Eligible majors" options={["CSEN", "DMET"]}
            value={o.eligibleMajors} onChange={value => set("eligibleMajors", value)} />
          <OfferingChoices label="Eligible semesters"
            options={Array.from({ length: 10 }, (_, index) => ({ value: index + 1, label: String(index + 1) }))}
            value={o.eligibleSemesters} onChange={value => set("eligibleSemesters", value)} />
        </Panel>

        <Panel title="Instructors" className="offering-form-section" action={
          <Button type="button" size="small" onClick={() => set("instructors", [...o.instructors, { name: "", email: "" }])}>
            Add instructor
          </Button>
        }>
          {!o.instructors.length && <p className="offering-field-help">No instructors assigned.</p>}
          <div className="offering-instructors">
            {o.instructors.map((instructor, index) => (
              <div className="offering-instructor-row" key={index}>
                <OfferingField label="Instructor name">
                  <input required value={instructor.name} onChange={event =>
                    set("instructors", o.instructors.map((item, row) =>
                      row === index ? { ...item, name: event.target.value } : item))} />
                </OfferingField>
                <OfferingField label="GUC email">
                  <input type="email" required value={instructor.email} onChange={event =>
                    set("instructors", o.instructors.map((item, row) =>
                      row === index ? { ...item, email: event.target.value } : item))} />
                </OfferingField>
                <ActionIconButton icon="delete" color="error"
                  label={`Remove instructor ${instructor.name || index + 1}`}
                  onClick={() => set("instructors", o.instructors.filter((_, row) => row !== index))} />
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <Panel title="Teaching slots" className="offering-form-section">
        {editing ? <>
          <p className="offering-field-help">Slot changes save separately. Save any eligibility changes first.</p>
          <OfferingTable label="Teaching slots" rows={record.slots || []}
            columns={teachingSlotColumns(slot => <ActionIconButton icon="edit"
              label={`Edit ${slot.type} group ${slot.groupNumber}`} aria-haspopup="dialog"
              onClick={() => onEditSlot(slot)} />)}
            empty="Add a lecture, tutorial or lab slot to this offering." />
        </> : <>
          <p className="offering-field-help">Use the same type and group number for meetings in one group.</p>
          {o.slots.map((slot, index) => (
            <div className="slot-editor" key={index}>
              <div className="offering-slot-heading">
                <h3>{pretty(slot.type)} group {slot.groupNumber || "—"}</h3>
                <ActionIconButton icon="delete" color="error" label={`Remove slot ${index + 1}`}
                  onClick={() => set("slots", o.slots.filter((_, row) => row !== index))} />
              </div>
              <SlotFields slot={slot} onChange={value => set("slots", o.slots.map((item, row) => row === index ? value : item))} />
            </div>
          ))}
        </>}
        <div className="inline-actions offering-slot-actions">
          {["lecture", "tutorial", "lab"].map(type => (
            <Button key={type} type="button" size="small"
              onClick={() => editing ? onAddSlot(type) : set("slots", [...o.slots, blankSlot(type)])}>
              Add {type} slot
            </Button>
          ))}
        </div>
        {!editing && <p className="offering-field-help">New offerings are saved as drafts. Publish them from Course offerings.</p>}
      </Panel>
    </Editor>
  );
}
function SlotEditor({ item, onClose, onSave }) {
  const [slot, setSlot] = useState(item.slot);
  return (
    <Editor
      title={item.slot._id ? "Edit teaching session" : `Add ${item.slot.type} slot`}
      onClose={onClose}
      onSave={() => onSave(slotPayload(slot))}
    >
      <SlotFields slot={slot} onChange={setSlot} />
    </Editor>
  );
}

const emptyTerm = {
  academicYear: "2026/2027",
  season: "Winter",
  termStart: "",
  termEnd: "",
  teachingStart: "",
  teachingEnd: "",
  advisingDeadline: "",
  swapDeadline: "",
  isActive: false,
};
export function Terms({ ctx }) {
  const r = useTerms(ctx);
  const [created, setCreated] = useState([]);
  const [editing, setEditing] = useState(null);
  const [last, setLast] = useState(null);
  const terms = [
    ...new Map([...r.terms, ...created].map((t) => [t._id, t])).values(),
  ];
  return (
    <>
      <PageTitle
        title="Academic terms"
        description="Create a term or use the edit action to update its dates and deadlines."
        action={
          <Button variant="contained" type="submit"
            
            onClick={() => setEditing({ ...emptyTerm })}
          >
            Create term
          </Button>
        }
      />
      <ErrorBox error={r.error} retry={r.reload} />
      {last && (
        <Notice kind="success">
          Term saved: {last.season} {last.academicYear}.{" "}
          <span className="record-id">Term ID: {last._id}</span>
        </Notice>
      )}
      {r.loading ? (
        <Loading />
      ) : (
        <Panel title="Academic terms">
          <Table label="Academic terms" onOpenRow={setEditing}
            rows={terms}
            columns={[
              {
                label: "Term",
                render: (t) => (
                  <>
                    <b>
                      {t.season} {t.academicYear}
                    </b>
                    <small>{t.isActive ? "Active term" : "Inactive"}</small>
                  </>
                ),
              },
              {
                label: "Term dates",
                render: (t) =>
                  `${String(t.termStart).slice(0, 10)} to ${String(t.termEnd).slice(0, 10)}`,
              },
              {
                label: "Teaching dates",
                render: (t) =>
                  `${String(t.teachingStart).slice(0, 10)} to ${String(t.teachingEnd).slice(0, 10)}`,
              },
              {
                label: "Advising deadline",
                render: (t) => date(t.advisingDeadline),
              },
              { label: "Swap deadline", render: (t) => date(t.swapDeadline) },
              {
                label: "Actions",
                render: (t) => (
                  <ActionIconButton icon="edit" label={`Edit academic term ${t.season} ${t.academicYear}`}
                    aria-haspopup="dialog" onClick={() => setEditing(t)} />
                ),
              },
            ]}
          />
        </Panel>
      )}
      {editing && (
        <TermEditor
          record={editing}
          onClose={() => setEditing(null)}
          onSave={async (body) => {
            const result = await ctx.api(
              "/terms" + (editing._id ? "/" + editing._id : ""),
              { method: editing._id ? "PUT" : "POST", body },
            );
            const term = result.data;
            r.reload();
            setCreated([...created.filter((t) => t._id !== term._id), term]);
            setLast(term);
            ctx.notify("Academic term saved.");
          }}
        />
      )}
    </>
  );
}
function TermEditor({ record, onClose, onSave }) {
  const [t, setT] = useState({ ...emptyTerm, ...record });
  const set = (k, v) => setT({ ...t, [k]: v });
  return (
    <Editor
      title={record._id ? "Edit academic term" : "Create academic term"}
      onClose={onClose}
      onSave={() => {
        if (
          t.termStart >= t.termEnd ||
          t.teachingStart >= t.teachingEnd ||
          t.teachingStart < t.termStart ||
          t.teachingEnd > t.termEnd
        )
          throw new Error(
            "Teaching dates must be ordered and lie within the term dates.",
          );
        const { _id, createdAt, updatedAt, __v, ...body } = t;
        return onSave(body);
      }}
    >
      <div className="form-grid">
        <Field label="Academic year">
          <input
            required
            pattern="[0-9]{4}/[0-9]{4}"
            value={t.academicYear}
            onChange={(e) => set("academicYear", e.target.value)}
          />
        </Field>
        <Select
          label="Season"
          required
          value={t.season}
          onChange={(v) => set("season", v)}
          options={["Winter", "Spring", "Summer"]}
        />
        {[
          "termStart",
          "termEnd",
          "teachingStart",
          "teachingEnd",
          "advisingDeadline",
          "swapDeadline",
        ].map((k) => (
          <Field
            label={k
              .replace(/([A-Z])/g, " $1")
              .replace(/^./, (c) => c.toUpperCase())}
            key={k}
          >
            <input
              required
              type="date"
              value={String(t[k] || "").slice(0, 10)}
              onChange={(e) => set(k, e.target.value)}
            />
          </Field>
        ))}
      </div>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={t.isActive}
          onChange={(e) => set("isActive", e.target.checked)}
        />
        Active academic term
      </label>
    </Editor>
  );
}

export function Templates({ ctx }) {
  const r = useResource(
    (signal) => ctx.api("/course-offerings", { signal }),
    [ctx.api],
  );
  const templateResource = useResource(
    (signal) =>
      ctx.demo
        ? Promise.resolve({ templates: ctx.demo.db.templates || [] })
        : ctx.api("/schedule-templates", { signal }),
    [ctx.api, ctx.demo],
  );
  const offerings = (r.data?.offerings || []).filter((o) => o.isPublished);
  const termResource = useTerms(ctx);
  const terms = termResource.terms;
  const [templates, setTemplates] = useState([]);
  useEffect(() => {
    if (templateResource.data?.templates) setTemplates(templateResource.data.templates);
  }, [templateResource.data]);
  const [editing, setEditing] = useState(null);
  const [existingId, setExistingId] = useState("");
  return (
    <>
      <PageTitle
        title="Standard schedule groups"
        description="Review schedule groups and their assigned classes."
        action={
          <Button variant="contained" type="submit"
            
            onClick={() =>
              setEditing({
                term: "",
                major: "CSEN",
                semester: 1,
                studyGroup: "G1",
                courses: [],
              })
            }
          >
            Create schedule group
          </Button>
        }
      />
      <ErrorBox
        error={r.error || templateResource.error}
        retry={() => {
          r.reload();
          templateResource.reload();
        }}
      />
      <Panel title="Schedule templates">
        <Table label="Schedule templates" onOpenRow={setEditing}
          rows={templates}
          columns={[
            { label: "Group", key: "studyGroup" },
            {
              label: "Major / semester",
              render: (t) => `${t.major} · Semester ${t.semester}`,
            },
            { label: "Courses", render: (t) => (t.courses || []).length },
            {
              label: "Publication",
              render: (t) => (
                <Badge>{t.isPublished ? "Published" : "Draft"}</Badge>
              ),
            },
            {
              label: "Actions",
              render: (t) => (
                <ActionIconButton icon="edit" label={`Edit schedule group ${t.studyGroup}`}
                  aria-haspopup="dialog" onClick={() => setEditing(t)} />
              ),
            },
          ]}
        />
      </Panel>
      <details className="panel">
        <summary>Update an existing template by ID</summary>
        <Field label="Template ID">
          <input
            pattern="[a-fA-F0-9]{24}"
            value={existingId}
            onChange={(e) => setExistingId(e.target.value)}
          />
        </Field>
        <button
          disabled={!/^[a-f\d]{24}$/i.test(existingId)}
          onClick={() =>
            setEditing({
              _id: existingId,
              term: "",
              major: "CSEN",
              semester: 1,
              studyGroup: "G1",
              courses: [],
            })
          }
        >
          Enter replacement template details
        </button>
      </details>
      {editing && (
        <TemplateEditor
          record={editing}
          offerings={offerings}
          terms={terms}
          onClose={() => setEditing(null)}
          onSave={async (body) => {
            const result = await ctx.api(
              "/schedule-templates" + (editing._id ? "/" + editing._id : ""),
              { method: editing._id ? "PATCH" : "POST", body },
            );
            const t = result.template || result.scheduleTemplate;
            if (t)
              setTemplates([...templates.filter((x) => x._id !== t._id), t]);
            templateResource.reload();
            ctx.notify(t?.isPublished ? "Schedule template published." : "Schedule template saved.");
          }}
        />
      )}
    </>
  );
}
function TemplateEditor({ record, offerings, terms, onClose, onSave }) {
  const [t, setT] = useState({
    ...record,
    term: idOf(record.term),
    courses: (record.courses || []).map((c) => ({
      courseOffering: idOf(c.courseOffering),
      selectedSlots: (c.selectedSlots || []).map(idOf),
    })),
  });
  const set = (k, v) => setT({ ...t, [k]: v });
  const eligible = offerings.filter(
    (o) =>
      idOf(o.term) === t.term &&
      o.eligibleMajors.includes(t.major) &&
      o.eligibleSemesters.includes(Number(t.semester)),
  );
  return (
    <Editor
      title={record._id ? "Update schedule group" : "Create schedule group"}
      onClose={onClose}
      valid={t.courses.length > 0}
      onSave={() => onSave({ ...t, semester: Number(t.semester) })}
    >
      <div className="form-grid">
        <Select
          required
          label="Term"
          value={t.term}
          onChange={(v) => setT({ ...t, term: v, courses: [] })}
          options={terms.map((x) => ({
            value: x._id,
            label: x.season + " " + x.academicYear,
          }))}
        />
        <Select
          required
          label="Major"
          value={t.major}
          onChange={(v) => setT({ ...t, major: v, courses: [] })}
          options={["CSEN", "DMET"]}
        />
        <Field label="Semester">
          <input
            type="number"
            required
            min="1"
            max="10"
            value={t.semester}
            onChange={(e) =>
              setT({ ...t, semester: Number(e.target.value), courses: [] })
            }
          />
        </Field>
        <Field label="Study group">
          <input
            pattern="G[0-9]+"
            required
            value={t.studyGroup}
            onChange={(e) => set("studyGroup", e.target.value)}
            placeholder="G1"
          />
        </Field>
      {record._id && (
        <label className="checkbox">
          <input
            type="checkbox"
            checked={!!t.isPublished}
            onChange={(e) => set("isPublished", e.target.checked)}
          />
          Publish this schedule group for assignment
        </label>
      )}
      </div>
      <h3>Published course offerings</h3>
      {eligible.map((o) => {
        const selected = t.courses.find(
          (c) => idOf(c.courseOffering) === o._id,
        );
        return (
          <div className="slot-editor" key={o._id}>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={!!selected}
                onChange={(e) =>
                  set(
                    "courses",
                    e.target.checked
                      ? [
                          ...t.courses,
                          { courseOffering: o._id, selectedSlots: [] },
                        ]
                      : t.courses.filter(
                          (c) => idOf(c.courseOffering) !== o._id,
                        ),
                  )
                }
              />
              <b>
                {o.course.code} · {o.course.name}
              </b>
            </label>
            {selected && (
              <Choices
                label="Assigned sessions"
                options={o.slots.map((s) => ({
                  value: s._id,
                  label: `${pretty(s.type)} G${s.groupNumber} · ${s.day} ${s.startTime} · ${s.room}`,
                }))}
                value={selected.selectedSlots.map(idOf)}
                onChange={(v) =>
                  set(
                    "courses",
                    t.courses.map((c) =>
                      idOf(c.courseOffering) === o._id
                        ? { ...c, selectedSlots: v }
                        : c,
                    ),
                  )
                }
              />
            )}
          </div>
        );
      })}
      {!eligible.length && (
        <Empty title="No eligible published offerings">
          Choose a term, major, and semester with published offerings.
        </Empty>
      )}
    </Editor>
  );
}
