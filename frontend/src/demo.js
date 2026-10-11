import fixtures from "./fixtures.json";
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
export function createDemo() {
  const db = copy(fixtures);
  db.terms = [copy(term)];
  db.templates = [];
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
        startTime: ["08:30", "10:30", "12:30"][j],
        endTime: ["10:00", "12:00", "14:00"][j],
        room: `${["C", "B", "D"][j]}${i + 1}.101`,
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
      weeklyTimetable: [
        "Saturday",
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
      ].map((day) => ({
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
    async request(path, opts = {}) {
      const [route, query] = path.split("?");
      const params = new URLSearchParams(query);
      const method = opts.method || "GET";
      const body = opts.body || {};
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
