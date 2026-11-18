import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Exercise the hook's requests and effect lifecycle without a browser or live API.
function harness() {
  let state, effect, dependencies, cleanup, tick;
  const listeners = new Map();
  const document = { visibilityState: "visible", addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) };
  const window = { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) };
  const context = vm.createContext({
    AbortController, document, window, setTimeout, clearTimeout,
    setInterval(fn) { tick = fn; return 1; }, clearInterval() { tick = null; },
    useState: () => [state, update => { state = typeof update === "function" ? update(state) : update; }],
    useEffect(fn, next) {
      if (!dependencies || next.some((value, index) => value !== dependencies[index])) {
        dependencies = next; effect = fn;
      }
    },
  });
  const source = readFileSync(new URL("./useNotifications.js", import.meta.url), "utf8")
    .replace(/^import .*;\r?\n/, "").replace("export function", "function");
  vm.runInContext(source + "\nglobalThis.hook = useNotifications;", context);
  return {
    render(props) {
      const result = context.hook(props);
      if (effect) { cleanup?.(); const next = effect; effect = null; cleanup = next(); }
      return result;
    },
    get state() { return state; }, document, listeners,
    poll() { tick?.(); },
    close() { cleanup?.(); },
  };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test("bell rings only for new unread IDs, not empty logins, read items or repeated refreshes", async () => {
  const h = harness();
  let messages = [];
  const props = { user: { id: "owner" }, api: async () => messages };
  h.render(props); await settle();
  assert.equal(h.render(props).ringVersion, 0);
  messages = [{ _id: "already-read", isRead: true }];
  h.poll(); await settle();
  assert.equal(h.render(props).ringVersion, 0);
  messages.push({ _id: "new", isRead: false });
  h.poll(); await settle();
  assert.equal(h.render(props).ringVersion, 1);
  h.poll(); await settle();
  assert.equal(h.render(props).ringVersion, 1);
  messages = [{ _id: "new", isRead: true }, { _id: "another", isRead: false }];
  h.poll(); await settle();
  assert.equal(h.render(props).unread, 1);
  assert.equal(h.render(props).ringVersion, 2, "a new ID rings even when the unread count stays the same");
  h.close();
});

test("inbox refreshes only while visible and shares read updates with the bell count", async () => {
  const h = harness();
  const messages = [{ _id: "n1", isRead: false }];
  let reads = 0;
  const props = { user: { id: "owner" }, api: async (path, options) => {
    if (options?.method === "PUT") messages[0].isRead = true;
    else reads++;
    return messages;
  } };
  h.render(props); await settle();
  assert.equal(h.render(props).unread, 1);
  h.document.visibilityState = "hidden"; h.poll(); await settle();
  assert.equal(reads, 1);
  h.document.visibilityState = "visible"; h.listeners.get("visibilitychange")(); await settle();
  assert.equal(reads, 2);
  await h.render(props).markRead("n1");
  assert.equal(h.render(props).unread, 0);
  h.close(); assert.equal(h.listeners.size, 0);
});

test("switching users hides the old inbox and discards late responses", async () => {
  const h = harness();
  const pending = [];
  const api = () => new Promise(resolve => pending.push(resolve));
  h.render({ user: { id: "old" }, api });
  const next = { user: { id: "new" }, api };
  assert.equal(h.render(next).data.length, 0);
  pending[1]([{ _id: "new-message", isRead: false }]); await settle();
  pending[0]([{ _id: "private-old-message", isRead: false }]); await settle();
  assert.equal(h.render(next).data[0]._id, "new-message");
  assert.equal(h.render({ user: null, api }).data.length, 0);
  h.close();
});

test("a stale poll cannot undo mark-as-read; failures retain retryable unread state", async () => {
  const h = harness(); let resolvePoll, count = 0;
  const props = { user: { id: "owner" }, api: async (path, options) => {
    if (options?.method === "PUT") throw new Error("Offline");
    if (++count === 2) return new Promise(resolve => { resolvePoll = resolve; });
    return [{ _id: "n1", isRead: false }];
  } };
  h.render(props); await settle(); h.poll();
  await h.render(props).markRead("n1"); await settle();
  resolvePoll([{ _id: "stale", isRead: false }]); await settle();
  const state = h.render(props);
  assert.equal(state.data[0]._id, "n1");
  assert.equal(state.unread, 1); assert.equal(state.busy, false);
  assert.match(state.actionError.message, /Offline/);
  h.close();
});
