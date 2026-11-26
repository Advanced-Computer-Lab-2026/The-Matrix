import React, { useEffect, useRef, useState } from "react";
import { Popper } from "@mui/material";
import { notificationSummary } from "./notificationDetails.js";

export function NotificationBell({ userId, notifications, alerts, onOpen, active }) {
  const anchor = useRef(null);
  const clickTimer = useRef(null);
  const lastEvent = useRef("");
  const [popup, setPopup] = useState(null);

  useEffect(() => {
    const event = `${userId}:${notifications.ringVersion}`;
    if (!alerts.enabled || !userId) { lastEvent.current = event; setPopup(null); return; }
    if (lastEvent.current === event) return;
    lastEvent.current = event;
    setPopup(null);
    if (!alerts.enabled || !userId || !notifications.ringVersion) return;
    const arrivals = notifications.data.filter(item => !item.isRead && notifications.newUnreadIds?.includes(item._id))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    if (arrivals.length) setPopup({ userId, item: arrivals[0], count: arrivals.length });
  }, [userId, notifications.ringVersion, notifications.data, notifications.newUnreadIds, alerts.enabled]);

  useEffect(() => {
    if (!popup || !alerts.enabled) return;
    const timeout = setTimeout(() => setPopup(null), 6000);
    const escape = event => { if (event.key === "Escape") setPopup(null); };
    document.addEventListener("keydown", escape);
    return () => { clearTimeout(timeout); document.removeEventListener("keydown", escape); };
  }, [popup, alerts.enabled]);

  useEffect(() => () => { clearTimeout(clickTimer.current); clickTimer.current = null; }, [userId]);

  function open() { setPopup(null); onOpen(); }
  function click(event) {
    // Keyboard activation opens immediately. Pointer taps wait briefly for a second tap.
    if (event.detail === 0) { clearTimeout(clickTimer.current); clickTimer.current = null; open(); return; }
    if (clickTimer.current) {
      clearTimeout(clickTimer.current);
      clickTimer.current = null;
      setPopup(null);
      alerts.toggle();
    } else {
      clickTimer.current = setTimeout(() => { clickTimer.current = null; open(); }, 350);
    }
  }

  const visible = Boolean(popup && popup.userId === userId && alerts.enabled);
  const mode = alerts.enabled ? "on" : "off";
  return <>
    <button ref={anchor} type="button" className={`account-notifications${alerts.enabled ? "" : " notifications-muted"}`}
      onClick={click} onDoubleClick={event => event.preventDefault()}
      aria-current={active ? "page" : undefined}
      aria-label={`Open notifications${notifications.unread ? `, ${notifications.unread} unread` : ""}. Sound and popups ${mode}. Double-tap to ${alerts.enabled ? "mute" : "enable"} alerts.`}
      title={`Sound & popups ${mode} · Double-tap to ${alerts.enabled ? "mute" : "enable"}`}>
      <svg key={`${userId}:${notifications.ringVersion}`} className={`notification-bell-icon${alerts.enabled && notifications.ringVersion > 0 ? " is-ringing" : ""}`}
        width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4M12 2V1" />
        {!alerts.enabled && <path d="m3 3 18 18" />}
      </svg>
      {notifications.unread > 0 && <span className="notification-bell-count" aria-hidden="true">{notifications.unread > 99 ? "99+" : notifications.unread}</span>}
    </button>
    <Popper open={visible} anchorEl={anchor.current} placement="bottom-end" className="notification-preview-popper"
      modifiers={[{ name: "offset", options: { offset: [0, 12] } }, { name: "preventOverflow", options: { padding: 12 } }]}>
      {visible && <section className="notification-preview" role="status" aria-live="polite">
        <div className="notification-preview-top"><span>New notification{popup.count > 1 ? ` · ${popup.count} new` : ""}</span>
          <button type="button" onClick={() => setPopup(null)} aria-label="Dismiss notification preview">×</button></div>
        <strong>{popup.item.title}</strong>
        <p>{notificationSummary(popup.item.message)}</p>
        <button type="button" className="text-button" onClick={() => { const item = popup.item; setPopup(null); onOpen(item); }}>Open notification →</button>
      </section>}
    </Popper>
  </>;
}
