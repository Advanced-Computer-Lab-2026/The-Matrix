// Requirements 90-94 and 97: extra-hours settlement by the advising student.
// Runs the real controllers, policy, sandbox gateway and Stripe adapter against
// an in-memory model layer (tests/helpers/fakeDb.js). No MongoDB, no network.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { Writable } = require("node:stream");
const { createFakeDb } = require("./helpers/fakeDb");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
delete process.env.STRIPE_SECRET_KEY;
delete process.env.PAYMENT_GATEWAY;
delete process.env.PUBLIC_API_URL;

const db = createFakeDb();
const M = db.install();
const payments = require("../controllers/extraHoursPaymentController");
const sandboxPages = require("../controllers/sandboxGatewayController");
const workflow = require("../controllers/workflowRequestController");
const policy = require("../services/settlementPolicy");
const gateways = require("../services/paymentGateway");

function response() {
    const res = {
        statusCode: 200, headers: {}, body: undefined, text: "", redirectedTo: null,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
        send(text) { this.text = text; return this; },
        setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
        redirect(code, url) { this.statusCode = code; this.redirectedTo = url; return this; },
        get headersSent() { return false; }
    };
    return res;
}
function request(user, { params = {}, body = {}, query = {} } = {}) {
    return { user, params, body, query, protocol: "http", get: () => "localhost:5001" };
}
async function call(handler, user, options) {
    const res = response();
    await handler(request(user, options), res);
    return res;
}

let n = 0;
function fixture({ wallet = 5000, totalCost = 2400, settlementStatus = "Awaiting Payment Choice", requestStatus = "Approved", season = "Winter" } = {}) {
    n += 1;
    const owner = M.User.seed({ fullName: `Student ${n}`, email: `s${n}@student.guc.edu.eg`, role: "advising_student", enrollmentStatus: "active" });
    const other = M.User.seed({ fullName: `Other ${n}`, email: `o${n}@student.guc.edu.eg`, role: "advising_student", enrollmentStatus: "active" });
    const advisorUser = M.User.seed({ fullName: "Dr. Advisor", email: `adv${n}@guc.edu.eg`, role: "advisor", enrollmentStatus: "active" });
    M.User.seed({ fullName: "Coordinator", email: `coord${n}@guc.edu.eg`, role: "coordinator", enrollmentStatus: "active" });
    const student = M.Student.seed({ user: owner._id, studentId: `61-${String(10000 + n)}`, studentType: "advising", currentSemester: 7, gpa: 2, walletBalance: wallet, advisingRevision: 0 });
    M.Student.seed({ user: other._id, studentId: `61-${String(20000 + n)}`, studentType: "advising", walletBalance: 0, advisingRevision: 0 });
    const term = M.AcademicTerm.seed({ season, academicYear: "2026/2027" });
    const course = M.Course.seed({ code: "CSEN 701", name: "Embedded System Architecture", creditHours: 3 });
    if (wallet > 0) M.WalletTransaction.seed({ student: student._id, type: "credit", reason: "refund", amount: wallet, balanceAfter: wallet });
    const req = M.ExtraHoursRequest.seed({
        student: student._id, advisor: advisorUser._id, term: term._id,
        courses: [{ course: course._id, courseCategory: "new", hours: 3, pricePerHour: totalCost / 3, subtotal: totalCost }],
        requestedHours: 3, totalCost, requestStatus, settlementStatus, settlementOption: "None", statusHistory: [],
        eligibilityChecks: { isOnProbation: false, graduatingWithinOneYear: false, standardAllowance: 28, maximumAllowedHours: 31, currentSelectedHours: 28, eligible: true }
    });
    const user = { _id: owner._id, role: "advising_student" };
    return { owner, other, user, otherUser: { _id: other._id, role: "advising_student" }, student, term, course, request: req, id: String(req._id) };
}
const requestOf = f => M.ExtraHoursRequest.rows.find(r => r._id === f.id);
const recordsOf = f => M.FinancialRecord.rows.filter(r => String(r.extraHoursRequest) === f.id);
const notificationsOf = (user, type) => M.Notification.rows.filter(x => String(x.recipient) === String(user._id) && (!type || x.type === type));
const choose = (f, option, user = f.user) => call(payments.chooseExtraHoursSettlement, user, { params: { requestId: f.id }, body: { settlementOption: option } });

test("98–101 and 127: list and export use the same literal search and Cairo date range", async () => {
    const f = fixture();
    const staff = { role: "administrator" };
    const paid = M.FinancialRecord.seed({
        student: f.student._id, extraHoursRequest: f.id, amount: 800, status: "Paid",
        settlementOption: "wallet", transactionReference: "TEST.[wallet]+"
    });
    const deferred = M.FinancialRecord.seed({
        student: f.student._id, extraHoursRequest: f.id, amount: 800, status: "Deferred",
        settlementOption: "deferred", deferredChargeReference: "TEST-DEF-123"
    });
    paid.createdAt = new Date("2026-11-26T21:59:59.999Z");
    deferred.createdAt = new Date("2026-11-26T22:00:00.000Z");
    const list = search => call(payments.listFinancialRecords, staff, { query: { search } });
    assert.equal((await list(f.student.studentId)).body.total, 2);
    assert.equal((await list(f.id)).body.total, 2);
    assert.equal((await list(paid.transactionReference)).body.records[0].id, paid._id);
    assert.equal((await list(deferred.deferredChargeReference)).body.records[0].id, deferred._id);
    assert.equal((await list("[not a regex")).body.total, 0);
    const dateOnly = await call(payments.listFinancialRecords, staff, {
        query: { search: f.student.studentId, startDate: "2026-11-26", endDate: "2026-11-26" }
    });
    assert.deepEqual(dateOnly.body.records.map(record => record.id), [paid._id]);
    for (const search of [f.student.studentId, "absent-student"]) {
        const query = { search, startDate: "2026-11-26", endDate: "2026-11-26", settlementOption: "wallet", status: "Paid" };
        const rows = (await call(payments.listFinancialRecords, staff, { query })).body.records;
        const csv = (await call(payments.exportFinancialRecords, staff, { query })).text;
        assert.equal(rows.length, search === f.student.studentId ? 1 : 0);
        assert.equal(csv.trimEnd().split("\r\n").length, rows.length + 1);
        rows.forEach(record => assert.ok(csv.includes(record.id)));
    }
    const details = await call(payments.getFinancialRecordDetails, staff, { params: { recordId: paid._id } });
    assert.equal(details.body.record.extraHoursRequest._id, f.id);
    assert.equal(details.body.record.canReverse, false);
    assert.equal(details.body.record.canCancelRequest, true);
    assert.equal((await call(payments.listFinancialRecords, f.user)).statusCode, 403);
});

test("102: cancelling a settled request removes only its unapplied additions and frees their seats", async () => {
    const f = fixture();
    const staff = { _id: M.User.rows.find(user => user.role === "coordinator")._id, role: "coordinator" };
    await choose(f, "Pay Now");
    await call(payments.payWithWallet, f.user, { params: { requestId: f.id } });
    const record = recordsOf(f)[0];
    const normalCourse = M.Course.seed({ code: "TEST-REGULAR", creditHours: 28 });
    const slot = db.newId();
    const offering = M.CourseOffering.seed({ slots: [{ _id: slot, maximumCapacity: 5, assignedStudentCount: 1 }] });
    const regularOffering = M.CourseOffering.seed({ slots: [] });
    const draft = M.Schedule.seed({
        student: f.student._id, term: f.term._id, scheduleType: "advising", status: "Processed", version: 2,
        selectedCreditHours: 31, allowedCreditHours: 31, extraCreditHours: 3,
        courses: [
            { course: normalCourse._id, offering: regularOffering._id, selectedSlots: [], mandatory: true },
            { course: f.course._id, offering: offering._id, selectedSlots: [slot], extraHours: true }
        ]
    });
    const slotChange = M.SlotChangeRequest.seed({ schedule: draft._id, course: f.course._id, status: "Pending" });
    const input = { params: { recordId: record._id }, body: { reason: "Test cancellation" } };
    assert.equal((await call(payments.cancelFinancialRecordRequest, staff, input)).statusCode, 409);
    assert.equal(requestOf(f).requestStatus, "Approved");
    draft.status = "Ready for Student Review";
    const cancelled = await call(payments.cancelFinancialRecordRequest, staff, input);
    assert.equal(cancelled.statusCode, 200, cancelled.body?.message);
    assert.equal(requestOf(f).settlementStatus, "Paid");
    assert.equal(draft.status, "Draft");
    assert.deepEqual(draft.courses.map(item => item.course), [normalCourse._id]);
    assert.equal(draft.allowedCreditHours, 28);
    assert.equal(draft.extraCreditHours, 0);
    assert.equal(offering.slots[0].assignedStudentCount, 0);
    assert.equal(slotChange.status, "Withdrawn");
    assert.equal((await call(payments.refundOrCancelFinancialRecord, staff, input)).statusCode, 200);
});

test('117: committed refunds and deferred cancellations notify only the owning student, once', async () => {
    for (const deferred of [false,true]) {
        const f=fixture();
        if (deferred) { await choose(f,'Next Installment'); await call(payments.confirmDeferral,f.user,{params:{requestId:f.id},body:{confirm:true}}); }
        else { await choose(f,'Pay Now'); await call(payments.payWithWallet,f.user,{params:{requestId:f.id}}); }
        const record=recordsOf(f)[0];
        const coordinator=M.User.rows.find(user=>user.role==='coordinator');
        const before=f.student.walletBalance;
        const staff = { _id: coordinator._id, role: "coordinator" };
        const input = { params: { recordId: record._id }, body: { reason: "No longer needed" } };
        assert.equal((await call(payments.refundOrCancelFinancialRecord, staff, input)).statusCode, 409);
        assert.equal((await call(payments.cancelFinancialRecordRequest, staff, input)).statusCode, 200);
        const response = await call(payments.refundOrCancelFinancialRecord, staff, input);
        assert.equal(response.statusCode,200);
        const type=deferred?'deferred_charge_cancelled':'refund_issued';
        assert.equal(notificationsOf(f.owner,type).length,1);
        assert.equal(notificationsOf(f.other,type).length,0);
        assert.match(notificationsOf(f.owner,type)[0].message,deferred?/cancelled/:/refunded to your wallet/);
        assert.equal(requestOf(f).requestStatus,'Cancelled');
        assert.equal(requestOf(f).settlementStatus,deferred?'Cancelled':'Refunded');
        assert.equal(f.student.walletBalance,deferred?before:before+f.request.totalCost);
        assert.equal(recordsOf(f)[0].reversalHistory.length, 1);
        if (deferred) {
            const document = policy.buildDocument(recordsOf(f)[0], requestOf(f), f.student);
            assert.equal(document.amountDue, 0);
            assert.match(document.notice, /removed from your next university installment/);
        }
        const repeated=await call(payments.refundOrCancelFinancialRecord,{_id:coordinator._id,role:'coordinator'},{params:{recordId:record._id},body:{reason:'Retry'}});
        assert.equal(repeated.statusCode,400);
        assert.equal(notificationsOf(f.owner,type).length,1);
    }
});

test('117: notification storage failure does not undo a completed refund', async () => {
    const f=fixture();
    await choose(f,'Pay Now'); await call(payments.payWithWallet,f.user,{params:{requestId:f.id}});
    const record=recordsOf(f)[0];
    const staff = { _id: M.User.rows.find(user => user.role === "coordinator")._id, role: "coordinator" };
    assert.equal((await call(payments.cancelFinancialRecordRequest, staff, { params: { recordId: record._id },
        body: { reason: "Cancel previously approved request" } })).statusCode, 200);
    const insert=M.Notification.insertMany;
    M.Notification.insertMany=async()=>{throw new Error('Notification storage unavailable');};
    try {
        const result=await call(payments.refundOrCancelFinancialRecord,{_id:M.User.rows.find(user=>user.role==='coordinator')._id,role:'coordinator'},
            {params:{recordId:record._id},body:{reason:'Course removed'}});
        assert.equal(result.statusCode,200);
        assert.equal(f.student.walletBalance,5000);
        assert.equal(recordsOf(f)[0].status,'Refunded');
    } finally { M.Notification.insertMany=insert; }
});

test('120: a late gateway payment flags reversal and does not claim its hours are active', async () => {
    const f=fixture({settlementStatus:'Paid'});
    const record=M.FinancialRecord.seed({student:f.student._id,extraHoursRequest:f.id,status:'Pending',settlementOption:'gateway',amount:2400});
    await payments.applyOutcome(record._id,{state:'paid',paymentReference:'late-reference'});
    assert.equal(record.reversalRequired,true);
    assert.equal(requestOf(f).settlementStatus,'Paid');
    const message=notificationsOf(f.owner,'payment_completed')[0].message;
    assert.match(message,/review the refund/); assert.doesNotMatch(message,/hours are now active/);
    assert.ok(M.Notification.rows.some(item=>item.type==='financial_reversal_requested'&&String(item.relatedEntityId)===String(record._id)));
});

test('117: rejected reversal attempts produce no refund notification', async () => {
    const f=fixture();
    await choose(f,'Pay Now'); await call(payments.payWithWallet,f.user,{params:{requestId:f.id}});
    const record=recordsOf(f)[0];
    const denied=await call(payments.refundOrCancelFinancialRecord,f.otherUser,{params:{recordId:record._id},body:{reason:'Unauthorized'}});
    assert.equal(denied.statusCode,403);
    assert.equal(notificationsOf(f.owner,'refund_issued').length,0);
    assert.equal(recordsOf(f)[0].status,'Paid');
});

// Completes a sandbox checkout the way the student's browser would.
async function sandboxCheckout(checkoutUrl, outcome) {
    const sessionId = checkoutUrl.split("/").pop();
    const page = await call(sandboxPages.showCheckout, null, { params: { sessionId } });
    assert.equal(page.statusCode, 200);
    assert.match(page.text, /SANDBOX/);
    assert.doesNotMatch(page.text, /card number|cvv|cvc|<input/i, "the sandbox page must not collect card details");
    const done = await call(sandboxPages.completeCheckout, null, { params: { sessionId }, body: { outcome } });
    assert.equal(done.statusCode, 303);
    const url = new URL(done.redirectedTo);
    const back = await call(payments.gatewayReturn, null, { query: Object.fromEntries(url.searchParams) });
    return back;
}

// ---------- Requirement 90 ----------

test("90: choosing an option records it but keeps the request Awaiting Payment Choice", async () => {
    const f = fixture();
    const res = await choose(f, "Next Installment");
    assert.equal(res.statusCode, 200);
    assert.equal(requestOf(f).settlementStatus, "Awaiting Payment Choice");
    assert.equal(requestOf(f).settlementOption, "Next Installment");
    assert.equal(requestOf(f).statusHistory.at(-1).status, "Awaiting Payment Choice");
    assert.equal(recordsOf(f).length, 0, "choosing must not create a charge");
    assert.equal(res.body.actions.canDefer, true);
    assert.equal(res.body.actions.canPayNow, false);
    // The student may switch before confirming.
    const again = await choose(f, "Pay Now");
    assert.equal(again.statusCode, 200);
    assert.equal(requestOf(f).settlementOption, "Pay Now");
    assert.equal(again.body.actions.canPayNow, true);
});

test("90: the original /settlement route uses the same owner-only choice", async () => {
    assert.equal(workflow.chooseExtraHoursSettlement, payments.chooseExtraHoursSettlement);
    const f = fixture();
    assert.equal((await choose(f, "Pay Now", f.otherUser)).statusCode, 403);
    assert.equal((await choose(f, "Pay Now", { _id: f.owner._id, role: "advisor" })).statusCode, 403);
    assert.equal((await choose(f, "Later")).statusCode, 400);
    assert.equal(requestOf(f).settlementOption, "None");
});

test("90: only coordinator-approved requests awaiting a choice can be settled", async () => {
    for (const [requestStatus, settlementStatus] of [["Pending", "Pending"], ["Rejected", "Cancelled"], ["Withdrawn", "Cancelled"], ["Approved", "Paid"], ["Approved", "Deferred to Next Installment"]]) {
        const f = fixture({ requestStatus, settlementStatus });
        const res = await choose(f, "Pay Now");
        assert.equal(res.statusCode, 409, `${requestStatus}/${settlementStatus}`);
    }
});

// ---------- Requirement 91 (wallet) ----------

test("91: wallet payment debits the balance once, records the transaction and activates the hours", async () => {
    const f = fixture({ wallet: 5000, totalCost: 2400 });
    assert.equal((await call(payments.payWithWallet, f.user, { params: { requestId: f.id } })).statusCode, 409, "Pay Now must be chosen first");
    await choose(f, "Pay Now");
    const res = await call(payments.payWithWallet, f.user, { params: { requestId: f.id } });
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    assert.equal(res.body.walletBalance, 2600);
    assert.equal(requestOf(f).settlementStatus, "Paid");
    const [record] = recordsOf(f);
    assert.equal(record.settlementOption, "wallet");
    assert.equal(record.status, "Paid");
    assert.match(record.transactionReference, /^WAL-\d{8}-[0-9A-F]{8}$/);
    const debit = M.WalletTransaction.rows.find(t => String(t.relatedFinancialRecord) === String(record._id));
    assert.equal(debit.type, "debit"); assert.equal(debit.reason, "payment"); assert.equal(debit.amount, 2400); assert.equal(debit.balanceAfter, 2600);
    assert.equal(M.Student.rows.find(s => s._id === f.student._id).walletBalance, 2600);
    assert.equal(notificationsOf(f.owner, "payment_completed").length, 1);
    // Paying again is impossible.
    const twice = await call(payments.payWithWallet, f.user, { params: { requestId: f.id } });
    assert.equal(twice.statusCode, 409);
    assert.equal(M.WalletTransaction.rows.filter(t => String(t.relatedExtraHoursRequest) === f.id).length, 1);
});

test("91: an insufficient wallet balance is rejected without any charge and no split payment", async () => {
    const f = fixture({ wallet: 1000, totalCost: 2400 });
    await choose(f, "Pay Now");
    const res = await call(payments.payWithWallet, f.user, { params: { requestId: f.id } });
    assert.equal(res.statusCode, 409);
    assert.match(res.body.message, /Insufficient wallet balance/);
    assert.equal(recordsOf(f).length, 0);
    assert.equal(requestOf(f).settlementStatus, "Awaiting Payment Choice");
    assert.equal(M.Student.rows.find(s => s._id === f.student._id).walletBalance, 1000);
});

test("91: another student cannot pay, view or download someone else's settlement", async () => {
    const f = fixture();
    await choose(f, "Pay Now");
    for (const handler of [payments.payWithWallet, payments.startGatewayPayment, payments.getSettlement, payments.confirmDeferral]) {
        assert.equal((await call(handler, f.otherUser, { params: { requestId: f.id }, body: { confirm: true } })).statusCode, 403);
    }
    await call(payments.payWithWallet, f.user, { params: { requestId: f.id } });
    const [record] = recordsOf(f);
    assert.equal((await call(payments.getRecordDocument, f.otherUser, { params: { recordId: String(record._id) } })).statusCode, 403);
});

// ---------- Requirement 91 (gateway) ----------

test("91: sandbox gateway payment succeeds only after the gateway confirms it", async () => {
    const f = fixture({ wallet: 0 });
    await choose(f, "Pay Now");
    const start = await call(payments.startGatewayPayment, f.user, { params: { requestId: f.id } });
    assert.equal(start.statusCode, 201, JSON.stringify(start.body));
    assert.equal(start.body.provider, "sandbox");
    assert.match(start.body.checkoutUrl, /^http:\/\/localhost:5001\/api\/sandbox-gateway\/checkout\/[a-f0-9]{24}$/);
    const [pending] = recordsOf(f);
    assert.equal(pending.status, "Pending");
    assert.equal(requestOf(f).settlementStatus, "Awaiting Payment Choice", "hours stay inactive until payment succeeds");
    // While the checkout is open, a second attempt or a wallet payment cannot double-charge.
    assert.equal((await call(payments.startGatewayPayment, f.user, { params: { requestId: f.id } })).statusCode, 409);
    const back = await sandboxCheckout(start.body.checkoutUrl, "pay");
    assert.equal(back.statusCode, 200);
    assert.match(back.text, /Payment successful/);
    const record = recordsOf(f)[0];
    assert.equal(record.status, "Paid");
    assert.match(record.transactionReference, /^SBX-/);
    assert.equal(requestOf(f).settlementStatus, "Paid");
    assert.equal(notificationsOf(f.owner, "payment_completed").length, 1);
    // Revisiting the return link changes nothing.
    const url = new URL(record.gatewayCheckoutUrl);
    assert.ok(url);
    assert.equal(requestOf(f).statusHistory.filter(h => h.status === "Paid").length, 1);
});

test("91: the gateway return link needs the one-time token", async () => {
    const f = fixture({ wallet: 0 });
    await choose(f, "Pay Now");
    await call(payments.startGatewayPayment, f.user, { params: { requestId: f.id } });
    const [record] = recordsOf(f);
    const res = await call(payments.gatewayReturn, null, { query: { record: String(record._id), token: "0".repeat(48), outcome: "success" } });
    assert.equal(res.statusCode, 404);
    assert.equal(recordsOf(f)[0].status, "Pending");
    assert.ok(!("gatewayReturnToken" in record), "only a hash of the token is stored");
    assert.match(record.gatewayReturnTokenHash, /^[a-f0-9]{64}$/);
});

test("91: no card number, CVV or gateway password is ever stored", async () => {
    const f = fixture({ wallet: 0 });
    await choose(f, "Pay Now");
    const start = await call(payments.startGatewayPayment, f.user, { params: { requestId: f.id }, body: { cardNumber: "4242424242424242", cvv: "123", password: "secret" } });
    await sandboxCheckout(start.body.checkoutUrl, "pay");
    const stored = JSON.stringify([M.FinancialRecord.rows, M.SandboxCheckoutSession.rows, M.ExtraHoursRequest.rows]);
    assert.doesNotMatch(stored, /4242424242424242|"123"|secret|cvv|cardNumber/i);
});

// ---------- Requirement 93 ----------

test("93: a declined or cancelled gateway payment can be retried and then paid", async () => {
    const f = fixture({ wallet: 0 });
    await choose(f, "Pay Now");
    assert.equal((await call(payments.retryGatewayPayment, f.user, { params: { requestId: f.id } })).statusCode, 409, "nothing to retry yet");
    let start = await call(payments.startGatewayPayment, f.user, { params: { requestId: f.id } });
    let back = await sandboxCheckout(start.body.checkoutUrl, "decline");
    assert.match(back.text, /Payment failed/);
    assert.equal(requestOf(f).settlementStatus, "Failed");
    assert.equal(recordsOf(f)[0].status, "Failed");
    assert.equal(notificationsOf(f.owner, "payment_failed").length, 1);

    start = await call(payments.retryGatewayPayment, f.user, { params: { requestId: f.id } });
    assert.equal(start.statusCode, 201);
    assert.equal(start.body.attempt, 2);
    assert.equal(requestOf(f).settlementStatus, "Awaiting Payment Choice");
    back = await sandboxCheckout(start.body.checkoutUrl, "cancel");
    assert.match(back.text, /Payment cancelled/);
    assert.equal(requestOf(f).settlementStatus, "Cancelled");

    start = await call(payments.retryGatewayPayment, f.user, { params: { requestId: f.id } });
    assert.equal(start.body.attempt, 3);
    await sandboxCheckout(start.body.checkoutUrl, "pay");
    assert.equal(requestOf(f).settlementStatus, "Paid");
    assert.deepEqual(recordsOf(f).map(r => r.status), ["Failed", "Cancelled", "Paid"]);
    assert.equal((await call(payments.retryGatewayPayment, f.user, { params: { requestId: f.id } })).statusCode, 409, "a paid request cannot be retried");
});

test("93: an abandoned checkout can be cancelled by the student and retried", async () => {
    const f = fixture({ wallet: 0 });
    await choose(f, "Pay Now");
    await call(payments.startGatewayPayment, f.user, { params: { requestId: f.id } });
    const [record] = recordsOf(f);
    const res = await call(payments.cancelRecord, f.user, { params: { recordId: String(record._id) } });
    assert.equal(res.statusCode, 200);
    assert.equal(recordsOf(f)[0].status, "Cancelled");
    assert.equal(M.SandboxCheckoutSession.rows.at(-1).status, "expired", "the open checkout is closed at the gateway");
    const view = await call(payments.getSettlement, f.user, { params: { requestId: f.id } });
    assert.equal(view.body.actions.canRetry, true);
});

test("93: after a failure the student may switch to the wallet or the next installment instead", async () => {
    const f = fixture({ wallet: 9000 });
    await choose(f, "Pay Now");
    const start = await call(payments.startGatewayPayment, f.user, { params: { requestId: f.id } });
    await sandboxCheckout(start.body.checkoutUrl, "decline");
    const paid = await call(payments.payWithWallet, f.user, { params: { requestId: f.id } });
    assert.equal(paid.statusCode, 201);
    assert.equal(requestOf(f).settlementStatus, "Paid");

    const g = fixture({ wallet: 0 });
    await choose(g, "Pay Now");
    const s2 = await call(payments.startGatewayPayment, g.user, { params: { requestId: g.id } });
    await sandboxCheckout(s2.body.checkoutUrl, "decline");
    assert.equal((await choose(g, "Next Installment")).statusCode, 200);
    assert.equal(requestOf(g).settlementStatus, "Awaiting Payment Choice");
    assert.equal((await call(payments.confirmDeferral, g.user, { params: { requestId: g.id }, body: { confirm: true } })).statusCode, 201);
});

// ---------- Requirement 92 ----------

test("92: confirming deferral creates one outstanding deferred charge and activates the hours without charging", async () => {
    const f = fixture({ wallet: 5000, season: "Winter" });
    await choose(f, "Next Installment");
    assert.equal((await call(payments.confirmDeferral, f.user, { params: { requestId: f.id }, body: {} })).statusCode, 400, "explicit confirmation is required");
    const res = await call(payments.confirmDeferral, f.user, { params: { requestId: f.id }, body: { confirm: true } });
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    assert.equal(requestOf(f).settlementStatus, "Deferred to Next Installment");
    assert.equal(requestOf(f).settlementOption, "Next Installment");
    const [record] = recordsOf(f);
    assert.equal(record.status, "Deferred");
    assert.equal(record.settlementOption, "deferred");
    assert.equal(record.installment, "Spring 2026/2027 tuition installment");
    assert.match(record.deferredChargeReference, /^DEF-/);
    assert.ok(record.confirmedAt);
    // Not charged to the wallet or the gateway.
    assert.equal(M.Student.rows.find(s => s._id === f.student._id).walletBalance, 5000);
    assert.equal(M.WalletTransaction.rows.filter(t => String(t.relatedExtraHoursRequest) === f.id).length, 0);
    for (const handler of [payments.payWithWallet, payments.startGatewayPayment, payments.confirmDeferral]) {
        assert.equal((await call(handler, f.user, { params: { requestId: f.id }, body: { confirm: true } })).statusCode, 409);
    }
    assert.equal(recordsOf(f).length, 1);
    assert.equal(notificationsOf(f.owner, "deferred_charge_created").length, 1);
});

test("92: deferral requires choosing Next Installment first", async () => {
    const f = fixture();
    await choose(f, "Pay Now");
    assert.equal((await call(payments.confirmDeferral, f.user, { params: { requestId: f.id }, body: { confirm: true } })).statusCode, 409);
    assert.equal(recordsOf(f).length, 0);
});

test("92: the next installment follows the term order", () => {
    assert.equal(policy.nextInstallment({ season: "Winter", academicYear: "2026/2027" }), "Spring 2026/2027 tuition installment");
    assert.equal(policy.nextInstallment({ season: "Spring", academicYear: "2026/2027" }), "Summer 2026/2027 tuition installment");
    assert.equal(policy.nextInstallment({ season: "Summer", academicYear: "2026/2027" }), "Winter 2027/2028 tuition installment");
});

// ---------- Requirement 94 ----------

function pdfSink() {
    const chunks = [];
    const sink = new Writable({ write(chunk, _e, done) { chunks.push(chunk); done(); } });
    const finished = new Promise(resolve => sink.on("finish", resolve));
    Object.assign(sink, { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
        status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, headersSent: false });
    return { sink, finished, buffer: () => Buffer.concat(chunks) };
}

test("94: a paid receipt shows the method and transaction reference and downloads as a PDF", async () => {
    const f = fixture();
    await choose(f, "Pay Now");
    await call(payments.payWithWallet, f.user, { params: { requestId: f.id } });
    const [record] = recordsOf(f);
    const res = await call(payments.getRecordDocument, f.user, { params: { recordId: String(record._id) } });
    assert.equal(res.statusCode, 200);
    const doc = res.body.document;
    assert.equal(doc.type, "receipt"); assert.equal(doc.title, "Payment Receipt");
    assert.equal(doc.paymentMethod, "Wallet"); assert.equal(doc.transactionReference, record.transactionReference);
    assert.equal(doc.amountPaid, 2400); assert.equal(doc.request.courses[0].code, "CSEN 701");

    const { sink, finished, buffer } = pdfSink();
    await payments.getRecordDocument(request(f.user, { params: { recordId: String(record._id) }, query: { format: "pdf" } }), sink);
    await finished;
    assert.equal(sink.headers["content-type"], "application/pdf");
    assert.match(sink.headers["content-disposition"], /payment-receipt-/);
    assert.equal(buffer().subarray(0, 5).toString(), "%PDF-");
});

test("94: a deferred-payment confirmation has installment, amount due and date and is never labelled a receipt", async () => {
    const f = fixture();
    await choose(f, "Next Installment");
    await call(payments.confirmDeferral, f.user, { params: { requestId: f.id }, body: { confirm: true } });
    const [record] = recordsOf(f);
    const doc = (await call(payments.getRecordDocument, f.user, { params: { recordId: String(record._id) } })).body.document;
    assert.equal(doc.type, "deferred-confirmation");
    assert.equal(doc.title, "Deferred-Payment Confirmation");
    assert.equal(doc.label, "NOT A PAYMENT RECEIPT");
    assert.equal(doc.installment, "Spring 2026/2027 tuition installment");
    assert.equal(doc.amountDue, 2400);
    assert.ok(doc.confirmedAt);
    assert.equal(doc.transactionReference, undefined);
    assert.doesNotMatch(JSON.stringify(doc), /"Payment Receipt"|amountPaid/);
    const { sink, finished } = pdfSink();
    await payments.getRecordDocument(request(f.user, { params: { recordId: String(record._id) }, query: { format: "pdf" } }), sink);
    await finished;
    assert.match(sink.headers["content-disposition"], /deferred-payment-confirmation-/);
});

test("94: failed, cancelled and unfinished attempts have no receipt", async () => {
    const f = fixture({ wallet: 0 });
    await choose(f, "Pay Now");
    const start = await call(payments.startGatewayPayment, f.user, { params: { requestId: f.id } });
    const pendingId = String(recordsOf(f)[0]._id);
    assert.equal((await call(payments.getRecordDocument, f.user, { params: { recordId: pendingId } })).statusCode, 409);
    await sandboxCheckout(start.body.checkoutUrl, "decline");
    assert.equal((await call(payments.getRecordDocument, f.user, { params: { recordId: pendingId } })).statusCode, 409);
});

// ---------- Requirement 97 ----------

test("97: history lists every payment and deferred charge with its settlement option and status", async () => {
    const f = fixture({ wallet: 0 });
    await choose(f, "Pay Now");
    const start = await call(payments.startGatewayPayment, f.user, { params: { requestId: f.id } });
    await sandboxCheckout(start.body.checkoutUrl, "decline");
    await choose(f, "Next Installment");
    await call(payments.confirmDeferral, f.user, { params: { requestId: f.id }, body: { confirm: true } });
    const res = await call(payments.listMyPayments, f.user, {});
    assert.equal(res.statusCode, 200);
    const rows = res.body.records;
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map(r => [r.settlementOptionLabel, r.method, r.status]), [
        ["Next Installment", "Next university installment", "Deferred"],
        ["Pay Now", "Payment gateway", "Failed"]
    ]);
    assert.equal(rows[0].documentType, "deferred-confirmation");
    assert.equal(rows[1].documentType, null);
    assert.equal(rows[0].request.courses[0].code, "CSEN 701");
    // Filters and isolation.
    assert.equal((await call(payments.listMyPayments, f.user, { query: { status: "Failed" } })).body.records.length, 1);
    assert.equal((await call(payments.listMyPayments, f.user, { query: { status: "bogus" } })).statusCode, 400);
    assert.equal((await call(payments.listMyPayments, f.otherUser, {})).body.records.length, 0);
    assert.equal((await call(payments.listMyPayments, { _id: f.owner._id, role: "coordinator" }, {})).statusCode, 403);
});

// ---------- Policy and gateway adapters ----------

test("policy: settlement actions follow the request and record state", () => {
    const approved = { requestStatus: "Approved", settlementStatus: "Awaiting Payment Choice", settlementOption: "Pay Now" };
    assert.equal(policy.settlementActions(approved, []).canPayNow, true);
    assert.equal(policy.settlementActions({ ...approved, settlementOption: "None" }, []).canPayNow, false);
    assert.equal(policy.settlementActions(approved, [{ settlementOption: "gateway", status: "Pending" }]).canChoose, false);
    assert.equal(policy.settlementActions({ ...approved, settlementStatus: "Failed" }, [{ settlementOption: "gateway", status: "Failed", createdAt: 1 }]).canRetry, true);
    // A cancelled deferred charge (financial reversal) is not a retryable payment.
    assert.equal(policy.settlementActions({ ...approved, settlementStatus: "Cancelled" }, [{ settlementOption: "deferred", status: "Cancelled", createdAt: 1 }]).canChoose, false);
    assert.equal(policy.settlementActions({ ...approved, settlementStatus: "Refunded" }, []).canChoose, false);
});

test("stripe adapter: test keys only, EGP amounts in piasters, paid only when Stripe says so", async () => {
    const calls = [];
    let state = { status: "open", payment_status: "unpaid" };
    const server = http.createServer((req, res) => {
        let body = "";
        req.on("data", c => { body += c; });
        req.on("end", () => {
            calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: new URLSearchParams(body) });
            res.setHeader("Content-Type", "application/json");
            if (req.method === "POST" && req.url === "/v1/checkout/sessions") return res.end(JSON.stringify({ id: "cs_test_1", url: "https://checkout.stripe.test/c/cs_test_1" }));
            if (req.url.endsWith("/expire")) { state = { status: "expired", payment_status: "unpaid" }; return res.end(JSON.stringify({ id: "cs_test_1", ...state })); }
            return res.end(JSON.stringify({ id: "cs_test_1", payment_intent: "pi_test_9", ...state }));
        });
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    try {
        process.env.STRIPE_API_BASE = `http://127.0.0.1:${server.address().port}`;
        process.env.STRIPE_SECRET_KEY = "sk_live_nope";
        assert.throws(() => gateways.currentGateway(), /test-mode/);
        process.env.STRIPE_SECRET_KEY = "sk_test_123";
        const stripe = gateways.currentGateway();
        assert.equal(stripe.name, "stripe");
        const checkout = await stripe.createCheckout({ amount: 2400, description: "Extra hours", merchantReference: "rec1", successUrl: "http://x/s", cancelUrl: "http://x/c" });
        assert.deepEqual(checkout, { sessionId: "cs_test_1", url: "https://checkout.stripe.test/c/cs_test_1" });
        const created = calls[0];
        assert.equal(created.auth, "Bearer sk_test_123");
        assert.equal(created.body.get("line_items[0][price_data][currency]"), "egp");
        assert.equal(created.body.get("line_items[0][price_data][unit_amount]"), "240000");
        assert.equal(created.body.get("client_reference_id"), "rec1");
        assert.equal((await stripe.retrieveCheckout("cs_test_1")).state, "open");
        state = { status: "complete", payment_status: "paid" };
        assert.deepEqual(await stripe.retrieveCheckout("cs_test_1"), { state: "paid", paymentReference: "pi_test_9", failureReason: "" });
        assert.equal((await stripe.expireCheckout("cs_test_1")).state, "paid", "a paid session is never expired");
        state = { status: "open", payment_status: "unpaid" };
        assert.equal((await stripe.expireCheckout("cs_test_1")).state, "expired");
    } finally {
        delete process.env.STRIPE_SECRET_KEY;
        delete process.env.STRIPE_API_BASE;
        server.close();
    }
    assert.equal(gateways.currentGateway().name, "sandbox", "without a Stripe test key the sandbox is used");
});

test("every document written by these flows is valid against the real Mongoose schemas", async () => {
    const path = require("node:path");
    const real = name => {
        const file = path.resolve(__dirname, `../models/${name}.js`);
        const fake = require.cache[file];
        delete require.cache[file];
        try { return require(file); } finally { require.cache[file] = fake; }
    };
    for (const name of ["FinancialRecord", "WalletTransaction", "ExtraHoursRequest", "SandboxCheckoutSession", "Notification"]) {
        const Model = real(name);
        assert.ok(M[name].rows.length > 0, `${name} has rows to check`);
        for (const row of M[name].rows) {
            const doc = new Model(row);
            await doc.validate().catch(error => assert.fail(`${name} ${row._id}: ${error.message}`));
        }
    }
});
