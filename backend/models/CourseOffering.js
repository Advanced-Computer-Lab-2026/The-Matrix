const mongoose = require("mongoose");
const { teachingPeriodForSlot } = require('../services/teachingPeriods');

const slotSchema = new mongoose.Schema(
    {
        type: {
            type: String,
            enum: ["lecture", "tutorial", "lab"],
            required: true
        },

        groupNumber: {
            type: String,
            required: true
        },

        day: {
            type: String,
            required: true
        },

        startTime: {
            type: String,
            required: true,
            match: [/^([01]\d|2[0-3]):[0-5]\d$/, "startTime must use HH:MM"]
        },

        endTime: {
            type: String,
            required: true,
            match: [/^([01]\d|2[0-3]):[0-5]\d$/, "endTime must use HH:MM"]
        },

        room: {
            type: String,
            required: true,
            set(value) {
                return this.type === 'lecture' && typeof value === 'string'
                    ? value.trim().toUpperCase().replace(/^H\s+(?=\d)/, 'H') : value;
            },
            validate: {
                validator(value) { return this.type !== 'lecture' || /^H\d+$/.test(value); },
                message: 'Lecture locations must be H halls, for example H16.'
            }
        },

        maximumCapacity: {
            type: Number,
            required: true,
            min: 1,
            validate: {
                validator: value => Number.isInteger(value) && Number.isFinite(value),
                message: "maximumCapacity must be a finite positive integer"
            }
        },

        assignedStudentCount: {
            type: Number,
            default: 0,
            min: 0,
            validate: {
                validator: value => Number.isInteger(value) && Number.isFinite(value),
                message: "assignedStudentCount must be a finite non-negative integer"
            }
        }
    },
    {
        _id: true
    }
);

slotSchema.virtual("remainingCapacity").get(function () {
    return Math.max(0, Number(this.maximumCapacity || 0) - Number(this.assignedStudentCount || 0));
});
slotSchema.set("toJSON", { virtuals: true });
slotSchema.set("toObject", { virtuals: true });

const courseOfferingSchema = new mongoose.Schema(
    {
        course: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Course",
            required: true
        },

        term: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AcademicTerm",
            required: true
        },

        instructors: [
            {
                name: {
                    type: String,
                    required: true,
                    trim: true
                },

                email: {
                    type: String,
                    required: true,
                    trim: true,
                    lowercase: true
                }
            }
        ],

        eligibleMajors: [
            {
                type: String,
                enum: ["CSEN", "DMET"]
            }
        ],

        eligibleSemesters: [
            {
                type: Number,
                min: 1
            }
        ],

        isPublished: {
            type: Boolean,
            default: false
        },

        slots: [slotSchema]
    },
    {
        timestamps: true
    }
);

courseOfferingSchema.set("toJSON", { virtuals: true });
courseOfferingSchema.set("toObject", { virtuals: true });

courseOfferingSchema.index(
    { course: 1, term: 1 },
    { unique: true }
);

courseOfferingSchema.pre("validate", function () {
    const validTime = value => typeof value === "string" &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    const minutes = value => {
        const [hours, mins] = value.split(":").map(Number);
        return hours * 60 + mins;
    };

    for (const slot of this.slots || []) {
        if (!teachingPeriodForSlot(slot)) {
            this.invalidate('slots', 'Every session must use one of the five fixed teaching periods.');
        }
        if (Number(slot.assignedStudentCount || 0) > Number(slot.maximumCapacity || 0)) {
            this.invalidate(
                "slots",
                "assignedStudentCount cannot exceed maximumCapacity"
            );
        }
        if (validTime(slot.startTime) && validTime(slot.endTime) &&
            minutes(slot.startTime) >= minutes(slot.endTime)) {
            this.invalidate("slots", "Slot end time must be after start time");
        }
    }
});

module.exports = mongoose.model(
    "CourseOffering",
    courseOfferingSchema
);
