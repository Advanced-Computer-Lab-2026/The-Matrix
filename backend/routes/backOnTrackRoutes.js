// Back on Track (Sprint 3 extra feature): advisor support for struggling students.
// Mounted at /api/back-on-track. Every route checks the role here and ownership in the controller.
// Meetings are booked through the shared Advising appointments calendar.

const express = require("express");
const { protect, authorize } = require("../middleware/auth");
const c = require("../controllers/backOnTrackController");

const router = express.Router();
router.use(protect);

const STUDENTS = ["normal_student", "advising_student"];
const STAFF = ["advisor", "coordinator", "administrator"];

// Coordinator / Administrator: advisor case loads, assignment, catalog (UC-2, UC-3)
router.get("/advisors", authorize("administrator", "coordinator"), c.listAdvisors);
router.get("/assignments", authorize("administrator"), c.listAssignments);
router.put("/students/:studentId/advisor", authorize("administrator"), c.assignAdvisor);
router.get("/resources", authorize(...STAFF), c.listResources);
router.post("/resources", authorize("administrator"), c.createResource);
router.delete("/resources/:id", authorize("administrator"), c.removeResource);

// AI monitoring, run after grades are released (UC-4)
router.post("/monitoring/run", authorize("administrator", "coordinator"), c.runMonitoringNow);
router.post("/monitoring/preview", authorize("administrator", "coordinator"), c.previewMonitoring);
router.get("/monitoring/status", authorize("administrator", "coordinator"), c.monitoringStatusNow);
router.get("/statistics", authorize("coordinator", "administrator"), c.statistics);

// Staff view of one student, advisor offers, transfer clearance (UC-5, UC-14, UC-16)
router.get("/students/:studentId/status", authorize(...STAFF), c.staffStudentStatus);
router.post("/referrals", authorize("advisor"), c.refer);
router.post("/students/:studentId/clear-transfer", authorize("advisor"), c.clearTransfer);

// Student (UC-6, UC-7, UC-13, UC-14)
router.get("/me", authorize(...STUDENTS), c.studentOverview);
router.post("/me/request-support", authorize(...STUDENTS), c.requestSupport);
router.post("/offers/:id/respond", authorize(...STUDENTS), c.respondToOffer);
router.put("/me/check-in", authorize(...STUDENTS), c.saveCheckIn);
router.patch("/me/plan/:id", authorize(...STUDENTS), c.updateMyPlanItem);

// Case advisor (UC-8, UC-11, UC-12, UC-17, UC-19)
router.get("/advisor/cases", authorize("advisor"), c.myCases);
router.get("/advisor/cases/:id", authorize("advisor"), c.caseDetail);
router.put("/advisor/meetings/:id/note", authorize("advisor"), c.saveMeetingNote);
router.put("/advisor/cases/:id/root-cause", authorize("advisor"), c.saveRootCause);
router.post("/advisor/cases/:id/plan", authorize("advisor"), c.addPlanItem);
router.put("/advisor/cases/:id/plan/order", authorize("advisor"), c.reorderPlan);
router.patch("/advisor/cases/:id/plan/:itemId", authorize("advisor"), c.editPlanItem);
router.delete("/advisor/cases/:id/plan/:itemId", authorize("advisor"), c.removePlanItem);
router.post("/advisor/cases/:id/close", authorize("advisor"), c.closeCase);

module.exports = router;
