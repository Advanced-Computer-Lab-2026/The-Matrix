// Student job postings: Junior TA positions and ushers for university events.
// Administrators and coordinators post, edit and close them; students browse open ones.
const mongoose = require("mongoose");
const { localDate, universityTimeZone } = require("../services/calendarEvents");

const JOB_TYPES = ["junior_ta", "event_usher"];
const JOB_STATUSES = ["Open", "Closed"];

const jobPostingSchema = new mongoose.Schema(
    {
        type: { type: String, enum: JOB_TYPES, required: true },
        title: { type: String, required: true, trim: true, maxlength: 120 },
        description: { type: String, required: true, trim: true, maxlength: 2000 },
        // Junior TA only: the course the TA supports.
        course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", default: null },
        // Event usher only: when and where the event takes place.
        eventName: { type: String, trim: true, maxlength: 120, default: "" },
        eventDate: { type: Date, default: null },
        eventLocation: { type: String, trim: true, maxlength: 120, default: "" },
        deadline: { type: Date, required: true },
        eligibility: {
            completedCourse: { type: Boolean, default: false },
            maxCourseGrade: { type: Number, min: 0.7, max: 4 },
            maxGpa: { type: Number, min: 0.7, max: 5 },
            minSemester: { type: Number, min: 1, max: 30, validate: Number.isInteger }
        },
        session: {
            startsAt: { type: Date },
            endsAt: { type: Date },
            location: { type: String, trim: true, maxlength: 200 }
        },
        status: { type: String, enum: JOB_STATUSES, default: "Open" },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
    },
    { timestamps: true, optimisticConcurrency: true }
);

jobPostingSchema.pre("validate", function () {
    if ((this.session.startsAt || this.session.endsAt || this.session.location)
        && !(this.session.startsAt && this.session.endsAt > this.session.startsAt && this.session.location)) {
        this.invalidate("session", "The work session needs a start, a later end, and a location");
    }
    if (this.deadline && this.session.startsAt
        && this.deadline.toISOString().slice(0, 10) > localDate(this.session.startsAt, universityTimeZone())) {
        this.invalidate("deadline", "The application deadline must be on or before the work session");
    }
    if (this.type === "junior_ta" && !this.course) {
        this.invalidate("course", "A Junior TA job needs a course");
    }
    if (this.type === "event_usher") {
        if (!this.eventName) this.invalidate("eventName", "An event usher job needs the event name");
        if (!this.eventDate) this.invalidate("eventDate", "An event usher job needs the event date");
        if (!this.eventLocation) this.invalidate("eventLocation", "An event usher job needs the event location");
        if (this.eventDate && this.deadline && this.deadline > this.eventDate) {
            this.invalidate("deadline", "The application deadline must be on or before the event date");
        }
    }
});

jobPostingSchema.index({ status: 1, deadline: 1 });

module.exports = mongoose.model("JobPosting", jobPostingSchema);
module.exports.JOB_TYPES = JOB_TYPES;
module.exports.JOB_STATUSES = JOB_STATUSES;
