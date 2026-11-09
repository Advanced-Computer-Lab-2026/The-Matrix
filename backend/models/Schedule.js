const mongoose = require("mongoose");

const scheduleCourseSchema = new mongoose.Schema(
    {
        course: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Course",
            required: true
        },

        offering: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "CourseOffering",
            required: true
        },

        selectedSlots: [
            {
                type: mongoose.Schema.Types.ObjectId,
                required: true
            }
        ],

        mandatory: {
            type: Boolean,
            default: false
        },

        extraHours: {
            type: Boolean,
            default: false
        }
    },
    {
        _id: true
    }
);

const scheduleSchema = new mongoose.Schema(
    {
        student: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Student",
            required: true
        },

        term: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AcademicTerm",
            required: true
        },

        scheduleType: {
            type: String,
            enum: ["standard", "advising"],
            required: true
        },

        standardGroup: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "ScheduleTemplate",
            default: null
        },

        courses: [scheduleCourseSchema],

        bachelorProject: {
            type: new mongoose.Schema({
                season: { type: String, enum: ["Winter", "Spring"], required: true },
                addedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
                addedAt: { type: Date, default: Date.now, required: true }
            }, { _id: false }),
            default: null
        },

        status: {
            type: String,
            enum: [
                "Draft",
                "Ready for Student Review",
                "Ready to Process",
                "Processed"
            ],
            default: "Draft"
        },

        version: {
            type: Number,
            default: 1,
            min: 1
        },

        selectedCreditHours: {
            type: Number,
            default: 0,
            min: 0
        },

        allowedCreditHours: {
            type: Number,
            default: 0,
            min: 0
        },

        extraCreditHours: {
            type: Number,
            default: 0,
            min: 0
        },

        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        processedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

scheduleSchema.index(
    { student: 1, term: 1 },
    { unique: true }
);

module.exports = mongoose.model(
    "Schedule",
    scheduleSchema
);
