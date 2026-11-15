const categories = [
  [/graduation|graduat/i, "graduation"],
  [/exam/i, "exam"],
  [/removal|remove/i, "removal"],
  [/extra.?hours/i, "hours"],
  [/payment|financial|refund|deferred|charge|wallet/i, "finance"],
  [/deadline|reminder/i, "deadline"],
  [/swap/i, "swap"],
  [/advisor.?assigned|advisor assignment/i, "advisor"],
  [/schedule|slot.?change/i, "schedule"],
];

export function notificationCategory({ type, title = "" } = {}) {
  // Older notifications may have only a title to identify their category.
  const match = categories.find(([pattern]) => pattern.test(type || ""))
    || categories.find(([pattern]) => pattern.test(title));
  return match ? match[1] : "update";
}
