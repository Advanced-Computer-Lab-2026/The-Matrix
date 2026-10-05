const express = require("express");
const multer = require("multer");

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
    upload.single("file"),
    importCoursesFromCsv
);

module.exports = router;