const formatScheduleCourses = (schedule) => {
    const formattedCourses = [];

    for (const item of schedule.courses) {

        if (!item.course || !item.offering) {
            throw new Error(
                "Schedule references a missing course or offering"
            );
        }

        const selectedIds = item.selectedSlots.map(id =>
            id.toString()
        );

        const selectedSlots = item.offering.slots.filter(slot =>
            selectedIds.includes(slot._id.toString())
        );

        formattedCourses.push({
            courseCode: item.course.code,
            courseName: item.course.name,
            creditHours: item.course.creditHours,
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

    const days = [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday"
    ];

    const weeklyTimetable = [];

    for (const day of days) {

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
    formatScheduleCourses,
    buildWeeklyTimetable
};