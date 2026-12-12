import { Button, ListItemButton, Menu, MenuItem, Snackbar } from "@mui/material";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNotificationSound } from "./useNotificationSound.js";
import { NotificationBell } from "./NotificationBell.jsx";
import { OtpInput } from "./OtpInput.jsx";
import { request, saveBlob, setToken } from "./api.js";
import {
  ActionIconButton,
  BackButton,
  Badge,
  Empty,
  ErrorBox,
  Field,
  FilterBar,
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
import { notificationDestination } from "./notificationNavigation.js";
import { GraduationPlans, MyGraduationPlan } from "./graduationPlans.jsx";
import { GraduationPlanBuilder } from "./graduationPlanBuilder.jsx";
import { ExitExams, MyExitExams } from "./exitExams.jsx";
import { ScheduleActivityHistory } from "./scheduleActivity.jsx";
import { NotificationFeed } from "./NotificationFeed.jsx";
import { useNotifications } from "./useNotifications.js";
import { PaymentHistory } from "./payments.jsx";
import { Jobs } from "./jobs.jsx";
import { Events } from "./events.jsx";
import { AdvisingAppointments } from "./appointments.jsx";
import { FinancialRecordsManagement } from "./FinancialRecordsManagement.jsx";
import { PendingWorkDashboard } from "./PendingWorkDashboard.jsx";
import { SummerRequests } from "./summerRequests.jsx";
import { BackOnTrackCases, BackOnTrackManagement, BackOnTrackStudent } from "./backOnTrack.jsx";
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
    ["appointments", "Advising appointments", "◷"],
    ["summer-requests", "Summer requests", "☀"],
    ["home", "Dashboard", "◈"],
    ["schedule", "My schedule", "▦"],
    ["alternatives", "Eligible groups", "▤"],
    ["swaps", "Schedule swaps", "⇄"],
    ["jobs", "Campus Opportunities", "✦"],
    ["back-on-track", "Back on Track", "↗"],
    ["profile", "My profile", "○"],
    ["events", "Events", "◷"],
    ["notifications", "Notifications", "♧"],
  ],
  advising_student: [
    ["appointments", "Advising appointments", "◷"],
    ["summer-requests", "Summer requests", "☀"],
    ["extra-hours", "Extra-hours requests", "+"],
    ["slot-changes", "Slot-change requests", "⇄"],
    ["graduation-plan", "Graduation plan", "◎"],
    ["exit-exam", "Exit exam", "✎"],
    ["home", "Dashboard", "◈"],
    ["schedule", "My schedule", "▦"],
    ["preferences", "Preferences", "≡"],
    ["history", "Academic history", "▤"],
    ["payments", "Payments", "▣"],
    ["jobs", "Campus Opportunities", "✦"],
    ["back-on-track", "Back on Track", "↗"],
    ["profile", "My profile", "○"],
    ["events", "Events", "◷"],
    ["notifications", "Notifications", "♧"],
  ],
  advisor: [
    ["appointments", "Advising appointments", "◷"],
    ["extra-hours", "Extra-hours requests", "+"],
    ["slot-changes", "Slot-change requests", "⇄"],
    ["graduation-plans", "Graduation plans", "◎"],
    ["graduation-builder", "Plan builder", "◎"],
    ["exit-exams", "Exit exams", "✎"],
    ["home", "Dashboard", "◈"],
    ["students", "Advising students", "♙"],
    ["back-on-track-cases", "Back on Track", "↗"],
    ["profile", "My profile", "○"],
    ["events", "Events", "◷"],
    ["notifications", "Notifications", "♧"],
  ],
  coordinator: [
    ["summer-requests", "Summer requests", "☀"],
    ["financial-records", "Financial records", "▣"],
    ["pending-work", "Pending work", "≡"],
    ["extra-hours", "Extra-hours requests", "+"],
    ["slot-changes", "Slot-change requests", "⇄"],
    ["graduation-plans", "Graduation plans", "◎"],
    ["exit-exams", "Exit exams", "✎"],
    ["home", "Dashboard", "◈"],
    ["students", "Students", "♙"],
    ["mandatory-removals", "Removal requests", "≡"],
    ["schedule-activity", "Schedule activity", "↻"],
    ["advisors", "Advisors", "♧"],
    ["templates", "Schedule groups", "▦"],
    ["jobs", "Campus Opportunities", "✦"],
    ["back-on-track-admin", "Back on Track", "↗"],
    ["profile", "My profile", "○"],
    ["events", "Events", "◷"],
    ["notifications", "Notifications", "♧"],
  ],
  administrator: [
    ["financial-records", "Financial records", "▣"],
    ["home", "Dashboard", "◈"],
    ["students", "Students", "♙"],
    ["schedule-activity", "Schedule activity", "↻"],
    ["terms", "Academic terms", "◷"],
    ["courses", "Course catalogue", "▤"],
    ["offerings", "Course offerings", "▦"],
    ["jobs", "Campus Opportunities", "✦"],
    ["back-on-track-admin", "Back on Track", "↗"],
    ["profile", "My profile", "○"],
    ["notifications", "Notifications", "♧"],
  ],
  counselor: [
    ["home", "My students", "◈"],
    ["counselor-students", "My students", "◈"],
    ["counselor-availability", "My availability", "◷"],
    ["profile", "My profile", "○"],
    ["events", "Events", "◷"],
    ["notifications", "Notifications", "♧"],
  ],
};
const profileShortcuts = {
  normal_student: ["schedule", "swaps"],
  advisor: ["students", "slot-changes", "extra-hours", "graduation-plans", "exit-exams"],
  coordinator: ["students", "mandatory-removals", "schedule-activity", "advisors", "templates"],
  administrator: ["students", "terms", "courses", "offerings", "schedule-activity"],
};

function Login({ onLogin }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [reset, setReset] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  return (
    <div className="login">
      <section className="login-form">
        <div className="login-inner">
          <div className="login-identity">
            <div className="linear-login-wordmark"><strong>Linear<span aria-hidden="true">·</span></strong><small>Academic Advising &amp; Course Management</small></div>
          </div>
          <h1>{reset ? !resetSent ? "Reset your password" : resetToken ? "Choose a new password" : "Check your email" : "Welcome back"}</h1>
          {reset && <p className="muted">{resetToken ? "Step 2 of 2 · Set your new password." : resetSent ? "Step 1 of 2 · Verify your code." : "We'll send you a code to verify your account."}</p>}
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
                      setOtp(""); setResetToken("");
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
              ) : !resetToken ? (
                <form onSubmit={async event => {
                  event.preventDefault();
                  if (!/^\d{6}$/.test(otp)) { setError(new Error("Enter all six digits.")); return; }
                  setResetBusy(true); setError(null);
                  try {
                    const result = await request("/auth/verify-reset-otp", { method: "POST", body: { email, otp } });
                    setResetToken(result.resetToken); setOtp("");
                  } catch (failure) { setError(failure); }
                  finally { setResetBusy(false); }
                }}>
                  <p className="reset-email">Code sent to <strong>{email}</strong></p>
                  <OtpInput value={otp} onChange={value => { setOtp(value); setError(null); }} disabled={resetBusy} />
                  <Button variant="contained" fullWidth type="submit" disabled={resetBusy || !/^\d{6}$/.test(otp)}>{resetBusy ? "Verifying…" : "Verify code"}</Button>
                  <button className="text-button" type="button" disabled={resetBusy} onClick={() => { setResetSent(false); setOtp(""); setError(null); }}>Use another email or request a new code</button>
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
                        body: { email, resetToken, newPassword },
                      });
                      setReset(false);
                      setResetSent(false);
                      setOtp("");
                      setResetToken("");
                      setNewPassword("");
                      setConfirmPassword("");
                      setPassword("");
                      setError(null);
                    } catch (e) {
                      setError(e);
                    } finally {
                      setResetBusy(false);
                    }
                  }}
                >
                  <p className="reset-email">Email verified · <strong>{email}</strong></p>
                  <Field label="New password">
                    <input
                      type="password"
                      autoComplete="new-password"
                      autoFocus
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
                  <button className="text-button" type="button" disabled={resetBusy} onClick={() => {
                    setResetToken(""); setResetSent(false); setNewPassword(""); setConfirmPassword(""); setError(null);
                  }}>Request a new verification code</button>
                </form>
              )}
              <BackButton
                disabled={resetBusy}
                onClick={() => {
                  setReset(false);
                  setResetSent(false);
                  setResetToken(""); setOtp(""); setNewPassword(""); setConfirmPassword("");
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
  ["scheduling", "Scheduling", ["schedule", "preferences", "templates", "schedule-activity"]],
  ["groups", "Groups & swaps", ["alternatives", "swaps"]],
  ["academics", "Academics", ["appointments", "history", "terms", "courses", "offerings"]],
  ["graduation", "Graduation", ["graduation-plan", "graduation-plans", "graduation-builder", "exit-exam", "exit-exams"]],
  ["requests", "Requests", ["summer-requests", "extra-hours", "slot-changes", "mandatory-removals", "pending-work"]],
  ["people", "Users", ["students", "advisors"]],
  ["finance", "Finances", ["payments", "financial-records"]],
  ["jobs", "Campus Opportunities", ["jobs"]],
  ["counseling", "My students", ["counselor-students"]],
  ["support", "Back on Track", ["back-on-track", "back-on-track-admin", "back-on-track-cases", "counselor-recommendations", "counselor-availability"]],
];

const campusNavIcons = {
  jobs: "M3 7h18v13H3zM8 7V4h8v3M3 12h18M10 12v2h4v-2",
  events: "M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2",
  "back-on-track": "M3 19l6-6 4 4 8-10m-6 0h6v6",
};

function PortalNavLabel({ destination, children }) {
  const icon = campusNavIcons[destination] ?? (
    destination.startsWith("back-on-track-") ? campusNavIcons["back-on-track"] : null
  );
  if (!icon) return children;

  return <span className="portal-nav-label-with-icon">
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={icon} />
    </svg>
    {children}
  </span>;
}

function portalMenus(currentNav) {
  const menus = [];
  for (const [key, label, pages] of portalGroups) {
    const links = currentNav.filter(([page]) => pages.includes(page));
    if (!links.length) continue;
    menus.push({ key, label, pages: links.map(([page]) => page), sections: links.flatMap(([page, title]) =>
      portalSections[page]
        ? portalSections[page].map(([section, label]) => ({ page, section, label }))
        : [{ page, label: title }]
    ) });
  }
  return menus;
}

function PortalNavigation({ currentNav, page, activeSection, selected, go }) {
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
                  {sections.length > 1 && <h2>{label}</h2>}
                  {sections.map(({ page: destination, section, label: title }) => (
                    <button type="button" key={destination + (section || "")}
                      aria-current={page === destination && !selected && (!section || section === activeSection) ? "page" : undefined}
                      onClick={() => { setOpen(null); go(destination, section); }}>
                      <PortalNavLabel destination={destination}>{title}</PortalNavLabel>
                    </button>
                  ))}
                </div>
              ))}
            </div>}
          </div>
          {menus.map(({key, label, pages, sections}) => {
            const active = pages.includes(page) && !selected;
            if (sections.length === 1) {
              const destination = sections[0];
              return <div key={key} className="portal-nav-item" onMouseEnter={() => setOpen(null)}>
                <ListItemButton component="button" type="button" selected={active}
                  aria-current={active ? "page" : undefined}
                  onClick={() => { setOpen(null); go(destination.page, destination.section); }}>
                  <PortalNavLabel destination={destination.page}>{destination.label}</PortalNavLabel>
                </ListItemButton>
              </div>;
            }
            const expanded = open === key;
            return (
              <div key={key} className="portal-nav-item"
                onMouseEnter={() => setOpen(key)}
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
                  selected={active}
                  aria-current={active ? "page" : undefined}
                  aria-expanded={expanded}
                  aria-controls={expanded ? "portal-sections-" + key : undefined}
                  onKeyDown={event => {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      setOpen(key);
                    }
                  }}
                  onClick={() => setOpen(open === key ? null : key)}>
                  {key === "support" ? <PortalNavLabel destination="back-on-track">{label}</PortalNavLabel> : label}
                  <span className="portal-nav-chevron" aria-hidden="true" />
                </ListItemButton>
                {expanded && <div className="portal-subnav" id={"portal-sections-" + key}>
                  {sections.map(({page: destination, section, label: title}) => (
                    <button type="button" key={destination + (section || "")}
                      aria-current={page === destination && !selected && (!section || section === activeSection) ? "page" : undefined}
                      onClick={() => {
                      setOpen(null);
                      go(destination, section);
                    }}>
                      <PortalNavLabel destination={destination}>{title}</PortalNavLabel>
                    </button>
                  ))}
                </div>}
              </div>
            );
          })}
        </nav>
  );
}

function PortalAccountMenu({ user, page, go, logout }) {
  const [anchor, setAnchor] = useState(null);
  const open = Boolean(anchor);
  const close = () => setAnchor(null);
  const choose = destination => {
    close();
    go(destination);
  };

  return (
    <>
      <button
        type="button"
        id="portal-account-trigger"
        className="account account-menu-trigger"
        aria-label={user.fullName + " account menu"}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? "portal-account-menu" : undefined}
        onClick={event => setAnchor(event.currentTarget)}
      >
        <span className="avatar" aria-hidden="true">
          {user.fullName?.split(" ").slice(0, 2).map(word => word[0]).join("")}
        </span>
        <span className="account-details">
          <b>{user.fullName}</b>
          <small>{pretty(user.role)}</small>
        </span>
        <span className="portal-nav-chevron" aria-hidden="true" />
      </button>
      <Menu
        anchorEl={anchor}
        open={open}
        onClose={close}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: { className: "portal-account-menu" },
          list: { id: "portal-account-menu", "aria-labelledby": "portal-account-trigger" },
        }}
      >
        <MenuItem aria-current={page === "profile" ? "page" : undefined} onClick={() => choose("profile")}>
          My Account
        </MenuItem>
        {user.role === "advising_student" && (
          <MenuItem aria-current={page === "wallet" ? "page" : undefined} onClick={() => choose("wallet")}>
            Wallet
          </MenuItem>
        )}
        <MenuItem className="account-menu-logout" onClick={() => { close(); logout(); }}>
          Log out
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M14 8l4 4-4 4m-6-4h13" />
          </svg>
        </MenuItem>
      </Menu>
    </>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [demo, setDemo] = useState(null);
  const [page, setPage] = useState("home");
  const [jobTarget, setJobTarget] = useState("");
  const [eventTarget, setEventTarget] = useState("");
  const [selected, setSelected] = useState(null);
  const [notificationTarget, setNotificationTarget] = useState(null);
  const [toast, setToast] = useState("");
  const successToast = !/could not|failed|unable|unavailable|error|not saved/i.test(toast)
    && /saved|created|submitted|updated|approved|rejected|withdrawn|deleted|removed|synced|connected|processed|reopened|sent|completed|success/i.test(toast);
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
  const user = session?.user;
  const role = user?.role;
  const api = useMemo(() => demo
    ? (path, options) => demo.request(path, options, role)
    : request, [demo, role]);
  const notifications = useNotifications({ api, demo, user });
  const notificationSound = useNotificationSound({ userId: user?.id || user?._id, ringVersion: notifications.ringVersion });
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
  const [appointmentView, setAppointmentView] = useState("");
  const go = (p, section) => {
    setNotificationTarget(null);
    setJobTarget(p === "jobs" ? section || "" : "");
    setEventTarget(p === "events" ? section || "" : "");
    setAppointmentView(p === "appointments" ? section || "" : "");
    if (p === "schedule") {
      setScheduleView(section === "registered-courses" ? "courses" : "timetable");
    }
    if (p === "history") setHistoryView(section || "completed-courses");
    if (p === "schedule" || p === "history") window.scrollTo({ top: 0, behavior: "instant" });
    setPage(p);
    setSelected(null);
  };
  const openNotification = (item) => {
    const destination = notificationDestination(item, role);
    if (!destination || !navigation[role]?.some(([pageId]) => pageId === destination)) return false;
    if (!item.isRead) void notifications.markRead(item._id);
    go(destination, destination === "jobs" && item.relatedEntityType === "JobPosting" ? item.relatedEntityId : undefined);
    setNotificationTarget(item);
    window.scrollTo({ top: 0, behavior: "instant" });
    return true;
  };
  const ctx = {
    appointmentView,
    openNotification,
    notificationTarget,
    notificationSound,
    notifications,
    api,
    demo,
    user,
    role,
    students,
    own,
    profileResource: studentRoles.has(role) ? studentsResource : staffProfile,
    notify: setToast,
    go,
    reloadStudents: studentsResource.reload,
  };
  const login = (s) => {
    setToken(s.token);
    setSession(s);
    go("home");
  };
  const logout = async () => {
    try {
      await api("/auth/logout", { method: "POST" });
      setSession(null);
      setDemo(null);
      setToken("");
      setSelected(null);
    } catch (e) {
      setToast(e.message);
    }
  };
  if (!user)
    return (
      <>
        <Login onLogin={login} />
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
  else if (page === "back-on-track") content = <BackOnTrackStudent ctx={ctx} />;
  else if (page === "back-on-track-admin") content = <BackOnTrackManagement ctx={ctx} studentsResource={studentsResource} />;
  else if (page === "back-on-track-cases") content = <BackOnTrackCases ctx={ctx} />;
  else if (page === "students")
    content = (
      <Students ctx={ctx} resource={studentsResource} onSelect={setSelected} />
    );
  else if (page === "profile") content = <Profile ctx={ctx} go={go} />;
  else if (page === "mandatory-removals") content = (
    <>
      <PageTitle title="Removal requests" description="Review requests to remove a course from a mandatory list." />
      <MandatoryRemovalRequests ctx={ctx} />
    </>
  );
  else if (page === "summer-requests") content = <SummerRequests ctx={ctx} />;
  else if (page === "extra-hours") content = <ExtraHoursRequests ctx={ctx} standalone />;
  else if (page === "slot-changes")
    content = <>
      <PageTitle title="Slot-change requests" description="Review requested session changes and follow their progress." />
      {role === "advising_student" ? (
        own ? (
          <SlotChangeRequests ctx={ctx} student={own} showListTitle={false} />
        ) : (
          <MissingStudent resource={studentsResource} />
        )
      ) : (
        <SlotChangeRequests ctx={ctx} showListTitle={false} />
      )}
    </>;
  else if (page === "graduation-plans") content = (
    <>
      <PageTitle title="Graduation plans" description="Review graduation plans for your students." />
      <GraduationPlans ctx={ctx} />
    </>
  );
  else if (page === "graduation-plan") content = (
    <>
      <PageTitle title="My graduation plan" description="Review the courses planned for your remaining terms." />
      <MyGraduationPlan ctx={ctx} />
    </>
  );
  else if (page === "graduation-builder") content = (
    <>
      <PageTitle title="Graduation plan builder" description="Choose courses for each term to build a graduation plan." />
      <GraduationPlanBuilder ctx={ctx} />
    </>
  );
  else if (page === "exit-exams") content = (
    <>
      <PageTitle title="Exit exams" description="Review student exit exam requests and their status." />
      <ExitExams ctx={ctx} />
    </>
  );
  else if (page === "exit-exam") content = (
    <>
      <PageTitle title="Exit exam" description="Check the status of your exit exam request." />
      <MyExitExams ctx={ctx} />
    </>
  );
  else if (page === "schedule-activity") content = (
    <>
      <PageTitle title="Schedule activity history" description="Review who processed or reopened each schedule and when." />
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
  else if (page === "financial-records") content = (
    <>
      <PageTitle title="Financial records" />
      <FinancialRecordsManagement ctx={ctx} />
    </>
  );
  else if (page === "pending-work") content = (
    <div className="pending-work-page">
      <PageTitle title="Pending work" />
      <PendingWorkDashboard ctx={ctx} />
    </div>
  );
  else if (page === "payments") content = (
    <>
      <PageTitle title="Payments" description="Review your payment history and the status of each payment." />
      <PaymentHistory ctx={ctx} />
    </>
  );
  else if (page === "jobs") content = <Jobs key={jobTarget} ctx={ctx} initialJobId={jobTarget} onOpenEvent={(id) => go("events", id)} />;
  else if (page === "events") content = <Events key={eventTarget} ctx={ctx} initialEventId={eventTarget} onOpenJob={(id) => go("jobs", id)} />;
  else if (page === "appointments") content = <AdvisingAppointments ctx={ctx} />;
  else if (page === "checklist") content = <Checklist go={go} role={role} />;
  const isProfilePage = page === "profile" && !selected;
  return (
    <div className={`app portal-app${isProfilePage ? " portal-app-profile" : ""}${page === "jobs" ? " portal-app-opportunities" : ""}`}>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <div className="workspace">
        <header className="topbar portal-header">
          <button
            type="button"
            className="portal-wordmark"
            onClick={() => go("home")}
            aria-label="Linear dashboard"
            aria-current={page === "home" && !selected ? "page" : undefined}
          >
            <span className="header-logo-image"><img src="/linear-logo.png" alt="Linear — Academic Advising & Course Management" /></span>
          </button>
          <PortalNavigation currentNav={currentNav} page={page}
            activeSection={page === "schedule" ? (scheduleView === "courses" ? "registered-courses" : "weekly-timetable") : page === "history" ? historyView : undefined}
            selected={selected} go={go} />
          <div className="topbar-right">
            {demo && <Badge>Sample preview</Badge>}
            <NotificationBell userId={user.id || user._id} notifications={notifications} alerts={notificationSound}
              active={page === "notifications" && !selected} onOpen={item => {
                if (!item || !openNotification(item)) go("notifications");
              }} />
            {currentNav.some(([destination]) => destination === "events") && (
              <button type="button" className="account-events" aria-label="Events" title="Events"
                aria-current={page === "events" && !selected ? "page" : undefined}
                onClick={() => go("events")}>
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={campusNavIcons.events} />
                </svg>
              </button>
            )}
            <PortalAccountMenu user={user} page={selected ? null : page} go={go} logout={logout} />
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
          Linear <span>Academic Advising &amp; Course Management</span>
        </footer>
      </div>
      <Snackbar open={Boolean(toast)} anchorOrigin={{ vertical: "bottom", horizontal: "right" }}>
        <div className="action-feedback" role="status">
          {successToast && <svg className="feedback-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></svg>}
          <span>{toast}</span>
        </div>
      </Snackbar>
    </div>
  );
}

function MissingStudent({ resource }) {
  return resource.loading ? (
    <Loading />
  ) : (
    <>
      <ErrorBox error={resource.error} />
      {!resource.error && (
        <Empty title="Student profile not found">
          Your account is not linked to a student profile. Contact an administrator.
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
  const dashboardTitle = { advisor: "Advising dashboard", coordinator: "Coordination dashboard", administrator: "Administration dashboard" }[ctx.role];
  return (
    <>
      {!(studentRole && ctx.own) && (
        <WorkspaceBanner role={ctx.role} title={dashboardTitle || "Student dashboard"}
          description={"Welcome, " + ctx.user.fullName.split(" ")[0] } />
      )}
      {!studentRole && (
        <div className="staff-overview-grid staff-overview-full">
          <div className="staff-overview-main">
          <ErrorBox error={resource.error} />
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
          {ctx.role === "coordinator" && <NotificationFeed ctx={ctx} onExpand={() => go("notifications")} />}
          </div>
        </div>
      )}
      {studentRole && <ErrorBox error={resource.error} />}
      {studentRole && resource.loading && <Loading />}
      {studentRole && ctx.own && <StudentOverview ctx={ctx} go={go} />}
      {ctx.role !== "coordinator" && (
        <div className="overview-notifications">
          <NotificationFeed ctx={ctx} onExpand={() => go("notifications")} />
        </div>
      )}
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
      <WorkspaceBanner role={ctx.role} title="Student dashboard"
        description={[term && [term.season, term.academicYear].filter(Boolean).join(" "), "Review your weekly schedule and student record."].filter(Boolean).join(" · ")} />
      <div className="student-overview-grid">
        <section className="agenda" aria-labelledby="agenda-heading">
          <header className="agenda-header">
            <div>
              <p className="agenda-kicker">{term ? [term.season, term.academicYear].filter(Boolean).join(" ") : "Teaching schedule"}</p>
              <h2 id="agenda-heading">This week’s schedule</h2>
            </div>
            <Button type="button" variant="outlined" onClick={() => go("schedule")}>Open timetable <span aria-hidden="true">↗</span></Button>
          </header>
          <ErrorBox error={schedule.error} />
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

function Profile({ ctx, go }) {
  const s = ctx.own;
  if (ctx.profileResource.loading) return <Loading />;
  if (ctx.profileResource.error)
    return <ErrorBox error={ctx.profileResource.error} />;
  const isStudent = studentRoles.has(ctx.role);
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
  const shortcuts = (profileShortcuts[ctx.role] ?? []).map(destination =>
    navigation[ctx.role].find(([page]) => page === destination)
  ).filter(Boolean);
  return (
    <div className="profile-page">
      <section className="profile-hero" aria-labelledby="profile-name">
        <div className="profile-hero-person">
          <span className="profile-avatar" aria-hidden="true">{initials}</span>
          <div className="profile-identity">
            <h1 id="profile-name">{fullName}</h1>
            <p>Review your account details and university contact information.</p>
            {isStudent && <>
              <div className="profile-hero-tags">
                <span>{pretty(ctx.role)}</span>
                {s?.studentId && <span className="profile-student-id">{s.studentId}</span>}
                {enrollment && <span className="profile-enrollment">{pretty(enrollment)}</span>}
              </div>
              <dl className="profile-contact"><dt>GUC email</dt><dd>{email || "—"}</dd></dl>
            </>}
          </div>
        </div>
        <div className="profile-hero-image" aria-hidden="true" />
      </section>
      {s ? (
        <div className="profile-main">
          <Panel title="Academic record" className="profile-details-panel">
            <dl className="profile-metrics" aria-label="Academic overview">
              {[["Current semester", s.currentSemester], ["Completed credits", s.completedCreditHours], ["Study group", s.studyGroup]].map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{value ?? "—"}</dd></div>
              ))}
            </dl>
            <dl className="profile-fields">
              {academicFields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? "—"}</dd></div>)}
            </dl>
          </Panel>
          <aside className="profile-context" aria-label="Schedule and advising">
            <section className="profile-context-item" aria-labelledby="profile-schedule-heading">
              <h2 id="profile-schedule-heading">Schedule status</h2>
              <Badge>{s.workflowStatus || "Unavailable"}</Badge>
            </section>
            {s.studentType === "advising" && <section className="profile-context-item" aria-labelledby="profile-advisor-heading">
              <h2 id="profile-advisor-heading">Your advisor</h2>
              <div className="profile-advisor">
                <strong>{s.assignedAdvisor?.fullName || "Not assigned yet"}</strong>
                {s.assignedAdvisor?.email && <p>{s.assignedAdvisor.email}</p>}
              </div>
            </section>}
          </aside>
        </div>
      ) : isStudent ? (
        <Notice>No student profile is linked to your account. Contact an administrator.</Notice>
      ) : (
        <Panel title="Account details" className="profile-details-panel">
          <dl className="profile-fields">
            <div><dt>GUC email</dt><dd>{email || "—"}</dd></div>
            <div><dt>Role</dt><dd>{pretty(ctx.role)}</dd></div>
            <div><dt>Account status</dt><dd>{enrollment ? <Badge>{pretty(enrollment)}</Badge> : "—"}</dd></div>
          </dl>
        </Panel>
      )}
      {shortcuts.length > 0 && (!isStudent || s) && (
        <Panel title={isStudent ? "Schedule shortcuts" : "Workspace shortcuts"} className="profile-details-panel">
          <ul className="profile-shortcuts">
            {shortcuts.map(([destination, label]) => (
              <li key={destination}>
                <Button type="button" variant="text" fullWidth onClick={() => go(destination)}>
                  {label}<span aria-hidden="true">→</span>
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
export function PageTitle({ title, description, action, status }) {
  return (
    <div className="page-heading">
      <div>
        {status ? <div className="student-record-identity"><h1>{title}</h1><Badge>{status}</Badge></div> : <h1>{title}</h1>}
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}
export function BackendGap({ children }) {
  return (
    <Notice>
      This feature is temporarily unavailable. {children}
    </Notice>
  );
}
function Notifications({ ctx }) {
  return <NotificationFeed ctx={ctx} />;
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
        description="Use a GUC email address to manage advisor membership."
      />
      <ErrorBox error={resource.error || error} />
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
        <Button className="portal-add-button" variant="contained" type="submit"
          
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
                <ActionIconButton icon="delete" label={`Remove ${a.email} from advising`}
                  disabled={busy || !a.isInAdvisingSystem}
                  onClick={() => {
                    setEmail(a.email);
                    saveMembership("/advisors/remove", "Advisor removed from the advising system.", a.email);
                  }}
                 />
              ),
            },
          ]}
        />
      </Panel>
    </>
  );
}
export function AcademicHistory({ student, ctx, view }) {
  const title = portalSections.history.find(([id]) => id === view)?.[1];
  return <>
    {title && <PageTitle title={title} />}
    {ctx.demo
      ? <SampleAcademicHistory student={student} ctx={ctx} view={view} />
      : <LiveAcademicHistory student={student} ctx={ctx} view={view} />}
  </>;
}
function SampleAcademicHistory({ student, ctx, view }) {
  const [year, setYear] = useState("2025/2026");
  const [selectedTab, setTab] = useState("completed");
  const tab = view?.endsWith("-courses") ? view.replace("-courses", "") : selectedTab;
  const sample =
    ctx.demo?.db.courses.slice(
      tab === "completed" ? 0 : tab === "current" ? 3 : 6,
      tab === "completed" ? 3 : tab === "current" ? 6 : 10,
    ) || [];
  return (
    <>
      {!view && <><PageTitle
        title="Academic history"
        description={[student?.user?.fullName, "Review completed, current, and remaining courses."].filter(Boolean).join(" · ")}
      />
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
          </>}
          {view !== "transcript" && <Panel title={view ? undefined : pretty(tab) + " courses"}>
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
          </Panel>}
          {(!view || view === "transcript") && <Panel title={view ? undefined : "Transcript"} id="transcript">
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
              Sign in to download your official transcript. This is a sample.
            </Notice>
            <button disabled>Download transcript PDF</button>
          </Panel>}
    </>
  );
}

function HistorySection({ title, id, count, view, children }) {
  if (view) return view === id ? <Panel id={id}><div className="academic-history-tables">{children}</div></Panel> : null;
  return (
    <details className="history-disclosure" id={id} tabIndex={-1}>
      <summary>
        <span>{title}</span>
        {count !== undefined && <span className="history-count">{count} {count === 1 ? "course" : "courses"}</span>}
      </summary>
      <div className="history-disclosure-content academic-history-tables">{children}</div>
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
      <ErrorBox error={history.error || yearsResource.error} />
      {history.loading ? (
        <Loading />
      ) : (
        <>
          <HistorySection view={view} title="Completed courses" id="completed-courses" count={body.completedCourses?.length || 0}>
            <div className="completed-courses-table">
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
            </div>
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
            <ErrorBox error={transcript.error || downloadError} />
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
const walletAmount = new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function WalletSummary({ balance, transactions, sample = false }) {
  return <>
    <section className="wallet-account-card" id="wallet-balance" aria-label="Available balance" tabIndex={-1}>
      <div>
        <p>Available balance{sample && " (sample)"}</p>
        <strong>{walletAmount.format(balance)} <small>EGP</small></strong>
      </div>
      <svg className="wallet-card-icon" aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M5 10V8a2 2 0 0 1 2-2l16-3v7M5 10h21a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/>
        <path d="M28 15h-6a3 3 0 0 0 0 6h6"/>
      </svg>
    </section>
    <Panel title="Transaction history" id="transaction-history" className="wallet-history">
      <Table label="Wallet transactions" rows={transactions} columns={[
        { label: "Transaction", render: t => <><b>{pretty(t.reason)}</b><small>{pretty(t.type)}</small></> },
        { label: "Date", render: t => date(t.date) },
        { label: "Amount", render: t => {
          const credit = t.type?.toLowerCase() === "credit";
          return <strong className={credit ? "wallet-credit" : undefined}>{credit ? "+" : "\u2212"}{walletAmount.format(Math.abs(t.amount))} EGP</strong>;
        } },
        { label: "Balance after", render: t => `${walletAmount.format(t.balanceAfter)} EGP` },
      ]} empty={sample ? "No transactions in this sample account." : "No wallet transactions found."} />
    </Panel>
  </>;
}

export function Wallet({ student, ctx }) {
  return <div className="wallet-page">
    <PageTitle title="Wallet" />
    {ctx.demo ? <WalletSummary balance={student?.walletBalance || 0} transactions={[]} sample /> : <LiveWallet ctx={ctx} />}
  </div>;
}

function LiveWallet({ ctx }) {
  const resource = useResource(signal => ctx.api("/wallet/me", { signal }), [ctx.api]);
  if (resource.loading) return <Loading />;
  if (resource.error) return <ErrorBox error={resource.error} />;
  return resource.data && <WalletSummary balance={resource.data.walletBalance || 0} transactions={resource.data.transactions || []} />;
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
      <FilterBar label="Requirement coverage filters" activeCount={Number(Boolean(filter))} onClear={() => setFilter("")}>
        <Select label="API status" empty={`All requirements (${requirements.length})`} value={filter} onChange={setFilter}
          options={["API available", "Partial API", "Missing API"].map(status => ({
            value: status, label: `${status} (${requirements.filter(requirement => requirement.status === status).length})`,
          }))} />
      </FilterBar>
      <Panel title="Requirement coverage">
        <Table
          rows={entries}
          onOpenRow={row => go(row.page)}
          canOpenRow={row => navigation[role]?.some(([page]) => page === row.page)}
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
                  pretty(r.page)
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
