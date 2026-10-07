const mongoose = require("mongoose");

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
            required: true
        },

        endTime: {
            type: String,
            required: true
        },

        room: {
            type: String,
            required: true
        },

        maximumCapacity: {
            type: Number,
            required: true,
            min: 1
        },

        assignedStudentCount: {
            type: Number,
            default: 0,
            min: 0
        }
    },
    {
        _id: true
    }
);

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

courseOfferingSchema.index(
    { course: 1, term: 1 },
    { unique: true }
);

module.exports = mongoose.model(
    "CourseOffering",
    courseOfferingSchema
);