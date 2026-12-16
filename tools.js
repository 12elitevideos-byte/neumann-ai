/* Neumann Ai's browser-side tools: the workspace preview, running code, charts, diagrams and zip download.
   Everything the AI writes runs in a sandboxed frame with no network and no access to this page. */
window.NaiTools = (() => {
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ---------- code blocks that name a file ---------- */
const FENCE = /```([\w+-]*)([^\n]*)\n([\s\S]*?)```/g;
function fileName(info) {
  const m = /(?:^|\s)(?:file|filename|path)\s*=\s*["']?([^\s"']+)/i.exec(info); if (!m) return "";
  const n = m[1].replace(/\\/g, "/").replace(/^(\.\/|\/)+/, "");
  return /^[\w\-./ ]{1,80}$/.test(n) && !n.split("/").includes("..") && !["__proto__", "constructor", "prototype"].includes(n) ? n : "";
}
function blocks(text) { const out = []; let m; FENCE.lastIndex = 0; while ((m = FENCE.exec(text))) out.push({ lang: m[1].toLowerCase(), name: fileName(m[2]), code: m[3].replace(/\n$/, "") }); return out; }
/* old file blocks are not sent back to the model in full: the workspace already has the newest copy */
const compact = text => text.replace(FENCE, (all, lang, info, code) => { const n = fileName(info); return n && code.length > 400 ? "[code of " + n + " removed by the website to save memory; the newest copy is in the workspace]" : all; });

/* ---------- preview ---------- */
const CSP = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\' data: blob:; style-src \'unsafe-inline\' data:; img-src data: blob:; media-src data: blob:; font-src data:; connect-src \'none\'; worker-src blob:">';
const dataUrl = js => "data:text/javascript;charset=utf-8," + encodeURIComponent(js);
let three = null;
async function loadThree() {
  if (!three) three = Promise.all(["vendor/three.module.min.js", "vendor/OrbitControls.js"].map(u => fetch(u).then(r => { if (!r.ok) throw new Error(); return r.text(); })))
    .catch(e => { three = null; throw new Error("Couldn't load three.js. Check your connection and try again."); });
  return three;
}
function resolve(from, spec) {
  const parts = from.split("/").slice(0, -1);
  for (const p of spec.split("/")) { if (p === "..") parts.pop(); else if (p !== ".") parts.push(p); }
  return parts.join("/");
}
const isLocal = (files, from, ref) => { if (/^[a-z]+:|^\/\//i.test(ref)) return ""; const n = ref.startsWith("/") ? ref.slice(1) : resolve(from, ref.split(/[?#]/)[0]); return Object.prototype.hasOwnProperty.call(files, n) ? n : ""; };
/* inside modules, imports of other workspace files are renamed so the import map can find them */
const rewire = (files, from, js) => js.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(\.{0,2}\/[^"'\n]+)\2/g, (all, k, q, spec) => { const n = isLocal(files, from, spec); return n ? k + q + "ws:" + n + q : all; });
const safeScript = js => js.replace(/<\/script/gi, "<\\/script");

async function buildDoc(files, entry) {
  let html = files[entry];
  const all = Object.values(files).join("\n"), needThree = /["']three(\/[^"']*)?["']/.test(all);
  const imports = {};
  if (needThree) {
    const [core, orbit] = await loadThree();
    imports["three"] = dataUrl(core);
    imports["three/addons/controls/OrbitControls.js"] = imports["three/examples/jsm/controls/OrbitControls.js"] = dataUrl(orbit);
  }
  for (const [n, c] of Object.entries(files)) {
    if (/\.(m?js)$/i.test(n)) imports["ws:" + n] = dataUrl(rewire(files, n, c));
    else if (/\.json$/i.test(n)) imports["ws:" + n] = dataUrl("export default " + (c.trim() || "null"));
  }
  html = html.replace(/<link\b[^>]*>/gi, tag => {
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag); if (!href || !/stylesheet/i.test(tag)) return tag;
    const n = isLocal(files, entry, href[1]); return n ? "<style>\n" + files[n].replace(/<\/style/gi, "<\\/style") + "\n</style>" : tag;
  });
  html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (tag, attrs, body) => {
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs), mod = /\btype\s*=\s*["']module["']/i.test(attrs);
    if (/\btype\s*=\s*["']importmap["']/i.test(attrs)) return "";                       // ours replaces it
    if (!src) return mod ? "<script" + attrs + ">" + rewire(files, entry, body) + "</script>" : tag;
    const n = isLocal(files, entry, src[1]);
    if (n) return mod ? '<script type="module">import ' + JSON.stringify("ws:" + n) + ";</script>" : "<script>\n" + safeScript(files[n]) + "\n</script>";
    return /three(\.module)?(\.min)?\.js/i.test(src[1]) ? '<script type="module">import * as THREE from "three"; window.THREE = THREE;</script>' : tag;
  });
  const head = CSP + (Object.keys(imports).length ? '<script type="importmap">' + JSON.stringify({ imports }) + "</script>" : "") +
    "<script>addEventListener('error',e=>{const d=document.createElement('div');d.style.cssText='position:fixed;left:0;right:0;bottom:0;z-index:99999;background:#3b0d0d;color:#ffd7d7;font:12px monospace;padding:8px;white-space:pre-wrap';d.textContent='Error: '+(e.message||'something failed to load');(document.body||document.documentElement).appendChild(d)},true)</script>";
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, m => m + head);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, m => m + "<head>" + head + "</head>");
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + head + "</head><body>" + html + "</body></html>";
}
const entryOf = files => files["index.html"] !== undefined ? "index.html" : Object.keys(files).find(n => /\.html?$/i.test(n)) || "";

/* ---------- running JavaScript: a throw-away sandboxed frame with a worker inside, stopped after 5 seconds ---------- */
function run(code) {
  return new Promise(done => {
    const f = document.createElement("iframe"); f.setAttribute("sandbox", "allow-scripts"); f.style.display = "none";
    const boot = `onmessage=e=>{const w=new Worker(URL.createObjectURL(new Blob([
      "const S=v=>{try{return typeof v==='string'?v:v instanceof Error?String(v):JSON.stringify(v)??String(v)}catch(x){return String(v)}};let n=0;"+
      "for(const k of ['log','info','warn','error','table','debug'])console[k]=(...a)=>{if(n++<200)postMessage({line:a.map(S).join(' ').slice(0,500)})};"+
      "onmessage=async e=>{try{const r=await new (Object.getPrototypeOf(async()=>{}).constructor)(e.data)();if(r!==undefined)console.log(r)}catch(x){console.log(String(x))}postMessage({end:1})}"
    ],{type:'text/javascript'})));w.onmessage=m=>parent.postMessage(m.data,'*');w.onerror=m=>{parent.postMessage({line:'Error: '+m.message},'*');parent.postMessage({end:1},'*')};w.postMessage(e.data)}`;
    f.srcdoc = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\' blob:; worker-src blob:; connect-src \'none\'"><script>' + boot + "</script>";
    const lines = []; let timer;
    const finish = note => { clearTimeout(timer); removeEventListener("message", hear); f.remove(); if (note) lines.push(note); done(lines.join("\n").slice(0, 3000) || "(no output)"); };
    const hear = e => { if (e.source !== f.contentWindow || !e.data) return; if (typeof e.data.line === "string" && lines.length < 200) lines.push(e.data.line); if (e.data.end) finish(); };
    addEventListener("message", hear);
    f.onload = () => { f.contentWindow.postMessage(code, "*"); timer = setTimeout(() => finish("(stopped: it ran for more than 5 seconds)"), 5000); };
    document.body.appendChild(f);
  });
}

/* ---------- charts ---------- */
const COLORS = ["#6aa2ff", "#4ade80", "#fbbf24", "#f87171", "#c084fc", "#22d3ee", "#fb923c", "#a3e635"];
function chart(src) {
  let c; try { c = JSON.parse(src); } catch (e) { return ""; }
  const labels = (c.labels || []).slice(0, 40).map(String);
  const series = (c.series || (c.data ? [{ data: c.data }] : [])).slice(0, 8).map(s => ({ name: String(s.name || ""), data: (s.data || []).slice(0, 40).map(v => Number(v) || 0) }));
  if (!labels.length || !series.length) return "";
  const W = 560, H = 300; let body = "", legend = series.length > 1 ? series.map((s, i) => [s.name, COLORS[i]]) : [];
  if (c.type === "pie") {
    const vals = series[0].data.map(v => Math.max(0, v)), sum = vals.reduce((a, b) => a + b, 0); if (!sum) return "";
    let a = -Math.PI / 2; const cx = W / 2, cy = H / 2, r = 125;
    vals.forEach((v, i) => { const b = a + v / sum * Math.PI * 2, big = b - a > Math.PI ? 1 : 0, col = COLORS[i % COLORS.length];
      body += v >= sum ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}"/>` : v ? `<path d="M${cx} ${cy}L${cx + r * Math.cos(a)} ${cy + r * Math.sin(a)}A${r} ${r} 0 ${big} 1 ${cx + r * Math.cos(b)} ${cy + r * Math.sin(b)}Z" fill="${col}"><title>${esc(labels[i] || "")}: ${v}</title></path>` : ""; a = b; });
    legend = labels.slice(0, vals.length).map((l, i) => [l + " (" + Math.round(vals[i] / sum * 100) + "%)", COLORS[i % COLORS.length]]);
  } else {
    const all = series.flatMap(s => s.data), lo = Math.min(0, ...all), hi = Math.max(0, ...all) || 1, span = hi - lo || 1;
    const L = 52, R = 10, T = 14, B = 34, pw = W - L - R, ph = H - T - B, y = v => T + ph - (v - lo) / span * ph, step = pw / labels.length;
    for (let i = 0; i <= 4; i++) { const v = lo + span * i / 4; body += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#222"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${+v.toPrecision(3)}</text>`; }
    labels.forEach((l, i) => { if (labels.length <= 12 || i % Math.ceil(labels.length / 12) === 0) body += `<text x="${L + step * (i + .5)}" y="${H - 12}" text-anchor="middle">${esc(l.slice(0, Math.max(4, Math.floor(step / 7))))}</text>`; });
    series.forEach((s, k) => {
      if (c.type === "line") body += `<polyline fill="none" stroke="${COLORS[k]}" stroke-width="2.5" points="${s.data.map((v, i) => L + step * (i + .5) + "," + y(v)).join(" ")}"/>` + s.data.map((v, i) => `<circle cx="${L + step * (i + .5)}" cy="${y(v)}" r="3.5" fill="${COLORS[k]}"><title>${v}</title></circle>`).join("");
      else { const bw = step * .72 / series.length; body += s.data.map((v, i) => `<rect x="${L + step * i + step * .14 + bw * k}" y="${Math.min(y(v), y(0))}" width="${Math.max(1, bw - 2)}" height="${Math.abs(y(v) - y(0))}" rx="3" fill="${COLORS[series.length > 1 ? k : 0]}"><title>${esc(labels[i] || "")}: ${v}</title></rect>`).join(""); }
    });
  }
  return '<figure class="chart">' + (c.title ? "<figcaption>" + esc(c.title) + "</figcaption>" : "") + `<svg viewBox="0 0 ${W} ${H}" role="img">${body}</svg>` +
    (legend.length ? '<div class="legend">' + legend.map(([n, col]) => `<span><i style="background:${col}"></i>${esc(n)}</span>`).join("") + "</div>" : "") + "</figure>";
}

/* ---------- flow diagrams from "A -> B: label" lines ---------- */
function diagram(src) {
  const nodes = [], edges = [], id = name => { let i = nodes.indexOf(name); if (i < 0) i = nodes.push(name) - 1; return i; };
  for (const line of src.split("\n").slice(0, 60)) {
    const m = /^\s*(.+?)\s*-+>\s*([^:]+?)\s*(?::\s*(.*))?$/.exec(line); if (!m) continue;
    edges.push({ a: id(m[1].slice(0, 40)), b: id(m[2].slice(0, 40)), label: (m[3] || "").slice(0, 30) });
  }
  if (!edges.length || nodes.length > 30) return "";
  const rank = nodes.map(() => 0), back = new Set(), state = nodes.map(() => 0);
  const walk = n => { state[n] = 1; edges.forEach((e, i) => { if (e.a !== n) return; if (state[e.b] === 1) back.add(i); else if (!state[e.b]) walk(e.b); }); state[n] = 2; };
  nodes.forEach((_, i) => { if (!state[i]) walk(i); });
  for (let k = 0; k < nodes.length; k++) edges.forEach((e, i) => { if (!back.has(i) && e.a !== e.b) rank[e.b] = Math.max(rank[e.b], rank[e.a] + 1); });
  const rows = []; nodes.forEach((_, i) => (rows[rank[i]] = rows[rank[i]] || []).push(i));
  const BW = 150, BH = 42, GX = 28, GY = 56, width = Math.max(...rows.map(r => r ? r.length : 0)) * (BW + GX) + 60, height = rows.length * (BH + GY) - GY + 24, pos = [];
  rows.forEach((r, y) => (r || []).forEach((n, x) => { pos[n] = { x: (width - r.length * (BW + GX) + GX) / 2 + x * (BW + GX), y: 12 + y * (BH + GY) }; }));
  let s = '<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#6aa2ff"/></marker></defs>';
  edges.forEach((e, i) => {
    const a = pos[e.a], b = pos[e.b]; let d, lx, ly;
    if (back.has(i) || rank[e.b] <= rank[e.a]) { const x = Math.max(a.x, b.x) + BW + 22; d = `M${a.x + BW} ${a.y + BH / 2}C${x} ${a.y + BH / 2} ${x} ${b.y + BH / 2} ${b.x + BW + 2} ${b.y + BH / 2}`; lx = x - 6; ly = (a.y + b.y) / 2 + BH / 2; }
    else { const x1 = a.x + BW / 2, y1 = a.y + BH, x2 = b.x + BW / 2, y2 = b.y - 2; d = `M${x1} ${y1}C${x1} ${y1 + GY / 2} ${x2} ${y2 - GY / 2} ${x2} ${y2}`; lx = (x1 + x2) / 2; ly = (y1 + y2) / 2; }
    s += `<path d="${d}" fill="none" stroke="#6aa2ff" stroke-width="1.6" marker-end="url(#ah)"/>` + (e.label ? `<text class="el" x="${lx}" y="${ly + 3}" text-anchor="middle">${esc(e.label)}</text>` : "");
  });
  nodes.forEach((n, i) => { const p = pos[i]; s += `<rect x="${p.x}" y="${p.y}" width="${BW}" height="${BH}" rx="10" fill="#10131a" stroke="#2c3550"/><text class="nl" x="${p.x + BW / 2}" y="${p.y + BH / 2 + 4}" text-anchor="middle">${esc(n.length > 22 ? n.slice(0, 21) + "…" : n)}<title>${esc(n)}</title></text>`; });
  return `<figure class="chart diag"><svg viewBox="0 0 ${width} ${height}" style="max-width:${width}px">${s}</svg></figure>`;
}

/* ---------- zip (stored, no compression) ---------- */
function crc(b) { let c = ~0; for (let i = 0; i < b.length; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; }
function zip(files) {
  const enc = new TextEncoder(), parts = [], dir = []; let off = 0, dirLen = 0;
  const rec = (sig, fields, tail) => { const size = 4 + fields.reduce((a, f) => a + f[0], 0) + tail.length, b = new Uint8Array(size), v = new DataView(b.buffer); v.setUint32(0, sig, true); let p = 4; for (const [n, x] of fields) { n === 2 ? v.setUint16(p, x, true) : v.setUint32(p, x, true); p += n; } b.set(tail, p); return b; };
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), d = enc.encode(text), c = crc(d);
    const common = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x21], [4, c], [4, d.length], [4, d.length], [2, n.length], [2, 0]];
    const local = rec(0x04034b50, common, n); parts.push(local, d);
    const central = rec(0x02014b50, [[2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, off]], n); dir.push(central); dirLen += central.length; off += local.length + d.length;
  }
  const count = dir.length;
  return new Blob([...parts, ...dir, rec(0x06054b50, [[2, 0], [2, 0], [2, count], [2, count], [4, dirLen], [4, off], [2, 0]], new Uint8Array(0))], { type: "application/zip" });
}

return { esc, blocks, fileName, compact, buildDoc, entryOf, run, chart, diagram, zip };
})();
