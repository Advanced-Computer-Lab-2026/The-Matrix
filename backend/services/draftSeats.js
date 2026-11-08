const Schedule = require("../models/Schedule");
const CourseOffering = require("../models/CourseOffering");
const idOf = value => String(value?._id || value);

// Call AFTER the schedule write, in the same transaction. Touch every affected
// offering so concurrent reservations of a final seat conflict and retry.
async function refreshDraftSeats(offeringIds, session) {
    const ids = [...new Set(offeringIds.map(idOf))];
    if (!ids.length) return;
    const offerings = await CourseOffering.find({ _id: { $in: ids } }).session(session);
    if (offerings.length !== ids.length) throw Object.assign(new Error("A referenced offering no longer exists"), { status: 409 });
    const schedules = await Schedule.find({ "courses.offering": { $in: ids } }).select("student courses").session(session);
    const counts = new Map();
    for (const schedule of schedules) for (const item of schedule.courses || []) {
        for (const slot of item.selectedSlots || []) {
            const key = `${idOf(item.offering)}:${idOf(slot)}`;
            if (!counts.has(key)) counts.set(key, new Set());
            counts.get(key).add(idOf(schedule.student));
        }
    }
    for (const offering of offerings) {
        const updates = {};
        offering.slots.forEach((slot, i) => {
            const count = counts.get(`${idOf(offering)}:${idOf(slot)}`)?.size || 0;
            if (count > Number(slot.maximumCapacity)) throw Object.assign(new Error("A selected slot no longer has capacity"), { status: 409 });
            updates[`slots.${i}.assignedStudentCount`] = count;
        });
        await CourseOffering.updateOne({ _id: offering._id }, { $set: updates, $inc: { __v: 1 } }, { session });
    }
}

module.exports = { refreshDraftSeats };
