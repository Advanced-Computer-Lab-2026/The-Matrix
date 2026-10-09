// Builds a student's academic history (Req 54) from plain data, so the logic can be
// tested without a database. The controller loads the data and calls buildAcademicHistory.

const SEASON_ORDER = { Winter: 0, Spring: 1, Summer: 2 };
const PERIOD_ORDER = { "Regular": 0, "First Makeup": 1, "Second Makeup": 2 };

// From the MET/DMET curriculum: every student needs Elective I and II in semester 9 (Winter)
// and Elective I and II in semester 10 (Spring), 4 credit hours each. Electives are shown as
// these slots, not as a list of every elective course.
const ELECTIVE_SLOTS = [
    { name: "Elective I", semester: 9, season: "Winter" },
    { name: "Elective II", semester: 9, season: "Winter" },
    { name: "Elective I", semester: 10, season: "Spring" },
    { name: "Elective II", semester: 10, season: "Spring" }
];
const ELECTIVE_SLOT_HOURS = 4;

const termLabel = t => `${t.season} ${t.academicYear}`;
const termKey = t => Number(t.academicYear.slice(0, 4)) * 10 + SEASON_ORDER[t.season];
const recordKey = r => termKey(r.term) * 100 + r.attemptNumber * 10 + PERIOD_ORDER[r.assessmentPeriod];

const semesterFor = (course, major) =>
    (course.recommendedSemestersByMajor && course.recommendedSemestersByMajor[major]) || course.recommendedSemester || null;

// Courses that belong to the student's major. An undeclared student sees the courses shared by both majors.
const inMajor = (course, major) =>
    major === "undeclared" ? ["CSEN", "DMET"].every(m => course.majors.includes(m)) : course.majors.includes(major);

/**
 * @param student  { studentId, major, currentSemester, gpa, completedCreditHours, academicStanding }
 * @param records  academic records with course and term populated
 * @param courses  the full course catalogue
 * @param terms    all academic terms
 * @param extra    { fullName, email, advisor } shown in the header
 */
function buildAcademicHistory({ student, records, courses, terms, extra = {} }) {
    const idOf = c => String(c._id);
    const courseById = new Map(courses.map(c => [idOf(c), c]));
    const activeTerm = terms.find(t => t.isActive) || null;

    // Group the student's records by course, oldest first.
    const byCourse = new Map();
    for (const r of records) {
        const id = idOf(r.course);
        if (!byCourse.has(id)) byCourse.set(id, []);
        byCourse.get(id).push(r);
    }
    for (const list of byCourse.values()) list.sort((a, b) => recordKey(a) - recordKey(b));

    const completed = [], current = [];
    const completedIds = new Set(), currentIds = new Set();
    const lastStatus = new Map(); // course id -> final status of past attempts (failed / unattended)

    for (const [id, list] of byCourse) {
        const course = courseById.get(id) || list[0].course;
        const past = list.filter(r => r.status !== "current");
        const now = list.filter(r => r.status === "current");

        if (now.length) {
            const r = now[now.length - 1];
            currentIds.add(id);
            current.push({
                code: course.code, name: course.name, creditHours: course.creditHours, courseType: course.courseType,
                term: termLabel(r.term), attemptNumber: r.attemptNumber, isRetake: past.length > 0
            });
        }

        if (!past.length) continue;
        const final = past[past.length - 1];
        if (final.status === "completed") {
            completedIds.add(id);
            completed.push({
                code: course.code, name: course.name, creditHours: course.creditHours, courseType: course.courseType,
                grade: final.grade, term: termLabel(final.term), passedIn: final.assessmentPeriod,
                attemptNumber: final.attemptNumber,
                // true when the course was failed before it was passed (makeup or retake)
                passedAfterFailing: past.length > 1,
                _sort: recordKey(final)
            });
        } else {
            lastStatus.set(id, final.status);
        }
    }
    completed.sort((a, b) => a._sort - b._sort || a.code.localeCompare(b.code));
    completed.forEach(c => delete c._sort);

    const prereqInfo = course => (course.prerequisites || []).map(p => {
        const pc = courseById.get(String(p._id || p));
        return { code: pc ? pc.code : String(p), name: pc ? pc.name : null, met: completedIds.has(String(p._id || p)) };
    });

    // Remaining core and huma courses: in the major, not passed and not being taken now.
    const remainingCore = courses
        .filter(c => c.courseType !== "elective" && inMajor(c, student.major))
        .filter(c => !completedIds.has(idOf(c)) && !currentIds.has(idOf(c)))
        .map(c => {
            const prerequisites = prereqInfo(c);
            const st = lastStatus.get(idOf(c));
            return {
                code: c.code, name: c.name, creditHours: c.creditHours, courseType: c.courseType,
                recommendedSemester: semesterFor(c, student.major),
                offeringSeasons: c.offeringSeasons,
                prerequisites,
                prerequisitesMet: prerequisites.every(p => p.met),
                reason: st === "failed" ? "failed" : st === "unattended" ? "unattended" : "not_taken"
            };
        })
        .sort((a, b) => (a.recommendedSemester || 99) - (b.recommendedSemester || 99) || a.code.localeCompare(b.code));

    // Elective slots: each passed or current elective fills one free slot of its season.
    const slots = ELECTIVE_SLOTS.map(s => ({ ...s, filledBy: null, status: "remaining" }));
    const takenElectives = courses
        .filter(c => c.courseType === "elective" && (completedIds.has(idOf(c)) || currentIds.has(idOf(c))))
        .sort((a, b) => completedIds.has(idOf(b)) - completedIds.has(idOf(a))); // completed ones first
    for (const c of takenElectives) {
        const slot = slots.find(s => !s.filledBy && (c.offeringSeasons || []).includes(s.season))
            || slots.find(s => !s.filledBy); // an elective with no matching season takes any free slot
        if (!slot) break;
        slot.filledBy = c.code;
        slot.status = completedIds.has(idOf(c)) ? "completed" : "in_progress";
    }
    const remainingSlots = slots
        .filter(s => s.status === "remaining")
        .map(s => ({
            kind: "elective_slot",
            code: null,
            name: `${s.name} (Semester ${s.semester})`,
            creditHours: ELECTIVE_SLOT_HOURS,
            courseType: "elective",
            recommendedSemester: s.semester,
            offeringSeasons: [s.season],
            prerequisites: [],
            prerequisitesMet: true,
            reason: "not_taken"
        }));

    const remaining = [...remainingCore.map(c => ({ kind: "course", ...c })), ...remainingSlots]
        .sort((a, b) => (a.recommendedSemester || 99) - (b.recommendedSemester || 99) || (a.kind === b.kind ? 0 : a.kind === "course" ? -1 : 1));

    return {
        student: {
            studentId: student.studentId,
            fullName: extra.fullName || null,
            email: extra.email || null,
            major: student.major,
            currentSemester: student.currentSemester,
            gpa: student.gpa,
            completedCreditHours: student.completedCreditHours,
            academicStanding: student.academicStanding,
            advisor: extra.advisor || null
        },
        currentTerm: activeTerm ? termLabel(activeTerm) : null,
        completedCourses: completed,
        currentCourses: current.sort((a, b) => a.code.localeCompare(b.code)),
        remainingCourses: remaining,
        electiveSlots: slots.map(s => ({ name: `${s.name} (Semester ${s.semester})`, season: s.season, status: s.status, filledBy: s.filledBy })),
        summary: {
            completedCourses: completed.length,
            currentCourses: current.length,
            remainingCourses: remaining.length,
            remainingHours: remaining.reduce((a, c) => a + c.creditHours, 0),
            remainingElectiveSlots: remainingSlots.length
        }
    };
}

module.exports = { buildAcademicHistory, termLabel, termKey, recordKey, SEASON_ORDER, PERIOD_ORDER };
