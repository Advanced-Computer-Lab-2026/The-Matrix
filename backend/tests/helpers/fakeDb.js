// Minimal in-memory stand-in for the Mongoose models used by the payment,
// calendar and coordinator-notification code, so the REAL controllers can run
// end to end in tests without a MongoDB server. It supports only the query
// shapes those controllers use; transactions run without rollback.
const path = require("node:path");
const crypto = require("node:crypto");

const MODELS_DIR = path.resolve(__dirname, "../../models");
const newId = () => crypto.randomBytes(12).toString("hex");
const str = value => (value && typeof value === "object" && value._id !== undefined ? String(value._id) : value instanceof Date ? value.toISOString() : String(value));

function get(doc, key) {
    return key.split(".").reduce((value, part) => (value == null ? undefined : Array.isArray(value) && !/^\d+$/.test(part) ? value.map(v => v?.[part]) : value[part]), doc);
}
function set(doc, key, value) {
    const parts = key.split(".");
    let target = doc;
    for (const part of parts.slice(0, -1)) target = target[part] ??= {};
    target[parts.at(-1)] = value;
}
const isOps = cond => cond && typeof cond === "object" && !(cond instanceof Date) && !Array.isArray(cond) && Object.keys(cond).some(k => k.startsWith("$"));
function equal(value, cond) {
    if (Array.isArray(value)) return value.some(v => equal(v, cond));
    if (cond === null) return value == null;
    if (value == null) return false;
    if (cond instanceof RegExp) return cond.test(String(value));
    return str(value) === str(cond);
}
function compare(a, b) { return (a instanceof Date ? a.getTime() : a) - (b instanceof Date ? b.getTime() : new Date(b).getTime?.() ?? b); }
function matches(doc, filter = {}) {
    return Object.entries(filter).every(([key, cond]) => {
        if (key === "$or") return cond.some(f => matches(doc, f));
        if (key === "$and") return cond.every(f => matches(doc, f));
        const value = get(doc, key);
        if (!isOps(cond)) return equal(value, cond);
        return Object.entries(cond).every(([op, arg]) => {
            switch (op) {
                case "$in": return arg.some(a => equal(value, a));
                case "$nin": return !arg.some(a => equal(value, a));
                case "$ne": return !equal(value, arg);
                case "$exists": return (value !== undefined) === Boolean(arg);
                case "$lte": return value != null && compare(value, arg) <= 0;
                case "$lt": return value != null && compare(value, arg) < 0;
                case "$gte": return value != null && compare(value, arg) >= 0;
                case "$gt": return value != null && compare(value, arg) > 0;
                case "$type": return typeof value === arg;
                default: throw new Error(`fakeDb: unsupported operator ${op}`);
            }
        });
    });
}
function applyUpdate(doc, update, inserting) {
    for (const [key, value] of Object.entries(update.$set || {})) set(doc, key, value);
    if (inserting) for (const [key, value] of Object.entries(update.$setOnInsert || {})) set(doc, key, value);
    for (const [key, value] of Object.entries(update.$inc || {})) set(doc, key, (get(doc, key) || 0) + value);
    for (const [key, value] of Object.entries(update.$push || {})) {
        const list = get(doc, key) || [];
        list.push(...(value?.$each || [value]));
        set(doc, key, list);
    }
    if (!Object.keys(update).some(k => k.startsWith("$"))) Object.assign(doc, update);
    doc.updatedAt = new Date();
}

function createFakeDb(refs = {}) {
    const collections = {};
    let clock = Date.parse("2026-11-01T08:00:00Z");
    const models = {};
    const defaultRefs = {
        extraHoursRequest: "ExtraHoursRequest", user: "User", student: "Student", term: "AcademicTerm", assignedAdvisor: "User",
        "courses.course": "Course", "courses.offering": "CourseOffering", decidedBy: "User", syncedTerm: "AcademicTerm",
        relatedExtraHoursRequest: "ExtraHoursRequest", relatedFinancialRecord: "FinancialRecord", ...refs
    };

    class Query {
        constructor(model, run) { this.model = model; this.run = run; this.pops = []; this.sortSpec = null; this.limitN = null; this.skipN = 0; }
        session() { return this; }
        select() { return this; }
        lean() { return this; }
        sort(spec) { this.sortSpec = spec; return this; }
        limit(n) { this.limitN = n; return this; }
        skip(n) { this.skipN = n; return this; }
        populate(arg) { this.pops.push(typeof arg === "string" ? { path: arg } : arg); return this; }
        exec() { return Promise.resolve().then(() => this.finish(this.run())); }
        then(resolve, reject) { return this.exec().then(resolve, reject); }
        catch(reject) { return this.exec().catch(reject); }
        finish(result) {
            let out = Array.isArray(result) ? result : result;
            if (Array.isArray(out) && this.sortSpec) {
                const entries = Object.entries(this.sortSpec);
                out = [...out].sort((a, b) => {
                    for (const [key, dir] of entries) {
                        const x = get(a, key), y = get(b, key);
                        if (str(x) === str(y)) continue;
                        return (x > y ? 1 : -1) * dir;
                    }
                    return 0;
                });
            }
            if (Array.isArray(out)) out = out.slice(this.skipN, this.limitN == null ? undefined : this.skipN + this.limitN);
            if (this.single && Array.isArray(out)) out = out[0] || null;
            const copy = value => (value == null ? value : structuredClone(value));
            out = Array.isArray(out) ? out.map(copy) : copy(out);
            // Mongoose documents expose a string `id` virtual.
            for (const doc of Array.isArray(out) ? out : out ? [out] : []) {
                if (doc && typeof doc === "object" && doc._id !== undefined && !("id" in doc)) {
                    Object.defineProperty(doc, "id", { value: String(doc._id), enumerable: false });
                    Object.defineProperty(doc, "save", { enumerable: false, value: async () => {
                        const row = this.model.rows.find(item => String(item._id) === String(doc._id));
                        if (!row) throw new Error("Document no longer exists");
                        Object.assign(row, structuredClone(doc));
                        return doc;
                    } });
                }
            }
            for (const pop of this.pops) {
                const docs = Array.isArray(out) ? out : out ? [out] : [];
                for (const doc of docs) populate(doc, pop);
            }
            return out;
        }
    }

    function populate(doc, { path: p, populate: nested }) {
        const target = defaultRefs[p];
        if (!target || !models[target]) return;
        const parts = p.split(".");
        const resolve = id => {
            if (id == null || typeof id === "object") return id;
            const found = collections[target].find(d => String(d._id) === String(id));
            const copy = found ? structuredClone(found) : null;
            if (copy && nested) for (const n of [].concat(nested)) populate(copy, typeof n === "string" ? { path: n } : n);
            return copy;
        };
        if (parts.length === 1) { doc[p] = resolve(doc[p]); return; }
        const list = doc[parts[0]];
        if (Array.isArray(list)) for (const item of list) item[parts[1]] = resolve(item[parts[1]]);
    }

    function model(name) {
        const rows = collections[name] = [];
        const find = filter => rows.filter(d => matches(d, filter));
        const insert = doc => {
            const row = { _id: newId(), ...structuredClone(doc), createdAt: new Date(clock += 1000), updatedAt: new Date(clock) };
            if (name === "FinancialRecord") row.reversalHistory ??= [];
            if (row._id && typeof row._id !== "string") row._id = String(row._id);
            rows.push(row);
            return row;
        };
        const M = {
            modelName: name,
            rows,
            find: filter => new Query(M, () => find(filter)),
            findOne: filter => Object.assign(new Query(M, () => find(filter)), { single: true }),
            findById: id => new Query(M, () => rows.find(d => String(d._id) === String(id)) || null),
            exists: async filter => (find(filter)[0] ? { _id: find(filter)[0]._id } : null),
            countDocuments: async filter => find(filter).length,
            findOneAndUpdate(filter, update, options = {}) {
                return new Query(M, () => {
                    let doc = find(filter)[0];
                    let inserting = false;
                    if (!doc) {
                        if (!options.upsert) return null;
                        const base = Object.fromEntries(Object.entries(filter).filter(([k, v]) => !k.startsWith("$") && !isOps(v)));
                        doc = insert(base); inserting = true;
                    }
                    const before = structuredClone(doc);
                    applyUpdate(doc, update, inserting);
                    return options.returnDocument === "after" || options.new ? doc : before;
                });
            },
            async updateOne(filter, update) {
                const doc = find(filter)[0];
                if (doc) applyUpdate(doc, update, false);
                return { matchedCount: doc ? 1 : 0, modifiedCount: doc ? 1 : 0 };
            },
            async deleteOne(filter) {
                const index = rows.findIndex(d => matches(d, filter));
                if (index >= 0) rows.splice(index, 1);
                return { deletedCount: index >= 0 ? 1 : 0 };
            },
            async create(docs) {
                const list = Array.isArray(docs) ? docs : [docs];
                const created = list.map(d => structuredClone(insert(d)));
                return Array.isArray(docs) ? created : created[0];
            },
            async insertMany(docs) {
                for (const d of docs) {
                    if (d.dedupeKey && rows.some(r => r.dedupeKey === d.dedupeKey)) {
                        throw Object.assign(new Error("duplicate key"), { code: 11000 });
                    }
                }
                return docs.map(d => structuredClone(insert(d)));
            },
            seed(doc) { return insert(doc); }
        };
        models[name] = M;
        return M;
    }

    for (const name of ["User", "Student", "AcademicTerm", "Course", "CourseOffering", "Schedule", "ExtraHoursRequest",
        "FinancialRecord", "WalletTransaction", "Notification", "SandboxCheckoutSession", "CalendarConnection",
        "MandatoryRemovalRequest", "GraduationPlan", "ExitExamRequest", "RevokedToken", "ScheduleTemplate", "SchedulingPreference", "AcademicRecord", "SlotChangeRequest", "SwapRequest", "StudentTermStanding", "ProbationWarning", "ScheduleActivity"]) model(name);

    // Route `require("../models/X")` to the fakes.
    function install() {
        for (const [name, fake] of Object.entries(models)) {
            const file = path.join(MODELS_DIR, `${name}.js`);
            require.cache[file] = { id: file, filename: file, loaded: true, exports: fake, children: [], paths: [] };
        }
        const mongoose = require("mongoose");
        mongoose.startSession = async () => {
            const listeners = {};
            return {
                transaction: { isCommitted: true },
                inTransaction: () => false,
                once(event, fn) { listeners[event] = fn; },
                withTransaction: async work => work(),
                endSession: async () => { listeners.ended?.(); }
            };
        };
        return models;
    }

    return { models, install, newId, collections };
}

module.exports = { createFakeDb, matches };
