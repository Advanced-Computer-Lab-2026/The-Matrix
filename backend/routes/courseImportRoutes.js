const express = require("express");
const multer = require("multer");
const { protect, authorize } = require("../middleware/auth");

const {
    importCoursesFromCsv
} = require("../controllers/courseImportController");

const router = express.Router();

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024
    }
});

router.post(
    "/csv",
    protect,
    authorize("administrator"),
    upload.single("file"),
    importCoursesFromCsv
);

module.exports = router;