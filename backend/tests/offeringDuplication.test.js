const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const CourseOffering = require("../models/CourseOffering");
const { draftOffering, duplicationConflicts } = require("../services/offeringDuplication");

const id = (number) => new mongoose.Types.ObjectId(number.toString(16).padStart(24, "0"));

function source(overrides = {}) {
    return {
        _id: id(1),
        course: { _id: id(2), code: "CSEN601" },
        term: id(3),
        instructors: [{ name: " Dr Example ", email: "TEACHER@GUC.EDU.EG" }],
        eligibleMajors: ["CSEN"],
        eligibleSemesters: [6],
        isPublished: true,
        enrolledStudents: [id(90)],
        activityHistory: [{ action: "published" }],
        scheduleAssignments: [id(91)],
        swapRequests: [id(92)],
        changeRequests: [id(93)],
        slots: [{
            _id: id(4), type: "lecture", groupNumber: " L1 ", day: "Sunday",
            startTime: "10:00", endTime: "11:30", room: " H16 ",
            maximumCapacity: 40, assignedStudentCount: 27, remainingCapacity: 13,
        }],
        ...overrides,
    };
}

test("draft copy allowlists teaching data and resets derived/student state", () => {
    const draft = draftOffering(source(), id(10));
    assert.equal(String(draft.course), String(id(2)));
    assert.equal(String(draft.term), String(id(10)));
    assert.equal(draft.isPublished, false);
    assert.deepEqual(draft.instructors, [{ name: "Dr Example", email: "teacher@guc.edu.eg" }]);
    assert.equal(draft.slots[0].assignedStudentCount, 0);
    assert.equal(draft.slots[0].maximumCapacity, 40);
    assert.equal(draft.slots[0].room, "H16");
    assert.equal("enrolledStudents" in draft, false);
    assert.equal("activityHistory" in draft, false);
    assert.equal("scheduleAssignments" in draft, false);
    assert.equal("swapRequests" in draft, false);
    assert.equal("changeRequests" in draft, false);
    assert.equal("remainingCapacity" in draft.slots[0], false);
    assert.equal("_id" in draft.slots[0], false);
});

test("copied capacity is recalculated from maximum capacity", async () => {
    const document = new CourseOffering(draftOffering(source(), id(10)));
    await document.validate();
    assert.equal(document.slots[0].assignedStudentCount, 0);
    assert.equal(document.slots[0].remainingCapacity, 40);
});

test("incomplete teaching setup is a valid unpublished copy without invented instructors or groups", async () => {
    for (const slots of [source().slots, []]) {
        const document = new CourseOffering(draftOffering(source({ instructors: [], slots }), id(10)));
        await document.validate();
        assert.equal(document.isPublished, false);
        assert.equal(document.instructors.length, 0);
        assert.equal(document.slots.length, slots.length);
    }
});

test("room and instructor overlaps involving copied offerings are flagged", () => {
    const copied = source({ _id: id(11) });
    const existing = source({
        _id: id(12), course: { _id: id(20), code: "MATH601" },
        instructors: [{ name: "Same Teacher", email: "teacher@guc.edu.eg" }],
        slots: [{ type: "tutorial", groupNumber: "T2", day: "Sunday", startTime: "11:00", endTime: "12:00", room: "h16" }],
    });
    const conflicts = duplicationConflicts([copied, existing], [id(11)]);
    assert.deepEqual(conflicts.map(item => item.type).sort(), ["Instructor", "Room"]);
    assert.ok(conflicts.every(item => item.left.courseCode === "CSEN601"));
    assert.ok(conflicts.every(item => item.right.courseCode === "MATH601"));
});

test("non-overlapping slots and existing-only conflicts are ignored", () => {
    const copied = source({ _id: id(11), slots: [{ type: "lecture", groupNumber: "L1", day: "Monday", startTime: "08:00", endTime: "09:00", room: "A1" }] });
    const existingOne = source({ _id: id(12), course: { _id: id(20), code: "A" } });
    const existingTwo = source({ _id: id(13), course: { _id: id(21), code: "B" } });
    assert.deepEqual(duplicationConflicts([copied, existingOne, existingTwo], [id(11)]), []);
    assert.deepEqual(duplicationConflicts([existingOne, existingTwo], []), []);
});

test("conflict flags normalize imported days, room spacing and instructor email", () => {
    const copied = source({ _id: id(11) });
    copied.slots[0].room = " C7.  01 ";
    const other = source({ _id: id(12), slots: [{ ...copied.slots[0], day: " sunday ", room: "c7. 01" }] });
    assert.deepEqual(duplicationConflicts([copied, other], [id(11)]).map(c => c.type).sort(), ["Instructor", "Room"]);
});

test("conflicts between two copied offerings and within a copied offering are flagged", () => {
    const a = source({ _id: id(11) });
    const b = source({ _id: id(12) });
    assert.deepEqual(duplicationConflicts([a, b], [id(11), id(12)]).map(c => c.type).sort(), ["Instructor", "Room"]);
    // Inside one offering only a shared room is a real clash; instructors belong to the whole offering.
    a.slots.push({ ...a.slots[0], type: "lab", groupNumber: "B1" });
    assert.deepEqual(duplicationConflicts([a], [id(11)]).map(c => c.type).sort(), ["Room"]);
});

test("parallel groups of one offering in different rooms are not reported as instructor conflicts", () => {
    const a = source({ _id: id(11) });
    a.slots.push({ ...a.slots[0], groupNumber: "T2", room: "D4.01" });
    assert.deepEqual(duplicationConflicts([a], [id(11)]), []);
    // The same teacher in another offering at that time is still flagged.
    const other = source({ _id: id(12), course: { _id: id(20), code: "MATH601" }, slots: [{ ...a.slots[0], room: "C7.02" }] });
    assert.ok(duplicationConflicts([a, other], [id(11)]).some(c => c.type === "Instructor" && c.right.courseCode === "MATH601"));
});
