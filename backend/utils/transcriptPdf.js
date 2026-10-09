// Draws the transcript returned by prepareTranscript (Req 55) as a PDF (Req 56).
// Returns a PDFKit document; the caller pipes it to the response and calls end().
const PDFDocument = require("pdfkit");

const MAJORS = { CSEN: "CSEN (Computer Science and Engineering)", DMET: "DMET (Digital Media Engineering)", undeclared: "Undeclared" };
const COLS = [
    { key: "code", label: "Code", width: 70 },
    { key: "name", label: "Course", width: 215 },
    { key: "creditHours", label: "Hours", width: 50, align: "center" },
    { key: "grade", label: "Grade", width: 55, align: "center" },
    { key: "result", label: "Result", width: 105 }
];
const GREY = "#555555", LIGHT = "#f2f2f2", LINE = "#cccccc";

function buildTranscriptPdf(data) {
    const doc = new PDFDocument({ size: "A4", margin: 50, bufferPages: true, info: { Title: `Transcript ${data.student.studentId} ${data.academicYear}` } });
    const left = doc.page.margins.left;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const bottom = () => doc.page.height - doc.page.margins.bottom - 5; // the footer sits below the margin
    const ensureSpace = h => { if (doc.y + h > bottom()) { doc.addPage(); return true; } return false; };

    // Title
    doc.font("Helvetica-Bold").fontSize(18).fillColor("black").text("Academic Transcript", left, 50);
    doc.font("Helvetica").fontSize(11).fillColor(GREY).text(`Academic Year ${data.academicYear}`);
    doc.moveDown(0.8);

    // Student details, two columns
    const s = data.student;
    const leftInfo = [
        ["Name", s.fullName], ["Student ID", s.studentId], ["Email", s.email],
        ["Major", MAJORS[s.major] || s.major], ["Current semester", s.currentSemester]
    ];
    const rightInfo = [
        ["Cumulative GPA", s.gpa], ["Completed hours", s.completedCreditHours],
        ["Academic standing", s.academicStanding], ["Advisor", s.advisor ? s.advisor.fullName : "Not assigned"]
    ];
    const boxTop = doc.y;
    const LABEL_W = 82;
    const VALUE_W = width / 2 - LABEL_W - 15;
    const row = (items, x) => {
        let y = boxTop + 10;
        for (const [label, value] of items) {
            const text = String(value ?? "-");
            doc.font("Helvetica").fontSize(9).fillColor(GREY).text(label, x, y, { width: LABEL_W });
            doc.font("Helvetica").fontSize(9).fillColor("black").text(text, x + LABEL_W, y, { width: VALUE_W });
            // long values (email, major) wrap, so move down by their real height
            y += Math.max(16, doc.heightOfString(text, { width: VALUE_W }) + 5);
        }
        return y;
    };
    const boxBottom = Math.max(row(leftInfo, left + 10), row(rightInfo, left + width / 2 + 5)) + 4;
    doc.rect(left, boxTop, width, boxBottom - boxTop).strokeColor(LINE).stroke();
    doc.y = boxBottom + 18;

    const tableHeader = () => {
        const y = doc.y;
        doc.rect(left, y, width, 18).fill("#333333");
        let x = left;
        doc.font("Helvetica-Bold").fontSize(9).fillColor("white");
        for (const c of COLS) { doc.text(c.label, x + 5, y + 5, { width: c.width - 10, align: c.align || "left" }); x += c.width; }
        doc.y = y + 18;
    };

    for (const season of data.seasons) {
        ensureSpace(80);
        doc.font("Helvetica-Bold").fontSize(13).fillColor("black")
            .text(season.term + (season.isCurrent ? "  (current term)" : ""), left, doc.y);
        doc.moveDown(0.3);

        for (const period of season.periods) {
            ensureSpace(60);
            doc.font("Helvetica-Bold").fontSize(10).fillColor(GREY).text(period.assessmentPeriod, left, doc.y);
            doc.moveDown(0.2);
            tableHeader();

            period.results.forEach((r, i) => {
                if (ensureSpace(18)) tableHeader();
                const y = doc.y;
                if (i % 2 === 1) doc.rect(left, y, width, 18).fill(LIGHT);
                const cells = { ...r, grade: r.grade ?? "-" };
                let x = left;
                for (const c of COLS) {
                    const failed = c.key === "result" && (r.status === "failed" || r.status === "unattended");
                    doc.font(failed ? "Helvetica-Bold" : "Helvetica").fontSize(9).fillColor(failed ? "#a40000" : "black")
                        .text(String(cells[c.key]), x + 5, y + 5, { width: c.width - 10, align: c.align || "left", lineBreak: false, ellipsis: true });
                    x += c.width;
                }
                doc.moveTo(left, y + 18).lineTo(left + width, y + 18).strokeColor(LINE).lineWidth(0.5).stroke();
                doc.y = y + 18;
            });
            doc.moveDown(0.6);
        }

        const sm = season.summary;
        ensureSpace(20);
        doc.font("Helvetica").fontSize(9).fillColor("black").text(
            `Courses: ${sm.courses}    Attempted hours: ${sm.attemptedHours}    Earned hours: ${sm.earnedHours}    Term GPA: ${sm.termGpa ?? "-"}`,
            left, doc.y, { width });
        doc.moveDown(1.2);
    }

    ensureSpace(40);
    doc.moveTo(left, doc.y).lineTo(left + width, doc.y).strokeColor(LINE).lineWidth(1).stroke();
    doc.moveDown(0.5);
    doc.font("Helvetica-Bold").fontSize(10).fillColor("black").text(
        `Year ${data.academicYear}: attempted ${data.summary.attemptedHours} hours, earned ${data.summary.earnedHours} hours`, left, doc.y, { width });
    doc.moveDown(0.4);
    doc.font("Helvetica").fontSize(8).fillColor(GREY).text(
        "Grading scale: 0.7 is the best grade and 4.0 is the lowest passing grade; grades above 4.0 are fails. " +
        "Term GPA is the credit-weighted average of each course's final grade in that term.", left, doc.y, { width });

    // Footer on every page
    const generated = new Date().toISOString().slice(0, 10);
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        // Writing inside the bottom margin would start a new page, so lift the margin while drawing the footer.
        const bottomMargin = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        const y = doc.page.height - bottomMargin + 10;
        doc.font("Helvetica").fontSize(8).fillColor(GREY);
        doc.text(`${s.fullName || ""} (${s.studentId}) - generated ${generated}`, left, y, { width: width / 2, lineBreak: false });
        doc.text(`Page ${i + 1} of ${range.count}`, left + width / 2, y, { width: width / 2, align: "right", lineBreak: false });
        doc.page.margins.bottom = bottomMargin;
    }
    return doc;
}

module.exports = { buildTranscriptPdf };
