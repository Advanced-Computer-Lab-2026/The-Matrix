const express = require("express");

const router = express.Router();

const { protect, authorize } = require("../middleware/auth");


const {
    addSlot,
    updateCourseOffering,
    updateSlot,
    deleteCourseOffering,
    deleteSlot,
    updatePublicationStatus
} = require("../controllers/offeringManagementController");

// Only administrators can modify course offerings
router.use(protect, authorize("administrator"));

// Req 25
router.put("/:id", updateCourseOffering);
router.put("/:id/slots/:slotId", updateSlot);
router.post("/:id/slots", addSlot);

// Req 26
router.delete("/:id", deleteCourseOffering);
router.delete("/:id/slots/:slotId", deleteSlot);

// Req 27
router.patch("/:id/publication", updatePublicationStatus);

module.exports = router;