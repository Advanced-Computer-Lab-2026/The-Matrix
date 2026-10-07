const mongoose = require("mongoose");

const courseSchema = new mongoose.Schema(
    {
        code: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            uppercase: true
        },

        name: {
            type: String,
            required: true,
            trim: true
        },

        creditHours: {
            type: Number,
            required: true,
            min: 0
        },

        courseType: {
            type: String,
            enum: ["core", "elective", "huma"],
            required: true
        },

        faculty: {
            type: String,
            enum: ["engineering"],
            default: "engineering",
            required: true,
            trim: true,
            lowercase: true
        },

        majors: {
            type: [{ type: String, enum: ["CSEN", "DMET"], uppercase: true, trim: true }],
            required: true,
            validate: { validator: values => values.length > 0, message: "At least one major is required" }
        },

        recommendedSemestersByMajor: {
            CSEN: { type: Number, min: 1 },
            DMET: { type: Number, min: 1 }
        },

        recommendedSemester: {
            type: Number,
            min: 1
        },

        offeringSeasons: [
            {
                type: String,
                enum: ["Winter", "Spring", "Summer"]
            }
        ],

        prerequisites: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Course"
            }
        ]
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model(
    "Course",
    courseSchema
);