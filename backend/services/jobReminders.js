const SavedJob = require("../models/SavedJob");
const JobPosting = require("../models/JobPosting");
const JobApplication = require("../models/JobApplication");
const User = require("../models/User");
const { startOfToday } = require("../controllers/jobController");
const { notifyUsers, TYPES } = require("./notify");

async function runSavedJobReminders(now = new Date()) {
    const today = startOfToday(now);
    const afterTomorrow = new Date(+today + 2 * 24 * 60 * 60_000);
    const jobs = await JobPosting.find({ status: "Open", deadline: { $gte: today, $lt: afterTomorrow } })
        .select("title deadline").lean();
    if (!jobs.length) return 0;
    const saved = await SavedJob.find({ job: { $in: jobs.map(job => job._id) } }).select("job user").lean();
    if (!saved.length) return 0;
    const userIds = saved.map(row => row.user);
    const [active, applications] = await Promise.all([
        User.find({ _id: { $in: userIds }, enrollmentStatus: "active",
            role: { $in: ["normal_student", "advising_student"] } }).select("_id").lean(),
        JobApplication.find({ user: { $in: userIds }, job: { $in: jobs.map(job => job._id) },
            status: { $ne: "Withdrawn" } }).select("user job").lean()
    ]);
    const activeUsers = new Set(active.map(user => String(user._id)));
    const alreadyApplied = new Set(applications.map(row => `${row.user}:${row.job}`));
    const recipients = new Map();
    for (const row of saved) {
        if (!activeUsers.has(String(row.user)) || alreadyApplied.has(`${row.user}:${row.job}`)) continue;
        const key = String(row.job);
        if (!recipients.has(key)) recipients.set(key, []);
        recipients.get(key).push(row.user);
    }
    let delivered = 0;
    for (const job of jobs) {
        const date = new Date(job.deadline).toISOString().slice(0, 10);
        delivered += await notifyUsers(recipients.get(String(job._id)) || [], {
            type: TYPES.JOB_DEADLINE_REMINDER, title: "Saved opportunity deadline",
            message: `Apply for ${job.title} by ${date}.`, relatedEntityType: "JobPosting", relatedEntityId: job._id,
            dedupeKey: `saved-job-deadline:${job._id}:${date}`
        });
    }
    return delivered;
}

module.exports = { runSavedJobReminders };
