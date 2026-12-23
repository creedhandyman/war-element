/** HOW FAST DOES THE GAME RUN? Fixed scenes, on a throttled phone-size screen.
 *
 *    npx vite build --outDir <dist>            (one build per version compared)
 *    npx vite-node tools/bench-states.ts <states.json>
 *    node tools/bench.mjs <states.json> <dist> [<dist2> ...] [--reps 2] [--shots <dir>]
 *
 *  Drives headless Edge over CDP (no dependency: Node 22+ has WebSocket) at
 *  412x915, DPR 2.625, CPU slowed 4x. Each scene injects the SAME mid-match
 *  board into the real app and lets the AI play it, so two builds are asked to
 *  draw the same fight. Builds take turns within a rep, never side by side, or
 *  they would be measuring each other. Card art comes from `public/`.
 *
 *  Columns: fps; the 95th-percentile and worst frame (ms); the share of time
 *  the page's main thread is busy; the GPU process's CPU, 100 = one core. */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";
import { extname, join, normalize } from "node:path";

const argv = process.argv.slice(2);
const flag = (name, dflt) => { const i = argv.indexOf(name); return i < 0 ? dflt : argv.splice(i, 2)[1]; };
const reps = Number(flag("--reps", 1)), shots = flag("--shots", null), seconds = Number(flag("--seconds", 6));
const throttle = Number(flag("--cpu", 4));
const [statesFile, ...dists] = argv;
if (!statesFile || !dists.length) { console.error("usage: node tools/bench.mjs <states.json> <dist>..."); process.exit(1); }
const states = JSON.parse(readFileSync(statesFile, "utf8"));
const PUBLIC = join(import.meta.dirname, "..", "public");
const EDGE = [process.env.BENCH_BROWSER, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe"].find((p) => p && existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".mp3": "audio/mpeg", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
function serve(dist) {
  const srv = createServer((q, r) => {
    const path = normalize(decodeURIComponent(q.url.split("?")[0])).replace(/^([\\/]|\.\.)+/, "") || "index.html";
    const file = [join(dist, path), join(PUBLIC, path)].find((f) => existsSync(f) && statSync(f).isFile());
    if (!file) { r.writeHead(404); return r.end(); }
    const type = MIME[extname(file)] ?? "application/octet-stream", body = readFileSync(file);
    const text = /text|javascript|json|svg/.test(type); // the host compresses these too
    r.writeHead(200, { "content-type": type, ...(text ? { "content-encoding": "gzip" } : {}) });
    r.end(text ? gzipSync(body) : body);
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv)));
}

function connect(url) {
  const ws = new WebSocket(url); let id = 0; const wait = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); const w = wait.get(d.id); if (!w) return; wait.delete(d.id); d.error ? w.no(new Error(d.error.message)) : w.ok(d.result); };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { wait.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  return new Promise((ok, no) => { ws.onopen = () => ok({ send, close: () => ws.close() }); ws.onerror = no; });
}

/** In the page: find App's game state among React's hooks, by its shape. */
const HELPERS = `
  window.__b = {
    hook() {
      const root = document.getElementById("root");
      const st = [root[Object.keys(root).find((k) => k.startsWith("__reactContainer"))]];
      while (st.length) {
        const f = st.pop(); if (!f) continue;
        if (typeof f.type === "function") for (let h = f.memoizedState, n = 0; h && typeof h === "object" && "next" in h && n < 600; h = h.next, n++) {
          const v = h.memoizedState;
          if (v && typeof v === "object" && v.cards && v.players && v.phase && h.queue?.dispatch) return h;
        }
        st.push(f.sibling, f.child);
      }
    },
    tap(t) { const b = [...document.querySelectorAll("button")].filter((x) => x.offsetParent).find((x) => x.textContent.trim().startsWith(t)); b?.click(); return !!b; },
    frames(ms) { return new Promise((ok) => { const at = []; const end = performance.now() + ms;
      const f = (t) => { at.push(t); t < end ? requestAnimationFrame(f) : ok(at.slice(1).map((x, i) => x - at[i])); }; requestAnimationFrame(f); }); },
  }; 1`;

async function run(dist) {
  const srv = await serve(dist), profile = mkdtempSync(join(tmpdir(), "we-bench-"));
  const edge = spawn(EDGE, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--mute-audio",
    "--enable-gpu-rasterization", "--ignore-gpu-blocklist", "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
    "--disable-extensions", "--window-size=412,915", "about:blank"], { stdio: "ignore" });
  const out = {};
  let b;
  try {
    const portFile = join(profile, "DevToolsActivePort");
    for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
    const [port, path] = readFileSync(portFile, "utf8").split("\n");
    b = await connect(`ws://127.0.0.1:${port}${path.trim()}`);
    const { targetInfos } = await b.send("Target.getTargets");
    const { sessionId } = await b.send("Target.attachToTarget", { targetId: targetInfos.find((t) => t.type === "page").targetId, flatten: true });
    const page = (m, p) => b.send(m, p, sessionId);
    const js = async (expression) => {
      const r = await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    const until = async (expr, what) => { for (let i = 0; i < 100; i++) { if (await js(expr)) return; await sleep(100); } throw new Error(`never: ${what}`); };
    await page("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2.625, mobile: true });
    await page("Emulation.setTouchEmulationEnabled", { enabled: true });
    await page("Emulation.setFocusEmulationEnabled", { enabled: true });
    await page("Performance.enable");
    await page("Page.navigate", { url: `http://127.0.0.1:${srv.address().port}/` });
    await until(`document.querySelectorAll("button").length > 3`, "the title");
    await js(HELPERS);

    const measure = async (name) => {
      await page("Emulation.setCPUThrottlingRate", { rate: throttle });
      const cpu = async () => (await b.send("SystemInfo.getProcessInfo")).processInfo.filter((p) => p.type === "GPU").reduce((n, p) => n + p.cpuTime, 0);
      const busy = async () => Object.fromEntries((await page("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
      const g0 = await cpu(), m0 = await busy();
      const f = await js(`__b.frames(${seconds * 1000})`);
      const m1 = await busy(), g1 = await cpu();
      await page("Emulation.setCPUThrottlingRate", { rate: 1 });
      const s = m1.Timestamp - m0.Timestamp, sorted = [...f].sort((x, y) => x - y);
      out[name] = { fps: 1000 / (f.reduce((x, y) => x + y, 0) / f.length), p95: sorted[Math.floor(f.length * 0.95)], worst: sorted.at(-1),
        main: 100 * (m1.TaskDuration - m0.TaskDuration) / s, gpu: 100 * (g1 - g0) / s };
      if (shots) {
        mkdirSync(shots, { recursive: true });
        const { data } = await page("Page.captureScreenshot", { format: "jpeg", quality: 70 });
        writeFileSync(join(shots, `${dist.replace(/.*[\\/]/, "")}-${name}.jpg`), Buffer.from(data, "base64"));
      }
    };

    await js(`__b.tap("I've played before")`); await sleep(2500);
    await measure("home");
    await js(`__b.tap("Arena")`); await sleep(800);
    await js(`__b.tap("Quick match")`); await sleep(800);
    await js(`__b.tap("Start Match")`);
    await until(`__b.tap("Keep this hand")`, "the opening hand");
    await sleep(1500);
    for (const [name, state] of Object.entries(states)) {
      // Seen first: card art decodes once, and that is loading, not playing.
      const put = (humans) => js(`(() => { const s = ${JSON.stringify(state)}; s.humans = ${JSON.stringify(humans)}; if (s.humans.length) s.prep.priority = "P1"; __b.hook().queue.dispatch(s); })()`);
      await put(["P1"]); await sleep(2500);
      await measure(`${name}-idle`);
      await put([]); await sleep(700); // drawing a whole new board is the bench's doing, not the game's
      await measure(`${name}-play`);
    }
    return out;
  } finally {
    try { await b?.send("Browser.close"); } catch { /* already gone */ }
    b?.close(); edge.kill(); srv.close();
    await sleep(500);
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* Edge still letting go: it is a temp folder */ }
  }
}

const all = dists.map(() => []);
for (let r = 0; r < reps; r++) for (let i = 0; i < dists.length; i++) all[i].push(await run(dists[i]));
const names = Object.keys(all[0][0]);
const mean = (xs) => xs.reduce((a, c) => a + c, 0) / xs.length;
console.log(["scene".padEnd(18), "build".padEnd(14), "fps", "p95", "worst", "main%", "gpu%"].join("\t"));
for (const n of names) dists.forEach((d, i) => {
  const v = (k) => mean(all[i].map((r) => r[n][k])).toFixed(k === "fps" || k === "p95" ? 1 : 0);
  console.log([n.padEnd(18), d.replace(/.*[\\/]/, "").padEnd(14), v("fps"), v("p95"), v("worst"), v("main"), v("gpu")].join("\t"));
});
