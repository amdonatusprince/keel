// Records one scene of the Melo demo: node rec.js SCENE
// Frames come from Chrome's screencast (sharp text), with a drawn cursor, light theme.
const { chromium } = require(process.env.PW || "playwright");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const APP = "http://localhost:8787";
const OUT = path.join(__dirname, "raw");
const W = 1600, H = 900, DSF = 1.2; // frames come out at 1920x1080

const CURSOR = `
(() => {
  const add = () => {
    if (document.getElementById('__cur')) return;
    const c = document.createElement('div'); c.id = '__cur';
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 9.5-6.6 1.3 3.9 7.4-2.7 1.4-3.9-7.5L4 18.6z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, {position:'fixed', left:'-40px', top:'-40px', zIndex:2147483647, pointerEvents:'none', transition:'transform .12s'});
    document.documentElement.appendChild(c);
    addEventListener('mousemove', e => { c.style.left = e.clientX - 3 + 'px'; c.style.top = e.clientY - 2 + 'px'; }, true);
    addEventListener('mousedown', () => c.style.transform = 'scale(.85)', true);
    addEventListener('mouseup', () => c.style.transform = '', true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', add); else add();
})();`;

async function run(name, scene) {
  const dir = path.join(OUT, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DSF, colorScheme: "light" });
  await ctx.addInitScript(() => {
    if (location.hostname === "localhost") {
      localStorage.setItem("melo-theme", "light");
      localStorage.setItem("melo-wallet", JSON.stringify({ kind: "local", name: "keel-admin" }));
    }
  });
  await ctx.addInitScript(CURSOR);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  let t0 = null, n = 0, recording = false, stopAt = 0, last = { x: W / 2, y: H / 2 };
  cdp.on("Page.screencastFrame", async (f) => {
    const ts = f.metadata.timestamp;
    if (!recording) { cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {}); return; }
    if (t0 === null) t0 = start;
    const file = path.join(dir, `f${String(n++).padStart(5, "0")}.jpg`);
    fs.writeFileSync(file, Buffer.from(f.data, "base64"));
    frames.push([ts - t0, file]);
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  const marks = {};
  let start = Date.now() / 1000;
  const h = {
    page, ctx,
    sleep: (ms) => page.waitForTimeout(ms),
    mark: (k) => { marks[k] = +(Date.now() / 1000 - start).toFixed(2); console.log("mark", k, marks[k]); },
    async goto(url) {
      await page.goto(url.startsWith("http") ? url : APP + url, { waitUntil: "networkidle" }).catch(() => {});
    },
    async startRec() {
      start = Date.now() / 1000; recording = true;
      await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
    },
    async move(x, y, ms = 700) {
      const steps = Math.max(8, Math.round(ms / 16));
      await page.mouse.move(x, y, { steps });
      last = { x, y };
    },
    async to(loc, ms = 700) {
      const el = typeof loc === "string" ? page.locator(loc).first() : loc;
      await el.scrollIntoViewIfNeeded().catch(() => {});
      const b = await el.boundingBox();
      if (!b) throw new Error("no box for " + loc);
      await h.move(b.x + b.width / 2, b.y + b.height / 2, ms);
      return el;
    },
    async click(loc, ms = 700) {
      await h.to(loc, ms);
      await page.waitForTimeout(250);
      await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up();
      await page.waitForTimeout(250);
    },
    // Smoothly scroll the window so `y` (page px) or an element's top sits at `offset` from the top.
    async scroll(target, ms = 1400, offset = 90) {
      let y = target;
      if (typeof target !== "number") {
        const el = typeof target === "string" ? page.locator(target).first() : target;
        y = await el.evaluate((e, o) => e.getBoundingClientRect().top + scrollY - o, offset);
      }
      await page.evaluate(([y, ms]) => new Promise((r) => {
        const s = scrollY, d = y - s, t0 = performance.now();
        const ease = (t) => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const step = (now) => { const p = Math.min(1, (now - t0) / ms); scrollTo(0, s + d * ease(p)); p < 1 ? requestAnimationFrame(step) : r(); };
        requestAnimationFrame(step);
      }), [y, ms]);
      await page.waitForTimeout(120);
    },
  };
  try {
    await scene(h);
  } finally {
    await page.waitForTimeout(600);
    stopAt = Date.now() / 1000 - start; recording = false;
    await cdp.send("Page.stopScreencast").catch(() => {});
    await browser.close();
  }
  // Frames arrive only when the page changes: hold each until the next one.
  const end = stopAt;
  if (frames.length && frames[0][0] > 0) frames[0][0] = 0; // show the first frame from the start
  const seq = path.join(dir, "seq"); fs.mkdirSync(seq, { recursive: true });
  const total = Math.round(end * 30); let j = 0;
  for (let k = 0; k < total; k++) {
    while (j + 1 < frames.length && frames[j + 1][0] <= k / 30) j++;
    fs.symlinkSync(frames[j][1], path.join(seq, `${String(k).padStart(6, "0")}.jpg`));
  }
  execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", "30", "-i", path.join(seq, "%06d.jpg"),
    "-vf", "scale=1920:1080:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "14",
    path.join(OUT, `${name}.mp4`)]);
  fs.rmSync(seq, { recursive: true, force: true });
  // marks are relative to scene start; screencast starts a bit later — store its offset
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify({ marks, frames: frames.length, dur: end }, null, 1));
  for (const f of fs.readdirSync(dir)) if (f.endsWith(".jpg")) fs.unlinkSync(path.join(dir, f));
  console.log(`${name}: ${frames.length} frames, ${end.toFixed(1)} s`);
}

module.exports = { run };
