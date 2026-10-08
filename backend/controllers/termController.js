const AcademicTerm = require("../models/AcademicTerm");

const createTerm = async (req, res) => {
    try {
        const newTerm = await AcademicTerm.create(req.body);
        res.status(201).json({ success: true, data: newTerm });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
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
        return res.status(400).json({ success: false, error: error.message });
    }
};

// New Delete Function
const deleteTerm = async (req, res) => {
    try {
        const deletedTerm = await AcademicTerm.findByIdAndDelete(req.params.id);
        if (!deletedTerm) {
            return res.status(404).json({ success: false, error: "Term not found" });
        }
        res.status(200).json({ success: true, message: "Term deleted successfully" });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
};

module.exports = { createTerm, updateTerm, deleteTerm };