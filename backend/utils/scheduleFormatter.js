const TEACHING_DAYS = Object.freeze([
    "Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"
]);

const formatScheduleCourses = (schedule, { allowMissingReferences = false } = {}) => {
    const formattedCourses = [];

    for (const [index, item] of schedule.courses.entries()) {

        if ((!item.course || !item.offering) && !allowMissingReferences) {
            throw new Error(
                "Schedule references a missing course or offering"
            );
        }

        const selectedIds = item.selectedSlots.map(id =>
            id.toString()
        );

        const selectedSlots = (item.offering?.slots || []).filter(slot =>
            selectedIds.includes(slot._id.toString())
        );

        formattedCourses.push({
            courseCode: item.course?.code || `Unavailable course ${index + 1}`,
            courseName: item.course?.name || "Course catalogue information is unavailable",
            creditHours: item.course?.creditHours ?? null,
            slots: selectedSlots.map(slot => ({
                type: slot.type,
                groupNumber: slot.groupNumber,
                day: slot.day,
                startTime: slot.startTime,
                endTime: slot.endTime,
                room: slot.room
            }))
        });
    }

    return formattedCourses;
};
const buildWeeklyTimetable = (formattedCourses) => {

    const weeklyTimetable = [];

    for (const day of TEACHING_DAYS) {

        const sessions = [];

        for (const course of formattedCourses) {

            for (const slot of course.slots) {

                if (slot.day === day) {

                    sessions.push({
                        courseCode: course.courseCode,
                        courseName: course.courseName,
                        type: slot.type,
                        groupNumber: slot.groupNumber,
                        startTime: slot.startTime,
                        endTime: slot.endTime,
                        room: slot.room
                    });

                }
            }
        }

        sessions.sort((a, b) =>
            a.startTime.localeCompare(b.startTime)
        );

        if (sessions.length > 0) {
            weeklyTimetable.push({
                day: day,
                sessions: sessions
            });
        }
    }

    return weeklyTimetable;
};
module.exports = {
    TEACHING_DAYS,
    formatScheduleCourses,
    buildWeeklyTimetable
};
