const Schedule = require('../models/Schedule');

// Compute occupancy for the response only; never modify saved offerings.
async function offeringDetails(offerings) {
    if (!offerings.length) return [];
    const schedules = await Schedule.find({
        'courses.offering': { $in: offerings.map(o => o._id) }
    }).select('student courses.offering courses.selectedSlots').lean();
    const assigned = new Map();
    for (const schedule of schedules) {
        for (const item of schedule.courses || []) {
            for (const slotId of item.selectedSlots || []) {
                const key = `${item.offering}:${slotId}`;
                if (!assigned.has(key)) assigned.set(key, new Set());
                assigned.get(key).add(String(schedule.student));
            }
        }
    }
    return offerings.map(offering => {
        const result = offering.toObject({ virtuals: true });
        result.slots = result.slots.map(slot => {
            const assignedStudentCount = assigned.get(`${result._id}:${slot._id}`)?.size || 0;
            return { ...slot, assignedStudentCount,
                remainingCapacity: Math.max(0, Number(slot.maximumCapacity) - assignedStudentCount) };
        });
        return result;
    });
}

module.exports = { offeringDetails };
