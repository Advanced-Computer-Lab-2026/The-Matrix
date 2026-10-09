const AcademicRecord = require("../models/AcademicRecord");
const User = require("../models/User");
const { attendedYears, buildTranscript } = require("../utils/transcript");
const { buildTranscriptPdf } = require("../utils/transcriptPdf");

const loadRecords = async student => (await AcademicRecord.find({ student: student._id })
    .populate("course").populate("term").lean())
    .filter(r => r.course && r.term); // skip records whose course or term was deleted

const studentHeader = async student => {
    const [user, advisor] = await Promise.all([
        User.findById(student.user).select("fullName email").lean(),
        student.assignedAdvisor ? User.findById(student.assignedAdvisor).select("fullName email").lean() : null
    ]);
    return {
        studentId: student.studentId,
        fullName: user ? user.fullName : null,
        email: user ? user.email : null,
        major: student.major,
        faculty: student.faculty,
        currentSemester: student.currentSemester,
        gpa: student.gpa,
        completedCreditHours: student.completedCreditHours,
        academicStanding: student.academicStanding,
        advisor: advisor ? { fullName: advisor.fullName, email: advisor.email } : null
    };
};

// @desc    List the academic years the student attended, to choose a transcript (Req 55)
// @route   GET /api/students/:studentId/transcript/years   (students use "me")
// @access  The advising student (own only), Advisor, Coordinator
const getTranscriptYears = async (req, res) => {
    try {
        const records = await loadRecords(req.student);
        res.status(200).json({ studentId: req.student.studentId, years: attendedYears(records) });
    } catch (error) {
        res.status(500).json({ message: "Server error", error: error.message });
    }
};

// Shared by the JSON transcript (Req 55) and the PDF download (Req 56).
// Returns { status, body } so both endpoints validate the same way.
const prepareTranscript = async (student, year) => {
    if (!year) return { status: 400, body: { message: "Please choose an academic year, for example ?year=2025/2026" } };
    if (!/^\d{4}\/\d{4}$/.test(year) || yearStartPlusOne(year)) {
        return { status: 400, body: { message: "Academic year must look like 2025/2026" } };
    }
    const records = await loadRecords(student);
    const transcript = buildTranscript({ records, year });
    if (!transcript) {
        return { status: 404, body: { message: `No results for ${year}. Attended years: ${attendedYears(records).join(", ") || "none"}` } };
    }
    return { status: 200, body: { student: await studentHeader(student), ...transcript } };
};
const yearStartPlusOne = y => Number(y.slice(5)) !== Number(y.slice(0, 4)) + 1; // true when invalid

// @desc    View the transcript of one attended academic year (Req 55)
// @route   GET /api/students/:studentId/transcript?year=2025/2026   (students use "me")
// @access  The advising student (own only), Advisor, Coordinator
const getTranscript = async (req, res) => {
    try {
        const { status, body } = await prepareTranscript(req.student, req.query.year);
        res.status(status).json(body);
    } catch (error) {
        res.status(500).json({ message: "Server error", error: error.message });
    }
};

// @desc    Download the displayed transcript as a PDF (Req 56)
// @route   GET /api/students/:studentId/transcript/pdf?year=2025/2026   (students use "me")
// @access  The advising student (own only), Advisor, Coordinator
const downloadTranscriptPdf = async (req, res) => {
    try {
        const { status, body } = await prepareTranscript(req.student, req.query.year);
        if (status !== 200) return res.status(status).json(body);

        const fileName = `transcript-${body.student.studentId}-${body.academicYear.replace("/", "-")}.pdf`;
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);

        const doc = buildTranscriptPdf(body);
        doc.pipe(res);
        doc.end();
    } catch (error) {
        if (!res.headersSent) res.status(500).json({ message: "Server error", error: error.message });
    }
};

module.exports = { getTranscriptYears, getTranscript, prepareTranscript, downloadTranscriptPdf };
