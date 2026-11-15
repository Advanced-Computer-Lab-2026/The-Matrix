import { Button, ListItemButton, Snackbar } from "@mui/material";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { request, saveBlob, setToken } from "./api.js";
import { createDemo } from "./demo.js";
import {
  BackButton,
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
import { Calendar, Students, StudentDetail, Schedule, Preferences, useStudentSchedule } from "./students.jsx";
import { Courses, Offerings, Terms, Templates } from "./management.jsx";
import { MandatoryRemovalRequests } from "./advising.jsx";
import { ExtraHoursRequests } from "./extraHours.jsx";
import { SwapCenter } from "./swaps.jsx";
import { SlotChangeRequests } from "./slotChanges.jsx";
import { GraduationPlans, MyGraduationPlan } from "./graduationPlans.jsx";
import { GraduationPlanBuilder } from "./graduationPlanBuilder.jsx";
import { ExitExams, MyExitExams } from "./exitExams.jsx";
import { ScheduleActivityHistory } from "./scheduleActivity.jsx";
import { PaymentHistory } from "./payments.jsx";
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
    ["swaps", "Schedule swaps", "⇄"],
    ["profile", "My profile", "○"],
    ["notifications", "Notifications", "♧"],
  ],
  advising_student: [
    ["extra-hours", "Extra-hours requests", "+"],
    ["slot-changes", "Slot-change requests", "⇄"],
    ["graduation-plan", "Graduation plan", "◎"],
    ["exit-exam", "Exit exam", "✎"],
    ["home", "Overview", "◈"],
    ["schedule", "My schedule", "▦"],
    ["preferences", "Preferences", "≡"],
    ["history", "Academic history", "▤"],
    ["wallet", "Wallet", "◉"],
    ["payments", "Payments", "▣"],
    ["profile", "My profile", "○"],
    ["notifications", "Notifications", "♧"],
  ],
  advisor: [
    ["extra-hours", "Extra-hours requests", "+"],
    ["slot-changes", "Slot-change requests", "⇄"],
    ["graduation-plans", "Graduation plans", "◎"],
    ["graduation-builder", "Plan builder", "◎"],
    ["exit-exams", "Exit exams", "✎"],
    ["home", "Overview", "◈"],
    ["students", "Advising students", "♙"],
    ["profile", "My profile", "○"],
    ["notifications", "Notifications", "♧"],
  ],
  coordinator: [
    ["extra-hours", "Extra-hours requests", "+"],
    ["slot-changes", "Slot-change requests", "⇄"],
    ["graduation-plans", "Graduation plans", "◎"],
    ["exit-exams", "Exit exams", "✎"],
    ["home", "Overview", "◈"],
    ["students", "Students", "♙"],
    ["mandatory-removals", "Removal requests", "≡"],
    ["schedule-activity", "Schedule activity", "↻"],
    ["advisors", "Advisors", "♧"],
    ["templates", "Schedule groups", "▦"],
    ["profile", "My profile", "○"],
    ["notifications", "Notifications", "♧"],
  ],
  administrator: [
    ["home", "Overview", "◈"],
    ["students", "Students", "♙"],
    ["schedule-activity", "Schedule activity", "↻"],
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
      <section className="login-form">
        <div className="login-inner">
          <div className="login-identity">
            <img className="login-logo" src="/favicon.svg" alt="GUC logo" width="72" height="76" />
            <span>German University in Cairo</span>
          </div>
          <h1>{reset ? "Reset your password" : "Welcome back"}</h1>
          <p className="muted">Sign in with your GUC account.</p>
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
                  <Button variant="contained" fullWidth type="submit" disabled={resetBusy}>
                    {resetBusy ? "Sending…" : "Send one-time password"}
                  </Button>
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
                  <Button variant="contained" fullWidth type="submit" disabled={resetBusy}>
                    {resetBusy ? "Resetting…" : "Reset password"}
                  </Button>
                </form>
              )}
              <BackButton
                onClick={() => {
                  setReset(false);
                  setResetSent(false);
                  setError(null);
                }}
              >
                Back to sign in
              </BackButton>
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
              <Button variant="contained" fullWidth type="submit" disabled={busy}>
                {busy ? "Signing in…" : "Sign in"}
              </Button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}

const portalSections = {
  schedule: [["weekly-timetable", "Weekly timetable"], ["registered-courses", "Registered courses"]],
  history: [["completed-courses", "Completed courses"], ["current-courses", "Current courses"], ["remaining-courses", "Remaining courses"], ["transcript", "Transcript"]],
};

const portalGroups = [
  ["scheduling", "Scheduling", ["schedule", "alternatives", "swaps", "preferences", "templates", "schedule-activity"]],
  ["academics", "Academics", ["history", "graduation-plan", "graduation-plans", "graduation-builder", "exit-exam", "exit-exams", "terms", "courses", "offerings"]],
  ["requests", "Requests", ["extra-hours", "slot-changes", "mandatory-removals"]],
  ["people", "People", ["students", "advisors"]],
  ["account", "Account", ["profile", "wallet", "payments", "notifications"]],
];

function portalMenus(currentNav) {
  const menus = currentNav.filter(([key]) => key === "home")
    .map(([key, label]) => ({ key, label, pages: [key] }));
  for (const [key, label, pages] of portalGroups) {
    const links = currentNav.filter(([page]) => pages.includes(page));
    if (!links.length) continue;
    // A single destination stays directly accessible.
    if (key !== "academics" && links.length === 1 && !portalSections[links[0][0]]) {
      menus.push({ key: links[0][0], label: links[0][1], pages: [links[0][0]] });
      continue;
    }
    menus.push({ key, label, pages: links.map(([page]) => page), sections: links.flatMap(([page, title]) =>
      portalSections[page]
        ? portalSections[page].map(([section, label]) => ({ page, section, label }))
        : [{ page, label: title }]
    ) });
  }
  return menus;
}

function PortalNavigation({ currentNav, page, selected, go }) {
  const navRef = useRef(null);
  const [open, setOpen] = useState(null);
  const menus = portalMenus(currentNav);
  useEffect(() => {
    if (!open) return;
    const closeOutside = event => {
      if (!navRef.current?.contains(event.target)) setOpen(null);
    };
    const closeOnResize = () => setOpen(null);
    document.addEventListener("pointerdown", closeOutside);
    window.addEventListener("resize", closeOnResize);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      window.removeEventListener("resize", closeOnResize);
    };
  }, [open]);
  useLayoutEffect(() => {
    const nav = navRef.current;
    const place = () => {
      const active = nav.querySelector('.portal-nav-item > [aria-current="page"]');
      nav.style.setProperty("--indicator-opacity", active ? "1" : "0");
      if (!active) return;
      const bounds = nav.getBoundingClientRect();
      const tab = active.getBoundingClientRect();
      nav.style.setProperty("--indicator-x", tab.left - bounds.left - nav.clientLeft + nav.scrollLeft + "px");
      nav.style.setProperty("--indicator-y", tab.top - bounds.top - nav.clientTop + "px");
      nav.style.setProperty("--indicator-width", active.offsetWidth + "px");
      nav.style.setProperty("--indicator-height", active.offsetHeight + "px");
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(nav);
    for (const button of nav.querySelectorAll("button")) resize.observe(button);
    return () => resize.disconnect();
  }, [currentNav, page, selected]);
  useLayoutEffect(() => {
    if (!open) return;
    const nav = navRef.current;
    const place = () => {
      const trigger = nav.querySelector('[aria-expanded="true"]');
      const menu = nav.querySelector('.portal-subnav');
      if (!trigger || !menu) return;
      const bounds = trigger.getBoundingClientRect();
      nav.style.setProperty('--submenu-top', bounds.bottom + 'px');
      nav.style.setProperty('--submenu-left', Math.max(8, Math.min(bounds.left, window.innerWidth - menu.offsetWidth - 8)) + 'px');
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);
  return (
        <nav ref={navRef} className="top-navigation" aria-label="Main navigation">
          <span className="top-navigation-indicator" aria-hidden="true" />
          <div className="portal-nav-item portal-nav-compact"
            onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(null); }}
            onKeyDown={event => {
              if (event.key === "Escape") {
                event.currentTarget.firstElementChild.focus();
                setOpen(null);
              }
            }}>
            <ListItemButton component="button" type="button" aria-label="Main menu"
              aria-expanded={open === "compact"}
              aria-controls={open === "compact" ? "portal-compact-menu" : undefined}
              onKeyDown={event => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setOpen("compact");
                  requestAnimationFrame(() => navRef.current?.querySelector("#portal-compact-menu button")?.focus());
                }
              }}
              onClick={() => setOpen(open === "compact" ? null : "compact")}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
              <span className="portal-menu-label">Menu</span>
            </ListItemButton>
            {open === "compact" && <div className="portal-subnav portal-compact-menu" id="portal-compact-menu">
              {menus.map(({ key, label, sections }) => (
                <div className="portal-menu-group" key={key}>
                  {sections && <h2>{label}</h2>}
                  {(sections || [{ page: key, label }]).map(({ page: destination, section, label: title }) => (
                    <button type="button" key={destination + (section || "")}
                      aria-current={page === destination && !selected ? "page" : undefined}
                      onClick={() => { setOpen(null); go(destination, section); }}>{title}</button>
                  ))}
                </div>
              ))}
            </div>}
          </div>
          {menus.map(({key, label, pages, sections}) => {
            const active = pages.includes(page) && !selected;
            const expanded = open === key && Boolean(sections);
            return (
              <div key={key} className="portal-nav-item"
                onMouseEnter={() => setOpen(sections ? key : null)}
                onMouseLeave={event => {
                  if (!event.currentTarget.contains(document.activeElement) || document.activeElement === event.currentTarget.firstElementChild) setOpen(null);
                }}
                onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(null); }}
                onKeyDown={event => {
                  if (event.key === "Escape" && expanded) {
                    event.currentTarget.firstElementChild.focus();
                    setOpen(null);
                  }
                }}>
                <ListItemButton component="button" type="button"
                  className={key === "account" ? "portal-utility" : undefined}
                  selected={active}
                  aria-current={active ? "page" : undefined}
                  aria-expanded={sections ? expanded : undefined}
                  aria-controls={expanded ? "portal-sections-" + key : undefined}
                  onKeyDown={event => {
                    if (sections && event.key === "ArrowDown") {
                      event.preventDefault();
                      setOpen(key);
                    }
                  }}
                  onClick={() => {
                    if (sections) setOpen(open === key ? null : key);
                    else { setOpen(null); go(key); }
                  }}>
                  {label}{sections && <span className="portal-nav-chevron" aria-hidden="true" />}
                </ListItemButton>
                {expanded && <div className="portal-subnav" id={"portal-sections-" + key}>
                  {sections.map(({page: destination, section, label: title}) => (
                    <button type="button" key={destination + (section || "")}
                      aria-current={page === destination && !selected ? "page" : undefined}
                      onClick={() => {
                      setOpen(null);
                      go(destination, section);
                    }}>{title}</button>
                  ))}
                </div>}
              </div>
            );
          })}
        </nav>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [demo, setDemo] = useState(null);
  const [page, setPage] = useState("home");
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState("");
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
      return api("/students", { signal, timeoutMs: 60000 });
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
  const [scheduleView, setScheduleView] = useState("timetable");
  const [historyView, setHistoryView] = useState("completed-courses");
  const go = (p, section) => {
    if (p === "schedule") {
      setScheduleView(section === "registered-courses" ? "courses" : "timetable");
    }
    if (p === "history") setHistoryView(section || "completed-courses");
    if (p === "schedule" || p === "history") window.scrollTo({ top: 0, behavior: "instant" });
    setPage(p);
    setSelected(null);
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
  else if (page === "mandatory-removals") content = (
    <>
      <PageTitle title="Removal requests" description="Find and review advisor requests to defer mandatory courses." />
      <MandatoryRemovalRequests ctx={ctx} />
    </>
  );
  else if (page === "extra-hours") content = <ExtraHoursRequests ctx={ctx} />;
  else if (page === "slot-changes")
    content =
      role === "advising_student" ? (
        own ? (
          <SlotChangeRequests ctx={ctx} student={own} />
        ) : (
          <MissingStudent resource={studentsResource} />
        )
      ) : (
        <SlotChangeRequests ctx={ctx} />
      );
  else if (page === "graduation-plans") content = (
    <>
      <PageTitle title="Graduation plans" description={role === "coordinator"
        ? "Review submitted graduation plans, then accept or reject them with a response note."
        : "Track the graduation plans you submitted and the coordinator's decisions."} />
      <GraduationPlans ctx={ctx} />
    </>
  );
  else if (page === "graduation-plan") content = (
    <>
      <PageTitle title="My graduation plan" description="Your remaining courses by term, as accepted by the coordinator." />
      <MyGraduationPlan ctx={ctx} />
    </>
  );
  else if (page === "graduation-builder") content = (
    <>
      <PageTitle title="Graduation plan builder" description="Plan every remaining course by term, keep it as a private draft, then submit it to the coordinator." />
      <GraduationPlanBuilder ctx={ctx} />
    </>
  );
  else if (page === "exit-exams") content = (
    <>
      <PageTitle title="Exit exams" description={role === "coordinator"
        ? "Approve or reject exit-exam requests sent by advisors."
        : "Request an exit exam for a student whose last failed course cannot be repeated."} />
      <ExitExams ctx={ctx} />
    </>
  );
  else if (page === "exit-exam") content = (
    <>
      <PageTitle title="Exit exam" description="The status of exit-exam requests made for you." />
      <MyExitExams ctx={ctx} />
    </>
  );
  else if (page === "schedule-activity") content = (
    <>
      <PageTitle title="Schedule activity history" description="Every advising schedule processing and reopening action, recorded automatically." />
      <ScheduleActivityHistory ctx={ctx} />
    </>
  );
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
        view={page === "schedule" ? scheduleView : "combined"}
      />
    ) : (
      <MissingStudent resource={studentsResource} />
    );
  else if (page === "swaps")
    content = own ? (
      <SwapCenter student={own} ctx={ctx} />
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
      <AcademicHistory student={own} ctx={ctx} view={historyView} />
    ) : (
      <MissingStudent resource={studentsResource} />
    );
  else if (page === "wallet")
    content = own ? (
      <Wallet student={own} ctx={ctx} />
    ) : (
      <MissingStudent resource={studentsResource} />
    );
  else if (page === "payments") content = (
    <>
      <PageTitle title="Payments" description="Your extra-hours payments, deferred charges, receipts and confirmations." />
      <PaymentHistory ctx={ctx} />
    </>
  );
  else if (page === "checklist") content = <Checklist go={go} role={role} />;
  return (
    <div className="app portal-app">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <div className="workspace">
        <header className="topbar portal-header">
          <div className="portal-wordmark">
            <b><span className="portal-university-name">German University in Cairo</span><abbr className="portal-university-short" title="German University in Cairo">GUC</abbr></b>
          </div>
          <PortalNavigation currentNav={currentNav} page={page} selected={selected} go={go} />
          <div className="topbar-right">
            {demo && <Badge>Sample preview</Badge>}
            <button type="button" className="account account-profile" onClick={() => go("profile")}
              aria-label={"Open profile for " + user.fullName}>
              <span className="avatar" aria-hidden="true">
                {user.fullName
                  ?.split(" ")
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join("")}
              </span>
              <span className="account-details">
                <b>{user.fullName}</b>
                <small>{pretty(role)}</small>
              </span>
            </button>
            <button type="button" className="account-notifications" onClick={() => go("notifications")}
              aria-label="Open notifications" title="Notifications">
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
                <path d="M10 21h4M12 2V1" />
              </svg>
            </button>
            <button
              type="button" className="account-logout" aria-label="Log out" title="Log out"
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
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M14 8l4 4-4 4m-6-4h13" />
              </svg>
              <span>Log out</span>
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
        <main id="main-content" tabIndex={-1} key={user.id}>{content}</main>
        <footer>
          THE MATRIX <span>GUC · Academic workspace</span>
        </footer>
      </div>
      <Snackbar open={Boolean(toast)} message={toast} anchorOrigin={{ vertical: "bottom", horizontal: "right" }} />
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
  const overviewTitle = { advisor: "Advising overview", coordinator: "Coordination overview", administrator: "Administration overview" }[ctx.role];
  const followUp = [...visible.filter(s => s.blockingStep), ...visible.filter(s => !s.blockingStep)];
  return (
    <>
      {!(studentRole && ctx.own) && (
        <WorkspaceBanner role={ctx.role} title={overviewTitle || "Your semester"}
          description={"Welcome, " + ctx.user.fullName.split(" ")[0] + "."} />
      )}
      {!studentRole && (
        <div className="staff-overview-grid">
          <div className="staff-overview-main">
          <ErrorBox error={resource.error} retry={resource.reload} />
          <dl className="staff-status-strip" aria-label="Schedule progress">
            {[
              [
                visible.filter((s) => s.blockingStep).length,
                "Need attention",
                "A blocking step needs resolving",
                "attention",
              ],
              [
                visible.filter((s) => s.workflowStatus === "Ready for Student Review").length,
                "Ready for student review",
                "Completed schedules shared with students",
                "review",
              ],
              [
                visible.filter(
                  (s) =>
                    s.workflowStatus === "Processed" ||
                    s.workflowStatus === "Schedule Assigned",
                ).length,
                "Assigned or processed",
                "Schedules with assignment or processing complete",
                "complete",
              ],
            ].map(([n, label, hint, tone]) => (
              <div className={"staff-status-item status-" + tone} key={label}>
                <dt>{label}</dt>
                <dd>{resource.loading || resource.error ? "—" : n}</dd>
                <dd className="staff-status-hint">{hint}</dd>
              </div>
            ))}
          </dl>
        <Panel
          title={advisor ? "Advising students" : "Student overview"}
          action={
            <button className="text-button" onClick={() => go("students")}>
              View all students
            </button>
          }
        >
          <Table
            label="Student overview, prioritizing blocking steps"
            rows={followUp.slice(0, 5)}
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
          </div>
          <OverviewProfileCard ctx={ctx} />
        </div>
      )}
      {studentRole && <ErrorBox error={resource.error} retry={resource.reload} />}
      {studentRole && resource.loading && <Loading />}
      {studentRole && ctx.own && <StudentOverview ctx={ctx} go={go} />}
    </>
  );
}
function WorkspaceBanner({ role, title, description }) {
  return (
    <header className="semester-banner">
      <div>
        <span className="eyebrow">{pretty(role)}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="semester-banner-image" aria-hidden="true" />
    </header>
  );
}

export function OverviewProfileCard({ ctx, student, scheduleStatus }) {
  const profile = ctx.profileResource?.data?.user || ctx.profileResource?.data;
  const account = { ...ctx.user, ...(!ctx.demo && profile ? profile : {}) };
  const fullName = student?.fullName || student?.user?.fullName || account.fullName;
  const email = student?.email || student?.user?.email || account.email;
  const headingId = React.useId();
  const initials = fullName?.split(" ").filter(Boolean).slice(0, 2).map(name => name[0]).join("");
  const profileRows = (student ? [
    ["Full name", fullName],
    ["Student ID", student.studentId],
    ["GUC email", email],
    ["Faculty", student.faculty === "MET" ? "Media Engineering & Technology" : student.faculty],
    ["Major", student.major],
    ["Study group", student.studyGroup],
    ["Semester", student.currentSemester],
    ["Academic standing", student.academicStanding],
    ["Advisor", student.assignedAdvisor?.fullName],
  ] : [
    ["Full name", fullName],
    ["GUC email", email],
    ["Account status", account.enrollmentStatus && pretty(account.enrollmentStatus)],
  ]).filter(([, value]) => value !== undefined && value !== null && value !== "");
  return (
    <aside className="academic-summary" aria-labelledby={headingId}>
      <div className="academic-profile-header">
        <span className="academic-profile-avatar" aria-hidden="true">{initials}</span>
        <div>
          <span className="academic-profile-kicker">{student ? "Student record" : "University account"}</span>
          <h2 className="academic-profile-name" id={headingId}>{fullName}</h2>
          <p>{pretty(ctx.role)}</p>
        </div>
      </div>
      <dl>
        {profileRows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {student && <div className="summary-status">
        <span>Schedule status</span>
        <Badge>{scheduleStatus || student.workflowStatus || "Unavailable"}</Badge>
      </div>}
    </aside>
  );
}

function StudentOverview({ ctx, go }) {
  const student = ctx.own;
  const schedule = useStudentSchedule(ctx, student.studentId);
  const courses = schedule.data?.courses || [];
  const hasSessions = courses.some(course => course.slots?.length);
  const term = schedule.data?.term;

  return (
    <div className="student-dashboard">
      <WorkspaceBanner role={ctx.role} title="Your semester"
        description={term ? [term.season, term.academicYear].filter(Boolean).join(" ") : "Academic workspace"} />
      <div className="student-overview-grid">
        <section className="agenda" aria-labelledby="agenda-heading">
          <header className="agenda-header">
            <div>
              <p className="agenda-kicker">{term ? [term.season, term.academicYear].filter(Boolean).join(" ") : "Teaching schedule"}</p>
              <h2 id="agenda-heading">This week’s schedule</h2>
            </div>
            <Button type="button" variant="outlined" onClick={() => go("schedule")}>Open timetable <span aria-hidden="true">↗</span></Button>
          </header>
          <ErrorBox error={schedule.error} retry={schedule.reload} />
          {schedule.loading && <Loading />}
          {!schedule.loading && !schedule.error && (hasSessions ? (
            <Calendar courses={courses} overview />
          ) : (
            <Empty title="No classes to display">Open your timetable to check the latest schedule status.</Empty>
          ))}
        </section>
        <OverviewProfileCard ctx={ctx} student={student} scheduleStatus={schedule.data?.status} />
      </div>
      {courses.length > 0 && (
        <section className="student-courses" aria-labelledby="dashboard-courses">
          <div className="student-courses-heading">
            <h2 id="dashboard-courses">My courses</h2>
            <span>{courses.length} {courses.length === 1 ? "course" : "courses"}</span>
          </div>
          <ul className="student-course-list">
            {courses.map((course, index) => (
              <li key={course.courseCode} className={"week-tone-" + index % 4}>
                <span className="course-code">{course.courseCode}</span>
                <strong>{course.courseName}</strong>
                <small>{course.creditHours ?? "—"} credit hours</small>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Profile({ ctx }) {
  const s = ctx.own;
  if (ctx.profileResource.loading) return <Loading />;
  if (ctx.profileResource.error)
    return <ErrorBox error={ctx.profileResource.error} retry={ctx.profileResource.reload} />;
  const profile = ctx.profileResource.data?.user || ctx.profileResource.data;
  const account = { ...ctx.user, ...(ctx.demo ? ctx.user : profile), ...s };
  const fullName = s?.fullName || s?.user?.fullName || account.fullName;
  const email = s?.email || s?.user?.email || account.email;
  const initials = fullName?.split(" ").filter(Boolean).slice(0, 2).map(name => name[0]).join("");
  const enrollment = account.enrollmentStatus || s?.user?.enrollmentStatus;
  const academicFields = s ? [
    ["Faculty", s.faculty === "MET" ? "Media Engineering & Technology" : s.faculty],
    ["Major", s.major],
    ["Academic standing", s.academicStanding],
  ] : [];
  return (
    <div className="profile-page">
      <section className="profile-hero" aria-labelledby="profile-name">
        <div className="profile-hero-copy">
          <span className="profile-eyebrow">My profile</span>
          <div className="profile-hero-person">
            <span className="profile-avatar" aria-hidden="true">{initials}</span>
            <div>
              <h1 id="profile-name">{fullName}</h1>
              <div className="profile-hero-tags">
                <span>{pretty(ctx.role)}</span>
                {s?.studentId && <span className="profile-student-id">{s.studentId}</span>}
                {enrollment && <span className="profile-enrollment">{pretty(enrollment)}</span>}
              </div>
            </div>
          </div>
          <div className="profile-contact"><span>GUC email</span><p>{email || "—"}</p></div>
        </div>
        <div className="profile-hero-image" aria-hidden="true" />
      </section>
      {(s || ctx.role.endsWith("_student")) && <div className={s?.studentType === "advising" ? "profile-main profile-main-advising" : "profile-main"}>
          {s && <section className="profile-metrics" aria-label="Academic overview">
            {[["Current semester", s.currentSemester], ["Completed credits", s.completedCreditHours], ["Study group", s.studyGroup]].map(([label, value]) => (
              <div key={label}><span>{label}</span><strong>{value ?? "—"}</strong></div>
            ))}
          </section>}
          {s && <Panel title="Academic record" className="profile-details-panel">
            <dl className="profile-fields">
              {academicFields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? "—"}</dd></div>)}
            </dl>
            <div className="profile-schedule-status"><span>Schedule status</span><Badge>{s.workflowStatus || "Unavailable"}</Badge></div>
          </Panel>}
          {s?.studentType === "advising" && <Panel title="Your advisor" className="profile-details-panel">
            <div className="profile-advisor">
              <span className="profile-advisor-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="12" cy="8" r="4" /><path d="M4 21v-2a8 8 0 0 1 16 0v2" /></svg></span>
              <div><strong>{s.assignedAdvisor?.fullName || "Not assigned yet"}</strong><p>{s.assignedAdvisor?.email || "Your advisor’s details will appear here once assigned."}</p></div>
            </div>
          </Panel>}
          {ctx.role.endsWith("_student") && !s && <Notice>The backend has not returned a linked student profile.</Notice>}
      </div>}
    </div>
  );
}
export function PageTitle({ title, description, action }) {
  return (
    <div className="page-heading">
      <div>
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
      <PageTitle
        title="Notifications"
        description={items.some((n) => !n.isRead) ? `${items.filter((n) => !n.isRead).length} unread` : undefined}
        action={
          items.some((n) => !n.isRead) ? (
            <button
              onClick={async () => {
                try {
                  if (ctx.demo) ctx.demo.db.notifications.forEach((n) => { n.isRead = true; });
                  else await ctx.api("/notifications/read-all", { method: "PUT" });
                  setItems(items.map((n) => ({ ...n, isRead: true })));
                } catch (e) {
                  ctx.notify(e.message);
                }
              }}
            >
              Mark all as read
            </button>
          ) : null
        }
      />
      <ErrorBox error={resource.error} retry={resource.reload} />
      {resource.loading ? (
        <Loading />
      ) : (
        <Panel title="Your inbox">
          {!items.length && <Empty>No notifications yet.</Empty>}
          {items.map((n) => (
            <div className={n.isRead ? "notification" : "notification unread"} key={n._id}>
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
        <Button variant="contained" type="submit"
          
          disabled={busy || !found || found.isInAdvisingSystem}
          onClick={() => saveMembership("/advisors/add", "Advisor added to the advising system.")}
        >
          {busy ? "Saving…" : "Add advisor"}
        </Button>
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
export function AcademicHistory({ student, ctx, view }) {
  return ctx.demo
    ? <SampleAcademicHistory student={student} ctx={ctx} />
    : <LiveAcademicHistory student={student} ctx={ctx} view={view} />;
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
          <Panel title="Transcript" id="transcript">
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

function HistorySection({ title, id, count, view, children }) {
  if (view) return view === id ? <Panel title={title}>{children}</Panel> : null;
  return (
    <details className="history-disclosure" id={id} tabIndex={-1}>
      <summary>
        <span>{title}</span>
        {count !== undefined && <span className="history-count">{count} {count === 1 ? "course" : "courses"}</span>}
      </summary>
      <div className="history-disclosure-content">{children}</div>
    </details>
  );
}

function LiveAcademicHistory({ student, ctx, view }) {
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
  const courseCode = course => String(course.code || "").replace(/\s+/g, "").toUpperCase();
  const takenCodes = new Set([...(body.completedCourses || []), ...(body.currentCourses || [])]
    .map(courseCode).filter(Boolean));
  const remainingCourses = (body.remainingCourses || []).filter(course => !takenCodes.has(courseCode(course)));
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
      <ErrorBox error={history.error || yearsResource.error} retry={history.reload} />
      {history.loading ? (
        <Loading />
      ) : (
        <>
          <HistorySection view={view} title="Completed courses" id="completed-courses" count={body.completedCourses?.length || 0}>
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
          </HistorySection>
          <HistorySection view={view} title="Current courses" id="current-courses" count={body.currentCourses?.length || 0}>
            <Table
              rows={body.currentCourses || []}
              columns={[
                { label: "Course", render: (c) => <><b>{c.code}</b><small>{c.name}</small></> },
                { label: "Credit hours", key: "creditHours" },
                { label: "Term", key: "term" },
              ]}
              empty="No current courses found."
            />
          </HistorySection>
          <HistorySection view={view} title="Remaining courses" id="remaining-courses" count={remainingCourses.length}>
            <Table
              rows={remainingCourses}
              columns={[
                { label: "Course", render: (c) => <><b>{c.code || "Elective slot"}</b><small>{c.name}</small></> },
                { label: "Credit hours", key: "creditHours" },
                { label: "Recommended semester", key: "recommendedSemester" },
                { label: "Prerequisites", render: (c) => (c.prerequisites || []).map((p) => `${p.code}${p.met ? " ✓" : ""}`).join(", ") || "None" },
              ]}
              empty="No remaining courses found."
            />
          </HistorySection>
          <HistorySection view={view} title="Transcript" id="transcript">
            <div className="form-grid">
              <Select
                label="Attended academic year"
                value={year}
                onChange={setYear}
                empty={yearsResource.loading ? "Loading years…" : "Select year"}
                options={years}
              />
              <div className="inline-actions">
                <Button type="button" variant="contained" color="error" disabled={!year || !transcript.data || transcript.loading || downloadBusy} onClick={download}>
                  Download transcript PDF
                </Button>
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
          </HistorySection>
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
          <div className="wallet-balance" id="wallet-balance" tabIndex={-1}>
            <span>AVAILABLE BALANCE · SAMPLE</span>
            <strong>
              {Number(student?.walletBalance || 0).toFixed(2)}{" "}
              <small>EGP</small>
            </strong>
          </div>
          <Panel title="Transaction history" id="transaction-history">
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
          <Panel title="Transaction history" id="transaction-history">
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
