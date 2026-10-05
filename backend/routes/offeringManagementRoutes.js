const express = require("express");

const router = express.Router();

const {
    updateCourseOffering,
    updateSlot,
    deleteCourseOffering,
    deleteSlot
} = require("../controllers/offeringManagementController");

const {
    updateCourseOffering,
    updateSlot,
    deleteCourseOffering,
    deleteSlot,
    updatePublicationStatus
} = require("../controllers/offeringManagementController");


// Req 25
router.put("/:id", updateCourseOffering);
router.put("/:id/slots/:slotId", updateSlot);

// Req 26
router.delete("/:id", deleteCourseOffering);
router.delete("/:id/slots/:slotId", deleteSlot);

// Req 27
router.patch("/:id/publication", updatePublicationStatus);

module.exports = router;