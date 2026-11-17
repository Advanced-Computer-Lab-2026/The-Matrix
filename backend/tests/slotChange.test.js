// Comprehensive unit, route, controller, and transactional concurrency tests for Requirements 40–48.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const mongoose = require("mongoose");

const SlotChangeRequest = require("../models/SlotChangeRequest");
const { assertCanAdvise } = require("../services/advisingAccess");
const { validateScheduleItems, timeToMinutes } = require("../services/scheduleValidation");
const { collectAdvisingIssues } = require("../services/advisingValidation");
const { assertBeforeDeadline } = require("../services/termDeadlines");
const { derive } = require("../services/studentWorkflow");

const id = (n) => n.toString(16).padStart(24, "0");

const ids = {
  studentUser: id(1),
  otherStudentUser: id(2),
  advisor: id(3),
  otherAdvisor: id(4),
  coordinator: id(5),
  admin: id(6),
  student: id(10),
  otherStudent: id(11),
  term: id(20),
  course1: id(30),
  course2: id(31),
  offering1: id(40),
  offering2: id(41),
  schedule: id(50),
  request: id(60),
  lecSlot1: id(70),
  lecSlot2: id(71),
  lecSlot3Full: id(72),
  lecSlot4Clash: id(73),
  tutSlot1: id(74),
  labSlot1: id(75),
  otherCourseLecSlot: id(80),
  otherCourseTutSlot: id(81),
  otherCourseLabSlot: id(82),
};

const users = {
  student: { _id: ids.studentUser, id: ids.studentUser, role: "advising_student", fullName: "Mariam Student" },
  otherStudent: { _id: ids.otherStudentUser, id: ids.otherStudentUser, role: "advising_student", fullName: "Foreign Student" },
  normalStudent: { _id: id(7), id: id(7), role: "normal_student", fullName: "Normal Student" },
  advisor: { _id: ids.advisor, id: ids.advisor, role: "advisor", isInAdvisingSystem: true, fullName: "Dr. Ahmed Advisor", email: "ahmed@guc.edu.eg" },
  otherAdvisor: { _id: ids.otherAdvisor, id: ids.otherAdvisor, role: "advisor", isInAdvisingSystem: true, fullName: "Dr. Sara Advisor", email: "sara@guc.edu.eg" },
  inactiveAdvisor: { _id: ids.advisor, id: ids.advisor, role: "advisor", isInAdvisingSystem: false, fullName: "Dr. Inactive" },
  coordinator: { _id: ids.coordinator, id: ids.coordinator, role: "coordinator", fullName: "Prof. Coordinator", email: "coord@guc.edu.eg" },
  admin: { _id: ids.admin, id: ids.admin, role: "administrator", fullName: "Admin User" },
};

function makeQuery(getValue) {
  return {
    select() { return this; },
    populate() { return this; },
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    session() { return this; },
    lean: async () => getValue(),
    then(resolve, reject) {
      return Promise.resolve().then(getValue).then(resolve, reject);
    },
  };
}

function createFixture(overrides = {}) {
  const futureDeadline = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const term = {
    _id: ids.term,
    season: "Winter",
    academicYear: "2026/2027",
    isActive: true,
    advisingDeadline: futureDeadline,
    ...(overrides.term || {}),
  };

  const course1 = {
    _id: ids.course1,
    code: "CSEN401",
    name: "Computer Programming Lab",
    creditHours: 4,
    prerequisites: [],
  };
  const course2 = {
    _id: ids.course2,
    code: "DMET502",
    name: "Digital Media Systems",
    creditHours: 4,
    prerequisites: [],
  };

  const offering1 = {
    _id: ids.offering1,
    course: course1,
    term: ids.term,
    sectionNumber: 1,
    isPublished: true,
    eligibleMajors: ["CSEN"],
    eligibleSemesters: [3],
    slots: [
      {
        _id: ids.lecSlot1,
        type: "lecture",
        groupNumber: "1",
        day: "Sunday",
        startTime: "08:15",
        endTime: "09:45",
        room: "H1",
        maximumCapacity: 2,
        assignedStudentCount: 1,
      },
      {
        _id: ids.lecSlot2,
        type: "lecture",
        groupNumber: "2",
        day: "Monday",
        startTime: "10:00",
        endTime: "11:30",
        room: "H2",
        maximumCapacity: 2,
        assignedStudentCount: 1,
      },
      {
        _id: ids.lecSlot3Full,
        type: "lecture",
        groupNumber: "3",
        day: "Wednesday",
        startTime: "08:15",
        endTime: "09:45",
        room: "H3",
        maximumCapacity: 2,
        assignedStudentCount: 2,
      },
      {
        _id: ids.lecSlot4Clash,
        type: "lecture",
        groupNumber: "4",
        day: "Tuesday",
        startTime: "10:00",
        endTime: "11:30",
        room: "H4",
        maximumCapacity: 2,
        assignedStudentCount: 0,
      },
      {
        _id: ids.tutSlot1,
        type: "tutorial",
        groupNumber: "1",
        day: "Sunday",
        startTime: "10:00",
        endTime: "11:30",
        room: "C1.101",
        maximumCapacity: 2,
        assignedStudentCount: 1,
      },
      {
        _id: ids.labSlot1,
        type: "lab",
        groupNumber: "1",
        day: "Sunday",
        startTime: "11:45",
        endTime: "13:15",
        room: "B2.201",
        maximumCapacity: 2,
        assignedStudentCount: 1,
      },
    ],
    ...(overrides.offering1 || {}),
  };

  const offering2 = {
    _id: ids.offering2,
    course: course2,
    term: ids.term,
    sectionNumber: 1,
    isPublished: true,
    eligibleMajors: ["CSEN"],
    eligibleSemesters: [3],
    slots: [
      {
        _id: ids.otherCourseLecSlot,
        type: "lecture",
        groupNumber: "1",
        day: "Tuesday",
        startTime: "10:00",
        endTime: "11:30",
        room: "H9",
        maximumCapacity: 5,
        assignedStudentCount: 1,
      },
      {
        _id: ids.otherCourseTutSlot,
        type: "tutorial",
        groupNumber: "1",
        day: "Thursday",
        startTime: "10:00",
        endTime: "11:30",
        room: "C3.101",
        maximumCapacity: 5,
        assignedStudentCount: 1,
      },
      {
        _id: ids.otherCourseLabSlot,
        type: "lab",
        groupNumber: "1",
        day: "Thursday",
        startTime: "11:45",
        endTime: "13:15",
        room: "B4.101",
        maximumCapacity: 5,
        assignedStudentCount: 1,
      },
    ],
  };

  const student = {
    _id: ids.student,
    studentId: "52-10001",
    user: { _id: ids.studentUser, fullName: "Mariam Student", email: "mariam@student.guc.edu.eg" },
    studentType: "advising",
    major: "CSEN",
    currentSemester: 3,
    gpa: 2.1,
    academicStanding: "Good Academic Standing",
    assignedAdvisor: { _id: ids.advisor, fullName: "Dr. Ahmed Advisor", email: "ahmed@guc.edu.eg" },
    advisingRevision: 1,
    ...(overrides.student || {}),
  };

  const otherStudent = {
    _id: ids.otherStudent,
    studentId: "52-99999",
    user: { _id: ids.otherStudentUser, fullName: "Foreign Student", email: "foreign@student.guc.edu.eg" },
    studentType: "advising",
    major: "CSEN",
    currentSemester: 3,
    gpa: 2.1,
    academicStanding: "Good Academic Standing",
    assignedAdvisor: { _id: ids.otherAdvisor, fullName: "Dr. Sara Advisor", email: "sara@guc.edu.eg" },
    advisingRevision: 1,
  };

  const schedule = {
    _id: ids.schedule,
    student: ids.student,
    term: ids.term,
    status: "Ready for Student Review",
    version: 1,
    allowedCreditHours: 34,
    courses: [
      {
        course: course1,
        offering: offering1,
        selectedSlots: [ids.lecSlot1, ids.tutSlot1, ids.labSlot1],
      },
      {
        course: course2,
        offering: offering2,
        selectedSlots: [ids.otherCourseLecSlot, ids.otherCourseTutSlot, ids.otherCourseLabSlot],
      },
    ],
    async save() {
      this.saved = true;
      return this;
    },
    ...(overrides.schedule || {}),
  };

  const slotRequest = {
    _id: ids.request,
    student,
    advisor: users.advisor,
    term,
    schedule,
    course: course1,
    courseOffering: offering1,
    componentType: "lecture",
    currentSlot: ids.lecSlot1,
    replacementSlot: null,
    preferenceNote: "Prefer Monday morning lecture if seats are open",
    status: "Pending",
    responseNote: "",
    decidedBy: null,
    submittedAt: new Date("2026-03-10T10:00:00.000Z"),
    decidedAt: null,
    withdrawnAt: null,
    toObject() {
      const clone = { ...this };
      delete clone.toObject;
      delete clone.save;
      return clone;
    },
    async save() {
      this.saved = true;
      return this;
    },
    ...(overrides.slotRequest || {}),
  };

  return {
    term,
    course1,
    course2,
    offering1,
    offering2,
    student,
    otherStudent,
    schedule,
    slotRequest,
  };
}

function createHarness(overrides = {}) {
  const f = createFixture(overrides);
  const state = {
    ...f,
    requests: [f.slotRequest],
    createdRequests: [],
    queries: {},
    sessionEnded: false,
    conflictOnRequestUpdate: false,
    failOldSlotRelease: false,
    failNewSlotReserve: false,
  };

  const models = {
    AcademicTerm: {
      findOne: () => makeQuery(() => state.term),
      findById: () => makeQuery(() => state.term),
    },
    Student: {
      findOne: (filter) => {
        state.queries.StudentFindOne = filter;
        return makeQuery(() => {
          if (filter?.user) {
            return String(filter.user) === String(ids.studentUser)
              ? state.student
              : String(filter.user) === String(ids.otherStudentUser)
                ? state.otherStudent
                : null;
          }
          if (filter?.studentId) {
            return filter.studentId === state.student.studentId
              ? state.student
              : filter.studentId === state.otherStudent.studentId
                ? state.otherStudent
                : null;
          }
          return state.student;
        });
      },
      findById: (studentId) =>
        makeQuery(() =>
          String(studentId) === String(ids.student)
            ? state.student
            : String(studentId) === String(ids.otherStudent)
              ? state.otherStudent
              : null,
        ),
      find: (filter) => {
        state.queries.StudentFind = filter;
        return makeQuery(() => {
          if (filter?.assignedAdvisor) {
            return String(filter.assignedAdvisor) === String(ids.advisor)
              ? [{ _id: ids.student }]
              : [{ _id: ids.otherStudent }];
          }
          return [{ _id: ids.student }];
        });
      },
      findOneAndUpdate: () =>
        makeQuery(() => {
          state.student.advisingRevision += 1;
          return state.student;
        }),
    },
    User: {
      find: (filter) => {
        state.queries.UserFind = filter;
        return makeQuery(() => [users.advisor, users.otherAdvisor]);
      },
    },
    Course: {
      find: (filter) => {
        state.queries.CourseFind = filter;
        return makeQuery(() => [state.course1, state.course2]);
      },
      findOne: (filter) => {
        state.queries.CourseFindOne = filter;
        return makeQuery(() =>
          filter?.code?.test?.(state.course1.code)
            ? state.course1
            : filter?.code?.test?.(state.course2.code)
              ? state.course2
              : null,
        );
      },
    },
    Schedule: {
      findOne: (filter) => {
        state.queries.ScheduleFindOne = filter;
        return makeQuery(() => {
          if (filter?.status && state.schedule.status !== filter.status) return null;
          return state.schedule;
        });
      },
      findById: () => makeQuery(() => state.schedule),
      findOneAndUpdate: (filter, update) =>
        makeQuery(() => {
          if (filter.status && state.schedule.status !== filter.status) return null;
          if (filter.version !== undefined && state.schedule.version !== filter.version) return null;
          if (update.$inc?.version) state.schedule.version += update.$inc.version;
          return state.schedule;
        }),
    },
    CourseOffering: {
      findOne: (filter) => {
        state.queries.CourseOfferingFindOne = filter;
        return makeQuery(() => ( state.offering1.isPublished ? state.offering1 : null ));
      },
      findById: (offeringId) =>
        makeQuery(() =>
          String(offeringId) === String(ids.offering1)
            ? state.offering1
            : String(offeringId) === String(ids.offering2)
              ? state.offering2
              : null,
        ),
      updateOne: async (filter, update) => {
        const inc = update?.$inc?.["slots.$.assignedStudentCount"];
        const slotId = filter?.slots?.$elemMatch?._id || filter?.["slots._id"];
        const slot = state.offering1.slots.find((s) => String(s._id) === String(slotId));
        if (!slot) return { modifiedCount: 0 };
        if (inc === -1) {
          if (state.failOldSlotRelease || slot.assignedStudentCount < 1) {
            return { modifiedCount: 0 };
          }
          slot.assignedStudentCount -= 1;
          return { modifiedCount: 1 };
        }
        if (inc === 1) {
          const maxCap = filter?.slots?.$elemMatch?.assignedStudentCount?.$lt ?? slot.maximumCapacity;
          if (state.failNewSlotReserve || slot.assignedStudentCount >= maxCap) {
            return { modifiedCount: 0 };
          }
          slot.assignedStudentCount += 1;
          return { modifiedCount: 1 };
        }
        return { modifiedCount: 0 };
      },
    },
    AcademicRecord: {
      find: () => makeQuery(() => []),
    },
    MandatoryRemovalRequest: {
      find: () => makeQuery(() => []),
    },
    ExtraHoursRequest: {
      find: () => makeQuery(() => []),
    },
    SlotChangeRequest: {
      findOne: (filter) => {
        state.queries.SlotChangeFindOne = filter;
        return makeQuery(() =>
          state.requests.find(
            (r) =>
              (!filter.schedule || String(r.schedule?._id || r.schedule) === String(filter.schedule)) &&
              (!filter.currentSlot || String(r.currentSlot) === String(filter.currentSlot)) &&
              (!filter.status || r.status === filter.status),
          ) || null,
        );
      },
      findById: (reqId) =>
        makeQuery(() => state.requests.find((r) => String(r._id) === String(reqId)) || null),
      find: (filter) => {
        state.queries.SlotChangeFind = filter;
        return makeQuery(() => state.requests);
      },
      countDocuments: async (filter) => {
        state.queries.SlotChangeCount = filter;
        return state.requests.length;
      },
      create: async (docs) => {
        const created = {
          _id: id(90 + state.createdRequests.length),
          status: "Pending",
          replacementSlot: null,
          responseNote: "",
          decidedBy: null,
          submittedAt: new Date(),
          decidedAt: null,
          withdrawnAt: null,
          ...docs[0],
          toObject() {
            const clone = { ...this };
            delete clone.toObject;
            return clone;
          },
        };
        state.createdRequests.push(created);
        state.requests.push(created);
        return [created];
      },
      findOneAndUpdate: (filter, update) =>
        makeQuery(() => {
          if (state.conflictOnRequestUpdate) return null;
          const reqDoc = state.requests.find((r) => String(r._id) === String(filter._id));
          if (!reqDoc || (filter.status && reqDoc.status !== filter.status)) return null;
          Object.assign(reqDoc, update.$set || {});
          return reqDoc;
        }),
    },
  };

  const module = { exports: {} };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../controllers/slotChangeController.js"), "utf8"),
    {
      module,
      exports: module.exports,
      Date,
      RegExp,
      Number,
      String,
      Boolean,
      Object,
      Array,
      Map,
      Set,
      Promise,
      Math,
      Error,
      require(name) {
        if (name === "mongoose") {
          return {
            isValidObjectId: mongoose.isValidObjectId,
            startSession: async () => ({
              withTransaction: async (fn) => fn(),
              endSession: async () => {
                state.sessionEnded = true;
              },
            }),
          };
        }
        if (name.includes("/models/")) return models[name.split("/").pop()];
        if (name.endsWith("termDeadlines")) return { assertBeforeDeadline };
        if (name.endsWith("advisingAccess")) return { assertCanAdvise };
        if (name.endsWith("scheduleValidation")) return { validateScheduleItems, timeToMinutes };
        if (name.endsWith("advisingValidation")) return { collectAdvisingIssues };
        if (name.endsWith("/notify")) {
          const record = (kind) => async (to, payload) => {
            (state.notifications ||= []).push({ kind, to, type: payload.type });
            return 1;
          };
          return { TYPES: { SLOT_CHANGE_SUBMITTED: "slot_change_submitted", SLOT_CHANGE_WITHDRAWN: "slot_change_withdrawn", SLOT_CHANGE_DECIDED: "slot_change_decided" },
            notifyStudents: record("student"), notifyAssignedAdvisor: record("advisor") };
        }
        throw new Error(`Unexpected dependency in slotChangeController: ${name}`);
      },
    },
  );

  async function call(method, reqOverrides = {}) {
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
    await module.exports[method](
      {
        user: users.student,
        params: {},
        query: {},
        body: {},
        ...reqOverrides,
      },
      res,
    );
    return res;
  }

  return { state, controller: module.exports, call };
}

test("Routes & Role Authorization: slotChangeRoutes enforces authentication and role permissions across all endpoints", async () => {
  const entries = [];
  const shared = [];
  const router = {
    use(...h) {
      shared.push(...h);
    },
  };
  for (const method of ["get", "post", "patch", "delete"]) {
    router[method] = (p, ...h) => entries.push({ method, p, handlers: [...shared, ...h] });
  }
  const auth = {
    protect(req, res, next) {
      return req.user ? next() : res.status(401).json({ message: "Unauthorized" });
    },
    authorize: (...roles) => (req, res, next) =>
      roles.includes(req.user.role) ? next() : res.status(403).json({ message: "Forbidden" }),
  };
  const ok = (_req, res) => res.json({ ok: true });
  const routeModule = { exports: {} };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../routes/slotChangeRoutes.js"), "utf8"),
    {
      module: routeModule,
      exports: routeModule.exports,
      require(name) {
        if (name === "express") return { Router: () => router };
        if (name === "../middleware/auth") return auth;
        if (name === "../controllers/slotChangeController") {
          return {
            createSlotChangeRequest: ok,
            listSlotChangeRequests: ok,
            getSlotChangeRequest: ok,
            compareSlotAlternatives: ok,
            withdrawSlotChangeRequest: ok,
            updateSlotChangeRequest: ok,
          };
        }
        throw new Error(`Unexpected route dependency: ${name}`);
      },
    },
  );

  async function runRoute(method, p, user) {
    const entry = entries.find((e) => e.method === method && e.p === p);
    assert.ok(entry, `Route ${method.toUpperCase()} ${p} should be registered`);
    const req = { user, params: {}, query: {}, body: {} };
    const res = {
      statusCode: 200,
      status(n) {
        this.statusCode = n;
        return this;
      },
      json(b) {
        this.body = b;
        return this;
      },
    };
    let idx = 0;
    async function next() {
      const fn = entry.handlers[idx++];
      if (fn) await fn(req, res, next);
    }
    await next();
    return res;
  }

  assert.equal((await runRoute("get", "/", null)).statusCode, 401);
  for (const role of ["normal_student", "advising_student", "advisor", "coordinator", "administrator"]) {
    assert.equal(
      (await runRoute("get", "/", { role })).statusCode,
      ["advising_student", "advisor", "coordinator"].includes(role) ? 200 : 403,
    );
    assert.equal(
      (await runRoute("get", "/:requestId", { role })).statusCode,
      ["advising_student", "advisor", "coordinator"].includes(role) ? 200 : 403,
    );
    assert.equal(
      (await runRoute("get", "/:requestId/comparison", { role })).statusCode,
      ["advising_student", "advisor", "coordinator"].includes(role) ? 200 : 403,
    );
    assert.equal(
      (await runRoute("post", "/:studentId", { role })).statusCode,
      role === "advising_student" ? 200 : 403,
    );
    assert.equal(
      (await runRoute("patch", "/:requestId/withdraw", { role })).statusCode,
      role === "advising_student" ? 200 : 403,
    );
    assert.equal(
      (await runRoute("patch", "/:requestId", { role })).statusCode,
      ["advisor", "coordinator"].includes(role) ? 200 : 403,
    );
  }
});

test("Schema Validation: SlotChangeRequest model validates fields including withdrawnAt and statuses", async () => {
  const doc = new SlotChangeRequest({
    student: ids.student,
    advisor: ids.advisor,
    term: ids.term,
    schedule: ids.schedule,
    course: ids.course1,
    courseOffering: ids.offering1,
    componentType: "lecture",
    currentSlot: ids.lecSlot1,
    preferenceNote: "Prefer morning lecture",
    status: "Withdrawn",
    withdrawnAt: new Date(),
  });
  await doc.validate();
  assert.equal(doc.status, "Withdrawn");
  assert.ok(doc.withdrawnAt instanceof Date);
});

test("Requirement 40: Advising student can request a change to an assigned lecture, tutorial, or lab slot while Ready for Student Review and before the advising deadline", async () => {
  for (const [componentType, slotId] of [
    ["lecture", ids.lecSlot1],
    ["tutorial", ids.tutSlot1],
    ["lab", ids.labSlot1],
  ]) {
    const h = createHarness();
    h.state.requests = [];
    const res = await h.call("createSlotChangeRequest", {
      user: users.student,
      params: { studentId: "52-10001" },
      body: {
        courseOffering: ids.offering1,
        componentType,
        currentSlot: slotId,
        preferenceNote: `Prefer another ${componentType} group`,
      },
    });
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.request.componentType, componentType);
    assert.equal(String(res.body.request.currentSlot), String(slotId));
    assert.equal(res.body.request.preferenceNote, `Prefer another ${componentType} group`);
    assert.equal(res.body.request.status, "Pending");
    assert.equal(h.state.schedule.version, 2);
    assert.equal(h.state.sessionEnded, true);
  }
});

test("Requirement 40: Rejects slot-change creation for non-owners, expired advising deadline, Draft/Processed schedules, unpublished offerings, unassigned slots, or duplicate pending requests", async () => {
  // Foreign advising student or staff denied
  for (const user of [users.otherStudent, users.advisor, users.coordinator, users.normalStudent]) {
    const h = createHarness();
    h.state.requests = [];
    const res = await h.call("createSlotChangeRequest", {
      user,
      params: { studentId: "52-10001" },
      body: { courseOffering: ids.offering1, componentType: "lecture", currentSlot: ids.lecSlot1 },
    });
    assert.equal(res.statusCode, 403);
  }

  // Expired advising deadline
  {
    const h = createHarness({ term: { advisingDeadline: new Date(Date.now() - 60000) } });
    h.state.requests = [];
    const res = await h.call("createSlotChangeRequest", {
      params: { studentId: "52-10001" },
      body: { courseOffering: ids.offering1, componentType: "lecture", currentSlot: ids.lecSlot1 },
    });
    assert.equal(res.statusCode, 403);
  }

  // Schedule in Draft or Processed status
  for (const status of ["Draft", "Processed"]) {
    const h = createHarness({ schedule: { status } });
    h.state.requests = [];
    const res = await h.call("createSlotChangeRequest", {
      params: { studentId: "52-10001" },
      body: { courseOffering: ids.offering1, componentType: "lecture", currentSlot: ids.lecSlot1 },
    });
    assert.equal(res.statusCode, 409);
  }

  // Unpublished offering
  {
    const h = createHarness({ offering1: { isPublished: false } });
    h.state.requests = [];
    const res = await h.call("createSlotChangeRequest", {
      params: { studentId: "52-10001" },
      body: { courseOffering: ids.offering1, componentType: "lecture", currentSlot: ids.lecSlot1 },
    });
    assert.equal(res.statusCode, 409);
  }

  // Unassigned slot in offering
  {
    const h = createHarness();
    h.state.requests = [];
    const res = await h.call("createSlotChangeRequest", {
      params: { studentId: "52-10001" },
      body: { courseOffering: ids.offering1, componentType: "lecture", currentSlot: ids.lecSlot2 },
    });
    assert.equal(res.statusCode, 409);
  }

  // Duplicate pending request for the same slot
  {
    const h = createHarness();
    const res = await h.call("createSlotChangeRequest", {
      params: { studentId: "52-10001" },
      body: { courseOffering: ids.offering1, componentType: "lecture", currentSlot: ids.lecSlot1 },
    });
    assert.equal(res.statusCode, 409);
    assert.match(res.body.message, /pending slot-change request already exists/i);
  }
});

test("Requirement 41: Advising student views own slot-change requests, statuses, replacement slot details, and Advisor/Coordinator response", async () => {
  const h = createHarness();
  h.state.slotRequest.status = "Approved";
  h.state.slotRequest.replacementSlot = ids.lecSlot2;
  h.state.slotRequest.responseNote = "Moved to Monday Group 2 lecture";
  h.state.slotRequest.decidedBy = users.advisor;
  h.state.slotRequest.decidedAt = new Date("2026-03-11T12:00:00.000Z");

  const listRes = await h.call("listSlotChangeRequests", { user: users.student });
  assert.equal(listRes.statusCode, 200);
  assert.equal(listRes.body.requests.length, 1);
  assert.equal(listRes.body.requests[0].status, "Approved");
  assert.equal(listRes.body.requests[0].responseNote, "Moved to Monday Group 2 lecture");
  assert.equal(listRes.body.requests[0].currentSlotDetails.groupNumber, "1");
  assert.equal(listRes.body.requests[0].replacementSlotDetails.groupNumber, "2");
  assert.equal(listRes.body.activeSchedule.status, "Ready for Student Review");

  const detailRes = await h.call("getSlotChangeRequest", {
    user: users.student,
    params: { requestId: ids.request },
  });
  assert.equal(detailRes.statusCode, 200);
  assert.equal(detailRes.body.request.status, "Approved");
  assert.equal(detailRes.body.request.replacementSlotDetails.room, "H2");

  // Another student cannot view this student's request
  const foreignRes = await h.call("getSlotChangeRequest", {
    user: users.otherStudent,
    params: { requestId: ids.request },
  });
  assert.equal(foreignRes.statusCode, 403);
});

test("Requirement 42: Advising student can withdraw a pending slot-change request, but cannot withdraw Approved, Rejected, or Withdrawn requests", async () => {
  const h = createHarness();
  // Non-owner student and staff cannot withdraw
  for (const user of [users.otherStudent, users.advisor, users.coordinator]) {
    assert.equal(
      (await h.call("withdrawSlotChangeRequest", { user, params: { requestId: ids.request } })).statusCode,
      403,
    );
  }

  // Owner withdraws Pending request
  const res = await h.call("withdrawSlotChangeRequest", {
    user: users.student,
    params: { requestId: ids.request },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.request.status, "Withdrawn");
  assert.ok(res.body.request.withdrawnAt);

  // Repeated withdrawal on Withdrawn request returns 409
  assert.equal(
    (await h.call("withdrawSlotChangeRequest", { user: users.student, params: { requestId: ids.request } })).statusCode,
    409,
  );

  // Approved and Rejected requests cannot be withdrawn
  for (const status of ["Approved", "Rejected"]) {
    const h2 = createHarness({ slotRequest: { status } });
    const res2 = await h2.call("withdrawSlotChangeRequest", {
      user: users.student,
      params: { requestId: ids.request },
    });
    assert.equal(res2.statusCode, 409);
  }
});

test("Requirement 43: Advisor views assigned advising-student slot-change requests; Coordinator views all advising-student slot-change requests", async () => {
  const h = createHarness();
  const advisorRes = await h.call("listSlotChangeRequests", { user: users.advisor });
  assert.equal(advisorRes.statusCode, 200);
  assert.equal(h.state.queries.StudentFind.studentType, "advising");
  assert.equal(h.state.queries.StudentFind.assignedAdvisor, ids.advisor);
  assert.deepEqual([...h.state.queries.SlotChangeFind.$and[0].student.$in], [ids.student]);

  const coordRes = await h.call("listSlotChangeRequests", { user: users.coordinator });
  assert.equal(coordRes.statusCode, 200);
  assert.equal(coordRes.body.requests.length, 1);
  assert.ok(Array.isArray(coordRes.body.advisors));
  assert.ok(Array.isArray(coordRes.body.courses));
});

test("Requirement 44: Advisor and Coordinator can search slot-change requests using student ID, student name, or course code", async () => {
  const h = createHarness();
  for (const term of ["52-10001", "Mariam", "CSEN401", "CSEN.*"]) {
    const res = await h.call("listSlotChangeRequests", {
      user: users.coordinator,
      query: { search: term },
    });
    assert.equal(res.statusCode, 200);
  }
  const { filter } = await h.controller.buildRequestFilter(
    { search: "CSEN.*" },
    users.coordinator,
  );
  assert.equal(h.state.queries.UserFind.$or[0].fullName.source, "CSEN\\.\\*");
  assert.equal(h.state.queries.CourseFind.$or[0].code.source, "CSEN\\.\\*");
  const orClause = filter.$and.find((c) => c.$or);
  assert.ok(orClause);
  assert.equal(orClause.$or.length, 2);
});

test("Requirement 45: Advisor and Coordinator can filter slot-change requests by request status, Advisor, course, and submission date", async () => {
  const h = createHarness();
  const { filter } = await h.controller.buildRequestFilter(
    {
      status: "Pending",
      advisor: ids.advisor,
      course: ids.course1,
      date: "2026-03-10",
    },
    users.coordinator,
  );

  assert.ok(filter.$and.some((c) => c.status === "Pending"));
  assert.ok(filter.$and.some((c) => c.course === ids.course1));
  assert.ok(filter.$and.some((c) => c.$or && c.$or.length === 2)); // advisor match
  const dateClause = filter.$and.find((c) => c.submittedAt);
  assert.equal(dateClause.submittedAt.$gte.toISOString(), "2026-03-10T00:00:00.000Z");
  assert.equal(dateClause.submittedAt.$lt.toISOString(), "2026-03-11T00:00:00.000Z");

  // Date range (from / to) and course code filter
  const { filter: rangeFilter } = await h.controller.buildRequestFilter(
    {
      course: "CSEN401",
      from: "2026-03-01",
      to: "2026-03-15",
    },
    users.coordinator,
  );
  const rangeClause = rangeFilter.$and.find((c) => c.submittedAt);
  assert.equal(rangeClause.submittedAt.$gte.toISOString(), "2026-03-01T00:00:00.000Z");
  assert.equal(rangeClause.submittedAt.$lt.toISOString(), "2026-03-16T00:00:00.000Z");

  // Clearing all filters returns empty filter for Coordinator
  const { filter: clearedFilter } = await h.controller.buildRequestFilter({}, users.coordinator);
  assert.deepEqual({ ...clearedFilter }, {});

  // Invalid filter values are rejected with 400
  for (const badQuery of [
    { status: "InvalidStatus" },
    { advisor: "not-an-object-id" },
    { date: "2026-02-30" },
    { from: "2026-03-10", to: "2026-03-01" },
    { search: {} },
    { page: "0" },
  ]) {
    const res = await h.call("listSlotChangeRequests", {
      user: users.coordinator,
      query: badQuery,
    });
    assert.equal(res.statusCode, 400);
  }
});

test("Requirement 46: Advisor and Coordinator can select a slot-change request from search or filter results to open its details", async () => {
  const h = createHarness();

  // Unassigned advisor cannot open the student's request
  const unassignedRes = await h.call("getSlotChangeRequest", {
    user: users.otherAdvisor,
    params: { requestId: ids.request },
  });
  assert.equal(unassignedRes.statusCode, 403);

  // Invalid or non-existent request IDs return 400 / 404
  assert.equal(
    (await h.call("getSlotChangeRequest", { user: users.coordinator, params: { requestId: "bad-id" } })).statusCode,
    400,
  );
  assert.equal(
    (await h.call("getSlotChangeRequest", { user: users.coordinator, params: { requestId: id(999) } })).statusCode,
    404,
  );

  // Assigned advisor and coordinator can open request details
  for (const staffUser of [users.advisor, users.coordinator]) {
    const detailRes = await h.call("getSlotChangeRequest", {
      user: staffUser,
      params: { requestId: ids.request },
    });
    assert.equal(detailRes.statusCode, 200);
    assert.equal(String(detailRes.body.request._id), String(ids.request));
    assert.equal(detailRes.body.request.student.studentId, "52-10001");
    assert.equal(detailRes.body.request.course.code, "CSEN401");
    assert.equal(detailRes.body.request.componentType, "lecture");
  }
});

test("Requirement 47: Advisor and Coordinator can compare the student's current slot with available alternatives, remaining seats, and timetable clashes", async () => {
  const h = createHarness();

  for (const staffUser of [users.advisor, users.coordinator]) {
    const detailRes = await h.call("getSlotChangeRequest", {
      user: staffUser,
      params: { requestId: ids.request },
    });
    assert.equal(detailRes.statusCode, 200);
    const { comparison } = detailRes.body;
    assert.ok(comparison);
    assert.equal(String(comparison.currentSlot._id), String(ids.lecSlot1));
    assert.equal(comparison.currentSlot.remainingCapacity, 1);

    // 3 lecture alternatives: lecSlot2 (eligible), lecSlot3Full (full, 0 seats), lecSlot4Clash (clashes with DMET502 lecture on Tuesday 09:00–10:30)
    assert.equal(comparison.alternatives.length, 3);

    const altGroup2 = comparison.alternatives.find((a) => String(a._id) === String(ids.lecSlot2));
    assert.equal(altGroup2.remainingCapacity, 1);
    assert.equal(altGroup2.available, true);
    assert.equal(altGroup2.hasClash, false);
    assert.equal(altGroup2.eligible, true);

    const altGroup3Full = comparison.alternatives.find((a) => String(a._id) === String(ids.lecSlot3Full));
    assert.equal(altGroup3Full.remainingCapacity, 0);
    assert.equal(altGroup3Full.available, false);
    assert.equal(altGroup3Full.eligible, false);

    const altGroup4Clash = comparison.alternatives.find((a) => String(a._id) === String(ids.lecSlot4Clash));
    assert.equal(altGroup4Clash.remainingCapacity, 2);
    assert.equal(altGroup4Clash.available, true);
    assert.equal(altGroup4Clash.hasClash, true);
    assert.equal(altGroup4Clash.clashes[0].courseCode, "DMET502");
    assert.equal(altGroup4Clash.eligible, false);
  }
});

test("Requirement 48: Advisor and Coordinator can reject a request or approve it with a replacement slot, revalidating capacity and clashes and updating the schedule and both slot capacities atomically", async () => {
  // Unassigned advisor, inactive advisor, and student cannot decide
  for (const user of [users.otherAdvisor, users.inactiveAdvisor, users.student]) {
    const h = createHarness();
    const res = await h.call("updateSlotChangeRequest", {
      user,
      params: { requestId: ids.request },
      body: { status: "Rejected", responseNote: "Not allowed" },
    });
    assert.equal(res.statusCode, 403);
  }

  // Rejection with optional responseNote (and empty responseNote) leaves schedule and slot counts unchanged
  {
    const h = createHarness();
    const res = await h.call("updateSlotChangeRequest", {
      user: users.advisor,
      params: { requestId: ids.request },
      body: { status: "Rejected", responseNote: "No suitable Monday group fits your lab preference" },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.request.status, "Rejected");
    assert.equal(res.body.request.responseNote, "No suitable Monday group fits your lab preference");
    assert.equal(h.state.offering1.slots[0].assignedStudentCount, 1);
    assert.equal(h.state.offering1.slots[1].assignedStudentCount, 1);
    assert.ok(h.state.schedule.courses[0].selectedSlots.includes(ids.lecSlot1));
  }

  // Approval fails if replacementSlot is missing, full, or clashes with another scheduled course
  {
    const hMissing = createHarness();
    assert.equal(
      (
        await hMissing.call("updateSlotChangeRequest", {
          user: users.advisor,
          params: { requestId: ids.request },
          body: { status: "Approved" },
        })
      ).statusCode,
      400,
    );

    const hFull = createHarness();
    const fullRes = await hFull.call("updateSlotChangeRequest", {
      user: users.advisor,
      params: { requestId: ids.request },
      body: { status: "Approved", replacementSlot: ids.lecSlot3Full },
    });
    assert.equal(fullRes.statusCode, 409);
    assert.match(fullRes.body.message, /no remaining capacity/i);

    const hClash = createHarness();
    const clashRes = await hClash.call("updateSlotChangeRequest", {
      user: users.advisor,
      params: { requestId: ids.request },
      body: { status: "Approved", replacementSlot: ids.lecSlot4Clash },
    });
    assert.equal(clashRes.statusCode, 409);
    assert.match(clashRes.body.message, /clash|overlap/i);
  }

  // Valid approval updates schedule selectedSlots, decrements old slot count, increments replacement slot count, and keeps schedule Ready for Student Review
  {
    const h = createHarness();
    const res = await h.call("updateSlotChangeRequest", {
      user: users.coordinator,
      params: { requestId: ids.request },
      body: {
        status: "Approved",
        replacementSlot: ids.lecSlot2,
        responseNote: "Approved move to Group 2 lecture",
      },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.request.status, "Approved");
    assert.equal(String(res.body.request.replacementSlot), String(ids.lecSlot2));
    assert.equal(res.body.request.responseNote, "Approved move to Group 2 lecture");

    // Old slot (lecSlot1) decremented from 1 -> 0; new slot (lecSlot2) incremented from 1 -> 2
    const oldSlot = h.state.offering1.slots.find((s) => String(s._id) === String(ids.lecSlot1));
    const newSlot = h.state.offering1.slots.find((s) => String(s._id) === String(ids.lecSlot2));
    assert.equal(oldSlot.assignedStudentCount, 0);
    assert.equal(newSlot.assignedStudentCount, 2);

    // Schedule updated with replacementSlot and still Ready for Student Review
    const updatedSlots = h.state.schedule.courses[0].selectedSlots.map(String);
    assert.ok(!updatedSlots.includes(String(ids.lecSlot1)));
    assert.ok(updatedSlots.includes(String(ids.lecSlot2)));
    assert.equal(h.state.schedule.status, "Ready for Student Review");
    assert.equal(h.state.schedule.version, 2);
  }

  // Atomic seat reservation: if the final seat is taken concurrently, approval aborts with 409
  {
    const hRace = createHarness();
    hRace.state.failNewSlotReserve = true;
    const raceRes = await hRace.call("updateSlotChangeRequest", {
      user: users.advisor,
      params: { requestId: ids.request },
      body: { status: "Approved", replacementSlot: ids.lecSlot2 },
    });
    assert.equal(raceRes.statusCode, 409);
    assert.equal(hRace.state.slotRequest.status, "Pending");
  }
});

test("Frontend Integration Check: slotChanges.jsx, App.jsx, and students.jsx expose Requirements 40–48 UI workflows", () => {
  const slotChangesSrc = fs.readFileSync(
    path.join(__dirname, "../../frontend/src/slotChanges.jsx"),
    "utf8",
  );
  const appSrc = fs.readFileSync(path.join(__dirname, "../../frontend/src/App.jsx"), "utf8");
  const studentsSrc = fs.readFileSync(
    path.join(__dirname, "../../frontend/src/students.jsx"),
    "utf8",
  );

  // Verify frontend component exports and endpoints
  assert.match(slotChangesSrc, /export function SlotChangeRequests/);
  assert.match(slotChangesSrc, /\/slot-change-requests/);
  assert.match(slotChangesSrc, /\/withdraw/);
  assert.match(slotChangesSrc, /Current slot & available alternatives comparison/);
  assert.match(slotChangesSrc, /Approve & update schedule/);
  assert.match(slotChangesSrc, /Reject request/);

  // Verify navigation and view wiring
  assert.match(appSrc, /import \{ SlotChangeRequests \} from "\.\/slotChanges\.jsx"/);
  assert.match(appSrc, /\["slot-changes", "Slot-change requests"/);
  assert.match(studentsSrc, /import \{ SlotChangeRequests \} from "\.\/slotChanges\.jsx"/);
  assert.match(studentsSrc, /tab === "slot-changes"/);
});

test("Workflow State Integration: Pending slot-change requests mark student workflow as Change Request Pending until Withdrawn, Approved, or Rejected", () => {
  const baseStudent = {
    _id: ids.student,
    studentType: "advising",
    assignedAdvisor: ids.advisor,
    updatedAt: new Date("2026-03-01T00:00:00.000Z"),
  };
  const baseTerm = { _id: ids.term, isActive: true };
  const baseSchedule = {
    _id: ids.schedule,
    status: "Ready for Student Review",
    updatedAt: new Date("2026-03-05T00:00:00.000Z"),
  };

  const pendingState = derive(baseStudent, baseTerm, baseSchedule, [], [], {
    slotChanges: [{ status: "Pending", submittedAt: new Date("2026-03-10T00:00:00.000Z") }],
  });
  assert.equal(pendingState.workflowStatus, "Change Request Pending");
  assert.equal(pendingState.blockingStep, "Slot-change request review");

  for (const terminalStatus of ["Withdrawn", "Approved", "Rejected"]) {
    const resolvedState = derive(baseStudent, baseTerm, baseSchedule, [], [], {
      slotChanges: [{ status: terminalStatus, submittedAt: new Date("2026-03-10T00:00:00.000Z") }],
    });
    assert.equal(resolvedState.workflowStatus, "Ready for Student Review");
    assert.equal(resolvedState.blockingStep, "Student review required");
  }
});
