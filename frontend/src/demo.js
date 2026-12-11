import fixtures from "./fixtures.json";
import { sampleEvents, sampleEventsRequest } from "./demoEvents.js";
import { TEACHING_DAYS, TEACHING_PERIODS } from "./scheduleDays.js";
import { roomsForSession } from './campusRooms.js';
const copy = (x) => structuredClone(x);
const term = {
  _id: "0000000000000000000000f1",
  academicYear: "2026/2027",
  season: "Winter",
  termStart: "2026-09-20",
  termEnd: "2027-02-15",
  teachingStart: "2026-09-26",
  teachingEnd: "2027-01-16",
  advisingDeadline: "2026-10-20",
  swapDeadline: "2026-10-20",
  isActive: true,
};
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
// Sample jobs keep only the fields of their type, like the backend.
function sampleJob(db, body, base) {
  const job = { ...base, ...body };
  if (job.type === "junior_ta") {
    Object.assign(job, { eventName: "", eventDate: null, eventLocation: "" });
    job.course = db.courses.find((c) => c._id === (job.course?._id || job.course)) || null;
  } else job.course = null;
  return job;
}
// A short copy of the backend's default application questions, for the preview only.
function sampleQuestions() {
  const q = (id, label, type, extra = {}) => ({ id, label, type, required: true, help: "", options: [], min: null, max: null, prefill: null, ...extra });
  const contact = () => [
    q("full_name", "Full name", "text", { prefill: "fullName" }),
    q("email", "Email", "email", { prefill: "email" }),
    q("phone", "Phone number", "phone"),
    q("student_id", "Student ID", "text", { prefill: "studentId" }),
  ];
  return {
    junior_ta: [
      ...contact(),
      q("gpa", "Cumulative GPA", "number", { min: 0.7, max: 5, help: "GUC scale: 0.7 is the best grade." }),
      q("course_grade", "Your grade in this course", "number", { min: 0.7, max: 5, help: "GUC scale: 0.7 is the best grade." }),
      q("semester", "Current semester", "number", { min: 1, max: 12 }),
      q("weekly_hours", "Hours per week you can give", "number", { min: 1, max: 40 }),
      q("motivation", "Why do you want to be a TA for this course?", "long_text"),
      q("experience", "Previous teaching or tutoring experience", "long_text", { required: false }),
    ],
    event_usher: [
      ...contact(),
      q("motivation", "Why are you interested in this opportunity?", "long_text", { required: false }),
      q("full_event", "Can you attend the whole event?", "yes_no"),
      q("tshirt_size", "T-shirt size", "choice", { options: ["S", "M", "L", "XL", "XXL"] }),
      q("experience", "Previous experience as an usher or at events", "long_text", { required: false }),
    ],
  };
}
function sampleApplications(jobs) {
  const ta = jobs[0];
  return [{
    _id: "sample-application-1", job: ta._id, mine: false, status: "Pending", submittedAt: new Date().toISOString(),
    user: { fullName: "Omar Khaled", email: "omar.khaled@student.guc.edu.eg" },
    student: { studentId: "61-10442", major: "CSEN", currentSemester: 5, gpa: 1.62 },
    record: { gpa: 1.62, courseGrade: 1.3 }, interview: { at: null, location: "" }, decisionNote: "",
    answers: [
      ["full_name", "Full name", "text", "Omar Khaled"], ["email", "Email", "email", "omar.khaled@student.guc.edu.eg"],
      ["phone", "Phone number", "phone", "+20 100 555 0199"], ["student_id", "Student ID", "text", "61-10442"],
      ["gpa", "Cumulative GPA", "number", 1.62], ["course_grade", "Your grade in this course", "number", 1.0],
      ["semester", "Current semester", "number", 5], ["weekly_hours", "Hours per week you can give", "number", 10],
      ["motivation", "Why do you want to be a TA for this course?", "long_text", "I enjoyed the course and already help classmates with it."],
    ].map(([questionId, label, type, value]) => ({ questionId, label, type, value })),
  }];
}
function sampleJobs(courses) {
  return [
    {
      _id: "sample-job-1", type: "junior_ta", status: "Open", deadline: inDays(10),
      title: `Junior TA – ${courses[0]?.name || "Introduction to Computer Science"}`,
      description: "Run two tutorial groups a week and hold one office hour.\nYou need at least a B in the course.",
      course: courses[0] || null,
      eventName: "", eventDate: null, eventLocation: "", createdBy: { fullName: "Sample Coordinator" },
    },
    {
      _id: "sample-job-2", type: "event_usher", status: "Open", deadline: inDays(5),
      title: "Ushers for Campus Open Day", description: "Welcome visitors and guide them around campus. Shifts are four hours.",
      course: null,
      eventName: "Campus Open Day", eventDate: inDays(12), eventLocation: "Main campus", createdBy: { fullName: "Sample Administrator" },
    },
  ];
}
export function createDemo() {
  const db = copy(fixtures);
  db.terms = [copy(term)];
  db.templates = [];
  db.jobs = sampleJobs(db.courses);
  db.events = sampleEvents(db.jobs[1]);
  db.jobQuestions = sampleQuestions();
  db.jobApplications = sampleApplications(db.jobs);
  db.preferences = {};
  db.offerings = db.courses
    .slice(0, 5)
    .map((c, i) => ({
      _id: `sample-offering-${i}`,
      course: c,
      term: copy(term),
      instructors: [
        { name: "Sample Instructor", email: "instructor@guc.edu.eg" },
      ],
      eligibleMajors: c.majors,
      eligibleSemesters: [1, 3],
      isPublished: true,
      slots: ["lecture", "tutorial", "lab"].map((type, j) => ({
        _id: `sample-slot-${i}-${j}`,
        type,
        groupNumber: String(j + 1),
        day: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"][
          (i + j) % 5
        ],
        startTime: TEACHING_PERIODS[j].start,
        endTime: TEACHING_PERIODS[j].end,
        room: roomsForSession(type)[i % roomsForSession(type).length],
        maximumCapacity: 40,
        assignedStudentCount: 12 + i * 2,
      })),
    }));
  db.notifications = [
    {
      _id: "sample-note",
      title: "Schedule available",
      message: "This notification is sample data for the interface preview.",
      isRead: false,
      createdAt: "2026-10-08T15:30:00Z",
    },
  ];
  const find = (list, id) => list.find((x) => x._id === id);
  const schedule = () => {
    const courses = db.offerings
      .slice(0, 3)
      .map((o) => ({
        courseCode: o.course.code,
        courseName: o.course.name,
        creditHours: o.course.creditHours,
        slots: o.slots,
      }));
    return {
      status: "Processed",
      term: db.terms[0],
      courses,
      totalRegisteredCreditHours: courses.reduce(
        (n, c) => n + c.creditHours,
        0,
      ),
      weeklyTimetable: TEACHING_DAYS.map((day) => ({
        day,
        sessions: courses.flatMap((c) =>
          c.slots
            .filter((s) => s.day === day)
            .map((s) => ({
              ...s,
              courseCode: c.courseCode,
              courseName: c.courseName,
            })),
        ),
      })),
    };
  };
  return {
    db,
    async request(path, opts = {}, role = "administrator") {
      const [route, query] = path.split("?");
      const params = new URLSearchParams(query);
      const method = opts.method || "GET";
      const body = opts.body || {};
      if (route === "/events" || route.startsWith("/events/")) {
        return copy(sampleEventsRequest(db, route, params, role, method));
      }
      if (route === "/jobs/questions" && method === "GET") return copy({ questions: db.jobQuestions });
      if (/^\/jobs\/questions\/[^/]+$/.test(route)) {
        const type = route.split("/")[3];
        db.jobQuestions[type] = method === "DELETE"
          ? sampleQuestions()[type]
          : body.questions.map((q) => ({ ...q, id: q.id || `q_${crypto.randomUUID().slice(0, 8)}` }));
        return copy({ message: method === "DELETE" ? "Default questions restored." : "Application questions saved.", questions: db.jobQuestions[type] });
      }
      if (route === "/jobs/my-applications")
        return copy({ applications: db.jobApplications.filter((a) => a.mine)
          .map((a) => ({ ...a, job: find(db.jobs, a.job) })) });
      if (/^\/jobs\/[^/]+\/apply$/.test(route)) {
        const job = find(db.jobs, route.split("/")[2]);
        const answers = db.jobQuestions[job.type]
          .filter((q) => body.answers[q.id] !== undefined && body.answers[q.id] !== "")
          .map((q) => ({ questionId: q.id, label: q.label, type: q.type,
            value: q.type === "yes_no" ? body.answers[q.id] === "yes" : q.type === "number" ? Number(body.answers[q.id]) : body.answers[q.id] }));
        const missing = db.jobQuestions[job.type].find((q) => q.required && !answers.some((a) => a.questionId === q.id));
        if (missing) throw new Error(`Answer "${missing.label}"`);
        db.jobApplications = db.jobApplications.filter((a) => !(a.mine && a.job === job._id));
        const application = { _id: crypto.randomUUID(), job: job._id, mine: true, status: "Pending", submittedAt: new Date().toISOString(),
          answers, interview: { at: null, location: "" }, decisionNote: "",
          user: { fullName: body.answers.full_name || "Sample Student", email: body.answers.email },
          student: { studentId: body.answers.student_id, gpa: 1.9, major: "CSEN", currentSemester: 5 }, record: { gpa: 1.9, courseGrade: 1.7 } };
        db.jobApplications.push(application);
        return copy({ message: "Application sent.", application });
      }
      if (/^\/jobs\/[^/]+\/applications$/.test(route)) {
        const job = find(db.jobs, route.split("/")[2]);
        return copy({ job, applications: db.jobApplications.filter((a) => a.job === job._id) });
      }
      if (/^\/jobs\/applications\/[^/]+\/(withdraw|decision)$/.test(route)) {
        const application = find(db.jobApplications, route.split("/")[3]);
        if (route.endsWith("/withdraw")) {
          application.status = "Withdrawn";
          return copy({ message: "Application withdrawn.", application });
        }
        if (body.decision === "interview") {
          if (new Date(body.interviewAt) <= new Date()) throw new Error("The interview must be in the future");
          Object.assign(application, { status: "Interview scheduled", interview: { at: body.interviewAt, location: body.location } });
        } else application.status = "Rejected";
        Object.assign(application, { decisionNote: body.note || "", decidedBy: { fullName: "Sample staff member" } });
        return copy({ message: body.decision === "interview" ? "Interview scheduled and the student notified." : "Application rejected and the student notified.", application });
      }
      if (route === "/jobs" && method === "GET") {
        const counts = (job) => {
          const active = db.jobApplications.filter((a) => a.job === job._id && a.status !== "Withdrawn");
          return { total: active.length, pending: active.filter((a) => a.status === "Pending").length };
        };
        return copy({ jobs: db.jobs.filter((j) =>
          (!params.get("type") || j.type === params.get("type")) &&
          (!params.get("status") || j.status === params.get("status")))
          .map((j) => ({ ...j, applicants: counts(j),
            myApplicationStatus: db.jobApplications.find((a) => a.mine && a.job === j._id && a.status !== "Withdrawn")?.status || null })) });
      }
      if (route === "/jobs" && method === "POST") {
        const job = sampleJob(db, body, { _id: crypto.randomUUID(), status: "Open", createdBy: { fullName: "Sample Administrator" } });
        db.jobs.unshift(job);
        return copy({ message: "Job posted.", job });
      }
      if (/^\/jobs\/[^/]+(\/status)?$/.test(route)) {
        const job = find(db.jobs, route.split("/")[2]);
        if (!job) throw new Error("Job not found");
        if (route.endsWith("/status")) job.status = body.status;
        else Object.assign(job, sampleJob(db, body, job));
        return copy({ message: route.endsWith("/status") ? `Job ${body.status === "Open" ? "reopened" : "closed"}.` : "Job updated.", job });
      }
      if (route === "/students" && method === "GET")
        return copy({ students: db.students });
      if (route === "/courses" && method === "GET")
        return copy({ data: db.courses });
      if (route === "/courses" && method === "POST") {
        const course = { ...body, _id: crypto.randomUUID() };
        db.courses.push(course);
        return copy({ data: course });
      }
      if (/^\/courses\/[^/]+$/.test(route)) {
        const id = route.split("/")[2];
        const course = find(db.courses, id);
        if (method === "DELETE")
          db.courses = db.courses.filter((c) => c._id !== id);
        if (method === "PUT") Object.assign(course, body);
        return copy({ data: course });
      }
      if (route === "/course-offerings" && method === "GET")
        return copy({
          offerings: db.offerings.filter(
            (o) => !params.get("term") || o.term._id === params.get("term"),
          ),
        });
      if (route === "/course-offerings" && method === "POST") {
        const offering = {
          ...body,
          _id: crypto.randomUUID(),
          course: find(db.courses, body.course),
          term: find(db.terms, body.term),
          isPublished: false,
          slots: body.slots.map((s) => ({
            ...s,
            _id: crypto.randomUUID(),
            assignedStudentCount: 0,
          })),
        };
        db.offerings.push(offering);
        return copy({ offering });
      }
      if (route.startsWith("/course-offerings/")) {
        const [, , id, part, sid] = route.split("/");
        const offering = find(db.offerings, id);
        if (!offering) throw new Error("Offering not found");
        if (part === "slots") {
          if (method === "DELETE")
            offering.slots = offering.slots.filter((s) => s._id !== sid);
          else if (method === "POST" && !sid) {
            const slot = { ...body, _id: crypto.randomUUID(), assignedStudentCount: 0 };
            offering.slots.push(slot);
            return copy({ slot });
          } else {
            const slot = find(offering.slots, sid);
            Object.assign(slot, body);
            return copy({ slot });
          }
        } else if (method === "DELETE")
          db.offerings = db.offerings.filter((o) => o._id !== id);
        else if (method !== "GET") Object.assign(offering, body);
        return copy({ offering });
      }
      if (route === "/terms" && method === "POST") {
        const record = { ...body, _id: crypto.randomUUID() };
        db.terms.push(record);
        return copy({ data: record });
      }
      if (route.startsWith("/terms/") && method === "PUT") {
        const record = find(db.terms, route.split("/")[2]);
        Object.assign(record, body);
        return copy({ data: record });
      }
      if (route.startsWith("/student-schedules/")) {
        const id = route.split("/")[2];
        if (route.endsWith("/alternatives"))
          return copy({ alternativeGroups: [{ group: "G2", ...schedule() }] });
        return copy({ ...schedule(), studentId: id });
      }
      if (route.endsWith("/mandatory-course-candidates"))
        return copy({
          mandatoryCourseCandidates: db.courses
            .slice(0, 2)
            .map((c) => ({
              courseCode: c.code,
              courseName: c.name,
              creditHours: c.creditHours,
              academicStatuses: ["failed"],
            })),
        });
      if (route.endsWith("/scheduling-preferences")) {
        const id = route.split("/")[2];
        if (method === "PUT")
          db.preferences[id] = {
            ...body,
            lastUpdatedAt: new Date().toISOString(),
          };
        return copy(db.preferences[id] || { preferences: [], note: "" });
      }
      if (route.endsWith("/standard-group")) {
        const s = find(db.students, route.split("/")[2]);
        s.studyGroup = body.studyGroup;
        s.workflowStatus = "Schedule Assigned";
        return copy({ student: s });
      }
      if (route === "/schedule-templates" && method === "POST") {
        const template = {
          ...body,
          _id: crypto.randomUUID(),
          isPublished: false,
        };
        db.templates.push(template);
        return copy({ template });
      }
      if (route.startsWith("/schedule-templates/") && method === "PATCH") {
        const template = find(db.templates, route.split("/")[2]);
        if (!template)
          throw new Error("Sample template not found. Create one first.");
        Object.assign(template, body);
        return copy({ template });
      }
      if (/^\/users\/[^/]+\/status$/.test(route)) {
        const user = find(db.users, route.split("/")[2]);
        if (user) user.enrollmentStatus = body.enrollmentStatus;
        db.students.forEach((s) => {
          if (s.user._id === user?._id)
            s.user.enrollmentStatus = body.enrollmentStatus;
        });
        return { success: true };
      }
      if (route === "/auth/logout") return { success: true };
      throw new Error(
        "This action requires a backend API. It is not simulated in the sample preview.",
      );
    },
  };
}
