function idOf(value) {
    return String(value?._id || value || "");
}

function normalized(value) {
    return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function overlaps(left, right) {
    return normalized(left.day) === normalized(right.day) &&
        left.startTime < right.endTime && right.startTime < left.endTime;
}

function draftOffering(source, targetTerm) {
    return {
        course: source.course?._id || source.course,
        term: targetTerm?._id || targetTerm,
        instructors: (source.instructors || []).map(instructor => ({
            name: String(instructor.name || "").trim(),
            email: normalized(instructor.email)
        })),
        eligibleMajors: [...(source.eligibleMajors || [])],
        eligibleSemesters: (source.eligibleSemesters || []).map(Number),
        isPublished: false,
        slots: (source.slots || []).map(slot => ({
            type: slot.type,
            groupNumber: String(slot.groupNumber || "").trim(),
            day: slot.day,
            startTime: slot.startTime,
            endTime: slot.endTime,
            room: String(slot.room || "").trim(),
            maximumCapacity: Number(slot.maximumCapacity),
            assignedStudentCount: 0
        }))
    };
}

function slotSummary(offering, slot) {
    return {
        offeringId: idOf(offering),
        courseId: idOf(offering.course),
        courseCode: offering.course?.code || idOf(offering.course),
        type: slot.type,
        groupNumber: slot.groupNumber,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room
    };
}

function duplicationConflicts(offerings, copiedIds) {
    const copied = new Set((copiedIds || []).map(idOf));
    const conflicts = [];
    for (let leftIndex = 0; leftIndex < offerings.length; leftIndex += 1) {
        const leftOffering = offerings[leftIndex];
        for (let rightIndex = leftIndex; rightIndex < offerings.length; rightIndex += 1) {
            const rightOffering = offerings[rightIndex];
            if (!copied.has(idOf(leftOffering)) && !copied.has(idOf(rightOffering))) continue;
            const sharedInstructors = new Map();
            for (const instructor of leftOffering.instructors || []) {
                const email = normalized(instructor.email);
                if (email) sharedInstructors.set(email, instructor.email);
            }
            const rightEmails = new Set((rightOffering.instructors || []).map(item => normalized(item.email)));
            // Instructors are stored for the whole offering, not per teaching group, so two
            // overlapping groups of the same offering (parallel groups) cannot show that one
            // instructor is needed in two places. Only compare instructors across offerings.
            const instructors = leftIndex === rightIndex ? []
                : [...sharedInstructors.keys()].filter(email => rightEmails.has(email));
            const leftSlots = leftOffering.slots || [];
            const rightSlots = rightOffering.slots || [];
            for (let leftSlotIndex = 0; leftSlotIndex < leftSlots.length; leftSlotIndex += 1) {
                for (let rightSlotIndex = 0; rightSlotIndex < rightSlots.length; rightSlotIndex += 1) {
                    if (leftIndex === rightIndex && rightSlotIndex <= leftSlotIndex) continue;
                    const leftSlot = leftSlots[leftSlotIndex];
                    const rightSlot = rightSlots[rightSlotIndex];
                    if (!overlaps(leftSlot, rightSlot)) continue;
                    const left = slotSummary(leftOffering, leftSlot);
                    const right = slotSummary(rightOffering, rightSlot);
                    if (normalized(leftSlot.room) && normalized(leftSlot.room) === normalized(rightSlot.room)) {
                        conflicts.push({ type: "Room", resource: leftSlot.room, left, right });
                    }
                    for (const email of instructors) {
                        conflicts.push({
                            type: "Instructor",
                            resource: sharedInstructors.get(email) || email,
                            left,
                            right
                        });
                    }
                }
            }
        }
    }
    return conflicts;
}

module.exports = { draftOffering, duplicationConflicts };
