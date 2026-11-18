import { useEffect, useState } from "react";

// One owner-scoped inbox is shared by the bell and feed. Polling pauses in hidden tabs.
export function useNotifications({ api, demo, user, enabled = true }) {
  const userId = user?.id || user?._id;
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!enabled || !userId) return;
    let disposed = false;
    let busy = false;
    let sequence = 0;
    let controller;
    let items = [];
    const seenIds = new Set();
    let ringVersion = 0;
    let highlightTimer;
    const publish = update => {
      if (!disposed) setState(current => ({ ...current, ...update, api, demo, userId }));
    };
    async function reload() {
      if (disposed || busy) return;
      const revision = ++sequence;
      controller?.abort();
      controller = new AbortController();
      try {
        const data = demo ? demo.db.notifications || [] : await api("/notifications", { signal: controller.signal });
        if (disposed || revision !== sequence) return;
        items = Array.isArray(data) ? data.map(item => ({ ...item })) : [];
        const newUnreadIds = items.filter(item => item._id && !item.isRead && !seenIds.has(item._id)).map(item => item._id);
        items.forEach(item => { if (item._id) seenIds.add(item._id); });
        if (newUnreadIds.length) {
          ringVersion++;
          clearTimeout(highlightTimer);
          publish({ newUnreadIds });
          highlightTimer = setTimeout(() => publish({ newUnreadIds: [] }), 1800);
        }
        publish({ data: items, loading: false, error: null, ringVersion });
      } catch (error) {
        if (!disposed && revision === sequence) publish({ loading: false, error });
      }
    }
    async function markRead(id) {
      if (disposed || busy) return;
      busy = true;
      ++sequence;
      controller?.abort();
      publish({ busy: true, actionError: null });
      try {
        if (demo) {
          (demo.db.notifications || []).forEach(item => { if (!id || item._id === id) item.isRead = true; });
        } else {
          await api(id ? `/notifications/${id}/read` : "/notifications/read-all", { method: "PUT" });
        }
        items = items.map(item => !id || item._id === id ? { ...item, isRead: true } : item);
        publish({ data: items });
      } catch (actionError) {
        publish({ actionError });
      } finally {
        busy = false;
        publish({ busy: false });
        if (!disposed) void reload();
      }
    }
    publish({ data: [], loading: true, error: null, actionError: null, busy: false, ringVersion: 0, newUnreadIds: [], reload, markRead });
    void reload();
    const refreshVisible = () => { if (document.visibilityState !== "hidden") void reload(); };
    const timer = setInterval(refreshVisible, 30000);
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      disposed = true;
      ++sequence;
      controller?.abort();
      clearInterval(timer);
      clearTimeout(highlightTimer);
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [api, demo, userId, enabled]);
  const current = enabled && userId && state?.userId === userId && state.api === api && state.demo === demo
    ? state : { data: [], loading: Boolean(enabled && userId), busy: false, ringVersion: 0, reload() {}, markRead() {} };
  return { ...current, unread: current.data.filter(item => !item.isRead).length };
}
