import React, { useRef, useState } from "react";
import { Badge, Notice, idOf, pretty } from "./components.jsx";
import { TEACHING_DAYS, TEACHING_PERIODS, teachingPeriodFor } from "./scheduleDays.js";
import { ScheduleGrid } from "./ScheduleGrid.jsx";

const days = TEACHING_DAYS;
const minutes = time => {
  if (!/^\d{2}:\d{2}$/.test(time || "")) return null;
  const [hour, minute] = time.split(":").map(Number);
  return hour < 24 && minute < 60 ? hour * 60 + minute : null;
};
const placed = slot => days.includes(slot.day) && minutes(slot.startTime) != null && minutes(slot.endTime) > minutes(slot.startTime);

function FittedTimetable({ visible, renderGroup }) {
  return <div className="draft-week-scroll" role="region" aria-label="Teaching group weekly timetable" tabIndex={0}>
    <ScheduleGrid caption="Available teaching groups by day and session time" renderCell={(day, period) => {
          const meetings = new Map();
          visible.filter(entry => entry.slot.day === day && teachingPeriodFor(entry.slot.startTime) === period)
            .forEach(entry => {
              const key = `${idOf(entry.item.offering)}:${entry.slot.type}:${entry.slot.startTime}:${entry.slot.endTime}`;
              if (!meetings.has(key)) meetings.set(key, []);
              meetings.get(key).push(entry);
            });
          return [...meetings.entries()].map(([key, choices]) => <div className={`draft-meeting draft-tone-${choices[0].index % 6}`} key={key}>
            <div className="draft-meeting-heading"><strong>{choices[0].code}</strong><span>{pretty(choices[0].slot.type)}</span></div>
            {(choices[0].slot.startTime !== period.start || choices[0].slot.endTime !== period.end) && <small className="draft-meeting-time">{choices[0].slot.startTime}–{choices[0].slot.endTime}</small>}
            <div className="draft-meeting-choices">{choices.map(entry => renderGroup(entry, true))}</div>
          </div>);
        }} />
  </div>;
}

export function draftTeachingGroup(slots, slot) {
  return slots.filter(other => other.type === slot.type && String(other.groupNumber) === String(slot.groupNumber));
}

export function changeDraftTeachingGroup(item, slots, slot, clear = false) {
  const group = draftTeachingGroup(slots, slot);
  const complete = clear || group.every(session => item.selectedSlots.includes(idOf(session)));
  const removed = new Set((complete ? group : slots.filter(session => session.type === slot.type)).map(idOf));
  return { ...item, selectedSlots: [...item.selectedSlots.filter(id => !removed.has(id)), ...(complete ? [] : group.map(idOf))] };
}

export function draftSessionConflicts(entries) {
  const conflicts = [];
  entries.forEach((entry, index) => entries.slice(index + 1).forEach(other => {
    if (placed(entry.slot) && placed(other.slot) && entry.slot.day === other.slot.day &&
      minutes(entry.slot.startTime) < minutes(other.slot.endTime) && minutes(other.slot.startTime) < minutes(entry.slot.endTime)) {
      conflicts.push([entry, other]);
    }
  }));
  return conflicts;
}

export function DraftTimetable({ courses, offerings, selected, mandatoryIds, editable, busy, project, onChange, renderAction }) {
  const [blockedAttempt, setBlockedAttempt] = useState(0);
  const warningAudio = useRef(null);
  function reportLockedGroup() {
    setBlockedAttempt(attempt => attempt + 1);
    try {
      const audio = warningAudio.current ||= new window.Audio(`${import.meta.env.BASE_URL}sounds/windows-warning.wav`);
      audio.currentTime = 0;
      void audio.play().catch(() => {});
    } catch { /* Visual feedback still works when audio is unavailable. */ }
  }
  const entries = courses.flatMap((item, index) => {
    const offering = offerings.find(o => idOf(o) === idOf(item.offering));
    const detail = selected.find(o => idOf(o) === idOf(item.offering));
    return (offering?.slots || []).map(slot => ({ item, offering, slot, index, code: detail?.course?.code || "Unavailable course" }));
  });
  const chosen = entries.filter(entry => entry.item.selectedSlots.includes(idOf(entry.slot)));
  const conflicts = draftSessionConflicts(chosen);
  const conflicting = new Set(conflicts.flat().map(entry => idOf(entry.slot)));
  const visible = entries;
  const periods = TEACHING_PERIODS;
  const unplaced = visible.filter(entry => entry.slot.day !== "Friday" && !placed(entry.slot));
  const outsidePeriods = visible.filter(entry => placed(entry.slot) && !teachingPeriodFor(entry.slot.startTime));

  function sessionCard(entry, compact = false) {
    const { slot, item, offering, index, code } = entry;
    const group = draftTeachingGroup(offering.slots, slot);
    const checked = group.every(session => item.selectedSlots.includes(idOf(session)));
    const seatsLeft = slot.remainingSeats ?? slot.remainingCapacity;
    const partial = !checked && group.some(session => item.selectedSlots.includes(idOf(session)));
    const locked = project && !offering.companionSettlement?.activated;
    const full = group.some(session => session.remainingCapacity <= 0);
    const clearPartial = partial && (full || locked);
    const disabled = !editable || busy || (!checked && !partial && (full || locked));
    const clash = conflicting.has(idOf(slot));
    const status = checked ? "Selected" : clearPartial ? "Clear partial group" : partial ? "Partly selected" : locked ? "Settlement required" : full ? "Group full" : "Select group";
    return <button type="button" key={idOf(slot)}
      className={`draft-slot draft-tone-${index % 6}${compact ? " draft-slot-compact" : ""}${checked ? " is-selected" : ""}${clash ? " has-clash" : ""}`}
      aria-pressed={checked} disabled={disabled && (!locked || !editable || busy)} aria-disabled={disabled || undefined}
      title={`${code} · ${pretty(slot.type)} · Group ${slot.groupNumber}\n${slot.day} ${slot.startTime}–${slot.endTime} · ${slot.room || "Room TBC"}\n${seatsLeft ?? "Unknown"} seats available · ${status}${group.length > 1 ? ` · ${group.length} linked sessions` : ""}${clash ? " · Time clash" : ""}`}
      aria-label={`${code}, ${pretty(slot.type)}, Group ${slot.groupNumber}, ${slot.day}, ${slot.startTime} to ${slot.endTime}, ${slot.room || "Room not assigned"}, ${seatsLeft ?? "Unknown"} seats available. ${status}${clash ? ". Time clash" : ""}`}
      onClick={() => {
        if (locked && !checked && !clearPartial) { reportLockedGroup(); return; }
        onChange(courses.map(course => course === item ? changeDraftTeachingGroup(item, offering.slots, slot, clearPartial) : course));
      }}>
      {compact ? <><b>{checked ? "✓ " : ""}G{slot.groupNumber}</b><span className="draft-group-room">{slot.room || "TBC"}</span><small>{seatsLeft == null ? "Capacity unavailable" : `${seatsLeft} seats left`}</small>{!checked && (partial || locked || full) && <small>{partial ? "Partly selected" : locked ? "Settlement required" : "Group full"}</small>}</> : <>
      <span className="draft-slot-top"><strong>{code}</strong><span>{checked ? "✓ Selected" : status}</span></span>
      <b>{pretty(slot.type)} · Group {slot.groupNumber}</b>
      <span>{slot.startTime || "Time TBC"}–{slot.endTime || "Time TBC"} · {slot.room || "Room TBC"}</span>
      <small>{seatsLeft == null ? "Capacity unavailable" : `${seatsLeft} seats available`}{group.length > 1 ? ` · ${group.length} linked sessions` : ""}</small>
      </>}
      {clash && <small className="draft-slot-clash">Time clash</small>}
    </button>;
  }

  return <div className="draft-timetable-workspace">
    {blockedAttempt > 0 && <div key={blockedAttempt} className="draft-settlement-error" role="alert">
      Companion hours require approval and settlement before teaching groups can be selected.
    </div>}
    {!courses.length && <p className="draft-empty-note">No courses selected yet. Select a course from the list.</p>}
    {conflicts.length > 0 && <Notice kind="warning"><strong>Selected sessions overlap.</strong> You can save your draft and resolve these clashes before student review.
      <ul className="draft-clash-list">{conflicts.map(([a, b]) => <li key={`${idOf(a.slot)}-${idOf(b.slot)}`}>{a.code} {pretty(a.slot.type)} G{a.slot.groupNumber} and {b.code} {pretty(b.slot.type)} G{b.slot.groupNumber} · {a.slot.day} {a.slot.startTime}–{a.slot.endTime} / {b.slot.startTime}–{b.slot.endTime}</li>)}</ul>
    </Notice>}
    <FittedTimetable periods={periods} visible={visible} renderGroup={sessionCard} />
    {unplaced.length > 0 && <div><h4>Sessions awaiting a confirmed day or time</h4><div className="draft-unplaced">{unplaced.map(entry => sessionCard(entry))}</div></div>}
    {outsidePeriods.length > 0 && <div><h4>Sessions outside standard teaching periods</h4><p className="draft-timetable-hint">These offerings have saved start times during a break or outside the teaching day.</p><div className="draft-unplaced">{outsidePeriods.map(entry => sessionCard(entry))}</div></div>}
    {renderAction && <div className="draft-course-roster" aria-label="Selected courses and removal actions">
      {courses.map((item, index) => {
        const detail = selected.find(o => idOf(o) === idOf(item.offering));
        const offering = offerings.find(o => idOf(o) === idOf(item.offering));
        return <div className={`draft-course-summary draft-tone-${index % 6}`} key={idOf(item.offering)}>
          <span className="draft-course-dot" aria-hidden="true" />
          <div className="draft-course-summary-title"><strong>{detail?.course?.code || "Unavailable course"}</strong><span>{detail?.course?.name || "Contact the coordinator to restore catalogue information"}</span>
            {!offering && <small>Offering unavailable · hours still counted. Saved selections are preserved.</small>}
            {offering && !offering.slots?.length && <small>Teaching groups are not available yet. You can save this course and continue later.</small>}
          </div>
          {mandatoryIds.has(idOf(detail?.course)) && <Badge>Mandatory</Badge>}
          <span>{detail?.course?.creditHours ?? "Unknown"} hours</span>
          <span>{item.selectedSlots.length} sessions selected</span>
          {renderAction(item)}
        </div>;
      })}
    </div>}
  </div>;
}
