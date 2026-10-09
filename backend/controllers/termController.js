const AcademicTerm = require("../models/AcademicTerm");
const SchedulingPreference = require("../models/SchedulingPreference");
const CourseOffering = require("../models/CourseOffering");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const Schedule = require("../models/Schedule");
const AcademicRecord = require("../models/AcademicRecord");
const ScheduleTemplate = require("../models/ScheduleTemplate");
const SwapRequest = require("../models/SwapRequest");

const isActiveTermConflict = error =>
    error.code === 11000 &&
    (
        error.keyPattern?.isActive === 1 ||
        error.keyValue?.isActive === true
    );

const createTerm = async (req, res) => {
    try {
        const newTerm = await AcademicTerm.create(req.body);
        res.status(201).json({ success: true, data: newTerm });
    } catch (error) {
        if (isActiveTermConflict(error)) {
            return res.status(409).json({
                success: false,
                error: "Another academic term is already active. Deactivate it first."
            });
        }

        return res.status(400).json({
            success: false,
            error: error.message
        });
    }
};

const updateTerm = async (req, res) => {
    try {
        const term = await AcademicTerm.findById(req.params.id);
        if (!term) {
            return res.status(404).json({ success: false, error: "Term not found" });
        }
        const editableFields = [
            "academicYear", "season", "termStart", "termEnd",
            "teachingStart", "teachingEnd", "advisingDeadline",
            "swapDeadline", "isActive"
        ];
        for (const field of editableFields) {
            if (Object.prototype.hasOwnProperty.call(req.body, field)) {
                term.set(field, req.body[field]);
            }
        }
        // save validates the entire resulting document, including unchanged dates.
        await term.save();
        return res.status(200).json({ success: true, data: term });
    } catch (error) {
        if (isActiveTermConflict(error)) {
            return res.status(409).json({
                success: false,
                error: "Another academic term is already active. Deactivate it first."
            });
        }

        return res.status(400).json({
            success: false,
            error: error.message
        });
    }
};

// New Delete Function
const deleteTerm = async (req, res) => {
    try {
        const term = await AcademicTerm.findById(req.params.id);

        if (!term) {
            return res.status(404).json({
                success: false,
                error: "Term not found"
            });
        }

        // Check whether other records reference this term
        const dependentModels = [
            SchedulingPreference,
            CourseOffering,
            ExtraHoursRequest,
            Schedule,
            AcademicRecord,
            ScheduleTemplate,
            SwapRequest
        ];

        const references = await Promise.all(
            dependentModels.map(Model =>
                Model.exists({ term: term._id })
            )
        );

        if (references.some(Boolean)) {
            return res.status(409).json({
                success: false,
                error:
                    "Cannot delete an academic term that is referenced by existing records"
            });
        }

        await AcademicTerm.findByIdAndDelete(term._id);

        return res.status(200).json({
            success: true,
            message: "Term deleted successfully"
        });

    } catch (error) {
        return res.status(400).json({
            success: false,
            error: error.message
        });
    }
};

module.exports = { createTerm, updateTerm, deleteTerm };