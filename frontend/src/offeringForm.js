import { TEACHING_DAYS as DAYS, teachingPeriodForSlot } from "./scheduleDays.js";
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function remainingCapacity(slot) {
  return Number.isFinite(slot.remainingCapacity)
    ? slot.remainingCapacity
    : Math.max(0, Number(slot.maximumCapacity) - Number(slot.assignedStudentCount || 0));
}

export function slotPayload(slot) {
  if (!["lecture", "tutorial", "lab"].includes(slot.type) || !DAYS.includes(slot.day))
    throw new Error("Choose a valid session type and day.");
  if (!String(slot.groupNumber || "").trim() || !String(slot.room || "").trim())
    throw new Error("Every session needs a group number and room.");
  if (!TIME.test(slot.startTime) || !TIME.test(slot.endTime) || slot.startTime >= slot.endTime)
    throw new Error("Every session must have a valid end time after its start time.");
  if (!teachingPeriodForSlot(slot))
    throw new Error("Choose one of the five fixed teaching periods.");
  const maximumCapacity = Number(slot.maximumCapacity);
  if (!Number.isInteger(maximumCapacity) || maximumCapacity < 1)
    throw new Error("Maximum capacity must be a positive whole number.");
  if (maximumCapacity < Number(slot.assignedStudentCount || 0))
    throw new Error("Maximum capacity cannot be below the assigned-student count.");
  return {
    type: slot.type, groupNumber: String(slot.groupNumber).trim(), day: slot.day,
    startTime: slot.startTime, endTime: slot.endTime, room: slot.room.trim(), maximumCapacity,
  };
}

export function offeringPayload(offering, editing = false) {
  const { instructors = [], eligibleMajors = [], eligibleSemesters = [] } = offering;
  if (!instructors.length || instructors.some(i => !i.name?.trim() || !i.email?.trim()))
    throw new Error("Add at least one instructor with a name and email.");
  if (!eligibleMajors.length || eligibleMajors.some(m => !["CSEN", "DMET"].includes(m)))
    throw new Error("Select at least one eligible major.");
  if (!eligibleSemesters.length || eligibleSemesters.some(s => !Number.isInteger(Number(s)) || Number(s) < 1))
    throw new Error("Select at least one eligible semester.");
  const body = {
    instructors: instructors.map(i => ({ name: i.name.trim(), email: i.email.trim() })),
    eligibleMajors, eligibleSemesters: eligibleSemesters.map(Number),
  };
  if (editing) return body;
  if (!offering.course || !offering.term) throw new Error("Choose a catalogue course and academic term.");
  if (!offering.slots?.length) throw new Error("Add at least one teaching session.");
  const slots = offering.slots.map(slotPayload);
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i], b = slots[j];
      if ((a.groupNumber === b.groupNumber || a.room.toLowerCase().replace(/\s+/g, " ") === b.room.toLowerCase().replace(/\s+/g, " ")) && a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime)
        throw new Error("Slots cannot overlap in the same course group or room. Change the day, time or room.");
    }
  }
  return { ...body, course: offering.course, term: offering.term, slots };
}
