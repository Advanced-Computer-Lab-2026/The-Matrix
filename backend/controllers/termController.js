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
        const updatedTerm = await AcademicTerm.findByIdAndUpdate(
            req.params.id, 
            req.body, 
            { new: true, runValidators: true }
        );
        if (!updatedTerm) {
            return res.status(404).json({ success: false, error: "Term not found" });
        }
        res.status(200).json({ success: true, data: updatedTerm });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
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