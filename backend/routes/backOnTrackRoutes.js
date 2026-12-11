// Back on Track (Sprint 3 extra feature): counseling support for struggling students.
// Mounted at /api/back-on-track. Every route checks the role here and ownership in the controller.

const express = require("express");
const { protect, authorize } = require("../middleware/auth");
const c = require("../controllers/backOnTrackController");

const router = express.Router();
router.use(protect);

const STUDENTS = ["normal_student", "advising_student"];

// Administrator: counselors and the support catalog (UC-1, UC-2, UC-3)
router.get("/counselors", authorize("administrator", "coordinator"), c.listCounselors);
router.post("/counselors", authorize("administrator"), c.createCounselor);
router.patch("/counselors/:id/status", authorize("administrator"), c.setCounselorStatus);
router.get("/students/:studentId/counselor", authorize("administrator", "coordinator"), c.studentCounselor);
router.put("/students/:studentId/counselor", authorize("administrator"), c.assignCounselor);
router.get("/resources", authorize("administrator", "counselor"), c.listResources);
router.post("/resources", authorize("administrator"), c.createResource);
router.delete("/resources/:id", authorize("administrator"), c.removeResource);

// AI monitoring, run after grades are released (UC-4)
router.post("/monitoring/run", authorize("administrator", "coordinator"), c.runMonitoringNow);
router.get("/monitoring/status", authorize("administrator", "coordinator"), c.monitoringStatusNow);

// Staff: referrals, status, recommendations, transfer clearance (UC-5, UC-14, UC-16, UC-18)
router.post("/referrals", authorize("advisor"), c.refer);
router.get("/students/:studentId/status", authorize("advisor", "coordinator", "administrator"), c.staffStudentStatus);
router.post("/students/:studentId/clear-transfer", authorize("advisor"), c.clearTransfer);
router.get("/recommendations", authorize("advisor", "coordinator"), c.myRecommendations);
router.patch("/recommendations/:id", authorize("advisor", "coordinator"), c.answerRecommendation);
router.get("/statistics", authorize("coordinator", "administrator"), c.statistics);

// Student (UC-6, UC-7, UC-9, UC-10, UC-13, UC-14)
router.get("/me", authorize(...STUDENTS), c.studentOverview);
router.post("/offers/:id/respond", authorize(...STUDENTS), c.respondToOffer);
router.put("/me/check-in", authorize(...STUDENTS), c.saveCheckIn);
router.get("/me/slots", authorize(...STUDENTS), c.availableSlots);
router.post("/sessions/:id/book", authorize(...STUDENTS), c.bookSession);
router.post("/sessions/:id/cancel", authorize(...STUDENTS, "counselor"), c.cancelSession);
router.patch("/me/plan/:id", authorize(...STUDENTS), c.updateMyPlanItem);

// Counselor (UC-8, UC-11, UC-12, UC-17, UC-18, UC-19)
router.get("/counselor/slots", authorize("counselor"), c.mySlots);
router.post("/counselor/slots", authorize("counselor"), c.createSlot);
router.delete("/counselor/slots/:id", authorize("counselor"), c.removeSlot);
router.get("/counselor/cases", authorize("counselor"), c.myCases);
router.get("/counselor/cases/:id", authorize("counselor"), c.caseDetail);
router.put("/counselor/sessions/:id/note", authorize("counselor"), c.saveSessionNote);
router.put("/counselor/cases/:id/root-cause", authorize("counselor"), c.saveRootCause);
router.post("/counselor/cases/:id/plan", authorize("counselor"), c.addPlanItem);
router.delete("/counselor/cases/:id/plan/:itemId", authorize("counselor"), c.removePlanItem);
router.post("/counselor/cases/:id/recommendations", authorize("counselor"), c.sendRecommendation);
router.post("/counselor/cases/:id/close", authorize("counselor"), c.closeCase);

module.exports = router;
