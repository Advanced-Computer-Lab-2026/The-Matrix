const path = require("path");
const mongoose = require("mongoose");

require("dotenv").config({
    path: path.join(__dirname, "../.env"),
    quiet: true
});

const User = require("../models/User");
const Student = require("../models/Student");
const users = require("./data/users");
const students = require("./data/students");
const wallets = require("./data/walletTransactions");
const { validateWalletData, seedWallets } = require("./helpers/walletSeeder");

// Academic records are preserved. These records need review
// before changing a student's type or advisor.
const relatedCollections = [
    "schedules",
    "swaprequests",
    "slotchangerequests",
    "extrahoursrequests",
    "graduationplans",
    "exitexamrequests",
    "mandatoryremovalrequests",
    "schedulingpreferences",
    "scheduleactivities",
    "financialrecords",
    "wallettransactions",
    "calendarconnections"
];

async function prepareChanges(session = null) {
    validateWalletData(wallets, students);

    const changes = [];
    const seenEmails = new Set();
    const seenStudentIds = new Set();

    for (const seed of students) {
        const email = seed.userEmail.toLowerCase();

        if (
            seenEmails.has(email) ||
            seenStudentIds.has(seed.studentId)
        ) {
            throw new Error("Duplicate email or student ID in seed data");
        }

        seenEmails.add(email);
        seenStudentIds.add(seed.studentId);

        const student = await Student.findOne({
            studentId: seed.studentId
        }).session(session);

        if (!student) {
            throw new Error(`Student not found: ${seed.studentId}`);
        }

        const user = await User.findById(student.user).session(session);
        const userSeed = users.find(
            u => u.email.toLowerCase() === email
        );

        if (!user || !userSeed) {
            throw new Error(`Missing user: ${seed.studentId}`);
        }

        if (userSeed.role !== `${seed.studentType}_student`) {
            throw new Error(`Role/type mismatch: ${seed.studentId}`);
        }

        const emailOwner = await User.findOne({ email }).session(session);

        if (emailOwner && !emailOwner._id.equals(user._id)) {
            throw new Error(`Email belongs to another user: ${email}`);
        }

        let advisor = null;

        if (seed.studentType === "advising") {
            advisor = await User.findOne({
                email: seed.advisorEmail,
                role: "advisor",
                enrollmentStatus: "active",
                isInAdvisingSystem: true
            }).session(session);

            if (!advisor) {
                throw new Error(
                    `Active advisor not found: ${seed.advisorEmail}`
                );
            }
        }

        const nextAdvisorId = advisor ? advisor._id : null;

        const advisorChanged =
            String(student.assignedAdvisor || "") !==
            String(nextAdvisorId || "");

        const typeChanged =
            student.studentType !== seed.studentType;

        if (typeChanged || advisorChanged) {
            for (const collectionName of relatedCollections) {
                const linkedRecord = await mongoose.connection.db
                    .collection(collectionName)
                    .findOne(
                        {
                            $or: [
                                { student: student._id },
                                { requester: student._id },
                                { completedWith: student._id }
                            ]
                        },
                        {
                            projection: { _id: 1 },
                            ...(session ? { session } : {})
                        }
                    );

                if (linkedRecord) {
                    throw new Error(
                        `${seed.studentId} has records in ` +
                        `${collectionName}; review before migrating`
                    );
                }
            }
        }

        const now = new Date();

        if (advisorChanged) {
            // Retain history, closing previous active assignments.
            for (const entry of student.advisorHistory) {
                if (!entry.unassignedAt) {
                    entry.unassignedAt = now;
                }
            }

            if (nextAdvisorId) {
                student.advisorHistory.push({
                    advisor: nextAdvisorId,
                    assignedAt: now,
                    unassignedAt: null
                });
            }
        }

        user.set({
            fullName: userSeed.fullName,
            email,
            role: userSeed.role,
            enrollmentStatus: userSeed.enrollmentStatus
        });

        student.set({
            studentType: seed.studentType,
            faculty: seed.faculty,
            major: seed.major,
            academicStanding: seed.academicStanding,
            advisingReasons: seed.advisingReasons,
            assignedAdvisor: nextAdvisorId
        });

        if (typeChanged) {
            if (student.workflowStatus !== "Not Started") {
                throw new Error(
                    `Workflow changed for ${seed.studentId}; review first`
                );
            }

            student.blockingStep =
                seed.studentType === "normal"
                    ? "Standard schedule assignment"
                    : "Advisor action required";

            student.workflowLastUpdated = now;
        }

        await user.validate();
        await student.validate();

        changes.push({ user, student });
    }

    return changes;
}

async function main() {
    if (!process.env.MONGO_URI) {
        throw new Error("Set MONGO_URI in backend/.env");
    }

    await mongoose.connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 10000
    });

    if (!process.argv.includes("--apply")) {
        const changes = await prepareChanges();

        for (const { user, student } of changes) {
            console.log(
                `${student.studentId}: ${user.fullName} → ` +
                `${user.email} (${student.studentType}, ` +
                `${user.enrollmentStatus})`
            );
        }

        // Preview wallet seeding without writing anything
        await seedWallets(wallets, students, { dryRun: true });

        console.log("Preview complete. No database records changed.");
        return;
    }

    const session = await mongoose.startSession();

    try {
        await session.withTransaction(async () => {
            // Read and validate fresh records before writing.
            const changes = await prepareChanges(session);

            for (const { user, student } of changes) {
                if (user.isModified()) {
                    await user.save({ session });
                }

                if (student.isModified()) {
                    await student.save({ session });
                }
            }

            // Add wallet transactions after student changes, in the same transaction
            await seedWallets(wallets, students, { session });
        });

        console.log(
            "Migration complete. IDs, passwords and academic records preserved."
        );
    } finally {
        await session.endSession();
    }
}

main()
    .catch(error => {
        console.error(`Migration failed: ${error.message}`);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());