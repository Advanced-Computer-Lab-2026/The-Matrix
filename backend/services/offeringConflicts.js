const CourseOffering = require("../models/CourseOffering");

const normalize = value => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const id = value => String(value?._id ?? value ?? "");
const intersects = (a = [], b = []) => a.some(value => b.some(other => String(value) === String(other)));

function overlaps(a, b) {
    return normalize(a.day) === normalize(b.day) &&
        a.startTime < b.endTime && b.startTime < a.endTime;
}

function sameRoom(a, b) {
    return !!normalize(a.room) && normalize(a.room) === normalize(b.room);
}

function conflict(reason, slot, other, offering) {
    const label = offering?.course?.code || offering?.course?.name || "this offering";
    const error = new Error(
        `Timetable conflict (${reason}): ${slot.type} group ${slot.groupNumber} overlaps ` +
        `${label}, ${other.type} group ${other.groupNumber}, ${other.day} ` +
        `${other.startTime}–${other.endTime}, room ${other.room}. Change the day, time or room.`
    );
    error.status = 409;
    throw error;
}

// Includes draft offerings: conflicts must be prevented before publication or assignment.
async function assertOfferingHasNoConflicts(proposed, { changedSlotId } = {}) {
    const slots = proposed.slots || [];
    for (let i = 0; i < slots.length; i++) {
        for (let j = i + 1; j < slots.length; j++) {
            const a = slots[i], b = slots[j];
            if (changedSlotId != null && id(a) !== id(changedSlotId) && id(b) !== id(changedSlotId)) continue;
            if (!overlaps(a, b)) continue;
            if (sameRoom(a, b)) conflict("shared room", a, b);
            if (normalize(a.groupNumber) === normalize(b.groupNumber)) conflict("same course group", a, b);
        }
    }

    const query = { term: proposed.term };
    if (proposed._id) query._id = { $ne: proposed._id };
    const offerings = await CourseOffering.find(query).populate("course", "code name").lean();
    for (const otherOffering of offerings) {
        // Keep comparisons scoped to the selected term and exclude the edited offering.
        if (id(otherOffering.term) !== id(proposed.term) ||
            (proposed._id && id(otherOffering) === id(proposed))) continue;
        const sameCohort = intersects(proposed.eligibleMajors, otherOffering.eligibleMajors) &&
            intersects(proposed.eligibleSemesters, otherOffering.eligibleSemesters);
        const sameCourse = id(proposed.course) && id(proposed.course) === id(otherOffering.course);
        for (const slot of slots) {
            if (changedSlotId != null && id(slot) !== id(changedSlotId)) continue;
            for (const other of otherOffering.slots || []) {
                if (!overlaps(slot, other)) continue;
                if (sameRoom(slot, other)) conflict("shared room", slot, other, otherOffering);
                if (sameCourse) {
                    if (normalize(slot.groupNumber) === normalize(other.groupNumber))
                        conflict("same course group", slot, other, otherOffering);
                } else if (sameCohort) {
                    conflict("same major and semester", slot, other, otherOffering);
                }
            }
        }
    }
}

module.exports = { assertOfferingHasNoConflicts };
