const mongoose = require('mongoose');
const Period = require('../models/SummerRequestPeriod');
const Listing = require('../models/SummerCourseListing');
const Request = require('../models/SummerCourseRequest');
const Account = require('../models/SummerRequestAccount');
const Activity = require('../models/SummerRequestActivity');
const Event = require('../models/SummerNotificationEvent');
const Student = require('../models/Student');
const User = require('../models/User');
const Course = require('../models/Course');
const Term = require('../models/AcademicTerm');
const Record = require('../models/AcademicRecord');
const Offering = require('../models/CourseOffering');
const GraduationPlan = require('../models/GraduationPlan');
const Schedule = require('../models/Schedule');
const P = require('./summerRequestPolicy');
const { dateWindow } = require('./summerDates');
const { buildAcademicHistory } = require('../utils/academicHistory');
const { resolvePolicy, assertApprovedPolicy } = require('./summerPolicyRegistry');
const qa = require('./summerQa');
const { closeExpiredPeriods } = require('./summerLifecycle');

async function assertTransactions() {
    if (mongoose.connection.readyState !== 1) P.fail(503, 'Summer requests require a connected transaction-capable database.');
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    if (!(hello.setName || hello.msg === 'isdbgrid') || !hello.logicalSessionTimeoutMinutes || hello.maxWireVersion < 7) {
        P.fail(503, 'Summer requests require MongoDB transactions on a replica set or sharded cluster. No changes were made.');
    }
}
async function transaction(work) {
    await assertTransactions();
    // No implicit collection creation when an operator has not applied setup.
    await Promise.all([Period, Listing, Request, Account, Activity, Event].map(async Model => {
        let indexes;
        try { indexes = await Model.collection.indexes(); }
        catch { P.fail(503, 'Summer request setup has not been applied. Ask the database owner to review the additive setup instructions.'); }
        for (const [keys, options] of Model.schema.indexes().filter(([, options]) => options.unique)) {
            if (!indexes.some(index => index.unique && JSON.stringify(index.key) === JSON.stringify(keys) &&
                JSON.stringify(index.partialFilterExpression || {}) === JSON.stringify(options.partialFilterExpression || {}))) {
                P.fail(503, 'Required summer uniqueness indexes are missing. No summer changes were made.');
            }
        }
    }));
    // Unique-key upsert races can occur when a student's lock is first created.
    for (let attempt = 0; attempt < 4; attempt++) {
        const session = await mongoose.startSession();
        try {
            let result;
            await session.withTransaction(async () => { result = await work(session); }, {
                readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }
            });
            return result;
        } catch (error) {
            if (error.code === 11000 && attempt < 3) continue;
            throw error;
        } finally { await session.endSession(); }
    }
}
async function periodById(periodId, session) {
    if (!mongoose.isValidObjectId(periodId)) P.fail(400, 'Invalid summer period.');
    const period = await Period.findById(periodId).session(session);
    if (!period) P.fail(404, 'Summer period not found.');
    return period;
}
async function audit(period, actor, action, details, session, { student, listing } = {}) {
    await Activity.create([{ period: period._id, actor: actor._id, action, details, student, listing, at: new Date() }], { session });
}
async function event(period, recipients, key, title, message, session) {
    recipients = qa.recipients(period, recipients);
    for (const recipient of [...new Set(recipients.map(P.id))]) {
        await Event.updateOne({ key: `${period._id}:${key}:${recipient}` }, { $setOnInsert: {
            period: period._id, recipient, title, message
        } }, { upsert: true, session });
    }
}
async function academic(student, session) {
    const records = await Record.find({ student: student._id }).populate('course').populate('term').session(session).lean();
    const courses = await Course.find().session(session).lean();
    const terms = await Term.find().session(session).lean();
    const user = await User.findById(student.user).session(session).lean();
    const schedules = await Schedule.find({ student: student._id, $or: [{ status: 'Processed' }, { scheduleType: 'standard' }] })
        .populate('courses.offering').session(session).lean();
    return { student, user, records, courses, terms, schedules };
}
function evaluate(context, listing, period, term, final = false) {
    const result = P.eligibility({ ...context, course: listing.course, policy: period.policy, term, final });
    if (final) for (const schedule of context.schedules || []) {
        if (P.id(schedule.term) !== P.id(term)) continue;
        for (const entry of schedule.courses || []) {
            const slots = (entry.offering?.slots || []).filter(slot => (entry.selectedSlots || []).some(selected => P.id(selected) === P.id(slot)));
            if (P.id(entry.course) !== P.id(listing.course) && P.conflicts(listing.proposal, { sessions: slots })) {
                result.reasons.push('The proposed schedule overlaps your existing assigned Summer timetable.'); result.eligible = false;
            }
        }
    }
    return result;
}
function selectionIssues(context, selected, policy) {
    const issues = [];
    const courses = selected.map(r => context.courses.find(c => P.id(c) === P.id(r.course)));
    if (courses.some(c => !c || !Number.isFinite(c.creditHours) || c.creditHours < 0)) return ['An active course has missing or invalid academic credit information.'];
    if (courses.reduce((sum, c) => sum + c.creditHours, 0) > P.creditLimit(context.student, policy)) issues.push('Selected courses exceed your configured summer credit-hour limit.');
    const history = buildAcademicHistory({ ...context, records: context.records.filter(r => r.course && r.term) });
    const electiveSlots = history.remainingCourses.filter(c => c.kind === 'elective_slot').length;
    if (courses.filter(c => c.courseType === 'elective').length > electiveSlots) issues.push('Selected elective courses exceed your remaining elective requirements.');
    return issues;
}
async function ownStudent(user, session) {
    const student = await Student.findOne({ user: user._id }).session(session).lean();
    if (!student) P.fail(404, 'Student profile not found.');
    return student;
}
function publicPeriod(p) {
    return { _id: p._id, term: p.term, status: p.status, requestsOpen: p.requestsOpen, requestsClose: p.requestsClose,
        confirmationOpen: p.confirmationOpen, confirmationClose: p.confirmationClose, policyReference: p.policy?.reference, ...qa.describe(p) };
}
async function periods(user) {
    await closeExpiredPeriods({ user });
    const list = await Period.find(user.role === 'coordinator' ? {} : { status: { $ne: 'DRAFT' } }).populate('term').sort({ createdAt: -1 }).lean();
    const qaConfig = qa.config();
    return { periods: list.filter(p => qa.mayAccess(p, user) && (!qaConfig || P.id(p) === qaConfig.periodId)).map(p => user.role === 'coordinator' ? { ...p, ...qa.describe(p) } : publicPeriod(p)) };
}
async function studentView(periodId, user) {
    await closeExpiredPeriods({ user });
    const period = await periodById(periodId);
    qa.assertAccess(period, user);
    if (period.status === 'DRAFT') P.fail(404, 'Summer period is not published.');
    const student = await ownStudent(user);
    const term = await Term.findById(period.term).lean();
    const context = await academic(student);
    const listings = await Listing.find({ period: period._id, included: true }).populate('course').lean();
    const requests = await Request.find({ period: period._id, student: student._id }).sort({ preference: 1 }).lean();
    const courseById = new Map(context.courses.map(c => [P.id(c), c]));
    const courses = listings.map(l => ({
        _id: l._id, course: l.course ? { _id: l.course._id, code: l.course.code, name: l.course.name, creditHours: l.course.creditHours,
            prerequisites: (l.course.prerequisites || []).map(p => ({ code: courseById.get(P.id(p))?.code || P.id(p), name: courseById.get(P.id(p))?.name })) } : null,
        proposal: l.proposal, conditions: P.proposalConditions(l.proposal), decision: l.decision,
        rejectionReason: l.rejectionReason, eligibility: evaluate(context, l, period, term, ['CONFIRMATION_OPEN', 'UNDER_REVIEW', 'FINALIZED'].includes(period.status)),
        retake: context.records.some(r => P.id(r.course) === P.id(l.course) && r.status === 'failed'),
        request: (() => { const r = requests.find(r => P.id(r.listing) === P.id(l)); return r ? {
            status: r.status, preference: r.preference, firstSubmittedAt: r.firstSubmittedAt, intentAt: r.intentAt, confirmedAt: r.confirmedAt,
            displayStatus: P.ACTIVE.includes(r.status) && !evaluate(context, l, period, term, r.status === 'Confirmed' || ['CONFIRMATION_OPEN', 'UNDER_REVIEW', 'FINALIZED'].includes(period.status)).eligible ? 'Academically invalid' :
                r.status === 'Requested' && ['UNDER_REVIEW', 'FINALIZED'].includes(period.status) ? 'Not Confirmed' : r.status
        } : null; })()
    }));
    const used = requests.filter(r => P.ACTIVE.includes(r.status)).reduce((sum, r) => sum + Number(courseById.get(P.id(r.course))?.creditHours || 0), 0);
    const limit = P.creditLimit(student, period.policy);
    return { student: { academicStanding: student.academicStanding, major: student.major, studentId: student.studentId }, period: publicPeriod({ ...period.toObject(), term }), courses: courses.filter(c => c.eligibility.eligible || c.request),
        creditHours: { used, limit, remaining: Math.max(0, limit - used) }, serverTime: new Date() };
}
async function studentAction(periodId, listingId, user, action, body, clock = () => new Date()) {
    return transaction(async session => {
        const period = await periodById(periodId, session);
        qa.assertAccess(period, user);
        clock = qa.clock(period, clock);
        const student = await ownStudent(user, session);
        // Writes only this student's account; other students proceed independently.
        const account = await Account.findOneAndUpdate({ period: period._id, student: student._id }, { $inc: { revision: 1 } }, { upsert: true, returnDocument: 'after', session });
        const now = clock();
        P.assertWindow(period, action === 'confirmation' ? 'confirmation' : 'requests', now);
        const context = await academic(student, session);
        const term = await Term.findById(period.term).session(session).lean();
        const listings = await Listing.find({ period: period._id, included: true }).populate('course').session(session).lean();
        const requests = await Request.find({ period: period._id, student: student._id }).session(session);
        const active = requests.filter(r => P.ACTIVE.includes(r.status));
        if (action === 'preferences') {
            if (!Array.isArray(body.order) || body.order.length !== active.length || new Set(body.order).size !== active.length ||
                body.order.some(key => !active.some(r => P.id(r.listing) === key))) P.fail(400, 'Rank every active request exactly once.');
            if (body.order.every((key, i) => active.find(r => P.id(r.listing) === key).preference === i + 1)) return { message: 'Preferences unchanged.' };
            await Request.updateMany({ _id: { $in: active.map(r => r._id) } }, { $set: { preference: null } }, { session });
            for (let i = 0; i < body.order.length; i++) await Request.updateOne({ _id: active.find(r => P.id(r.listing) === body.order[i])._id }, { $set: { preference: i + 1 } }, { session });
            await audit(period, user, 'preferences', { order: body.order, revision: account.revision }, session, { student: student._id });
        } else {
            const listing = listings.find(l => P.id(l) === listingId);
            if (!listing?.course) P.fail(404, 'This course is not authorized for this period.');
            let request = requests.find(r => P.id(r.listing) === listingId);
            if (action === 'submit') {
                if (body.enrollmentIntent !== true) P.fail(400, 'Declare your intention to enroll before requesting this course.');
                const eligibility = evaluate(context, listing, period, term);
                if (!eligibility.eligible) P.fail(409, eligibility.reasons.join(' '));
                if (request && P.ACTIVE.includes(request.status)) return { message: 'Request already recorded.' };
                const issues = selectionIssues(context, [...active, { course: listing.course }], period.policy);
                if (issues.length) P.fail(409, issues.join(' '));
                if (request && request.status !== 'Withdrawn') P.fail(409, 'This request cannot be resubmitted.');
                const values = { status: 'Requested', preference: Math.max(0, ...active.map(r => r.preference || 0)) + 1, intentAt: now, eligibility };
                if (request) { Object.assign(request, values); await request.save({ session }); }
                else [request] = await Request.create([{ ...values, firstSubmittedAt: now, period: period._id, student: student._id, listing: listing._id, course: listing.course._id }], { session });
            } else if (action === 'withdraw') {
                if (!request) P.fail(404, 'Request not found.');
                if (request.status === 'Withdrawn') return { message: 'Request already withdrawn.' };
                if (request.status !== 'Requested') P.fail(409, 'Only a submitted request can be withdrawn.');
                request.status = 'Withdrawn'; request.preference = null; await request.save({ session });
            } else if (action === 'confirmation') {
                if (!request || request.status === 'Withdrawn') P.fail(409, 'Only an existing, non-withdrawn request can be confirmed or declined.');
                if (!['confirm', 'decline'].includes(body.response)) P.fail(400, 'Choose confirm or decline.');
                const target = body.response === 'confirm' ? 'Confirmed' : 'Declined';
                if (request.status === target) return { message: 'Response already recorded.' };
                if (target === 'Confirmed') {
                    if (body.enrollmentIntent !== true || body.acknowledgeProposal !== true) P.fail(400, 'Confirm your enrollment intent and acknowledge the proposed details and any unavailable information.');
                    const eligibility = evaluate(context, listing, period, term, true);
                    if (!eligibility.eligible) P.fail(409, eligibility.reasons.join(' '));
                    const others = requests.filter(r => r.status === 'Confirmed' && P.id(r) !== P.id(request));
                    const issues = selectionIssues(context, [...others, { course: listing.course }], period.policy);
                    if (issues.length) P.fail(409, issues.join(' '));
                    for (const other of others) {
                        const otherListing = listings.find(l => P.id(l) === P.id(other.listing));
                        if (!otherListing?.course) P.fail(409, 'A confirmed course is unavailable.');
                        if (P.conflicts(listing.proposal, otherListing.proposal)) P.fail(409, 'The proposed schedule overlaps another confirmed course.');
                    }
                    request.eligibility = eligibility; request.confirmedAt = now;
                    if (request.preference == null) request.preference = Math.max(0, ...active.map(r => r.preference || 0)) + 1;
                } else { request.preference = null; request.confirmedAt = undefined; }
                request.status = target; await request.save({ session });
            }
            await audit(period, user, action === 'confirmation' ? body.response : action, { status: request.status, revision: account.revision }, session, { student: student._id, listing: listing._id });
        }
        // Recheck close time immediately before returning to transaction commit.
        P.assertWindow(period, action === 'confirmation' ? 'confirmation' : 'requests', clock());
        return { message: 'Summer preferences saved.' };
    });
}

async function calculateDemand(period, session) {
    const listings = await Listing.find({ period: period._id, included: true }).populate('course').session(session).lean();
    const requests = await Request.find({ period: period._id }).session(session).lean();
    const term = await Term.findById(period.term).session(session).lean();
    const contexts = new Map(), invalid = new Map();
    for (const studentId of [...new Set(requests.map(r => P.id(r.student)))]) {
        const student = await Student.findById(studentId).session(session).lean();
        if (!student) { invalid.set(studentId, 'Student record is unavailable.'); continue; }
        const context = await academic(student, session); contexts.set(studentId, context);
        const confirmed = requests.filter(r => P.id(r.student) === studentId && r.status === 'Confirmed');
        const issues = selectionIssues(context, confirmed, period.policy);
        if (issues.length) invalid.set(studentId, issues.join(' '));
        for (let i = 0; i < confirmed.length; i++) for (let j = i + 1; j < confirmed.length; j++) {
            if (P.conflicts(listings.find(l => P.id(l) === P.id(confirmed[i].listing))?.proposal, listings.find(l => P.id(l) === P.id(confirmed[j].listing))?.proposal)) invalid.set(studentId, 'Selected proposed schedules overlap.');
        }
    }
    const results = [];
    for (const listing of listings) {
        const own = requests.filter(r => P.id(r.listing) === P.id(listing));
        const row = { listingId: P.id(listing), course: listing.course ? { _id: listing.course._id, code: listing.course.code, name: listing.course.name, creditHours: listing.course.creditHours } : null,
            decision: listing.decision, initial: own.length, active: own.filter(r => P.ACTIVE.includes(r.status)).length,
            withdrawn: 0, confirmed: 0, declined: 0, unconfirmed: 0, invalid: 0, preferenceDistribution: {}, students: [], graduationEvidence: [] };
        for (const r of own) {
            const context = contexts.get(P.id(r.student));
            const e = context ? evaluate(context, listing, period, term, true) : { eligible: false, reasons: ['Student record is unavailable.'] };
            const reason = invalid.get(P.id(r.student));
            const valid = e.eligible && !reason;
            const bucket = r.status === 'Withdrawn' ? 'withdrawn' : r.status === 'Declined' ? 'declined' : !valid ? 'invalid' : r.status === 'Confirmed' ? 'confirmed' : 'unconfirmed';
            row[bucket]++;
            row.students.push({ studentId: context?.student.studentId, requestId: P.id(r), bucket, preference: r.preference,
                reasons: [...(e.reasons || []), ...(reason ? [reason] : [])] });
            if (bucket === 'confirmed') row.preferenceDistribution[r.preference] = (row.preferenceDistribution[r.preference] || 0) + 1;
            if (context) {
                const plan = await GraduationPlan.findOne({ student: r.student, status: 'Accepted', plannedTerms: { $elemMatch: { season: 'Summer', academicYear: term.academicYear, courses: listing.course?._id } } }).select('_id acceptedAt').session(session).lean();
                if (plan) row.graduationEvidence.push({ studentId: context.student.studentId, planId: plan._id, acceptedAt: plan.acceptedAt, evidence: 'Included in an accepted Summer graduation plan; graduation delay is not established.' });
            }
        }
        results.push(row);
    }
    results.sort((a, b) => b.confirmed - a.confirmed || String(a.course?.code).localeCompare(String(b.course?.code)));
    return { calculatedAt: new Date(), courses: results, graduationUrgency: null,
        graduationUrgencyReason: 'Unavailable: accepted plans do not establish graduation delay or future course availability.' };
}

async function coordinatorAction(periodId, user, action, body, listingId, clock = () => new Date()) {
    return transaction(async session => {
        if (action === 'create') {
            if (qa.config()) P.fail(403, 'QA preparation already created the one authorized period.');
            if (!mongoose.isValidObjectId(body.term)) P.fail(400, 'Choose a Summer academic term.');
            const term = await Term.findById(body.term).session(session);
            if (!term || term.season !== 'Summer') P.fail(400, 'Choose an existing Summer academic term.');
            if (!require('./summerYearEligibility').summerYearAllowed(term.academicYear, clock())) P.fail(400, 'New Summer petitions must start in the current year or later.');
            const [period] = await Period.create([{ term: term._id, createdBy: user._id }], { session });
            await audit(period, user, 'created', {}, session); return { period };
        }
        const period = await periodById(periodId, session);
        qa.assertAccess(period, user);
        clock = qa.clock(period, clock);
        // Coordinator operations serialize against other coordinator operations only.
        if (!Number.isInteger(body.revision) || body.revision !== period.revision) P.fail(409, 'This period changed. Reload before saving.');
        await Period.updateOne({ _id: period._id, revision: period.revision }, { $inc: { revision: 1 } }, { session });
        period.revision++;
        let decisionEvidence, savedListing;
        if (action === 'configure') {
            if (period.status !== 'DRAFT') P.fail(409, 'Policies and deadlines are locked after publication.');
            if (Object.keys(body).some(k => !['revision', 'requestsOpen', 'requestsClose', 'requestStartDate', 'requestEndDate', 'confirmationOpen', 'confirmationClose', 'confirmationStartDate', 'confirmationEndDate', 'policyId'].includes(k))) P.fail(400, 'Only deadlines and an approved policy selection can be changed.');
            for (const key of ['requestsOpen', 'requestsClose', 'confirmationOpen', 'confirmationClose']) {
                if (body[key] !== undefined && (typeof body[key] !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(body[key]))) P.fail(400, 'Deadlines require an explicit timezone offset or Z.');
            }
            for (const field of ['requestsOpen', 'requestsClose', 'confirmationOpen', 'confirmationClose']) if (body[field] !== undefined) period[field] = body[field];
            if (body.requestStartDate !== undefined || body.requestEndDate !== undefined) Object.assign(period, dateWindow(body.requestStartDate, body.requestEndDate));
            if (body.confirmationStartDate !== undefined || body.confirmationEndDate !== undefined) { const window = dateWindow(body.confirmationStartDate, body.confirmationEndDate); period.confirmationOpen = window.requestsOpen; period.confirmationClose = window.requestsClose; }
            if (body.policyId !== undefined) period.policy = resolvePolicy(body.policyId);
            P.validateConfiguration(period); await period.save({ session });
        } else if (action === 'deadline') {
            if (Object.keys(body).some(key => !['revision', 'endDate'].includes(key))) P.fail(400, 'Only the deadline can be edited here.');
            const deadline = dateWindow(body.endDate, body.endDate).requestsClose;
            const term = await Term.findById(period.term).session(session).lean();
            const previous = new Date(period.requestsClose);
            const changes = require('./summerDeadlineEditing').deadlineUpdate(period.toObject(), deadline, clock(), term?.academicYear);
            Object.assign(period, changes);
            await period.save({ session });
            if (+previous !== +deadline) {
                const users = await User.find({ enrollmentStatus: 'active', role: { $in: period.policy.participation === 'advising_only' ? ['advising_student'] : ['normal_student', 'advising_student'] } }).select('_id').session(session).lean();
                const label = new Date(new Date(deadline).getTime() - 1).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' });
                await event(period, users.map(P.id), 'deadline:' + period.revision, +deadline > +previous ? 'Summer petition deadline extended' : 'Summer petition deadline changed', 'Summer ' + term.academicYear + ': the petition deadline is now ' + label + ' (Cairo). You can submit or edit your selections until this deadline.', session);
            }
        } else if (action === 'generate') {
            if (period.status !== 'DRAFT') P.fail(409, 'Authorized courses are locked after publication.');
            const courses = await Course.find({}).select('_id').session(session).lean();
            for (const course of courses) await Listing.updateOne({ period: period._id, course: course._id }, { $setOnInsert: { included: false, decision: 'Pending' } }, { upsert: true, session });
        } else if (action === 'listing') {
            if (!mongoose.isValidObjectId(listingId)) P.fail(400, 'Invalid listing.');
            let listing = await Listing.findOne({ _id: listingId, period: period._id }).session(session);
            // Draft catalog rows have a course ID until the coordinator first edits them.
            if (!listing && period.status === 'DRAFT') {
                const course = await Course.findById(listingId).session(session);
                if (course) listing = await Listing.findOne({ course: course._id, period: period._id }).session(session) || new Listing({ period: period._id, course: course._id, included: false });
            }
            if (!listing) P.fail(404, 'Listing not found.');
            if (body.included !== undefined) {
                if (period.status !== 'DRAFT' || typeof body.included !== 'boolean') P.fail(409, 'Course authorization is locked after publication.');
                listing.included = body.included;
            }
            if (body.proposal !== undefined) {
                if (!['DRAFT', 'REQUESTS_OPEN', 'REQUESTS_CLOSED'].includes(period.status)) P.fail(409, 'Proposed details are locked during review.');
                listing.proposal = P.validateProposal(body.proposal);
            }
            if (Object.keys(body).some(k => !['revision', 'included', 'proposal'].includes(k))) P.fail(400, 'Only authorization and proposed details can be edited here.');
            await listing.save({ session });
            savedListing = listing.toObject();
        } else if (action === 'transition') {
            P.assertTransition(period, body.status, clock());
            const listings = await Listing.find({ period: period._id, included: true }).populate('course').session(session);
            if (!listings.length) P.fail(409, 'Authorize at least one catalog course.');
            if (body.status === 'REQUESTS_OPEN') {
                assertApprovedPolicy(period.policy);
                if (listings.some(l => !l.course)) P.fail(409, 'Every selected course must still exist in the catalog.');
                period.publishedAt = clock();
            }
            if (body.status === 'UNDER_REVIEW') period.reviewSnapshot = await calculateDemand(period, session);
            if (body.status === 'FINALIZED') {
                if (listings.some(l => l.decision === 'Pending')) P.fail(409, 'Decide every authorized course before finalization.');
                const current = await calculateDemand(period, session);
                // Preserve the precise evidence used for each decision, and a fresh final snapshot.
                period.finalSnapshot = { ...current, decisions: listings.map(l => ({ listingId: P.id(l), decision: l.decision, reason: l.rejectionReason, decidedAt: l.decidedAt, demand: l.decisionSnapshot })) };
                period.finalizedAt = clock();
            }
            period.status = body.status; await period.save({ session });
            if (body.status === 'REQUESTS_OPEN') {
                const users = await User.find({ enrollmentStatus: 'active', role: { $in: ['normal_student', 'advising_student'] } }).select('_id').session(session).lean();
                await event(period, users.map(P.id), 'open', 'Summer requests are open', 'Review your eligible summer courses and declare your enrollment interest before the deadline.', session);
            }
            if (['CONFIRMATION_OPEN', 'FINALIZED'].includes(body.status)) {
                const requests = await Request.find({ period: period._id, status: { $ne: 'Withdrawn' } }).session(session).lean();
                for (const r of requests) {
                    const student = await Student.findById(r.student).session(session).lean();
                    if (!student) continue;
                    const l = listings.find(l => P.id(l) === P.id(r.listing));
                    await event(period, [student.user], `${body.status}:${body.status === 'FINALIZED' ? P.id(l) : ''}`, body.status === 'FINALIZED' ? 'Summer course decision' : 'Confirm your summer requests',
                        body.status === 'FINALIZED' ? `${l?.course?.code}: ${l?.decision}.${l?.rejectionReason ? ` Reason: ${l.rejectionReason}` : ''}` : 'Review proposed details and confirm or decline your existing requests before the confirmation deadline.', session);
                }
            }
            if (['UNDER_REVIEW', 'FINALIZED'].includes(body.status)) {
                const snapshot = body.status === 'UNDER_REVIEW' ? period.reviewSnapshot : period.finalSnapshot;
                for (const row of snapshot.courses) for (const r of row.students.filter(s => s.bucket === 'invalid')) {
                    const request = await Request.findById(r.requestId).session(session).lean();
                    const student = await Student.findById(request.student).session(session).lean();
                    if (student) await event(period, [student.user], `invalid:${r.requestId}`, 'Summer request eligibility changed', `${row.course?.code}: ${r.reasons.join(' ')}`, session);
                }
            }
        } else if (action === 'decision') {
            if (period.status !== 'UNDER_REVIEW') P.fail(409, 'Course decisions are only available during review.');
            if (!['Approved', 'Rejected'].includes(body.decision)) P.fail(400, 'Choose approve or reject.');
            if (body.decision === 'Rejected' && (typeof body.reason !== 'string' || !body.reason.trim() || body.reason.length > 2000)) P.fail(400, 'A rejection reason is required (up to 2000 characters).');
            const listing = await Listing.findOne({ _id: listingId, period: period._id, included: true }).session(session);
            if (!listing) P.fail(404, 'Authorized listing not found.');
            const demand = await calculateDemand(period, session);
            listing.decision = body.decision; listing.rejectionReason = body.decision === 'Rejected' ? body.reason.trim() : '';
            listing.decidedBy = user._id; listing.decidedAt = clock();
            listing.decisionSnapshot = { calculatedAt: demand.calculatedAt, ...demand.courses.find(c => c.listingId === P.id(listing)) };
            decisionEvidence = listing.decisionSnapshot;
            await listing.save({ session });
        } else if (action === 'transfer') {
            if (period.status !== 'FINALIZED') P.fail(409, 'Finalize the period before transferring approved courses.');
            const indexes = await Offering.collection.indexes();
            if (!indexes.some(index => index.unique && JSON.stringify(index.key) === JSON.stringify({ course: 1, term: 1 }))) P.fail(503, 'The existing offering uniqueness index is required before draft transfer.');
            const listing = await Listing.findOne({ _id: listingId, period: period._id, included: true, decision: 'Approved' }).populate('course').session(session);
            if (!listing?.course) P.fail(404, 'Approved catalog course not found.');
            let offering = await Offering.findOne({ course: listing.course._id, term: period.term }).session(session);
            if (offering?.isPublished) P.fail(409, 'An official published offering already exists; it has not been changed.');
            if (!offering) [offering] = await Offering.create([{ course: listing.course._id, term: period.term, isPublished: false,
                instructors: [], slots: [], eligibleMajors: listing.course.majors, eligibleSemesters: [] }], { session });
            if (P.id(listing.offering) === P.id(offering)) return { message: 'Draft offering already linked.' };
            listing.offering = offering._id; await listing.save({ session });
        } else P.fail(400, 'Unknown summer action.');
        await audit(period, user, action, { ...body, revision: period.revision, ...(decisionEvidence ? { demand: decisionEvidence } : {}) }, session, { listing: listingId });
        return { message: 'Summer period saved.', period, ...(savedListing ? { listing: savedListing } : {}) };
    });
}
async function coordinatorView(periodId, user) {
    await closeExpiredPeriods({ user });
    const period = await periodById(periodId);
    if (user) qa.assertAccess(period, user);
    let listings = await Listing.find({ period: period._id }).populate('course').lean();
    if (period.status === 'DRAFT') {
        const catalog = await Course.find({}).sort({ code: 1 }).lean();
        const existing = new Map(listings.filter(l => l.course).map(l => [P.id(l.course), l]));
        listings = catalog.map(course => existing.get(P.id(course)) || { _id: course._id, course, included: false, decision: 'Pending', proposal: {} });
    }
    const demand = period.status === 'FINALIZED' ? period.finalSnapshot : await calculateDemand(period);
    return { period: { ...period.toObject(), ...qa.describe(period) }, listings, demand };
}
async function activity(periodId, page = 1, user) {
    const period = await periodById(periodId);
    if (user) qa.assertAccess(period, user);
    return { activities: await Activity.find({ period: periodId }).sort({ at: -1, _id: -1 }).skip((page - 1) * 50).limit(50).populate('actor', 'fullName').lean(), total: await Activity.countDocuments({ period: periodId }), page };
}
async function qaControl(periodId, user, action, body) {
    const period = await periodById(periodId); qa.assertAccess(period, user);
    if (!qa.enabled(period)) P.fail(404, 'QA controls are disabled.');
    if (action === 'clock') return qa.advance(period, body.target);
    return require('./summerNotifications').runSummerNotifications({ now: qa.now(period) });
}
module.exports = { assertTransactions, transaction, periods, studentView, studentAction, coordinatorAction, coordinatorView, activity, calculateDemand, event, qaControl };
