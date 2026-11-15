import React from "react";
import { notificationCategory } from "./notificationSymbols.js";

const symbols = {
  graduation: <><path d="m2 9 10-5 10 5-10 5zM6 11v6c4 3 8 3 12 0v-6M22 9v7" /></>,
  exam: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V2h6v2M9 9h6M9 13h6M9 17h3" /></>,
  removal: <><path d="M12 5C8 3 4 3 2 4v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-2-1-6-1-10 1v15" /><path d="M15 10h4" /></>,
  hours: <><circle cx="10" cy="11" r="8" /><path d="M10 6v5l3 2M19 15v6M16 18h6" /></>,
  finance: <><rect x="3" y="5" width="18" height="15" rx="2" /><path d="M3 9h18M7 15h3M6 5V3h12" /></>,
  deadline: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 11h18M12 14v3M12 19h.01" /></>,
  schedule: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 11h18M8 11v10M15 11v10M3 16h18" /></>,
  swap: <><path d="M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4" /></>,
  advisor: <><circle cx="9" cy="7" r="3" /><path d="M3 21v-2a6 6 0 0 1 12 0v2M16 4a3 3 0 0 1 0 6M21 21v-2a6 6 0 0 0-4-5" /></>,
  update: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
};

export function NotificationSymbol({ notification }) {
  return (
    <span className="notification-category-symbol" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        {symbols[notificationCategory(notification)]}
      </svg>
    </span>
  );
}
