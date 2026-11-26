const test = require("node:test");
const assert = require("node:assert/strict");
const { createFakeDb } = require("./helpers/fakeDb");
const db = createFakeDb();
const models = db.install();
const { getPendingWorkDashboard } = require("../controllers/pendingWorkController");

test("122: the dashboard derives workflows and shows requests for the selected term", async () => {
    const term = models.AcademicTerm.seed({ isActive: true, season: "Winter", academicYear: "2026/2027" });
    const older = models.AcademicTerm.seed({ season: "Spring", academicYear: "2025/2026" });
    const advisor = models.User.seed({ fullName: "Test Advisor" });
    const normal = models.Student.seed({ studentId: "99-00001", studentType: "normal" });
    const advising = models.Student.seed({
        studentId: "99-00002", studentType: "advising", assignedAdvisor: advisor._id, workflowStatus: "Processed"
    });
    models.Student.seed({ studentId: "99-00003", studentType: "advising" });
    models.Schedule.seed({
        student: normal._id, term: term._id, status: "Processed", processedAt: new Date("2026-11-01")
    });
    const review = models.Schedule.seed({
        student: advising._id, term: term._id, status: "Ready for Student Review"
    });
    models.SwapRequest.seed({
        requester: normal._id, term: term._id, status: "Completed", completedAt: new Date("2026-11-02")
    });
    models.SwapRequest.seed({
        requester: normal._id, term: term._id, status: "Open", submittedAt: new Date("2026-11-03")
    });
    const extra = models.ExtraHoursRequest.seed({ student: advising._id, term: term._id, requestStatus: "Pending" });
    models.ExtraHoursRequest.seed({ student: advising._id, term: older._id, requestStatus: "Pending" });
    const change = models.SlotChangeRequest.seed({ student: advising._id, schedule: review._id, status: "Pending" });

    async function load(role) {
        const response = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
        await getPendingWorkDashboard({ user: { role }, query: { termId: term._id } }, response);
        return response;
    }
    assert.equal((await load("advisor")).code, 403);
    const first = await load("coordinator");
    assert.equal(first.code, 200);
    assert.equal(first.body.students.length, 3);
    assert.equal(first.body.students[0].workflowStatus, "Swap Request Open");
    assert.equal(first.body.students[1].workflowStatus, "Change Request Pending");
    assert.equal(first.body.students[1].blockingStep, "Slot-change request review");
    assert.equal(first.body.students[1].advisor.fullName, "Test Advisor");
    assert.equal(first.body.students[2].workflowStatus, "Not Started");
    assert.deepEqual(first.body.requests.map(request => [request.type, request.status, !!request.nextAction]), [
        ["Group swap", "Completed", false], ["Group swap", "Open", true],
        ["Slot change", "Pending", true], ["Extra hours", "Pending", true]
    ]);

    change.status = "Approved";
    assert.equal((await load("coordinator")).body.students[1].workflowStatus, "Pending Approval");
    extra.requestStatus = "Approved";
    extra.settlementStatus = "Awaiting Payment Choice";
    extra.settlementOption = "None";
    assert.equal((await load("coordinator")).body.students[1].blockingStep, "Student payment choice");
    extra.settlementStatus = "Deferred to Next Installment";
    const settled = (await load("coordinator")).body;
    assert.equal(settled.students[1].workflowStatus, "Deferred to Next Installment");
    assert.equal(settled.requests.find(request => request.id === extra._id).nextAction, null);
});
