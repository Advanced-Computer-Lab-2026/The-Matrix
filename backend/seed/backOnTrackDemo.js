// Demo data for Back on Track (Sprint 3). Creates NO users: it only adds
//   1. the support catalog (5 entries ending in "(demo)"), and
//   2. weekly Back on Track office hours (next 4 weeks, Sunday and Tuesday 12:00-14:00,
//      30-minute slots) for every active advisor that has no office hours yet, so
//      students can book a meeting from Advising appointments.
//
//   node seed/backOnTrackDemo.js            add the demo data (safe to run again)
//   node seed/backOnTrackDemo.js --remove   remove only what this script added
//
// It writes to the database in MONGO_URI (the shared team database, if that is
// what your .env points to). Office hours need MongoDB Atlas or a replica set.
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const mongoose = require("mongoose");

const User = require("../models/User");
const AdvisingCalendar = require("../models/AdvisingCalendar");
const SupportResource = require("../models/SupportResource");
const appointments = require("../services/appointments");
const { universityTimeZone, localDate, addDays } = require("../services/calendarEvents");
const { LIVE_ADVISOR } = require("../services/backOnTrack");

// Marks what this script made so --remove deletes only that.
const TAG = " (demo)";
const HOURS_LOCATION = "Advisor's office (Back on Track demo)";
const RESOURCES = [
    { name: "English academic support", type: "english_support", schedule: "Sunday 2:00 PM", location: "C7.201" },
    { name: "Peer study group: CS core courses", type: "peer_study_group", schedule: "Wednesday 4:00 PM", location: "Library, room 3" },
    { name: "TA office hours (any course)", type: "office_hours", schedule: "Weekly, see course page", location: "Course TA's office" },
    { name: "Math tutoring", type: "tutoring", schedule: "Monday and Thursday 1:00 PM", location: "C3.110" },
    { name: "Study skills and time management workshop", type: "workshop", schedule: "Tuesday 12:00 PM, every two weeks", location: "Online" }
];

async function remove() {
    const resources = await SupportResource.deleteMany({ name: { $in: RESOURCES.map(r => r.name + TAG) } });
    let removedHours = 0;
    const calendars = await AdvisingCalendar.find({ "hours.location": HOURS_LOCATION }).lean();
    for (const calendar of calendars) {
        for (const hour of calendar.hours.filter(h => h.location === HOURS_LOCATION)) {
            await appointments.removeHours({ _id: calendar._id }, String(hour._id));
            removedHours += 1;
        }
    }
    console.log(`Removed ${resources.deletedCount} catalog entries and ${removedHours} office-hour entries (booked meetings were kept).`);
}

async function create() {
    for (const resource of RESOURCES) {
        await SupportResource.updateOne(
            { name: resource.name + TAG },
            { $setOnInsert: { ...resource, name: resource.name + TAG, isActive: true } },
            { upsert: true }
        );
    }
    console.log(`Support catalog: ${RESOURCES.length} entries ready.`);

    const advisors = await User.find(LIVE_ADVISOR).select("fullName").lean();
    const today = localDate(new Date(), universityTimeZone());
    let added = 0;
    for (const advisor of advisors) {
        const calendar = await AdvisingCalendar.findById(advisor._id).lean();
        if (calendar?.hours?.length) { console.log(`  ${advisor.fullName}: already has office hours, left as is.`); continue; }
        for (const day of [0, 2]) { // Sunday, Tuesday
            await appointments.saveHours({ _id: advisor._id }, null, {
                day, startDate: today, endDate: addDays(today, 27), startTime: "12:00", endTime: "14:00", duration: 30, location: HOURS_LOCATION
            });
        }
        added += 1;
        console.log(`  ${advisor.fullName}: added Sunday and Tuesday 12:00-14:00 for 4 weeks.`);
    }
    console.log(`Office hours added for ${added} of ${advisors.length} active advisors.`);
}

async function main() {
    if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not set");
    await mongoose.connect(process.env.MONGO_URI);
    try {
        if (process.argv.includes("--remove")) await remove();
        else await create();
    } finally {
        await mongoose.disconnect();
    }
}

main().catch(error => {
    console.error(error.message || error);
    process.exit(1);
});
