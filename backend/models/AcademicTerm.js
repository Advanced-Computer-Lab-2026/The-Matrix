const mongoose = require("mongoose");

const academicTermSchema = new mongoose.Schema(
    {
        academicYear: {
            type: String,
            required: true
        },

        season: {
            type: String,
            enum: ["Winter", "Spring", "Summer"],
            required: true
        },

        termStart: {
            type: Date,
            required: true
        },

        termEnd: {
            type: Date,
            required: true
        },

        teachingStart: {
            type: Date,
            required: true
        },

        teachingEnd: {
            type: Date,
            required: true
        },

        advisingDeadline: {
            type: Date,
            required: true
        },

        swapDeadline: {
            type: Date,
            required: true
        },

        isActive: {
            type: Boolean,
            default: false
        }
    },
    {
        timestamps: true
    }
);

academicTermSchema.pre("validate", function () {
    if (
        this.termStart &&
        this.termEnd &&
        this.termStart >= this.termEnd
    ) {
        this.invalidate(
            "termEnd",
            "termEnd must be after termStart"
        );
    }

    if (
        this.teachingStart &&
        this.teachingEnd &&
        this.teachingStart >= this.teachingEnd
    ) {
        this.invalidate(
            "teachingEnd",
            "teachingEnd must be after teachingStart"
        );
    }

    if (
        this.termStart &&
        this.teachingStart &&
        this.teachingStart < this.termStart
    ) {
        this.invalidate(
            "teachingStart",
            "Teaching must start within the term"
        );
    }

    if (
        this.termEnd &&
        this.teachingEnd &&
        this.teachingEnd > this.termEnd
    ) {
        this.invalidate(
            "teachingEnd",
            "Teaching must end within the term"
        );
    }
});

// Allow only one active academic term.
academicTermSchema.index(
    { isActive: 1 },
    {
        unique: true,
        partialFilterExpression: { isActive: true },
        name: "one_active_term"
    }
);

// Prevent duplicate year/season combinations.
academicTermSchema.index(
    { academicYear: 1, season: 1 },
    { unique: true }
);

// Allow only one active academic term at a time
academicTermSchema.index(
    { isActive: 1 },
    {
        unique: true,
        partialFilterExpression: { isActive: true }
    }
);

module.exports = mongoose.model(
    "AcademicTerm",
    academicTermSchema
);