const mongoose = require("mongoose");

const scheduleTemplateSchema = new mongoose.Schema(
    {
        term: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AcademicTerm",
            required: true
        },

        major: {
            type: String,
            enum: ["CSEN", "DMET"],
            required: true
        },

        semester: {
            type: Number,
            required: true,
            min: 1
        },

        studyGroup: {
            type: String,
            required: true
        },

        courses: [
            {
                courseOffering: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "CourseOffering",
                    required: true
                },

                selectedSlots: [
                    {
                        type: mongoose.Schema.Types.ObjectId,
                        required: true
                    }
                ]
            }
        ],

        isPublished: {
            type: Boolean,
            default: false
        }
    },
    {
        timestamps: true
    }
);

scheduleTemplateSchema.index(
    {
        term: 1,
        major: 1,
        semester: 1,
        studyGroup: 1
    },
    {
        unique: true
    }
);

module.exports = mongoose.model(
    "ScheduleTemplate",
    scheduleTemplateSchema
);