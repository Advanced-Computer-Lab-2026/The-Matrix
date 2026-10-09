const csv = require("csv-parser");
const { Readable } = require("stream");
const mongoose = require("mongoose");

const Course = require("../models/Course");

const REQUIRED_COLUMNS = [
    "code",
    "name",
    "creditHours",
    "courseType",
    "faculty",
    "majors",
    "recommendedSemester",
    "offeringSeasons",
    "prerequisites"
];

const importCoursesFromCsv = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                message: "CSV file is required"
            });
        }

        const rows = [];

        Readable.from(req.file.buffer)
            .pipe(csv())
            .on("data", (row) => {
                rows.push(row);
            })
            .on("end", async () => {
                try {
                    if (rows.length === 0) {
                        return res.status(400).json({
                            message: "CSV file is empty"
                        });
                    }

                    // Check required columns
                    const receivedColumns = Object.keys(rows[0]);

                    const missingColumns = REQUIRED_COLUMNS.filter(
                        column => !receivedColumns.includes(column)
                    );

                    if (missingColumns.length > 0) {
                        return res.status(400).json({
                            message: "CSV is missing required columns",
                            missingColumns
                        });
                    }

                    const errors = [];
                    const validatedRows = [];

                    // Detect duplicate codes inside the CSV itself
                    const seenCodes = new Set();

                    for (let i = 0; i < rows.length; i++) {
                        const row = rows[i];
                        const rowNumber = i + 2; // header = row 1

                        const code = row.code?.trim().toUpperCase();
                        const name = row.name?.trim();
                        const creditHours = row.creditHours?.trim() === "" ? NaN: Number(row.creditHours);
                        const courseType = row.courseType
                            ?.trim()
                            .toLowerCase();

                        const faculty = row.faculty
                            ?.trim()
                            .toLowerCase();

                        const majors = row.majors
                            ?.split("|")
                            .map(value => value.trim().toUpperCase())
                            .filter(Boolean);

                        const recommendedSemester =
                            Number(row.recommendedSemester);

                        const offeringSeasons = row.offeringSeasons
                            ?.split("|")
                            .map(value => value.trim())
                            .filter(Boolean);

                        const prerequisiteCodes = row.prerequisites
                            ? row.prerequisites
                                .split("|")
                                .map(value =>
                                    value.trim().toUpperCase()
                                )
                                .filter(Boolean)
                            : [];

                        const rowErrors = [];

                        if (!code) {
                            rowErrors.push("Course code is required");
                        }

                        if (!name) {
                            rowErrors.push("Course name is required");
                        }

                        if (
                            !Number.isFinite(creditHours) ||
                            creditHours < 0
                        ) {
                            rowErrors.push(
                                "creditHours must be a number >= 0"
                            );
                        }

                        if (
                            !["core", "elective", "huma"]
                                .includes(courseType)
                        ) {
                            rowErrors.push(
                                "courseType must be core, elective or huma"
                            );
                        }

                        if (faculty !== "engineering") {
                            rowErrors.push(
                                "faculty must be engineering"
                            );
                        }

                        if (
                            !majors ||
                            majors.length === 0 ||
                            majors.some(
                                major =>
                                    !["CSEN", "DMET"].includes(major)
                            )
                        ) {
                            rowErrors.push(
                                "majors must contain CSEN and/or DMET"
                            );
                        }

                        if (
                            Number.isNaN(recommendedSemester) ||
                            recommendedSemester < 1
                        ) {
                            rowErrors.push(
                                "recommendedSemester must be >= 1"
                            );
                        }

                        const validSeasons = [
                            "Winter",
                            "Spring",
                            "Summer"
                        ];

                        if (
                            !offeringSeasons ||
                            offeringSeasons.length === 0 ||
                            offeringSeasons.some(
                                season =>
                                    !validSeasons.includes(season)
                            )
                        ) {
                            rowErrors.push(
                                "offeringSeasons contains an invalid season"
                            );
                        }

                        if (seenCodes.has(code)) {
                            rowErrors.push(
                                "Duplicate course code inside CSV"
                            );
                        }

                        seenCodes.add(code);

                        if (rowErrors.length > 0) {
                            errors.push({
                                row: rowNumber,
                                code,
                                errors: rowErrors
                            });

                            continue;
                        }

                        validatedRows.push({
                            rowNumber,
                            code,
                            name,
                            creditHours,
                            courseType,
                            faculty,
                            majors,
                            recommendedSemester,
                            offeringSeasons,
                            prerequisiteCodes
                        });
                    }

                    /*
                     * Validate prerequisites BEFORE inserting anything.
                     *
                     * A prerequisite may already exist in MongoDB
                     * OR appear elsewhere in this CSV.
                     */

                    const existingCourses = await Course.find()
                        .select("_id code");

                    const existingCourseMap = new Map();

                    existingCourses.forEach(course => {
                        existingCourseMap.set(
                            course.code.toUpperCase(),
                            course
                        );
                    });

                    const csvCodes = new Set(
                        validatedRows.map(row => row.code)
                    );

                    for (const row of validatedRows) {
                        for (
                            const prerequisiteCode
                            of row.prerequisiteCodes
                        ) {
                            if (
                                !existingCourseMap.has(
                                    prerequisiteCode
                                ) &&
                                !csvCodes.has(prerequisiteCode)
                            ) {
                                errors.push({
                                    row: row.rowNumber,
                                    code: row.code,
                                    errors: [
                                        `Prerequisite ${prerequisiteCode} does not exist`
                                    ]
                                });
                            }

                            if (
                                prerequisiteCode === row.code
                            ) {
                                errors.push({
                                    row: row.rowNumber,
                                    code: row.code,
                                    errors: [
                                        "Course cannot be its own prerequisite"
                                    ]
                                });
                            }
                        }
                    }

                    /*
                     * CRITICAL Req 128 rule:
                     * if ANY row is invalid, save NOTHING.
                     */
                    if (errors.length > 0) {
                        return res.status(400).json({
                            message:
                                "CSV validation failed. No courses were imported.",
                            errors
                        });
                    }

                    /*
                     * First create/update courses without prerequisites.
                     * This ensures new prerequisite courses from the same
                     * CSV already exist before we create references.
                     */

                    const session = await mongoose.startSession();
                    try {
                        await session.withTransaction(async () => {
                            for (const row of validatedRows) {
                                await Course.findOneAndUpdate(
                            {
                                code: row.code
                            },
                            {
                                code: row.code,
                                name: row.name,
                                creditHours: row.creditHours,
                                courseType: row.courseType,
                                faculty: row.faculty,
                                majors: row.majors,
                                recommendedSemester:
                                    row.recommendedSemester,
                                offeringSeasons:
                                    row.offeringSeasons
                            },
                            {
                                upsert: true,
                                new: true,
                                runValidators: true,
                                session
                            }
                                );
                            }

                    /*
                     * Fetch courses again so newly-created courses
                     * now have MongoDB ObjectIds.
                     */

                            const allCourses = await Course.find()
                                .select("_id code")
                                .session(session);

                    const courseMap = new Map();

                    allCourses.forEach(course => {
                        courseMap.set(
                            course.code.toUpperCase(),
                            course._id
                        );
                    });

                    /*
                     * Second pass: assign prerequisite ObjectIds.
                     */

                            for (const row of validatedRows) {
                                const prerequisiteIds =
                                    row.prerequisiteCodes.map(
                                        code => courseMap.get(code)
                                    );

                                await Course.updateOne(
                            {
                                code: row.code
                            },
                            {
                                prerequisites:
                                    prerequisiteIds
                            },
                                    { session }
                                );
                            }
                        });
                    } finally {
                        await session.endSession();
                    }

                    return res.status(200).json({
                        message:
                            "Courses imported successfully",
                        importedCount:
                            validatedRows.length
                    });

                } catch (error) {
                    return res.status(500).json({
                        message: "Failed to import CSV"
                    });
                }
            })
            .on("error", (error) => {
                return res.status(400).json({
                    message: "Invalid CSV file"
                });
            });

    } catch (error) {
        return res.status(500).json({
            message: "Failed to import courses"
        });
    }
};

module.exports = {
    importCoursesFromCsv
};
