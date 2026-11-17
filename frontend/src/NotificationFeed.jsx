import React, { useEffect, useState } from "react";
import { Empty, ErrorBox, Loading, Modal, Pagination, date, usePagination, useResource } from "./components.jsx";
import { NotificationSymbol } from "./NotificationSymbol.jsx";
import { loadNotificationDetails, notificationSummary } from "./notificationDetails.js";

function groupLabel(value) {
  const created = new Date(value);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (created >= today) return "Today";
  if (created >= yesterday) return "Yesterday";
  return "Earlier";
}

export function NotificationFeed({ ctx, onExpand }) {
  const resource = useResource(signal => ctx.demo
    ? Promise.resolve(ctx.demo.db.notifications || [])
    : ctx.api("/notifications", { signal }), [ctx.api, ctx.demo]);
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  useEffect(() => {
    if (resource.data) setItems(Array.isArray(resource.data) ? [...resource.data] : []);
  }, [resource.data]);
  const unread = items.filter(item => !item.isRead).length;
  const selected = items.find(item => item._id === selectedId);
  const details = useResource(signal => loadNotificationDetails(selected, ctx, signal), [selectedId, ctx.api, ctx.demo, ctx.role]);
  const compact = Boolean(onExpand);
  const sortedItems = [...items].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const pagination = usePagination(sortedItems);
  const visibleItems = compact ? sortedItems.slice(0, 5) : pagination.visibleItems;
  const groups = new Map();
  visibleItems.forEach(item => {
    const label = groupLabel(item.createdAt);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(item);
  });

  async function markRead(id) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (ctx.demo) {
        ctx.demo.db.notifications.forEach(item => {
          if (!id || item._id === id) item.isRead = true;
        });
      } else {
        await ctx.api(id ? `/notifications/${id}/read` : "/notifications/read-all", { method: "PUT" });
      }
      setItems(current => current.map(item => !id || item._id === id ? { ...item, isRead: true } : item));
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  function openNotification(item) {
    setSelectedId(item._id);
    if (!item.isRead) void markRead(item._id);
  }

  return (
    <section className={"coordinator-inbox" + (compact ? " notification-feed-compact" : "")} aria-labelledby="coordinator-inbox-title" aria-busy={busy}>
      <header className="coordinator-inbox-heading">
        <h2 id="coordinator-inbox-title">Notifications
          {unread > 0 && <span className="coordinator-inbox-count" aria-label={`${unread} unread`}>{unread}</span>}
        </h2>
        <div className="coordinator-inbox-actions">
          <button type="button" className="text-button" disabled={busy || resource.loading || Boolean(resource.error) || !unread} onClick={() => markRead()}>
            Mark all as read <span aria-hidden="true">✓</span>
          </button>
          {onExpand && <button type="button" className="coordinator-inbox-expand" onClick={onExpand} aria-label="View all notifications" title="View all notifications">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M3 3l6 6m12-6-6 6M3 21l6-6m12 6-6-6" />
            </svg>
          </button>}
        </div>
      </header>
      <ErrorBox error={resource.error || error} retry={resource.error ? resource.reload : undefined} />
      {resource.loading ? <Loading /> : !resource.error && (
        !items.length ? <Empty title="No notifications yet">Updates about schedules and requests will appear here.</Empty> :
        <div className="coordinator-inbox-feed">
          {[...groups].map(([label, notifications]) => (
            <section className="coordinator-inbox-group" key={label} aria-label={label}>
              <h3>{label}</h3>
              <ul>
                {notifications.map(item => (
                  <li className={"coordinator-inbox-entry" + (!item.isRead ? " is-unread" : "")} key={item._id}>
                    <button type="button" className="notification-open" onClick={() => openNotification(item)} aria-haspopup="dialog" aria-label={`Open notification: ${item.title}`}>
                    <span className="coordinator-inbox-marker">
                      {!item.isRead && <span className="coordinator-inbox-dot" role="img" aria-label="Unread" />}
                      <NotificationSymbol notification={item} />
                    </span>
                    <span className="coordinator-inbox-message">
                      <span className="notification-item-title">{item.title}</span>
                      <span className="notification-item-preview">{notificationSummary(item.message)}</span>
                      <span className="coordinator-inbox-meta">
                        <time dateTime={item.createdAt}>{date(item.createdAt)}</time>
                      </span>
                    </span>
                    </button>
                    <div className="notification-row-actions">
                      <button type="button" className="text-button notification-view-message" onClick={() => openNotification(item)} aria-haspopup="dialog">View full message <span aria-hidden="true">→</span></button>
                      {!item.isRead && <button type="button" className="text-button notification-read-action" disabled={busy} onClick={() => markRead(item._id)} aria-label={`Mark as read: ${item.title}`}>Mark as read</button>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {!compact && !resource.loading && !resource.error && <Pagination page={pagination.page}
        total={items.length} pageSize={pagination.pageSize} onPageChange={pagination.setPage} noun="notifications" />}
      {compact && !resource.loading && !resource.error && items.length > 0 && <footer className="notification-feed-footer">
        <span>Latest {visibleItems.length} of {items.length}</span>
        <button type="button" className="text-button" onClick={onExpand}>View all notifications <span aria-hidden="true">→</span></button>
      </footer>}
      {selected && <Modal title={selected.title} onClose={() => setSelectedId(null)} className="notification-message-dialog">
        <div className="notification-message-heading">
          <NotificationSymbol notification={selected} />
          <time dateTime={selected.createdAt}>{date(selected.createdAt)}</time>
          <span>{selected.isRead ? "Read" : "Unread"}</span>
        </div>
        <p className="notification-full-message">{selected.message}</p>
        {details.loading ? <Loading /> : details.error ? <ErrorBox error={details.error} retry={details.reload} /> : details.data?.length > 0 && <section className="notification-related-details">
          <h3>Related details</h3>
          <p className="notification-details-caption">Current information from the related record.</p>
          <dl>{details.data.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </section>}
        <ErrorBox error={error} />
        {!selected.isRead && <button type="button" disabled={busy} onClick={() => markRead(selected._id)}>{busy ? "Marking as read…" : "Mark as read"}</button>}
      </Modal>}
    </section>
  );
}
