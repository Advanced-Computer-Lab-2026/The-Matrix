
const test = require("node:test");
const assert = require("node:assert/strict");

const { derive, calculate } = require("../services/studentWorkflow");
const AcademicTerm = require("../models/AcademicTerm");

const term = {
    createdAt: new Date("2026-01-01")
};

const normal = {
    studentType: "normal",
    createdAt: new Date("2026-01-01")
};

const advising = {
    studentType: "advising",
    createdAt: new Date("2026-01-01")
};

const processed = {
    _id: "schedule1",
    status: "Processed",
    version: 1,
    processedAt: new Date("2026-02-01")
};

// Test 1
test("Normal student without schedule", () => {
    const result = derive(normal, term, null);

    assert.equal(
        result.workflowStatus,
        "Awaiting Schedule Assignment"
    );
});

// Test 2
test("Normal student with processed schedule", () => {
    const result = derive(normal, term, processed);

    assert.equal(
        result.workflowStatus,
        "Schedule Assigned"
    );
});

// Test 3
test("Advising student without schedule", () => {
    const result = derive(advising, term, null);

    assert.equal(
        result.workflowStatus,
        "Not Started"
    );
});

// Test 4
test("Advising student with draft", () => {
    const result = derive(advising, term, {
        _id: "schedule2",
        status: "Draft",
        version: 1,
        updatedAt: new Date("2026-02-01")
    });

    assert.equal(
        result.workflowStatus,
        "Draft"
    );
});

// Test 5
test("Normal student with open swap", () => {
    const result = derive(
        normal,
        term,
        processed,
        [{
            status: "Open",
            submittedAt: new Date("2026-02-02")
        }]
    );

    assert.equal(
        result.workflowStatus,
        "Swap Request Open"
    );
});

// Test 6
test("Reopened activity with later schedule update", () => {
    const schedule = {
        _id: "schedule3",
        status: "Draft",
        version: 2,
        updatedAt: new Date("2026-02-02T12:00:01Z")
    };

    const activities = [{
        schedule: "schedule3",
        scheduleVersion: 2,
        action: "Reopened",
        performedAt: new Date("2026-02-02T12:00:00Z")
    }];

    const result = derive(
        advising,
        term,
        schedule,
        [],
        activities
    );

    assert.equal(
        result.workflowStatus,
        "Reopened"
    );
});

// Test 7
test("Advising student ready for review", () => {
    const student = {
        studentType: "advising"
    };

    const schedule = {
        status: "Ready for Student Review",
        updatedAt: new Date("2026-10-08")
    };

    const result = derive(student, {}, schedule);

    assert.equal(
        result.workflowStatus,
        "Ready for Student Review"
    );

    assert.equal(
        result.blockingStep,
        "Student review required"
    );
});

// Test 8
test("Advising student with processed schedule", () => {
    const student = {
        studentType: "advising"
    };

    const schedule = {
        status: "Processed",
        processedAt: new Date("2026-10-08")
    };

    const result = derive(student, {}, schedule);

    assert.equal(
        result.workflowStatus,
        "Processed"
    );

    assert.equal(
        result.blockingStep,
        null
    );
});

// Test 9
test("Normal student with completed swap", () => {
    const student = {
        studentType: "normal"
    };

    const schedule = {
        status: "Processed",
        processedAt: new Date("2026-10-08")
    };

    const swaps = [{
        status: "Completed",
        completedAt: new Date("2026-10-09")
    }];

    const result = derive(
        student,
        {},
        schedule,
        swaps
    );

    assert.equal(
        result.workflowStatus,
        "Swap Completed"
    );

    assert.equal(
        result.blockingStep,
        null
    );
});

// Test 10
test("Later schedule assignment overrides older swap", () => {
    const student = {
        studentType: "normal"
    };

    const schedule = {
        status: "Processed",
        processedAt: new Date("2026-10-10")
    };

    const swaps = [{
        status: "Completed",
        completedAt: new Date("2026-10-09")
    }];

    const result = derive(
        student,
        {},
        schedule,
        swaps
    );

    assert.equal(
        result.workflowStatus,
        "Schedule Assigned"
    );

    assert.equal(
        result.blockingStep,
        null
    );
});

// Test 11
test("Multiple active terms require explicit termId", async (t) => {
    // Mock two active terms without modifying MongoDB.
    t.mock.method(AcademicTerm, "find", () => ({
        lean: async () => [
            {
                _id: "term1",
                isActive: true
            },
            {
                _id: "term2",
                isActive: true
            }
        ]
    }));

    await assert.rejects(
        () => calculate([]),
        (error) =>
            error.status === 400 &&
            error.message ===
                "Multiple active terms. Specify termId."
    );
});
