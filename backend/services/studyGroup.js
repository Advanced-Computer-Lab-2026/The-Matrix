function normalizeStudyGroup(value) {
    if (typeof value !== "string" || !/^G0*[1-9]\d*$/.test(value.trim())) {
        throw Object.assign(new Error("Study group must be G followed by a positive whole number, for example G1"), { status: 400 });
    }
    const number = Number(value.trim().slice(1));
    if (!Number.isSafeInteger(number)) {
        throw Object.assign(new Error("Study group number is too large"), { status: 400 });
    }
    return `G${number}`;
}

module.exports = { normalizeStudyGroup };
