const multer = require("multer");
const router = require("express").Router();
const { protect, authorize } = require("../middleware/auth");
const { PUBLISHERS, STUDENTS, listEvents, getEvent, getPoster, saveEvent, postUsherJob, setEventStatus, setFavorite } = require("../controllers/eventController");

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 4 * 1024 * 1024, files: 1, fields: 14, fieldSize: 16 * 1024 },
}).single("poster");

function acceptPoster(req, res, next) {
    upload(req, res, (error) => {
        if (!error) return next();
        if (error.code === "LIMIT_FILE_SIZE") {
            return res.status(413).json({ message: "The poster must be 4 MB or smaller." });
        }
        return res.status(400).json({ message: "The poster upload could not be read." });
    });
}

router.get("/", protect, listEvents);
router.get("/:id/poster", protect, getPoster);
router.get("/:id", protect, getEvent);
router.put("/:id/favorite", protect, authorize(...STUDENTS), setFavorite);
router.delete("/:id/favorite", protect, authorize(...STUDENTS), setFavorite);
router.post("/", protect, authorize(...PUBLISHERS), acceptPoster, saveEvent);
router.post("/:id/usher-job", protect, authorize(...PUBLISHERS), postUsherJob);
router.put("/:id", protect, authorize(...PUBLISHERS), acceptPoster, saveEvent);
router.patch("/:id/status", protect, authorize(...PUBLISHERS), setEventStatus);

module.exports = router;
