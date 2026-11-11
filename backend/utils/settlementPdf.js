// PDF rendering for Requirement 94: paid receipts and deferred-payment confirmations.
const PDFDocument = require("pdfkit");

const egp = value => `EGP ${Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = value => (value ? new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: process.env.UNIVERSITY_TIMEZONE || "Africa/Cairo" }) : "—");

function row(doc, label, value) {
    doc.font("Helvetica-Bold").fontSize(10).text(`${label}: `, { continued: true }).font("Helvetica").text(String(value ?? "—"));
}

/** Streams the document as a PDF into `stream` (an HTTP response). */
function writeSettlementPdf(document, stream) {
    const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: document.title } });
    doc.pipe(stream);

    doc.font("Helvetica-Bold").fontSize(11).fillColor("#555").text("German University in Cairo · Extra credit hours", { align: "center" });
    doc.moveDown(0.4);
    doc.fillColor("#000").fontSize(20).text(document.title, { align: "center" });
    doc.moveDown(0.3);
    doc.fontSize(11).fillColor(document.type === "receipt" ? "#1b5e20" : "#b71c1c").text(document.label, { align: "center" });
    doc.fillColor("#000").moveDown();

    if (document.notice) {
        doc.font("Helvetica-Oblique").fontSize(10).text(document.notice);
        doc.moveDown();
    }

    row(doc, "Document number", document.recordId);
    row(doc, "Student", `${document.student.fullName} (${document.student.studentId})`);
    if (document.student.email) row(doc, "GUC email", document.student.email);
    row(doc, "Extra-hours request", document.request.id);
    if (document.request.term) row(doc, "Term", document.request.term);
    doc.moveDown();

    if (document.type === "receipt") {
        row(doc, "Amount paid", egp(document.amountPaid));
        row(doc, "Payment method", document.paymentMethod + (document.gatewayProvider ? ` · ${document.gatewayProvider}` : ""));
        row(doc, "Transaction reference", document.transactionReference);
        row(doc, "Paid on", when(document.paidAt));
        if (document.refundedAt) row(doc, "Refunded on", when(document.refundedAt));
        row(doc, "Status", document.status);
    } else {
        row(doc, "Related installment", document.installment);
        row(doc, "Amount due", egp(document.amountDue));
        row(doc, "Deferred-charge reference", document.deferredChargeReference);
        row(doc, "Confirmation date", when(document.confirmedAt));
        row(doc, "Status", document.status);
    }

    doc.moveDown();
    doc.font("Helvetica-Bold").fontSize(12).text("Courses");
    doc.moveDown(0.3);
    for (const course of document.request.courses) {
        doc.font("Helvetica").fontSize(10).text(
            `${course.code} ${course.name} · ${course.courseCategory} · ${course.hours} h × ${egp(course.pricePerHour)} = ${egp(course.subtotal)}`
        );
    }
    if (document.request.requestedHours != null) {
        doc.moveDown(0.3).font("Helvetica-Bold").text(`Total extra hours: ${document.request.requestedHours}`);
    }

    doc.moveDown(2);
    doc.font("Helvetica").fontSize(8).fillColor("#555").text(`Generated ${when(document.issuedAt)}. Card details are handled by the payment gateway and are never stored by this platform.`, { align: "center" });
    doc.end();
}

module.exports = { writeSettlementPdf };
