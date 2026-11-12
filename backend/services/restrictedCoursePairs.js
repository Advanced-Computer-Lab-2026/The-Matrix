const idOf = value => String(value?._id || value);
const code = course => String(course?.code || "").toUpperCase().replace(/\s+/g, "");
const name = course => String(course?.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function family(course) {
    const c = code(course), n = name(course);
    if (/^MATH/.test(c) || /^(maths?|mathematics)\b/.test(n)) return "math";
    if (/^(CSEN|CS)\d/.test(c)) return "cs";
    if (/^PHYS/.test(c) || /^physics\b/.test(n)) return "physics";
    return null;
}

// Strip sequence numbers, not subject words: Circuits I/II match, while
// Computer Programming and Computer Architecture do not match by name alone.
function sequenceName(course) {
    return name(course).replace(/\b(?:\d+|i|ii|iii|iv|v|vi|vii|viii|ix|x|one|two|three|four|five|six|seven|eight|nine|ten)\b/g, " ")
        .replace(/\s+/g, " ").trim();
}

function physicsPart(course) {
    if (/^PHYSP/.test(code(course)) || /\b(practical|lab|laboratory|p)\b/.test(name(course))) return "practical";
    return "theory";
}

function physicsThree(course) {
    return /^PHYS[PT]?301$/.test(code(course)) || /^physics (iii|3|three)\b/.test(name(course));
}

function isRestrictedPair(a, b) {
    if (!a || !b || idOf(a) === idOf(b) || !code(a) || code(a) === code(b)) return false;
    const af = family(a), bf = family(b);
    if (af === "physics" && bf === "physics" && physicsThree(a) && physicsThree(b) && physicsPart(a) !== physicsPart(b)) return false;
    if (af && af === bf) return true;
    const base = sequenceName(a);
    return Boolean(base && base === sequenceName(b));
}

function restrictedPairCourses(context, targetId) {
    const { policy, catalogue, offerings, schedule } = context;
    if (!policy.mandatory.has(idOf(targetId))) return [];
    const scheduled = new Set((schedule?.courses || []).map(item => idOf(item.course)));
    const published = new Set(offerings.map(item => idOf(item.course)));
    const inTerm = id => scheduled.has(id) || (policy.mandatory.has(id) && published.has(id));
    if (!inTerm(idOf(targetId))) return [];
    const target = catalogue.find(course => idOf(course) === idOf(targetId));
    return catalogue.filter(course => inTerm(idOf(course)) && !policy.completed?.has(idOf(course)) && isRestrictedPair(target, course))
        .map(course => ({ _id: idOf(course), code: course.code, name: course.name }));
}

module.exports = { isRestrictedPair, restrictedPairCourses };
