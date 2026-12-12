// Application questions for student jobs.
// Each job type (Junior TA, event usher) has one question set. Administrators and
// coordinators can edit it; until they do, the defaults below are used.
const crypto = require("node:crypto");

const QUESTION_TYPES = ["text", "long_text", "email", "phone", "number", "choice", "yes_no"];
// Answers that can be filled in from the student's own account.
const PREFILL_SOURCES = ["fullName", "email", "studentId"];
const MAX_QUESTIONS = 30;
const MAX_ANSWER = 2000;

const q = (id, label, type, extra = {}) => ({
    id, label, type, required: true, help: "", options: [], min: null, max: null, prefill: null, ...extra
});
const contactQuestions = () => [
    q("full_name", "Full name", "text", { prefill: "fullName" }),
    q("email", "Email", "email", { prefill: "email" }),
    q("phone", "Phone number", "phone"),
    q("student_id", "Student ID", "text", { prefill: "studentId" }),
];

const DEFAULT_QUESTIONS = Object.freeze({
    junior_ta: [
        ...contactQuestions(),
        q("gpa", "Cumulative GPA", "number", { min: 0.7, max: 5, help: "GUC scale: 0.7 is the best grade." }),
        q("course_grade", "Your grade in this course", "number", { min: 0.7, max: 5, help: "GUC scale: 0.7 is the best grade." }),
        q("semester", "Current semester", "number", { min: 1, max: 12 }),
        q("weekly_hours", "Hours per week you can give", "number", { min: 1, max: 40 }),
        q("motivation", "Why do you want to be a TA for this course?", "long_text"),
        q("experience", "Previous teaching or tutoring experience", "long_text", { required: false }),
    ],
    event_usher: [
        ...contactQuestions(),
        q("motivation", "Why are you interested in this opportunity?", "long_text", { required: false }),
        q("full_event", "Can you attend the whole event?", "yes_no"),
        q("tshirt_size", "T-shirt size", "choice", { options: ["S", "M", "L", "XL", "XXL"] }),
        q("experience", "Previous experience as an usher or at events", "long_text", { required: false }),
    ],
});

class QuestionError extends Error {
    constructor(message) {
        super(message);
        this.status = 400;
    }
}
const fail = (message) => { throw new QuestionError(message); };
const text = (value) => (typeof value === "string" ? value.trim() : "");
const numberOrNull = (value) => (value === null || value === undefined || value === "" ? null : Number(value));

function defaultQuestions(type) {
    return structuredClone(DEFAULT_QUESTIONS[type] || []);
}

// Checks a question set sent by staff. Existing IDs are kept so earlier answers
// still match; new questions get a fresh ID.
function normalizeQuestions(list) {
    if (!Array.isArray(list) || list.length === 0) fail("Add at least one question");
    if (list.length > MAX_QUESTIONS) fail(`A job can have at most ${MAX_QUESTIONS} questions`);
    const ids = new Set();
    return list.map((raw, index) => {
        const position = `Question ${index + 1}`;
        const label = text(raw?.label);
        if (!label) fail(`${position} needs a question`);
        if (label.length > 200) fail(`${position} must be at most 200 characters`);
        if (!QUESTION_TYPES.includes(raw.type)) fail(`${position} has an unknown answer type`);
        let id = text(raw.id);
        if (!/^[a-z0-9_-]{1,60}$/i.test(id) || ids.has(id)) id = `q_${crypto.randomBytes(5).toString("hex")}`;
        ids.add(id);

        const question = {
            id, label, type: raw.type, required: raw.required !== false,
            help: text(raw.help).slice(0, 300), options: [], min: null, max: null,
            prefill: PREFILL_SOURCES.includes(raw.prefill) ? raw.prefill : null,
        };
        if (raw.type === "choice") {
            const options = [...new Set((Array.isArray(raw.options) ? raw.options : []).map(text).filter(Boolean))];
            if (options.length < 2) fail(`${position} needs at least two choices`);
            if (options.length > 20 || options.some((o) => o.length > 100)) fail(`${position} has too many or too long choices`);
            question.options = options;
        }
        if (raw.type === "number") {
            const min = numberOrNull(raw.min);
            const max = numberOrNull(raw.max);
            if ([min, max].some((v) => v !== null && !Number.isFinite(v))) fail(`${position} has an invalid lowest or highest value`);
            if (min !== null && max !== null && min > max) fail(`${position}: the lowest value must not be above the highest`);
            Object.assign(question, { min, max });
        }
        return question;
    });
}

// Checks a student's answers against the question set and returns them with a
// copy of each question's wording, so later edits never change a submitted form.
function validateAnswers(questions, answers) {
    const given = answers && typeof answers === "object" ? answers : {};
    return questions.flatMap((question) => {
        const raw = given[question.id];
        const blank = raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "");
        if (blank) {
            if (question.required) fail(`Answer "${question.label}"`);
            return [];
        }
        let value;
        switch (question.type) {
            case "number":
                value = Number(raw);
                if (!Number.isFinite(value)) fail(`"${question.label}" must be a number`);
                if (question.min !== null && value < question.min) fail(`"${question.label}" must be at least ${question.min}`);
                if (question.max !== null && value > question.max) fail(`"${question.label}" must be at most ${question.max}`);
                break;
            case "yes_no":
                if (raw !== true && raw !== false && raw !== "yes" && raw !== "no") fail(`Answer yes or no to "${question.label}"`);
                value = raw === true || raw === "yes";
                break;
            case "choice":
                value = String(raw);
                if (!question.options.includes(value)) fail(`Choose one of the options for "${question.label}"`);
                break;
            default:
                value = String(raw).trim();
                if (value.length > MAX_ANSWER) fail(`"${question.label}" must be at most ${MAX_ANSWER} characters`);
                if (question.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail(`"${question.label}" must be a valid email address`);
                if (question.type === "phone" && !/^\+?[0-9\s-]{7,20}$/.test(value)) fail(`"${question.label}" must be a valid phone number`);
        }
        return [{ questionId: question.id, label: question.label, type: question.type, value }];
    });
}

module.exports = {
    QUESTION_TYPES, PREFILL_SOURCES, DEFAULT_QUESTIONS, defaultQuestions, normalizeQuestions, validateAnswers, QuestionError
};
