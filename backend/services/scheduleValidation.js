const { assertTeachingPeriod } = require('./teachingPeriods');
const { hasOppositeSemester } = require('./mandatoryCourseCandidates');

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

function id(value) {
    return value == null ? "" : String(value);
}

function timeToMinutes(value) {
    if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
        return null;
    }

    const [hours, minutes] = value.split(":").map(Number);
    return hours * 60 + minutes;
}

function validateSlotTime(slot, status) {
    const start = timeToMinutes(slot.startTime);
    const end = timeToMinutes(slot.endTime);

    if (start == null || end == null || start >= end) {
        fail(status, "Every selected slot must have a valid time range");
    }
    assertTeachingPeriod(slot, status);

    return { start, end };
}

function validateScheduleItems(items, options = {}) {
    const {
        term,
        major,
        semester,
        requireComplete = true,
        requirePublished = true,
        errorStatus = 400
    } = options;

    if (!Array.isArray(items)) {
        fail(errorStatus, "A schedule must contain at least one course");
    }

    if (items.length === 0) {
        if (requireComplete) {
            fail(errorStatus, "A schedule must contain at least one course");
        }
        return { selectedCreditHours: 0, selectedSessions: [] };
    }

    const seenCourses = new Set();
    const selectedSessions = [];
    let selectedCreditHours = 0;

    for (const item of items) {
        const course = item.course;
        const offering = item.offering;
        const selectedSlots = Array.isArray(item.selectedSlots)
            ? item.selectedSlots.map(id)
            : null;

        if (!course || !offering || selectedSlots == null) {
            fail(errorStatus, "Every schedule course must include its course, offering and slots");
        }

        const courseId = id(course._id || course.id);
        const offeringId = id(offering._id || offering.id);
        if (!courseId || !offeringId || seenCourses.has(courseId)) {
            fail(errorStatus, "A schedule cannot contain duplicate or invalid courses");
        }
        seenCourses.add(courseId);

        if (term != null && id(offering.term) !== id(term)) {
            fail(errorStatus, "A schedule offering belongs to a different academic term");
        }

        if (requirePublished && offering.isPublished !== true) {
            fail(errorStatus, "Only published course offerings can be scheduled");
        }

        if (Array.isArray(offering.eligibleMajors) && major &&
            !offering.eligibleMajors.map(String).includes(String(major))) {
            fail(errorStatus, "A course offering is not available for this major");
        }

        if (Array.isArray(offering.eligibleSemesters) && semester != null &&
            !offering.eligibleSemesters.map(Number).includes(Number(semester))) {
            fail(errorStatus, "A course offering is not available for this semester");
        }

        if (hasOppositeSemester(course, { major, currentSemester: Number(semester) })) {
            fail(errorStatus, "The course and student semesters must both be odd or both be even");
        }

        const slots = Array.isArray(offering.slots) ? offering.slots : [];
        const byId = new Map(slots.map(slot => [id(slot._id || slot.id), slot]));

        if (new Set(selectedSlots).size !== selectedSlots.length ||
            (requireComplete && selectedSlots.length === 0)) {
            fail(errorStatus, "Every scheduled course must have one complete slot selection");
        }

        const selected = selectedSlots.map(slotId => {
            const slot = byId.get(slotId);
            if (!slot) fail(errorStatus, "A schedule references a slot that does not exist");
            const times = validateSlotTime(slot, errorStatus);
            return { slot, ...times };
        });

        if (requireComplete) {
            const slotsByType = new Map();
            for (const slot of slots) {
                if (!slotsByType.has(slot.type)) slotsByType.set(slot.type, new Map());
                const groups = slotsByType.get(slot.type);
                const group = String(slot.groupNumber);
                if (!groups.has(group)) groups.set(group, []);
                groups.get(group).push(id(slot._id || slot.id));
            }

            for (const [type, groups] of slotsByType) {
                const selectedForType = selected.filter(entry => entry.slot.type === type)
                    .map(entry => id(entry.slot._id || entry.slot.id));
                const matchingGroups = [...groups.values()].filter(groupSlots =>
                    groupSlots.every(slotId => selectedForType.includes(slotId))
                );

                if (matchingGroups.length !== 1) {
                    fail(errorStatus, `Select one complete ${type} group for every course`);
                }

                const selectedGroupSlots = new Set(matchingGroups[0]);
                if (selectedForType.some(slotId => !selectedGroupSlots.has(slotId))) {
                    fail(errorStatus, `A course cannot combine multiple ${type} groups`);
                }
            }
        }

        selectedSessions.push(...selected.map(entry => ({
            ...entry,
            courseId,
            offeringId
        })));
        selectedCreditHours += Number(course.creditHours);
        if (!Number.isFinite(Number(course.creditHours)) || Number(course.creditHours) < 0) {
            fail(errorStatus, "Course credit hours must be a finite non-negative number");
        }
    }

    for (let i = 0; i < selectedSessions.length; i += 1) {
        for (let j = i + 1; j < selectedSessions.length; j += 1) {
            const left = selectedSessions[i];
            const right = selectedSessions[j];
            if (left.slot.day === right.slot.day &&
                left.start < right.end && right.start < left.end) {
                fail(errorStatus, "Selected schedule slots overlap");
            }
        }
    }

    return { selectedCreditHours, selectedSessions };
}

module.exports = { validateScheduleItems, timeToMinutes };
