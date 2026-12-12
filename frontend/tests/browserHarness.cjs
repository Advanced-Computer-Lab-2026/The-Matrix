const { spawn } = require("node:child_process");
const { readFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const net = require("node:net");
const { tmpdir } = require("node:os");

const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

async function waitFor(check, label, attempts = 180) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const value = await check();
    if (value) return value;
    await sleep(100);
  }
  throw new Error(`Timed out: ${label}`);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function browserHarness(output) {
  const children = [];
  const replies = new Map();
  const errors = [];
  const logs = [];
  let socket;
  let sequence = 0;
  mkdirSync(output, { recursive: true });
  function start(file, args, cwd, env = process.env) {
    const child = spawn(file, args, { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const capture = data => { logs.push(String(data)); if (logs.length > 50) logs.shift(); };
    child.stdout.on("data", capture);
    child.stderr.on("data", capture);
    child.on("error", capture);
    children.push(child);
    return child;
  }
  function command(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { replies.delete(id); reject(new Error(`Browser timed out on ${method}`)); }, 12_000);
      replies.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  async function connect() {
    const executable = process.env.BROWSER_PATH || [
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    ].find(existsSync);
    if (!executable) throw new Error("Set BROWSER_PATH to a Chromium browser executable.");
    const profile = mkdtempSync(join(tmpdir(), "matrix-opportunities-browser-"));
    start(executable, ["--headless=new", "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0",
      "--remote-debugging-address=127.0.0.1", `--user-data-dir=${profile}`], undefined);
    const discovery = join(profile, "DevToolsActivePort");
    await waitFor(() => existsSync(discovery), "browser debugging endpoint");
    const [port, path] = readFileSync(discovery, "utf8").trim().split(/\r?\n/);
    socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Browser debugging connection did not open")), 10_000);
      socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      socket.addEventListener("error", error => { clearTimeout(timer); reject(error); }, { once: true });
    });
    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data);
      const reply = replies.get(message.id);
      if (reply) {
        replies.delete(message.id);
        clearTimeout(reply.timer);
        if (message.error) reply.reject(new Error(JSON.stringify(message.error)));
        else reply.resolve(message.result);
      }
      if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.text);
    });
  }
  async function newPage(url) {
    const { browserContextId } = await command("Target.createBrowserContext");
    const { targetId } = await command("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await command("Target.attachToTarget", { targetId, flatten: true });
    const send = (method, params) => command(method, params, sessionId);
    const evaluate = async expression => {
      const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    const wait = (expression, label = expression) => waitFor(() => evaluate(`Boolean(${expression})`), label);
    const contains = (value, scope = "document.body") => wait(`${scope}?.innerText.includes(${JSON.stringify(value)})`, value);
    async function button(label, scope = "document") {
      const byName = `[...(${scope}?.querySelectorAll('button,[role="menuitem"]') || [])].find(button => button.getClientRects().length
        && !button.disabled && (button.textContent.trim() === ${JSON.stringify(label)} || button.getAttribute('aria-label') === ${JSON.stringify(label)}))`;
      try { await waitFor(() => evaluate(`(() => { const button = ${byName}; if (!button) return false; button.click(); return true; })()`), label); }
      catch (error) {
        const visible = await evaluate('[...document.querySelectorAll("button")].filter(b => b.getClientRects().length).map(b => b.textContent.trim()).filter(Boolean).slice(-20)');
        throw new Error(`${error.message}. Visible controls: ${visible.join(", ")}`, { cause: error });
      }
    }
    async function input(selector, value) {
      const element = `document.querySelector(${JSON.stringify(selector)})`;
      await wait(element, selector);
      await evaluate(`(() => {
        const element = ${element};
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, ${JSON.stringify(value)});
        element.dispatchEvent(new Event('input', { bubbles:true }));
        element.dispatchEvent(new Event('change', { bubbles:true }));
      })()`);
    }
    const viewport = width => send("Emulation.setDeviceMetricsOverride", { width, height: 950, deviceScaleFactor: 1, mobile: false });
    const screenshot = async name => writeFileSync(join(output, `${name}.png`),
      Buffer.from((await send("Page.captureScreenshot", { captureBeyondViewport: true })).data, "base64"));
    await send("Runtime.enable");
    await send("Page.enable");
    await send("Emulation.setTimezoneOverride", { timezoneId: "America/Los_Angeles" });
    await viewport(1440);
    await send("Page.navigate", { url });
    return { browserContextId, evaluate, wait, contains, button, input, viewport, screenshot, send };
  }
  async function close() {
    if (socket?.readyState === WebSocket.OPEN) {
      await Promise.race([command("Browser.close").catch(() => {}), sleep(1500)]);
    }
    socket?.close();
    for (const child of children) if (child.exitCode === null) child.kill();
    for (const reply of replies.values()) clearTimeout(reply.timer);
  }
  return { connect, start, newPage, close, command, logs, errors };
}

module.exports = { browserHarness, freePort, waitFor };
