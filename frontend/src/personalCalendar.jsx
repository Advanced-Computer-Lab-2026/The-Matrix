import React, { useEffect, useRef, useState } from "react";
import { Button } from "@mui/material";

export function AddToCalendar({ ctx, kind, id }) {
  const [busy, setBusy] = useState(false);
  const [authorizationUrl, setAuthorizationUrl] = useState("");
  const popup = useRef(null);
  useEffect(() => {
    function completed(event) {
      if (!popup.current || event.source !== popup.current || event.data?.type !== "matrix-calendar") return;
      popup.current = null;
      setAuthorizationUrl("");
      ctx.notify(event.data.outcome === "synced" ? "Google Calendar updated." : "Calendar update did not finish. Select Add to calendar to try again.");
    }
    window.addEventListener("message", completed);
    return () => window.removeEventListener("message", completed);
  }, [ctx.notify]);

  async function add() {
    if (ctx.demo) return ctx.notify("Sign in to add this to Google Calendar.");
    setBusy(true);
    try {
      const result = authorizationUrl ? { authorizationUrl } : await ctx.api("/calendar/personal", {
        method: "POST", body: { target: { kind, id } },
      });
      if (result.authorizationUrl) {
        popup.current = window.open(result.authorizationUrl, "matrix-calendar", "width=520,height=700");
        setAuthorizationUrl(popup.current ? "" : result.authorizationUrl);
        if (!popup.current) ctx.notify("Select Add to calendar again to open Google sign-in.");
      } else ctx.notify(result.message);
    } catch (error) { ctx.notify(error.message); }
    finally { setBusy(false); }
  }

  return <Button size="small" variant="text" loading={busy} onClick={add}
    sx={{ color: "var(--teal)", textTransform: "none" }}
    startIcon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M13 21H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M7 2v5m10-5v5M3 10h18m-3 5v8m-4-4h8" />
    </svg>}>Add to calendar</Button>;
}
