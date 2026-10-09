const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
    getTerms,
    getTermById,
    createTerm,
    updateTerm,
    deleteTerm
} = require("../controllers/termController");

// Authenticated users need read-only term data for schedules and preferences.
router.get("/", protect, getTerms);
router.get("/:id", protect, getTermById);

// Only administrators can manage academic terms
router.use(protect, authorize("administrator"));

// Route to create a term
router.post("/", createTerm);

// Routes for a specific term by ID
router.route("/:id")
    .put(updateTerm)
    .delete(deleteTerm); // This line fixes your error!

module.exports = router;
