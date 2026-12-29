/**
 * SIGNAL ZERO — Zero-Dependency Single-File Offline Booth Bundler
 * Inlines dist/assets/*.js and dist/assets/*.css into a single self-contained
 * `dist/signal-zero-offline.html` file that runs via double-click (`file://`) on any
 * convention laptop with zero Node, zero local server, and zero Wi-Fi!
 */
import fs from "node:fs";
import path from "node:path";

const distDir = path.resolve("dist");
const indexPath = path.join(distDir, "index.html");
if (!fs.existsSync(indexPath)) {
  throw new Error("dist/index.html not found — run `npm run build` first.");
}

let html = fs.readFileSync(indexPath, "utf8");

// Inline stylesheet tags
html = html.replace(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"[^>]*>/g, (match, href) => {
  const rel = href.replace(/^\.?\//, "");
  const cssPath = path.join(distDir, rel);
  if (!fs.existsSync(cssPath)) return match;
  const css = fs.readFileSync(cssPath, "utf8");
  return `<style>\n${css}\n</style>`;
});

// Inline module script tags (safe </script> escape)
html = html.replace(/<script[^>]+type="module"[^>]+src="([^"]+)"[^>]*><\/script>/g, (match, src) => {
  const rel = src.replace(/^\.?\//, "");
  const jsPath = path.join(distDir, rel);
  if (!fs.existsSync(jsPath)) return match;
  const js = fs.readFileSync(jsPath, "utf8").replace(/<\/script>/gi, "<\\/script>");
  return `<script type="module">\n${js}\n</script>`;
});

const outPath = path.join(distDir, "signal-zero-offline.html");
fs.writeFileSync(outPath, html, "utf8");
const kb = (fs.statSync(outPath).size / 1024).toFixed(1);
console.log(JSON.stringify({ status: "SINGLEFILE_OFFLINE_BUILT", file: outPath, sizeKB: Number(kb) }));
