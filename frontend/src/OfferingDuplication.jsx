import React, { useState } from "react";
import { Box, Button, Stack, Typography } from "@mui/material";
import {
  OfferingDialog,
  OfferingError,
  OfferingNotice,
  OfferingSelect,
  OfferingStatus,
  OfferingTable,
} from "./offeringUi.jsx";

const termLabel = (term) => term ? `${term.season} ${term.academicYear}` : "";
const slotLabel = (slot) =>
  `${slot.courseCode} · ${slot.type} ${slot.groupNumber} · ${slot.day} ${slot.startTime}–${slot.endTime}`;

export function OfferingDuplication({ ctx, terms, onComplete, onReview, onClose }) {
  const [year, setYear] = useState("");
  const [season, setSeason] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const sourceTerm = terms.find((term) => term.academicYear === year && term.season === season);
  const targetTerm = terms.find((term) => term._id === target);
  const previous = sourceTerm && targetTerm && sourceTerm._id !== targetTerm._id &&
    new Date(sourceTerm.termStart) < new Date(targetTerm.termStart);
  const conflicts = result?.conflicts || [];

  return (
    <OfferingDialog title="Duplicate offerings from previous term" onClose={onClose} busy={busy}>
      <Typography paragraph>
        Copy teaching groups into an existing target term as unpublished drafts.
        Existing target offerings are skipped and never overwritten.
      </Typography>
      {!terms.length && <OfferingNotice>No academic terms are available. Create the source and target terms first.</OfferingNotice>}
      {ctx.demo && <OfferingNotice>Sign in to duplicate course offerings.</OfferingNotice>}
      <Box component="form" onSubmit={async (event) => {
        event.preventDefault();
        if (!previous || busy || ctx.demo) return;
        setBusy(true);
        setError(null);
        setResult(null);
        try {
          const response = await ctx.api("/course-offerings/duplicate", {
            method: "POST",
            body: { sourceAcademicYear: year, sourceSeason: season, targetTermId: target },
          });
          setResult(response);
          onComplete(target);
          ctx.notify(`${response.copiedCount} offerings copied as drafts; ${response.skippedCount} skipped; ${response.failedCount} failed.`);
        } catch (failure) {
          setError(failure);
        } finally {
          setBusy(false);
        }
      }}>
        <Box className="form-grid" sx={{ my: 2 }}>
          <OfferingSelect label="Source academic year" value={year} required disabled={busy}
            onChange={(value) => { setYear(value); setSeason(""); setResult(null); }}
            options={[...new Set(terms.map((term) => term.academicYear))].sort().reverse()} />
          <OfferingSelect label="Source season" value={season} required disabled={busy || !year}
            onChange={(value) => { setSeason(value); setResult(null); }}
            options={terms.filter((term) => term.academicYear === year).map((term) => term.season)} />
          <OfferingSelect label="Target academic term" value={target} required disabled={busy}
            onChange={(value) => { setTarget(value); setResult(null); }}
            options={terms.map((term) => ({ value: term._id, label: termLabel(term) }))} />
        </Box>
        {sourceTerm && targetTerm && !previous &&
          <OfferingNotice severity="error">Select a source term earlier than the target term.</OfferingNotice>}
        <OfferingError error={error} />
        <Button type="submit" variant="contained" disabled={busy || !previous || Boolean(ctx.demo)}>
          {busy ? "Duplicating…" : "Duplicate offerings"}
        </Button>
      </Box>

      {result && <Stack spacing={2.5} sx={{ mt: 3 }}>
        <Box>
          <Typography component="h3" variant="h6">
            {termLabel(result.sourceTerm)} to {termLabel(result.targetTerm)}
          </Typography>
          <OfferingNotice>
            {result.sourceCount} source offerings · {result.copiedCount} copied · {result.skippedCount} skipped · {result.failedCount} failed.
            Review the drafts and conflicts, then publish each offering when ready.
          </OfferingNotice>
        </Box>
        <OfferingTable label="Copied offerings" rows={result.copied || []} columns={[
          { label: "Copied course", render: (offering) => offering.course?.code || offering.course?._id || offering.course },
          { label: "Status", render: () => <OfferingStatus>Draft</OfferingStatus> },
          { label: "Review", render: (offering) => <Button onClick={() => onReview(offering)}>Review offering</Button> },
        ]} empty="No new offerings were copied." />
        {!conflicts.length && <OfferingNotice>No room or instructor conflicts were detected.</OfferingNotice>}
        {!!conflicts.length && <Box>
          <Typography component="h3" variant="h6">Conflicts requiring review ({conflicts.length})</Typography>
          <Typography variant="body2" paragraph>
            Instructor flags are potential conflicts between different offerings because instructors are assigned to the whole offering. Groups of the same offering are only checked for room clashes.
          </Typography>
          <OfferingTable label="Duplication conflicts" rows={conflicts} columns={[
            { label: "Conflict", render: (conflict) => `${conflict.type}: ${conflict.resource}` },
            { label: "First slot", render: (conflict) => slotLabel(conflict.left) },
            { label: "Conflicting slot", render: (conflict) => slotLabel(conflict.right) },
          ]} />
        </Box>}
        {!!result.skipped?.length && <Box>
          <Typography component="h3" variant="h6">Skipped courses</Typography>
          <OfferingTable label="Skipped offerings" rows={result.skipped} rowKey="courseId" columns={[
            { label: "Course", key: "courseCode" }, { label: "Reason", key: "reason" },
          ]} />
        </Box>}
        {!!result.failed?.length && <Box>
          <Typography component="h3" variant="h6">Courses that could not be copied</Typography>
          <OfferingTable label="Failed offerings" rows={result.failed} rowKey="courseId" columns={[
            { label: "Course", key: "courseCode" }, { label: "Reason", key: "reason" },
          ]} />
        </Box>}
      </Stack>}
    </OfferingDialog>
  );
}
