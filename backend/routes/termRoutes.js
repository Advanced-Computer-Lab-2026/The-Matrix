const express = require("express");
const router = express.Router();
const { createTerm, updateTerm, deleteTerm } = require("../controllers/termController");

// Route to create a term
router.post("/", createTerm);

// Routes for a specific term by ID
router.route("/:id")
    .put(updateTerm)
    .delete(deleteTerm); // This line fixes your error!

module.exports = router;