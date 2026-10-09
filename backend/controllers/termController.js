
const AcademicTerm = require("../models/AcademicTerm");
const SchedulingPreference = require("../models/SchedulingPreference");
const CourseOffering = require("../models/CourseOffering");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const Schedule = require("../models/Schedule");
const AcademicRecord = require("../models/AcademicRecord");
const ScheduleTemplate = require("../models/ScheduleTemplate");
const SwapRequest = require("../models/SwapRequest");

const getTerms = async (req, res) => {
    try {
        const terms = await AcademicTerm.find().sort({ academicYear: -1, season: 1 });
        return res.status(200).json({ count: terms.length, terms });
    } catch (error) {
        return res.status(500).json({ message: "Failed to retrieve academic terms" });
    }
};

const getTermById = async (req, res) => {
    try {
        const term = await AcademicTerm.findById(req.params.id);
        if (!term) return res.status(404).json({ message: "Term not found" });
        return res.status(200).json({ term });
    } catch (error) {
        return res.status(400).json({ message: "Invalid term ID" });
    }
};

function sendError(res, error) {
    if (error.code === 11000) {
        const activeTermConflict =
            error.keyPattern?.isActive ||
            error.message.includes("one_active_term");

        return res.status(409).json({
            success: false,
            error: activeTermConflict
                ? "Another academic term is already active. Deactivate it first."
                : "An academic term with this year and season already exists."
        });
    }

    return res.status(400).json({
        success: false,
        error: error.message
    });
}

const createTerm = async (req, res) => {
    try {
        if (
            req.body.isActive === true &&
            await AcademicTerm.exists({ isActive: true })
        ) {
            return res.status(409).json({
                success: false,
                error:
                    "Another academic term is already active. Deactivate it first."
            });
        }

        const term = await AcademicTerm.create(req.body);

        return res.status(201).json({
            success: true,
            data: term
        });
    } catch (error) {
        return sendError(res, error);
    }
};

const updateTerm = async (req, res) => {
    try {
        const term = await AcademicTerm.findById(req.params.id);

        if (!term) {
            return res.status(404).json({
                success: false,
                error: "Term not found"
            });
        }

        if (
            req.body.isActive === true &&
            await AcademicTerm.exists({
                isActive: true,
                _id: { $ne: term._id }
            })
        ) {
            return res.status(409).json({
                success: false,
                error:
                    "Another academic term is already active. Deactivate it first."
            });
        }

        const editableFields = [
            "academicYear",
            "season",
            "termStart",
            "termEnd",
            "teachingStart",
            "teachingEnd",
            "advisingDeadline",
            "swapDeadline",
            "isActive"
        ];

        for (const field of editableFields) {
            if (
                Object.prototype.hasOwnProperty.call(req.body, field)
            ) {
                term.set(field, req.body[field]);
            }
        }

        await term.save();

        return res.status(200).json({
            success: true,
            data: term
        });
    } catch (error) {
        return sendError(res, error);
    }
};

const deleteTerm = async (req, res) => {
    try {
        const term = await AcademicTerm.findById(req.params.id);

        if (!term) {
            return res.status(404).json({
                success: false,
                error: "Term not found"
            });
        }

        // Prevent deletion if other records reference this term.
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
        return sendError(res, error);
    }
};

module.exports = {
    getTerms,
    getTermById,
    createTerm,
    updateTerm,
    deleteTerm
};
