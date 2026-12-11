const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const { listJobs, listSavedJobs, setSavedJob, relatedEvent, createJob, updateJob, setJobStatus } = require("../controllers/jobController");
const {
    getQuestionSets, updateQuestionSet, resetQuestionSet, applyToJob, getMyApplications, withdrawApplication,
    listApplications, decideApplication, respondToInterview
} = require("../controllers/jobApplicationController");

const STAFF = ["administrator", "coordinator"];
const STUDENTS = ["normal_student", "advising_student"];

// Application questions: everyone involved reads them; staff edit them for each job type.
router.get("/questions", protect, authorize(...STAFF, ...STUDENTS), getQuestionSets);
router.put("/questions/:type", protect, authorize(...STAFF), updateQuestionSet);
router.delete("/questions/:type", protect, authorize(...STAFF), resetQuestionSet);

// Students apply, follow their applications and may withdraw them.
router.get("/my-applications", protect, authorize(...STUDENTS), getMyApplications);
router.get("/saved", protect, authorize(...STUDENTS), listSavedJobs);
router.put("/:id/saved", protect, authorize(...STUDENTS), setSavedJob);
router.delete("/:id/saved", protect, authorize(...STUDENTS), setSavedJob);
router.get("/:id/event", protect, authorize(...STUDENTS), relatedEvent);
router.post("/:id/apply", protect, authorize(...STUDENTS), applyToJob);
router.patch("/applications/:id/withdraw", protect, authorize(...STUDENTS), withdrawApplication);
router.patch("/applications/:id/interview-response", protect, authorize(...STUDENTS), respondToInterview);

// Staff review applicants and invite them to an interview or reject them.
router.get("/:id/applications", protect, authorize(...STAFF), listApplications);
router.patch("/applications/:id/decision", protect, authorize(...STAFF), decideApplication);

// Staff see every job; students see open jobs before their deadline.
router.get("/", protect, authorize(...STAFF, ...STUDENTS), listJobs);
// Administrators and coordinators post, edit, close and reopen jobs.
router.post("/", protect, authorize(...STAFF), createJob);
router.put("/:id", protect, authorize(...STAFF), updateJob);
router.patch("/:id/status", protect, authorize(...STAFF), setJobStatus);

module.exports = router;
