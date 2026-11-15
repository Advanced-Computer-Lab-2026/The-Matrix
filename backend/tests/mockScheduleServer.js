
const express = require("express");

const {
    formatScheduleCourses,
    buildWeeklyTimetable
} = require("../utils/scheduleFormatter");

const app = express();
const PORT = 5051;

// Fake schedule stored locally, NOT in MongoDB
const mockSchedule = {
    status: "Processed",
    courses: [
        {
            course: {
                code: "CSEN601",
                name: "Example Computer Science Course",
                creditHours: 3
            },

            offering: {
                slots: [
                    {
                        _id: "slot1",
                        type: "lecture",
                        groupNumber: "L1",
                        day: "Sunday",
                        startTime: "10:00",
                        endTime: "11:30",
                        room: "C7.01"
                    },
                    {
                        _id: "slot2",
                        type: "tutorial",
                        groupNumber: "T1",
                        day: "Monday",
                        startTime: "12:00",
                        endTime: "13:30",
                        room: "C3.01"
                    },
                    {
                        _id: "slot3",
                        type: "tutorial",
                        groupNumber: "T2",
                        day: "Tuesday",
                        startTime: "12:00",
                        endTime: "13:30",
                        room: "C3.02"
                    }
                ]
            },

            // Student has L1 and T2, NOT T1
            selectedSlots: ["slot1", "slot3"]
        },

        {
            course: {
                code: "CSEN602",
                name: "Example Programming Course",
                creditHours: 4
            },

            offering: {
                slots: [
                    {
                        _id: "slot4",
                        type: "lab",
                        groupNumber: "B1",
                        day: "Wednesday",
                        startTime: "14:00",
                        endTime: "15:30",
                        room: "D4.03"
                    }
                ]
            },

            selectedSlots: ["slot4"]
        }
    ]
};

// Temporary mock endpoint
app.get("/api/student-schedules/:studentId", (req, res) => {

    if (req.params.studentId !== "61-10002") {
        return res.status(404).json({
            message: "Mock student not found"
        });
    }

    const formattedCourses = formatScheduleCourses(mockSchedule);

    const weeklyTimetable = buildWeeklyTimetable(formattedCourses);

    return res.status(200).json({
        message: "Schedule found",
        studentId: "61-10002",
        status: mockSchedule.status,
        courses: formattedCourses,
        weeklyTimetable: weeklyTimetable
    });
});

app.listen(PORT, "127.0.0.1", () => {
    console.log(`Mock server running on port ${PORT}`);
});
