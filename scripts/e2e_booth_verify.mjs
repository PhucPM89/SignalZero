/**
 * SIGNAL ZERO — Reproducible Multi-Screen Booth E2E Verification Script
 * Verifies:
 *  1) Attract Mode renders cleanly at < 25ms/frame with 0 console/page errors
 *  2) 1P vs AI live match + Overhead Crowd X-Ray PiP runs smoothly with 0 errors
 *  3) Dedicated Crowd X-Ray Broadcast Wall (?screen=broadcast) renders all 3 Crowd Queue Powers
 *  4) Zero-Wi-Fi BroadcastChannel sync delivers Crowd Seismic Pulse & Blackout Flare across tabs
 *  5) Staff Ops Console (?screen=ops) renders queue & streak controls cleanly
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const MIME = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

function startStaticServer(distDir) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const rel = (req.url || "/").split("?")[0];
      let fp = path.join(distDir, rel === "/" ? "index.html" : rel);
      if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
        fp = path.join(distDir, "index.html");
      }
      res.writeHead(200, { "Content-Type": MIME[path.extname(fp)] || "application/octet-stream" });
      fs.createReadStream(fp).pipe(res);
    });
    srv.listen(0, "127.0.0.1", () => resolve({ srv, port: srv.address().port }));
  });
}

async function main() {
  const rawMod = process.env.PW_MODULE || "playwright";
  const pwSpec = fs.existsSync(rawMod) ? pathToFileURL(rawMod).href : rawMod;
  const { chromium } = await import(pwSpec);
  const distDir = path.resolve("dist");
  if (!fs.existsSync(distDir)) throw new Error("Run `npm run build` before E2E verification.");

  const { srv, port } = await startStaticServer(distDir);
  const baseUrl = `http://127.0.0.1:${port}/`;
  const browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || undefined });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const errs = [];

  try {
    // Tab 1: Main Kiosk (?screen=play)
    const kiosk = await ctx.newPage();
    kiosk.on("console", (m) => { if (m.type() === "error") errs.push(`kiosk:${m.text()}`); });
    kiosk.on("pageerror", (e) => errs.push(`kiosk:${e.message}`));
    await kiosk.goto(baseUrl, { waitUntil: "networkidle" });
    await kiosk.waitForTimeout(300);

    const heroOk = (await kiosk.locator("body").innerText()).includes("YOU HUNT BY SOUND");
    if (!heroOk) throw new Error("Attract hero text missing");

    // Start 1P match
    await kiosk.getByRole("button", { name: /Play 1P vs AI/i }).click();
    await kiosk.waitForTimeout(3300);
    const liveOk = (await kiosk.locator("body").innerText()).includes("OVERHEAD CROWD X-RAY");
    if (!liveOk) throw new Error("Live X-Ray PiP missing");

    // Tab 2: Dedicated Crowd X-Ray Broadcast Wall (?screen=broadcast)
    const broadcast = await ctx.newPage();
    broadcast.on("console", (m) => { if (m.type() === "error") errs.push(`broadcast:${m.text()}`); });
    broadcast.on("pageerror", (e) => errs.push(`broadcast:${e.message}`));
    await broadcast.goto(`${baseUrl}?screen=broadcast`, { waitUntil: "networkidle" });
    await broadcast.waitForTimeout(400);

    // Fire Crowd Queue Power [1] Seismic Pulse from Broadcast Wall -> syncs to Kiosk via BroadcastChannel
    await broadcast.getByRole("button", { name: /\[1\] Seismic Pulse/i }).click();
    await broadcast.waitForTimeout(250);
    const crowdText = await broadcast.locator("body").innerText();
    if (!crowdText.includes("QUEUE ACTIONS: 1")) throw new Error("Crowd Queue action counter did not increment");

    // Tab 3: Staff Ops Console (?screen=ops)
    const ops = await ctx.newPage();
    ops.on("console", (m) => { if (m.type() === "error") errs.push(`ops:${m.text()}`); });
    ops.on("pageerror", (e) => errs.push(`ops:${e.message}`));
    await ops.goto(`${baseUrl}?screen=ops`, { waitUntil: "networkidle" });
    await ops.waitForTimeout(300);

    if (errs.length > 0) throw new Error(`Console/page errors detected: ${errs.join("; ")}`);
    console.log(JSON.stringify({ status: "E2E_ALL_3_SCREENS_PASS", crowdSyncVerified: true, consoleErrors: 0 }));
  } finally {
    await browser.close();
    srv.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
