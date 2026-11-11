// Requirements 123-126: automatically recorded history of advising schedule
// processing and reopening actions, with filters, search and CSV export.
// Entries are written by advisingScheduleWorkflowController when a schedule is
// processed or reopened; this controller only reads them.
const mongoose = require("mongoose");
const Student = require("../models/Student");
const ScheduleActivity = require("../models/ScheduleActivity");

const PAGE_SIZE = 50;
const EXPORT_LIMIT = 10000;
const ACTIONS = ["Processed", "Reopened"];

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

function sendError(res, error, fallback) {
    if (!error.status) console.error(fallback, error);
    return res.status(error.status || 500).json({ message: error.status ? error.message : fallback });
}

const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function parseUtcDate(value, label) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(400, `Invalid ${label}. Use YYYY-MM-DD format`);
    const day = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value) {
        fail(400, `Invalid ${label}. Use a valid calendar date`);
    }
    return day;
}

async function buildFilter(query = {}) {
    for (const key of ["student", "action", "from", "to", "search", "page"]) {
        if (query[key] !== undefined && typeof query[key] !== "string") fail(400, `${key} must be text`);
    }
    const studentQuery = { studentType: "advising" };

    // One student's history (opened from that student's advising details).
    const selector = (query.student || "").trim();
    if (selector) {
        if (selector.length > 100) fail(400, "Invalid student");
        if (/^[0-9a-f]{24}$/i.test(selector)) studentQuery._id = new mongoose.Types.ObjectId(selector);
        else studentQuery.studentId = selector;
    }

    // Requirement 125: search by student ID, staff name or staff GUC email.
    const search = (query.search || "").trim();
    let pattern = null;
    if (search) {
        if (search.length > 200) fail(400, "Search must be at most 200 characters");
        pattern = new RegExp(escapeRegex(search), "i");
    }

    const students = await Student.find(studentQuery).select("_id studentId");
    const clauses = [{ student: { $in: students.map(s => s._id) } }];

    if (pattern) {
        const matchingStudents = students.filter(s => pattern.test(s.studentId)).map(s => s._id);
        clauses.push({
            $or: [
                { student: { $in: matchingStudents } },
                { staffName: pattern },
                { staffEmail: pattern }
            ]
        });
    }

    // Requirement 124: filter by action type and date range.
    if (query.action) {
        if (!ACTIONS.includes(query.action)) fail(400, `Invalid action. Use one of: ${ACTIONS.join(", ")}`);
        clauses.push({ action: query.action });
    }
    const from = query.from ? parseUtcDate(query.from, "from date") : null;
    const to = query.to ? parseUtcDate(query.to, "to date") : null;
    if (from && to && from > to) fail(400, "The start date must not be after the end date");
    if (from || to) {
        const performedAt = {};
        if (from) performedAt.$gte = from;
        if (to) performedAt.$lt = new Date(to.getTime() + 86400000);
        clauses.push({ performedAt });
    }

    return { $and: clauses };
}

function findActivities(filter) {
    return ScheduleActivity.find(filter)
        .sort({ performedAt: -1, _id: -1 })
        .populate({
            path: "student",
            select: "studentId user major",
            populate: { path: "user", select: "fullName email" }
        })
        .populate({
            path: "schedule",
            select: "term status version",
            populate: { path: "term", select: "season academicYear" }
        });
}

function serialize(activity) {
    const term = activity.schedule?.term;
    return {
        _id: activity._id,
        studentObjectId: activity.student?._id || null,
        studentId: activity.student?.studentId || null,
        studentName: activity.student?.user?.fullName || null,
        action: activity.action,
        scheduleVersion: activity.scheduleVersion,
        term: term ? `${term.season} ${term.academicYear}` : null,
        staffName: activity.staffName,
        staffEmail: activity.staffEmail,
        staffRole: activity.staffRole,
        performedAt: activity.performedAt,
        reopeningReason: activity.reopeningReason || null
    };
}

// GET /api/schedule-activities  (Coordinator, Administrator) — Requirements 123-125
async function listScheduleActivities(req, res) {
    try {
        const query = req.query || {};
        const page = Number(query.page || 1);
        if (!Number.isSafeInteger(page) || page < 1 || page > 100000) fail(400, "Invalid page");
        const filter = await buildFilter(query);
        const [activities, total] = await Promise.all([
            findActivities(filter).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
            ScheduleActivity.countDocuments(filter)
        ]);
        return res.json({ activities: activities.map(serialize), total, page, pageSize: PAGE_SIZE });
    } catch (error) {
        return sendError(res, error, "Failed to load schedule activity history");
    }
}

// Quote every cell and neutralize spreadsheet formulas.
function csvCell(value) {
    let text = value == null ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
}

// GET /api/schedule-activities/export  (Coordinator, Administrator) — Requirement 126
// Exports every entry matching the filters and search currently displayed.
async function exportScheduleActivities(req, res) {
    try {
        const filter = await buildFilter(req.query || {});
        const total = await ScheduleActivity.countDocuments(filter);
        if (total > EXPORT_LIMIT) {
            fail(413, `${total} entries match. Narrow the filters to at most ${EXPORT_LIMIT} entries before exporting`);
        }
        const activities = (await findActivities(filter).lean()).map(serialize);
        const header = ["Student ID", "Student name", "Action", "Schedule version", "Term",
            "Staff name", "Staff GUC email", "Staff role", "Date and time (UTC)", "Reopening reason"];
        const rows = activities.map(a => [
            a.studentId, a.studentName, a.action, a.scheduleVersion, a.term,
            a.staffName, a.staffEmail, a.staffRole,
            a.performedAt ? new Date(a.performedAt).toISOString().replace("T", " ").slice(0, 19) : "",
            a.reopeningReason
        ]);
        const csv = "﻿" + [header, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
        const stamp = new Date().toISOString().slice(0, 10);
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="schedule-activity-${stamp}.csv"`);
        return res.send(csv);
    } catch (error) {
        return sendError(res, error, "Failed to export schedule activity history");
    }
}

module.exports = { listScheduleActivities, exportScheduleActivities };
