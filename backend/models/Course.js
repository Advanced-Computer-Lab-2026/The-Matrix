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
            min: 0,
            validate: {
                validator: value => Number.isFinite(value),
                message: "creditHours must be finite"
            }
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
            CSEN: {
                type: Number,
                min: 1,
                validate: {
                    validator: value => Number.isFinite(value),
                    message: "CSEN recommended semester must be finite"
                }
            },
            DMET: {
                type: Number,
                min: 1,
                validate: {
                    validator: value => Number.isFinite(value),
                    message: "DMET recommended semester must be finite"
                }
            }
        },

        recommendedSemester: {
            type: Number,
            min: 1,
            validate: {
                validator: value => value == null || Number.isFinite(value),
                message: "recommendedSemester must be finite"
            }
        },

        offeringSeasons: {
            type: [{
                type: String,
                enum: ["Winter", "Spring", "Summer"]
            }],
            required: true,
            validate: {
                validator: values => Array.isArray(values) && values.length > 0,
                message: "At least one offering season is required"
            }
        },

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
