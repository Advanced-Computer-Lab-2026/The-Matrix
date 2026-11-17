const { TEACHING_PERIODS, teachingPeriodForSlot } = require('./teachingPeriods');

const legacy = [['08:00','09:30'], ['09:45','11:15'], ['11:30','13:00'], ['13:30','15:00'], ['15:30','17:00']];
const id = value => String(value?._id || value || '');
const normalized = value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');

// Operates on plain snapshot data only. Never writes to a database.
function planFixedPeriods(offerings) {
    const changes = [];
    const proposed = offerings.map(offering => ({ ...offering, slots: (offering.slots || []).map(slot => {
        if (teachingPeriodForSlot(slot)) return { ...slot };
        const index = legacy.findIndex(([start, end]) => slot.startTime === start && slot.endTime === end);
        if (index < 0) throw new Error(`Review unknown session time ${slot.startTime}–${slot.endTime} in offering ${id(offering)}, slot ${id(slot)} before migration.`);
        const period = TEACHING_PERIODS[index];
        changes.push({ offeringId: id(offering), termId: id(offering.term), slotId: id(slot), oldStart: slot.startTime, oldEnd: slot.endTime, start: period.start, end: period.end, period: period.number });
        return { ...slot, startTime: period.start, endTime: period.end };
    }) }));
    return { proposed, changes };
}

function clashKeys(offerings, schedules = []) {
    const clashes = new Set();
    const overlaps = (a, b) => normalized(a.day) === normalized(b.day) && a.startTime < b.endTime && b.startTime < a.endTime;
    const intersects = (a = [], b = []) => a.some(value => b.includes(value));
    const slots = offerings.flatMap(offering => (offering.slots || []).map(slot => ({ offering, slot })));
    const pair = (reason, a, b) => clashes.add([reason, ...[`${id(a.offering)}:${id(a.slot)}`, `${id(b.offering)}:${id(b.slot)}`].sort()].join('|'));
    for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i], b = slots[j];
        if (id(a.offering.term) !== id(b.offering.term) || !overlaps(a.slot, b.slot)) continue;
        if (normalized(a.slot.room) && normalized(a.slot.room) === normalized(b.slot.room)) pair('room', a, b);
        if (id(a.offering) === id(b.offering)) {
            if (normalized(a.slot.groupNumber) === normalized(b.slot.groupNumber)) pair('course-group', a, b);
        } else {
            if (intersects(a.offering.eligibleMajors, b.offering.eligibleMajors) && intersects(a.offering.eligibleSemesters, b.offering.eligibleSemesters)) pair('cohort', a, b);
            const sharedTeacher = (a.offering.instructors || []).some(left => (b.offering.instructors || []).some(right =>
                (normalized(left.email) && normalized(left.email) === normalized(right.email)) ||
                (normalized(left.name) && normalized(left.name) === normalized(right.name))));
            if (sharedTeacher) pair('instructor', a, b);
        }
    }
    const byOffering = new Map(offerings.map(offering => [id(offering), offering]));
    for (const schedule of schedules) {
        const selected = (schedule.courses || []).flatMap(entry => {
            const offering = byOffering.get(id(entry.offering));
            const wanted = new Set((entry.selectedSlots || []).map(id));
            return (offering?.slots || []).filter(slot => wanted.has(id(slot))).map(slot => ({ offering, slot }));
        });
        for (let i = 0; i < selected.length; i++) for (let j = i + 1; j < selected.length; j++) {
            if (overlaps(selected[i].slot, selected[j].slot)) pair('schedule:' + id(schedule), selected[i], selected[j]);
        }
    }
    return clashes;
}

function validateFixedPeriodMigration(offerings, schedules = []) {
    const plan = planFixedPeriods(offerings);
    const before = clashKeys(offerings, schedules), after = clashKeys(plan.proposed, schedules);
    const newClashes = [...after].filter(key => !before.has(key));
    if (newClashes.length) throw new Error(`Migration introduces ${newClashes.length} new room, instructor, cohort or student clashes; review before saving.`);
    return { ...plan, existingClashes: before.size, newClashes: 0 };
}

module.exports = { planFixedPeriods, validateFixedPeriodMigration };
