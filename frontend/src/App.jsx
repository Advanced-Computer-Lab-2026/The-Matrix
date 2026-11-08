import React, { useEffect, useMemo, useState } from "react";
import { request, saveBlob, setToken } from "./api.js";
import { createDemo } from "./demo.js";
import {
  Badge,
  Empty,
  ErrorBox,
  Field,
  Loading,
  Notice,
  Panel,
  Select,
  Table,
  pretty,
  date,
  idOf,
  useResource,
} from "./components.jsx";
import { Students, StudentDetail, Schedule, Preferences } from "./students.jsx";
import { Courses, Offerings, Terms, Templates } from "./management.jsx";
import { MandatoryRemovalRequests } from "./advising.jsx";
import { ExtraHoursRequests } from "./extraHours.jsx";
import requirements from "./requirements.json";

const roles = [
  "normal_student",
  "advising_student",
  "advisor",
  "coordinator",
  "administrator",
];
const studentRoles = new Set(["normal_student", "advising_student"]);

function studentFromProfile(profile, user) {
  const userId = user?.id || user?._id;
  return {
    ...profile,
    _id: profile.studentObjectId || profile._id,
    workflowStatus: profile.workflowStatus || profile.scheduleStatus,
    user: {
      ...user,
      _id: userId,
      id: userId,
    },
  };
}
const navigation = {
  normal_student: [
    ["home", "Overview", "◈"],
    ["schedule", "My schedule", "▦"],
    ["alternatives", "Eligible groups", "▤"],
    ["profile", "My profile", "○"],
    ["notifications", "Notifications", "♧"],
  ],
  advising_student: [
    ["extra-hours", "Extra-hours requests", "+"],
    ["home", "Overview", "◈"],
    ["schedule", "My schedule", "▦"],
    ["preferences", "Preferences", "≡"],
    ["history", "Academic history", "▤"],
    ["wallet", "Wallet", "◉"],
    ["profile", "My profile", "○"],
    ["notifications", "Notifications", "♧"],
  ],
  advisor: [
    ["extra-hours", "Extra-hours requests", "+"],
    ["home", "Overview", "◈"],
    ["students", "Advising students", "♙"],
    ["profile", "My profile", "○"],
    ["notifications", "Notifications", "♧"],
  ],
  coordinator: [
    ["extra-hours", "Extra-hours requests", "+"],
    ["mandatory-removals", "Removal requests", "≡"],
    ["home", "Overview", "◈"],
    ["students", "Students", "♙"],
    ["advisors", "Advisors", "♧"],
    ["templates", "Schedule groups", "▦"],
    ["profile", "My profile", "○"],
    ["notifications", "Notifications", "♧"],
  ],
  administrator: [
    ["home", "Overview", "◈"],
    ["students", "Students", "♙"],
    ["terms", "Academic terms", "◷"],
    ["courses", "Course catalogue", "▤"],
    ["offerings", "Course offerings", "▦"],
    ["profile", "My profile", "○"],
    ["notifications", "Notifications", "♧"],
  ],
};

function Login({ onLogin, onPreview }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [reset, setReset] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  return (
    <div className="login">
      <section className="login-brand">
        <div className="brand">
          <span className="brand-mark">M</span>
          <b>THE MATRIX</b>
        </div>
        <div>
          <div className="eyebrow">GUC · ACADEMIC WORKSPACE</div>
          <h1>
            A clearer path
            <br />
            through your semester.
          </h1>
          <p>
            Schedules, courses, and academic advising.
            <br />
            Together in one workspace.
          </p>
          <div className="login-grid">
            <span>01 / Students</span>
            <span>02 / Advisors</span>
            <span>03 / Coordinators</span>
            <span>04 / Administration</span>
          </div>
        </div>
        <small>German University in Cairo · Sprint 1</small>
      </section>
      <section className="login-form">
        <div className="login-inner">
          <span className="eyebrow">WELCOME BACK</span>
          <h2>{reset ? "Reset your password" : "Sign in to your workspace"}</h2>
          <p className="muted">Use your existing GUC account.</p>
          <ErrorBox error={error} />
          {reset ? (
            <>
              {!resetSent ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setResetBusy(true);
                    setError(null);
                    try {
                      await request("/auth/forgot-password", {
                        method: "POST",
                        body: { email },
                      });
                      setResetSent(true);
                    } catch (e) {
                      setError(e);
                    } finally {
                      setResetBusy(false);
                    }
                  }}
                >
                  <Notice>
                    Enter your GUC email. If the account exists, a one-time
                    password will be sent to it.
                  </Notice>
                  <Field label="GUC email">
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@student.guc.edu.eg"
                    />
                  </Field>
                  <button className="primary full" disabled={resetBusy}>
                    {resetBusy ? "Sending…" : "Send one-time password"}
                  </button>
                </form>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (newPassword !== confirmPassword) {
                      setError(new Error("The passwords do not match."));
                      return;
                    }
                    setResetBusy(true);
                    setError(null);
                    try {
                      await request("/auth/reset-password", {
                        method: "POST",
                        body: { email, otp, newPassword },
                      });
                      setReset(false);
                      setResetSent(false);
                      setOtp("");
                      setNewPassword("");
                      setConfirmPassword("");
                      setError(null);
                    } catch (e) {
                      setError(e);
                    } finally {
                      setResetBusy(false);
                    }
                  }}
                >
                  <Notice>
                    Check your GUC email and enter the six-digit code. The code
                    expires after ten minutes and can only be used once.
                  </Notice>
                  <Field label="GUC email">
                    <input type="email" value={email} readOnly />
                  </Field>
                  <Field label="One-time password">
                    <input
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                      placeholder="123456"
                    />
                  </Field>
                  <Field label="New password">
                    <input
                      type="password"
                      minLength={8}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                  </Field>
                  <Field label="Confirm new password">
                    <input
                      type="password"
                      minLength={8}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                  </Field>
                  <button className="primary full" disabled={resetBusy}>
                    {resetBusy ? "Resetting…" : "Reset password"}
                  </button>
                </form>
              )}
              <button
                className="text-button"
                onClick={() => {
                  setReset(false);
                  setResetSent(false);
                  setError(null);
                }}
              >
                Back to sign in
              </button>
            </>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setError(null);
                try {
                  const result = await request("/auth/login", {
                    method: "POST",
                    body: { email, password },
                  });
                  onLogin(result);
                } catch (e) {
                  setError(e);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Field label="GUC email">
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@student.guc.edu.eg"
                />
              </Field>
              <Field label="Password">
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
              <button
                type="button"
                className="text-button forgot"
                onClick={() => setReset(true)}
              >
                Forgot password?
              </button>
              <button className="primary full" disabled={busy}>
                {busy ? "Signing in…" : "Sign in"}
              </button>
            </form>
          )}
          <div className="preview-entry">
            <b>Want to inspect the frontend?</b>
            <p>
              Open a separate preview with sample data. No database changes are
              made.
            </p>
            <button onClick={onPreview}>Open sample preview</button>
          </div>
        </div>
      </section>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [demo, setDemo] = useState(null);
  const [page, setPage] = useState("home");
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState("");
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const listener = () => {
      setSession(null);
      setToken("");
      setDemo(null);
      setToast("Your session expired. Please sign in again.");
    };
    window.addEventListener("matrix-session-expired", listener);
    return () => window.removeEventListener("matrix-session-expired", listener);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  const api = useMemo(() => (demo ? demo.request : request), [demo]);
  const user = session?.user;
  const role = user?.role;
  const studentsResource = useResource(
    (signal) => {
      if (!user) return Promise.resolve({ students: [] });
      if (!demo && studentRoles.has(role)) {
        return api("/profile/me", { signal }).then((profile) => ({
          students: [studentFromProfile(profile, user)],
        }));
      }
      return api("/students", { signal });
    },
    [api, user?.id, role, demo],
  );
  const students = studentsResource.data?.students || [];
  const own = !demo && studentRoles.has(role)
    ? students[0]
    : students.find((s) => idOf(s.user) === (user?.id || user?._id));
  const staffProfile = useResource(
    (signal) => user && !demo && !studentRoles.has(role)
      ? api("/profile/me", { signal })
      : Promise.resolve(null),
    [api, user?.id, role, demo],
  );
  const go = (p) => {
    setPage(p);
    setSelected(null);
    setMobile(false);
  };
  const ctx = {
    api,
    demo,
    user,
    role,
    students,
    own,
    profileResource: studentRoles.has(role) ? studentsResource : staffProfile,
    notify: setToast,
    reloadStudents: studentsResource.reload,
  };
  const login = (s) => {
    setToken(s.token);
    setSession(s);
    setPage("home");
  };
  const preview = () => {
    const d = createDemo();
    setDemo(d);
    const u = d.db.users.find((u) => u.role === "administrator");
    setSession({ user: { ...u, id: u._id } });
    setPage("home");
  };
  if (!user)
    return (
      <>
        <Login onLogin={login} onPreview={preview} />
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </>
    );
  const currentNav = navigation[role] || [];
  let content;
  if (selected)
    content = (
      <StudentDetail
        key={selected._id}
        student={selected}
        ctx={ctx}
        onBack={() => setSelected(null)}
      />
    );
  else if (page === "home")
    content = <Overview ctx={ctx} go={go} resource={studentsResource} />;
  else if (page === "students")
    content = (
      <Students ctx={ctx} resource={studentsResource} onSelect={setSelected} />
    );
  else if (page === "profile") content = <Profile ctx={ctx} />;
  else if (page === "mandatory-removals") content = <MandatoryRemovalRequests ctx={ctx} />;
  else if (page === "extra-hours") content = <ExtraHoursRequests ctx={ctx} />;
  else if (page === "courses") content = <Courses ctx={ctx} />;
  else if (page === "offerings") content = <Offerings ctx={ctx} />;
  else if (page === "terms") content = <Terms ctx={ctx} />;
  else if (page === "templates") content = <Templates ctx={ctx} />;
  else if (page === "schedule" || page === "alternatives")
    content = own ? (
      <Schedule
        student={own}
        ctx={ctx}
        alternatives={page === "alternatives"}
      />
    ) : (
      <MissingStudent resource={studentsResource} />
    );
  else if (page === "preferences")
    content = own ? (
      <Preferences student={own} ctx={ctx} />
    ) : (
      <MissingStudent resource={studentsResource} />
    );
  else if (page === "notifications") content = <Notifications ctx={ctx} />;
  else if (page === "advisors") content = <Advisors ctx={ctx} />;
  else if (page === "history")
    content = own ? (
      <AcademicHistory student={own} ctx={ctx} />
    ) : (
      <MissingStudent resource={studentsResource} />
    );
  else if (page === "wallet")
    content = own ? (
      <Wallet student={own} ctx={ctx} />
    ) : (
      <MissingStudent resource={studentsResource} />
    );
  else if (page === "checklist") content = <Checklist go={go} role={role} />;
  return (
    <div className="app">
      <aside className={"sidebar " + (mobile ? "open" : "")}>
        <div className="brand">
          <span className="brand-mark">M</span>
          <b>THE MATRIX</b>
        </div>
        <div className="sidebar-caption">ACADEMIC WORKSPACE</div>
        <nav aria-label="Main navigation">
          {currentNav.map(([key, label, icon]) => (
            <button
              key={key}
              className={page === key && !selected ? "active" : ""}
              onClick={() => go(key)}
            >
              <span aria-hidden="true">{icon}</span>
              {label}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button
            className={page === "checklist" ? "active" : ""}
            onClick={() => go("checklist")}
          >
            <span>☷</span>Sprint 1 checklist
          </button>
          <div className="scope-label">
            SPRINT 01 <span>46 requirements</span>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="menu-button"
              aria-label="Toggle navigation"
              onClick={() => setMobile(!mobile)}
            >
              ☰
            </button>
            <span>University schedule management</span>
          </div>
          <div className="topbar-right">
            <Badge>{demo ? "Sample preview" : "Live API"}</Badge>
            <div className="account">
              <span className="avatar">
                {user.fullName
                  ?.split(" ")
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join("")}
              </span>
              <div>
                <b>{user.fullName}</b>
                <small>{pretty(role)}</small>
              </div>
            </div>
            <button
              className="text-button"
              onClick={async () => {
                try {
                  await api("/auth/logout", { method: "POST" });
                  setSession(null);
                  setDemo(null);
                  setToken("");
                  setSelected(null);
                } catch (e) {
                  setToast(e.message);
                }
              }}
            >
              Log out
            </button>
          </div>
        </header>
        {demo && (
          <div className="demo-bar">
            <span>
              <b>Sample preview</b> · Interface only. Changes stay in memory and
              are lost when you exit.
            </span>
            <label>
              View as{" "}
              <select
                aria-label="Preview role"
                value={role}
                onChange={(e) => {
                  const u = demo.db.users.find(
                    (u) => u.role === e.target.value,
                  );
                  setSession({ user: { ...u, id: u._id } });
                  go("home");
                }}
              >
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {pretty(r)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <main key={user.id}>{content}</main>
        <footer>
          THE MATRIX <span>GUC · Sprint 1 workspace</span>
        </footer>
      </div>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

function MissingStudent({ resource }) {
  return resource.loading ? (
    <Loading />
  ) : (
    <>
      <ErrorBox error={resource.error} retry={resource.reload} />
      {!resource.error && (
        <Empty title="Student profile not found">
          Your login account must be linked to a Student record in the backend.
        </Empty>
      )}
    </>
  );
}
function Overview({ ctx, go, resource }) {
  const studentRole = ctx.role.endsWith("_student");
  const advisor = ctx.role === "advisor";
  const visible = advisor
    ? ctx.students.filter((s) => s.studentType === "advising")
    : ctx.students;
  const actions = studentRole
    ? [
        [
          "schedule",
          "Weekly schedule",
          "Classes, rooms and registered credit hours",
        ],
        ...(ctx.role === "advising_student"
          ? [
              [
                "preferences",
                "Scheduling preferences",
                "Tell your advisor what works for you",
              ],
              [
                "history",
                "Academic history",
                "Completed, current and remaining courses",
              ],
            ]
          : [
              [
                "alternatives",
                "Eligible schedule groups",
                "Compare groups with the same courses",
              ],
            ]),
        ["profile", "Your profile", "Academic information and account details"],
      ]
    : ctx.role === "administrator"
      ? [
          [
            "students",
            "Student directory",
            "Student details and account status",
          ],
          ["courses", "Course catalogue", "Manage courses and CSV imports"],
          [
            "offerings",
            "Course offerings",
            "Manage teaching groups and publication",
          ],
          ["terms", "Academic terms", "Set term dates and deadlines"],
        ]
      : ctx.role === "coordinator"
        ? [
            [
              "students",
              "Student directory",
              "Find students and view their schedules",
            ],
            ["advisors", "Advisors", "Advisor membership and assignments"],
            [
              "templates",
              "Schedule groups",
              "Create standard schedule templates",
            ],
          ]
        : [
            [
              "students",
              "Advising students",
              "Search students, history and preferences",
            ],
            ["profile", "Your profile", "Account information"],
          ];
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">YOUR WORKSPACE</span>
          <h1>Hello, {ctx.user.fullName.split(" ")[0]}.</h1>
          <p>
            {studentRole
              ? "Your academic semester, at a glance."
              : "Keep the semester moving."}
          </p>
        </div>
        <div className="term-tag">
          SPRINT <strong>01</strong>
        </div>
      </div>
      {!studentRole && (
        <>
          <ErrorBox error={resource.error} retry={resource.reload} />
          <div className="metrics">
            {[
              [visible.length, "Students in view"],
              [
                visible.filter((s) => s.studentType === "advising").length,
                "Advising students",
              ],
              [
                visible.filter((s) => s.blockingStep).length,
                "With a blocking step",
              ],
              [
                visible.filter(
                  (s) =>
                    s.workflowStatus === "Processed" ||
                    s.workflowStatus === "Schedule Assigned",
                ).length,
                "Schedules assigned / processed",
              ],
            ].map(([n, t]) => (
              <div className="metric" key={t}>
                <span>{t}</span>
                <strong>{resource.loading ? "—" : n}</strong>
              </div>
            ))}
          </div>
        </>
      )}
      {studentRole && <ErrorBox error={resource.error} retry={resource.reload} />}
      {studentRole && resource.loading && <Loading />}
      {studentRole && ctx.own && (
        <div className="metrics">
          {[
            [ctx.own.studentId, "Student ID"],
            [ctx.own.currentSemester, "Current semester"],
            [ctx.own.major, "Major"],
            [ctx.own.workflowStatus, "Schedule status"],
          ].map(([n, t]) => (
            <div className="metric" key={t}>
              <span>{t}</span>
              <strong className="text-metric">{n}</strong>
            </div>
          ))}
        </div>
      )}
      <div className="section-label">QUICK ACCESS</div>
      <div className="quick-grid">
        {actions.map(([key, title, description], i) => (
          <button className="quick-card" onClick={() => go(key)} key={key}>
            <span className="card-index">0{i + 1}</span>
            <h2>{title}</h2>
            <p>{description}</p>
            <span className="open-label">Open workspace</span>
          </button>
        ))}
      </div>
      {!studentRole && (
        <Panel
          title={advisor ? "Advising students" : "Recent student activity"}
          action={
            <button className="text-button" onClick={() => go("students")}>
              View all students
            </button>
          }
        >
          <Table
            rows={visible.slice(0, 5)}
            columns={[
              {
                label: "Student",
                render: (s) => (
                  <div>
                    <b>{s.user?.fullName}</b>
                    <small>{s.studentId}</small>
                  </div>
                ),
              },
              { label: "Major", key: "major" },
              {
                label: "Workflow status",
                render: (s) => <Badge>{s.workflowStatus}</Badge>,
              },
              {
                label: "Blocking step",
                render: (s) => s.blockingStep || "None",
              },
            ]}
          />
        </Panel>
      )}
    </>
  );
}
function Profile({ ctx }) {
  const s = ctx.own;
  const account = ctx.demo ? ctx.user : (s || ctx.profileResource.data || ctx.user);
  if (ctx.profileResource.loading) return <Loading />;
  if (ctx.profileResource.error)
    return <ErrorBox error={ctx.profileResource.error} retry={ctx.profileResource.reload} />;
  return (
    <>
      <PageTitle
        title="My profile"
        description="Your account and academic information."
      />
      <Panel title={account.fullName}>
        <div className="detail-grid">
          {[
            ["GUC email", account.email],
            ["Role", pretty(ctx.role)],
            ...(s
              ? [
                  ["Student ID", s.studentId],
                  ["Student type", pretty(s.studentType)],
                  ["Major", s.major],
                  ["Semester", s.currentSemester],
                  ["Academic standing", s.academicStanding],
                  ["Schedule status", s.workflowStatus],
                  [
                    "Assigned advisor",
                    s.assignedAdvisor?.fullName || "Not assigned",
                  ],
                  ["Advisor email", s.assignedAdvisor?.email || "—"],
                ]
              : []),
          ].map(([label, value]) => (
            <div key={label}>
              <small>{label}</small>
              <b>{value}</b>
            </div>
          ))}
        </div>
        {ctx.role.endsWith("_student") && !s && (
          <Notice>
            The backend has not returned a linked student profile.
          </Notice>
        )}
      </Panel>
    </>
  );
}
export function PageTitle({ title, description, action }) {
  return (
    <div className="page-heading">
      <div>
        <span className="eyebrow">SPRINT 1</span>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}
export function BackendGap({ children }) {
  return (
    <Notice>
      This feature needs a backend connection. {children} No sample data is
      displayed in live mode.
    </Notice>
  );
}
function Notifications({ ctx }) {
  const resource = useResource(
    (signal) =>
      ctx.demo
        ? Promise.resolve({ notifications: ctx.demo.db.notifications || [] })
        : ctx.api("/notifications", { signal }).then((notifications) => ({
            notifications: Array.isArray(notifications) ? notifications : [],
          })),
    [ctx.api, ctx.demo],
  );
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (resource.data?.notifications) setItems(resource.data.notifications);
  }, [resource.data]);
  return (
    <>
      <PageTitle title="Notifications" />
      <ErrorBox error={resource.error} retry={resource.reload} />
      {resource.loading ? (
        <Loading />
      ) : (
        <Panel title="Your inbox">
          {!items.length && <Empty>No notifications yet.</Empty>}
          {items.map((n) => (
            <div className="notification" key={n._id}>
              <div>
                <b>{n.title}</b>
                <p>{n.message}</p>
                <small>{date(n.createdAt)}</small>
              </div>
              <button
                disabled={n.isRead}
                onClick={async () => {
                  try {
                    if (ctx.demo) {
                      const item = ctx.demo.db.notifications.find(
                        (x) => x._id === n._id,
                      );
                      if (item) item.isRead = true;
                    } else {
                      await ctx.api(`/notifications/${n._id}/read`, {
                        method: "PUT",
                      });
                    }
                    setItems(
                      items.map((x) =>
                        x._id === n._id
                          ? { ...x, isRead: true, readAt: new Date().toISOString() }
                          : x,
                      ),
                    );
                  } catch (e) {
                    ctx.notify(e.message);
                  }
                }}
              >
                {n.isRead ? "Read" : "Mark as read"}
              </button>
            </div>
          ))}
        </Panel>
      )}
    </>
  );
}
function Advisors({ ctx }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const resource = useResource(
    (signal) =>
      ctx.demo
        ? Promise.resolve({
            advisors: ctx.demo.db.users.filter((u) => u.role === "advisor"),
          })
        : ctx.api("/advisors", { signal }),
    [ctx.api, ctx.demo],
  );
  const advisors = resource.data?.advisors || [];
  const found = advisors.find((u) => u.email === email.trim().toLowerCase());
  const saveMembership = async (path, fallbackMessage, targetEmail = email) => {
    setBusy(true);
    setError(null);
    try {
      if (ctx.demo) {
        const target = advisors.find((a) => a.email === targetEmail.trim().toLowerCase());
        if (target) target.isInAdvisingSystem = path.endsWith("/add");
      } else {
        await ctx.api(path, { method: "POST", body: { email: targetEmail } });
        resource.reload();
      }
      ctx.notify(fallbackMessage);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageTitle
        title="Advisors"
        description="Advising membership and student assignments."
      />
      <ErrorBox error={resource.error || error} retry={resource.reload} />
      <Panel title="Advisor membership">
        <Field label="Advisor GUC email">
          <input
            type="email"
            placeholder="advisor@guc.edu.eg"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        {found && (
          <p>
            <b>{found.fullName}</b> · {found.email}
          </p>
        )}
        <button
          className="primary"
          disabled={busy || !found || found.isInAdvisingSystem}
          onClick={() => saveMembership("/advisors/add", "Advisor added to the advising system.")}
        >
          {busy ? "Saving…" : "Add advisor"}
        </button>
      </Panel>
      <Panel title="Advising team">
        {resource.loading && <Loading />}
        <Table
          rows={advisors}
          columns={[
            { label: "Name", key: "fullName" },
            { label: "GUC email", key: "email" },
            {
              label: "Membership",
              render: (a) => (
                <Badge>{a.isInAdvisingSystem ? "Active" : "Removed"}</Badge>
              ),
            },
            {
              label: "",
              render: (a) => (
                <button
                  disabled={busy || !a.isInAdvisingSystem}
                  onClick={() => {
                    setEmail(a.email);
                    saveMembership("/advisors/remove", "Advisor removed from the advising system.", a.email);
                  }}
                >
                  Remove
                </button>
              ),
            },
          ]}
        />
      </Panel>
    </>
  );
}
export function AcademicHistory({ student, ctx }) {
  return ctx.demo
    ? <SampleAcademicHistory student={student} ctx={ctx} />
    : <LiveAcademicHistory student={student} ctx={ctx} />;
}
function SampleAcademicHistory({ student, ctx }) {
  const [year, setYear] = useState("2025/2026");
  const [tab, setTab] = useState("completed");
  const sample =
    ctx.demo?.db.courses.slice(
      tab === "completed" ? 0 : tab === "current" ? 3 : 6,
      tab === "completed" ? 3 : tab === "current" ? 6 : 10,
    ) || [];
  return (
    <>
      <PageTitle
        title="Academic history"
        description={student?.user?.fullName}
      />
      <>
          <div className="metrics">
            {[
              [student?.major, "Major"],
              [student?.gpa, "GPA"],
              [student?.completedCreditHours, "Completed hours"],
              [student?.currentSemester, "Semester"],
            ].map(([v, l]) => (
              <div className="metric" key={l}>
                <span>{l}</span>
                <strong>{v ?? "—"}</strong>
              </div>
            ))}
          </div>
          <div className="tabs">
            {["completed", "current", "remaining"].map((t) => (
              <button
                className={t === tab ? "active" : ""}
                key={t}
                onClick={() => setTab(t)}
              >
                {pretty(t)} courses
              </button>
            ))}
          </div>
          <Panel title={pretty(tab) + " courses"}>
            <Table
              rows={sample}
              columns={[
                {
                  label: "Course",
                  render: (c) => (
                    <>
                      <b>{c.code}</b>
                      <small>{c.name}</small>
                    </>
                  ),
                },
                { label: "Credit hours", key: "creditHours" },
                ...(tab === "completed"
                  ? [{ label: "Grade", render: () => "Sample A" }]
                  : tab === "remaining"
                    ? [
                        {
                          label: "Prerequisites",
                          render: (c) =>
                            c.prerequisites.map((p) => p.code).join(", ") ||
                            "None",
                        },
                        {
                          label: "Season",
                          render: (c) => c.offeringSeasons.join(", "),
                        },
                      ]
                    : []),
              ]}
            />
          </Panel>
          <Panel title="Transcript">
            <div className="form-grid">
              <Select
                label="Attended academic year"
                value={year}
                onChange={setYear}
                empty="Select year"
                options={["2025/2026", "2024/2025"]}
              />
            </div>
            <p>Transcript preview · {year}</p>
            <Table
              rows={sample.slice(0, 3)}
              columns={[
                { label: "Course", key: "code" },
                { label: "Season", render: () => "Winter" },
                { label: "Assessment", render: () => "Regular" },
                { label: "Result", render: () => "Sample A" },
              ]}
            />
            <Notice>
              PDF downloads are available after signing in to the live backend.
              This sample is not an official transcript.
            </Notice>
            <button disabled>Download transcript PDF</button>
          </Panel>
      </>
    </>
  );
}

function LiveAcademicHistory({ student, ctx }) {
  const routeId = ctx.role === "advising_student" ? "me" : student.studentId;
  const history = useResource(
    (signal) =>
      ctx.api(`/students/${encodeURIComponent(routeId)}/academic-history`, {
        signal,
      }),
    [ctx.api, routeId],
  );
  const yearsResource = useResource(
    (signal) =>
      ctx.api(`/students/${encodeURIComponent(routeId)}/transcript/years`, {
        signal,
      }),
    [ctx.api, routeId],
  );
  const years = yearsResource.data?.years || [];
  const [year, setYear] = useState("");
  useEffect(() => {
    if (!year && years.length) setYear(years[years.length - 1]);
  }, [years, year]);
  const transcript = useResource(
    (signal) =>
      year
        ? ctx.api(
            `/students/${encodeURIComponent(routeId)}/transcript?year=${encodeURIComponent(year)}`,
            { signal },
          )
        : Promise.resolve(null),
    [ctx.api, routeId, year],
  );
  const body = history.data || {};
  const studentHeader = body.student || {};
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [downloadError, setDownloadError] = useState(null);
  const download = async () => {
    setDownloadBusy(true);
    setDownloadError(null);
    try {
      const blob = await ctx.api(
        `/students/${encodeURIComponent(routeId)}/transcript/pdf?year=${encodeURIComponent(year)}`,
        { binary: true },
      );
      saveBlob(blob, `transcript-${student.studentId}-${year.replace("/", "-")}.pdf`);
    } catch (error) {
      setDownloadError(error);
    } finally {
      setDownloadBusy(false);
    }
  };
  return (
    <>
      <PageTitle
        title="Academic history"
        description={studentHeader.fullName || student.user?.fullName}
      />
      <ErrorBox error={history.error || yearsResource.error} retry={history.reload} />
      {history.loading ? (
        <Loading />
      ) : (
        <>
          <div className="metrics">
            {[
              [studentHeader.major, "Major"],
              [studentHeader.gpa, "GPA"],
              [studentHeader.completedCreditHours, "Completed hours"],
              [body.currentTerm, "Current term"],
            ].map(([v, l]) => (
              <div className="metric" key={l}>
                <span>{l}</span>
                <strong>{v ?? "—"}</strong>
              </div>
            ))}
          </div>
          <Panel title="Completed courses">
            <Table
              rows={body.completedCourses || []}
              columns={[
                { label: "Course", render: (c) => <><b>{c.code}</b><small>{c.name}</small></> },
                { label: "Credit hours", key: "creditHours" },
                { label: "Grade", key: "grade" },
                { label: "Term", key: "term" },
              ]}
              empty="No completed courses found."
            />
          </Panel>
          <Panel title="Current courses">
            <Table
              rows={body.currentCourses || []}
              columns={[
                { label: "Course", render: (c) => <><b>{c.code}</b><small>{c.name}</small></> },
                { label: "Credit hours", key: "creditHours" },
                { label: "Term", key: "term" },
              ]}
              empty="No current courses found."
            />
          </Panel>
          <Panel title="Remaining courses">
            <Table
              rows={body.remainingCourses || []}
              columns={[
                { label: "Course", render: (c) => <><b>{c.code || "Elective slot"}</b><small>{c.name}</small></> },
                { label: "Credit hours", key: "creditHours" },
                { label: "Recommended semester", key: "recommendedSemester" },
                { label: "Prerequisites", render: (c) => (c.prerequisites || []).map((p) => `${p.code}${p.met ? " ✓" : ""}`).join(", ") || "None" },
              ]}
              empty="No remaining courses found."
            />
          </Panel>
          <Panel title="Transcript">
            <div className="form-grid">
              <Select
                label="Attended academic year"
                value={year}
                onChange={setYear}
                empty={yearsResource.loading ? "Loading years…" : "Select year"}
                options={years}
              />
              <div className="inline-actions">
                <button disabled={!year || !transcript.data || transcript.loading || downloadBusy} onClick={download}>
                  Download transcript PDF
                </button>
              </div>
            </div>
            <ErrorBox error={transcript.error || downloadError} retry={transcript.reload} />
            {transcript.loading ? (
              <Loading />
            ) : transcript.data ? (
              transcript.data.seasons.map((season) => (
                <div className="transcript-season" key={season.term}>
                  <h3>{season.term}</h3>
                  {season.periods.map((period) => (
                    <Table
                      key={period.assessmentPeriod}
                      rows={period.results}
                      columns={[
                        { label: period.assessmentPeriod, render: (r) => <><b>{r.code}</b><small>{r.name}</small></> },
                        { label: "Credit hours", key: "creditHours" },
                        { label: "Result", key: "result" },
                        { label: "Grade", key: "grade" },
                      ]}
                    />
                  ))}
                </div>
              ))
            ) : (
              <Empty>Select an attended academic year to view its transcript.</Empty>
            )}
          </Panel>
        </>
      )}
    </>
  );
}
export function Wallet({ student, ctx }) {
  return (
    <>
      <PageTitle
        title="Wallet"
        description="Balance and transaction history."
      />
      {ctx.demo ? (
        <>
          <div className="wallet-balance">
            <span>AVAILABLE BALANCE · SAMPLE</span>
            <strong>
              {Number(student?.walletBalance || 0).toFixed(2)}{" "}
              <small>EGP</small>
            </strong>
          </div>
          <Panel title="Transaction history">
            <Table
              rows={[]}
              columns={[
                { label: "Type" },
                { label: "Amount" },
                { label: "Date" },
                { label: "Related request / payment" },
                { label: "Balance after" },
              ]}
              empty="No transactions in this sample account."
            />
          </Panel>
        </>
      ) : (
        <LiveWallet ctx={ctx} />
      )}
    </>
  );
}

function LiveWallet({ ctx }) {
  const resource = useResource((signal) => ctx.api("/wallet/me", { signal }), [ctx.api]);
  const transactions = resource.data?.transactions || [];
  return (
    <>
      <ErrorBox error={resource.error} retry={resource.reload} />
      {resource.loading ? (
        <Loading />
      ) : resource.error ? null : resource.data ? (
        <>
          <div className="wallet-balance">
            <span>AVAILABLE BALANCE</span>
            <strong>{Number(resource.data?.walletBalance || 0).toFixed(2)} <small>EGP</small></strong>
          </div>
          <Panel title="Transaction history">
            <Table
              rows={transactions}
              columns={[
                { label: "Type", render: (t) => pretty(t.type) },
                { label: "Reason", render: (t) => pretty(t.reason) },
                { label: "Amount", render: (t) => `${Number(t.amount || 0).toFixed(2)} EGP` },
                { label: "Date", render: (t) => date(t.date) },
                { label: "Balance after", render: (t) => `${Number(t.balanceAfter || 0).toFixed(2)} EGP` },
              ]}
              empty="No wallet transactions found."
            />
          </Panel>
        </>
      ) : null}
    </>
  );
}
function Checklist({ go, role }) {
  const [filter, setFilter] = useState("");
  const entries = requirements.filter((r) => !filter || r.status === filter);
  return (
    <>
      <PageTitle
        title="Sprint 1 checklist"
        description="Sprint 1 screens connected to the integrated backend. API availability does not certify live data or every workflow."
      />
      <Notice>
        46 Sprint 1 requirements only. Live database and permission checks are
        still required before evaluation.
      </Notice>
      <div className="tabs">
        {[
          ["", "All 46"],
          ["API available", "API available"],
          ["Partial API", "Partial API"],
          ["Missing API", "Missing API"],
        ].map(([k, l]) => (
          <button
            key={k}
            className={filter === k ? "active" : ""}
            onClick={() => setFilter(k)}
          >
            {l} ({requirements.filter((r) => !k || r.status === k).length})
          </button>
        ))}
      </div>
      <Panel title="Requirement coverage">
        <Table
          rows={entries}
          rowKey="id"
          columns={[
            { label: "Req.", render: (r) => "#" + r.id },
            {
              label: "Requirement",
              render: (r) => (
                <>
                  <b>{r.action}</b>
                  <small>{r.roles}</small>
                </>
              ),
            },
            {
              label: "Backend",
              render: (r) => (
                <>
                  <Badge>{r.status}</Badge>
                  <small>{r.note}</small>
                </>
              ),
            },
            {
              label: "Screen",
              render: (r) =>
                navigation[role]?.some((n) => n[0] === r.page) ? (
                  <button onClick={() => go(r.page)}>Open</button>
                ) : (
                  <small>{pretty(r.page)} · appropriate role</small>
                ),
            },
          ]}
        />
      </Panel>
    </>
  );
}
