const Student = require('../models/Student');
const AcademicTerm = require('../models/AcademicTerm');
const Standing = require('../models/StudentTermStanding');
const Warning = require('../models/ProbationWarning');
const sendEmail = require('../utils/sendEmail');
const id = value => String(value?._id || value || '');
const escapeHtml = value => String(value || '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));

function semesterRank(term) {
    const year = Number(String(term?.academicYear || '').match(/^(\d{4})\/\d{4}$/)?.[1]);
    if (!Number.isInteger(year) || !['Winter','Spring','Summer'].includes(term?.season)) return null;
    return year * 2 + ({ Winter: 0, Spring: 1, Summer: 1.5 }[term.season]);
}

// Winter/Spring count. Unknown history and recovery break a run; Summer cannot add a semester.
function probationRun(history, terms, activeTerm) {
    const rank = semesterRank(activeTerm);
    if (rank == null || activeTerm.season === 'Summer') return [];
    const byTerm = new Map(terms.map(term => [id(term), term]));
    const observed = history.map(entry => ({ ...entry, term: byTerm.get(id(entry.term)) }))
        .filter(entry => entry.term && semesterRank(entry.term) != null && semesterRank(entry.term) <= rank);
    const regular = new Map(observed.filter(entry => entry.term.season !== 'Summer').map(entry => [semesterRank(entry.term), entry]));
    const run = [];
    for (let current = rank; ; current -= 1) {
        const entry = regular.get(current);
        if (!entry || entry.academicStanding !== 'Probation') break;
        if (run.length && observed.some(other => other.term.season === 'Summer' && other.academicStanding === 'Good Academic Standing'
            && semesterRank(other.term) > current && semesterRank(other.term) < current + 1)) break;
        run.push(entry);
    }
    return run;
}

async function checkAndSendProbationWarnings({ now = new Date(), mailer = sendEmail } = {}) {
    const summary = { observations: 0, eligible: 0, sent: 0, failed: 0 };
    const terms = await AcademicTerm.find({}).lean();
    const active = terms.filter(term => term.isActive);
    if (active.length !== 1 || semesterRank(active[0]) == null) return summary;
    const term = active[0];
    const students = await Student.find({}).populate('user', 'email fullName enrollmentStatus').lean();
    for (const student of students) {
        const user = student.user;
        if (!user || user.enrollmentStatus !== 'active' || !Number.isFinite(student.gpa)) continue;
        try {
            const academicStanding = student.gpa >= 3.7 ? 'Probation' : 'Good Academic Standing';
            await Standing.findOneAndUpdate({ student: student._id, term: term._id },
                { $set: { gpa: student.gpa, academicStanding, observedAt: now }, $setOnInsert: { source: 'observed_profile' } },
                { upsert: true, returnDocument: 'after', runValidators: true });
            summary.observations += 1;
            if (student.studentType !== 'advising' || academicStanding !== 'Probation' || !user.email) continue;
            const history = await Standing.find({ student: student._id }).lean();
            const run = probationRun(history, terms, term);
            if (run.length < 2) continue;
            summary.eligible += 1;
            const key = { student: student._id, streakStart: run.at(-1).term._id };
            let warning;
            try {
                warning = await Warning.findOneAndUpdate(key, { $setOnInsert: { term: term._id, recipient: user.email, status: 'Pending' } },
                    { upsert: true, returnDocument: 'after', runValidators: true });
            } catch (error) {
                if (error.code !== 11000) throw error;
                warning = await Warning.findOne(key);
            }
            if (!warning || warning.status === 'Sent') continue;
            const claimed = await Warning.findOneAndUpdate({ _id: warning._id, status: { $in: ['Pending','Sending'] },
                $or: [{ lockedUntil: null }, { lockedUntil: { $exists: false } }, { lockedUntil: { $lte: now } }] },
                { $set: { status: 'Sending', recipient: user.email, term: term._id, lockedUntil: new Date(now.getTime() + 5 * 60 * 1000), lastError: '' }, $inc: { attempts: 1 } },
                { returnDocument: 'after' });
            if (!claimed) continue;
            const message = 'You have remained on academic probation for two consecutive Winter/Spring semesters. '
                + 'If you do not clear probation in the following semester, you may be subject to termination from the university. '
                + 'Please consult your assigned academic advisor immediately.';
            try {
                await mailer({ to: user.email, subject: 'Academic probation warning',
                    text: `Dear ${user.fullName || 'Student'},\n\n${message}\n\nGUC Administration`,
                    html: `<p>Dear ${escapeHtml(user.fullName || 'Student')},</p><p>${message}</p><p>GUC Administration</p>` });
            } catch (error) {
                await Warning.updateOne({ _id: warning._id }, { $set: { status: 'Pending', lockedUntil: null, lastError: error.code || 'EMAIL_DELIVERY_FAILED' } });
                summary.failed += 1;
                console.error('Probation warning delivery failed:', error.code || error.name);
                continue;
            }
            await Warning.updateOne({ _id: warning._id, status: 'Sending' }, { $set: { status: 'Sent', sentAt: now, lockedUntil: null, lastError: '' } });
            summary.sent += 1;
        } catch (error) {
            summary.failed += 1;
            console.error('Probation warning check failed:', error.code || error.name);
        }
    }
    return summary;
}

module.exports = { checkAndSendProbationWarnings, probationRun, semesterRank };
