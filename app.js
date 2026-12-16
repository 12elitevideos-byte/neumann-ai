/* Neumann Ai website. Plain JavaScript, no libraries. Talks only to the host address in config.js. */
(() => {
const API = ((window.NEUMANN_AI || {}).api || "").replace(/\/$/, "");
const $ = s => document.querySelector(s);
const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const SKIP = { "ngrok-skip-browser-warning": "1" };      // lets the tunnel hand our requests straight through

const T = window.NaiTools;
let webOn = localStorage.getItem("nai_web") !== "off";
let token = localStorage.getItem("nai_token") || "", user = localStorage.getItem("nai_user") || "";
let vision = false, pend = { images: [], files: [] };
let chats = [], cur = null, busy = false, ctrl = null, mode = "login", status = null, effort = localStorage.getItem("nai_effort") || "low";

/* ---------- small helpers ---------- */
function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), 2600); }
const key = () => "nai_chats_" + user;
function save() { try { localStorage.setItem(key(), JSON.stringify(chats.slice(0, 30), (k, v) => k === "el" ? undefined : k === "images" ? undefined : v)); } catch (e) { chats = chats.slice(0, 10); try { localStorage.setItem(key(), JSON.stringify(chats, (k, v) => k === "el" || k === "images" || k === "think" ? undefined : v)); } catch (e2) {} } }
function hdr(json) { const h = { ...SKIP }; if (json) h["Content-Type"] = "application/json"; if (token) h.Authorization = "Bearer " + token; return h; }
async function api(path, body) {
  let r;
  try { r = await fetch(API + path, { method: body ? "POST" : "GET", headers: hdr(!!body), body: body ? JSON.stringify(body) : undefined }); }
  catch (e) { throw new Error("Neumann Ai is unavailable right now. Please try again in a bit."); }
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && token && path !== "/api/login") { logout(true); throw new Error("Please log in again."); }
  if (!r.ok) { const e = new Error(d.error || "Something went wrong."); e.data = d; throw e; }
  return d;
}
const fmtTime = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? h + "h " + m + "m" : Math.max(1, m) + "m"; };
const fmtN = n => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(n);

/* ---------- sign in / create account ---------- */
function setMode(m) {
  mode = m; $("#tabLogin").classList.toggle("on", m === "login"); $("#tabSignup").classList.toggle("on", m === "signup");
  $("#authGo").textContent = m === "login" ? "Log in" : "Create account"; $("#uPass").autocomplete = m === "login" ? "current-password" : "new-password"; $("#authErr").textContent = "";
  $("#agreeRow").classList.toggle("hidden", m === "login");
  const n = $("#authNote"); n.classList.toggle("hidden", m === "login");
  n.textContent = "Pick any username (no email needed). There is no password reset, so remember it. Don't share anything private in chats. Chats are saved only in your browser.";
}
$("#tabLogin").onclick = () => setMode("login"); $("#tabSignup").onclick = () => setMode("signup");
$("#authForm").onsubmit = async e => {
  e.preventDefault(); const b = $("#authGo"); b.disabled = true; $("#authErr").textContent = "";
  try {
    if (mode === "signup" && !$("#agree").checked) throw new Error("Please tick the box to agree to the Terms of Service.");
    const d = await api(mode === "login" ? "/api/login" : "/api/signup", mode === "login" ? { username: $("#uName").value, password: $("#uPass").value } : { username: $("#uName").value, password: $("#uPass").value, agree: true });
    token = d.token; user = d.user; localStorage.setItem("nai_token", token); localStorage.setItem("nai_user", user); $("#uPass").value = ""; enter();
  } catch (err) { $("#authErr").textContent = err.message; }
  b.disabled = false;
};
function logout(quiet) {
  if (!quiet && token) fetch(API + "/api/logout", { method: "POST", headers: hdr() }).catch(() => {});
  if (ctrl) ctrl.abort(); $("#acctMenu").classList.add("hidden");
  token = ""; localStorage.removeItem("nai_token"); $("#app").classList.add("hidden"); $("#play").classList.add("hidden"); $("#app").classList.remove("playing"); $("#auth").classList.remove("hidden"); ping();
}
$("#logout").onclick = () => logout(false);

/* ---------- the app ---------- */
async function enter() {
  $("#auth").classList.add("hidden"); $("#app").classList.remove("hidden"); $("#whoName").textContent = user;
  try { chats = JSON.parse(localStorage.getItem(key()) || "[]"); } catch (e) { chats = []; }
  cur = null; renderSide(); renderMsgs(); $("#acctBtn").textContent = user.slice(0, 1); setEff(); drawWeb(); drawMem(); closePanel(); greeting(); ping(); refreshMe();
}
function greeting() { $("#greet").textContent = "Ask anything, search the web, or build games and 3D worlds right here."; }
function newChat() { cur = null; closePanel(); renderSide(); renderMsgs(); closeSide(); $("#inp").focus(); }
function renderSide() {
  const r = $("#recents"); r.innerHTML = "";
  for (const c of chats) {
    const d = document.createElement("div"); d.className = "ci" + (c === cur ? " on" : ""); d.innerHTML = "<span></span><button title='Delete' aria-label='Delete'>&times;</button>";
    d.firstChild.textContent = c.title || "New chat";
    d.onclick = () => { if (busy) return; cur = c; closePanel(); renderSide(); renderMsgs(); closeSide(); };
    d.lastChild.onclick = ev => { ev.stopPropagation(); if (busy) return; chats = chats.filter(x => x !== c); if (cur === c) cur = null; save(); renderSide(); renderMsgs(); };
    r.appendChild(d);
  }
}
$("#newchat").onclick = () => { if (!busy) newChat(); };
function openSide() { $("#side").classList.add("open"); $("#scrim").classList.remove("hidden"); }
function closeSide() { $("#side").classList.remove("open"); $("#scrim").classList.add("hidden"); }
$("#menu").onclick = () => $("#side").classList.contains("open") ? closeSide() : openSide();
$("#scrim").onclick = closeSide;
function setEff() { document.querySelectorAll("#effSeg button").forEach(x => x.classList.toggle("on", x.dataset.v === effort)); const L = { off: "Instant", low: "Low", med: "Med", high: "High" }; $("#thinkTag").textContent = L[effort] || "Low"; }
$("#modelBtn").onclick = e => { e.stopPropagation(); $("#modelMenu").classList.toggle("hidden"); };
document.addEventListener("click", e => { if (!e.target.closest("#modelMenu")) $("#modelMenu").classList.add("hidden"); });
$("#effSeg").onclick = e => { const o = e.target.closest("[data-v]"); if (!o) return; effort = o.dataset.v; localStorage.setItem("nai_effort", effort); setEff(); $("#modelMenu").classList.add("hidden"); };
$("#acctBtn").onclick = e => { e.stopPropagation(); $("#acctMenu").classList.toggle("hidden"); };
document.addEventListener("click", e => { if (!e.target.closest("#acctMenu")) $("#acctMenu").classList.add("hidden"); });

/* ---------- usage and host status ---------- */
function setUsage(s) {
  status = s; if (!s) return;
  if (s.needs_terms) showTerms(); else hideTerms();
  $("#uPct").textContent = s.percent + "%"; const bar = $("#uBar"); bar.style.width = s.percent + "%"; bar.classList.toggle("hot", s.percent >= 85);
  tick();
}
function tick() {
  const s = status; if (!s) return;
  const left = s.resets_at ? s.resets_at - Date.now() / 1000 : null;
  if (left !== null && left <= 0) { status = { ...s, used: 0, percent: 0, resets_at: null, blocked: false }; return setUsage(status); }
  $("#mReset").textContent = left === null ? "Your " + s.window_hours + "-hour window starts with your next message." : "Resets in " + fmtTime(left);
  const w = $("#blocked"); w.classList.toggle("hidden", !(s.blocked || s.percent >= 85));
  if (s.blocked) w.textContent = "You've used all of this " + s.window_hours + "-hour window. You can chat again in " + fmtTime(left || 0) + ".";
  else if (s.percent >= 85) w.textContent = "You've used " + s.percent + "% of this " + s.window_hours + "-hour window. It resets in " + fmtTime(left || 0) + ".";
  $("#send").disabled = !busy && s.blocked;
}
async function refreshMe() { try { setUsage(await api("/api/me")); } catch (e) {} }
async function ping() {
  try {
    const h = await (await fetch(API + "/api/health", { headers: SKIP })).json();
    vision = !!h.vision; $("#webBtn").classList.toggle("hidden", !h.tools); const on = h.ok && h.model, p = $("#pill");
    p.className = "pill " + (on ? "ok" : "off"); $("#pillTxt").textContent = on ? (h.waiting ? "Online · " + h.waiting + " waiting" : "Online") : "Offline";
    $("#health").textContent = on ? (h.signups ? "" : "Sign-ups are full right now.") : "Neumann Ai is offline right now. Please try again later.";
  } catch (e) { $("#pill").className = "pill off"; $("#pillTxt").textContent = "Offline"; $("#health").textContent = "Neumann Ai is offline right now. Please try again later."; }
}
setInterval(() => { if (token) ping(); else if (!$("#auth").classList.contains("hidden")) ping(); }, 30000);
setInterval(tick, 20000);

/* ---------- markdown (small and safe: everything is escaped first) ---------- */
function fmt(s) { return s.replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>"); }
function para(t) {
  if (!t.trim()) return "";
  let html = "", list = null, p = []; const flush = () => { if (p.length) { html += "<p>" + fmt(p.join("<br>")) + "</p>"; p = []; } }, close = () => { if (list) { html += "</" + list + ">"; list = null; } };
  for (const l of esc(t).split("\n")) {
    let m;
    if (!l.trim()) { flush(); close(); continue; }
    if ((m = l.match(/^#{1,4}\s+(.*)/))) { flush(); close(); html += "<h4>" + fmt(m[1]) + "</h4>"; continue; }
    if ((m = l.match(/^\s*[-*]\s+(.*)/))) { flush(); if (list !== "ul") { close(); html += "<ul>"; list = "ul"; } html += "<li>" + fmt(m[1]) + "</li>"; continue; }
    if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { flush(); if (list !== "ol") { close(); html += "<ol>"; list = "ol"; } html += "<li>" + fmt(m[1]) + "</li>"; continue; }
    close(); p.push(l);
  }
  flush(); close(); return html;
}
function codeBlock(lang, code, name) {
  const web = name ? /\.html?$/i.test(name) : /^(html?|)$/i.test(lang) && /<(!doctype|html|body|script|canvas)/i.test(code);
  return '<div class="code"><div class="chead"><span>' + esc(name || lang || "code") + '</span><span class="sp"></span>' +
    (web && !name ? '<button class="pbtn" data-act="play">&#9654; Play</button><button data-act="dl">Download</button>' : "") + '<button data-act="copy">Copy</button></div><pre><code>' + esc(code) + "</code></pre></div>";
}
function md(src, m) {
  const re = /```([\w+-]*)([^\n]*)\n([\s\S]*?)(```|$)/g; let out = "", last = 0, x, runs = 0;
  while ((x = re.exec(src))) {
    const lang = x[1].toLowerCase(), code = x[3].replace(/\n$/, ""), closed = !!x[4], name = T.fileName(x[2]);
    out += para(src.slice(last, x.index)); last = re.lastIndex;
    let html = "";
    if (closed && !name && lang === "chart") html = T.chart(code);
    else if (closed && !name && lang === "diagram") html = T.diagram(code);
    else if (closed && !name && lang === "memory") html = '<div class="memo">&#128190; Remembered: ' + esc(code.split("\n").filter(l => l.trim()).join(" \u00b7 ").slice(0, 300)) + "</div>";
    out += html || codeBlock(x[1], code, name);
    if (closed && !name && lang === "run") { const r = m && m.runs && m.runs[runs]; runs++; if (r !== undefined) out += '<div class="runout"><b>Output</b><pre>' + esc(r) + "</pre></div>"; }
    if (!x[0].length) break;
  }
  return out + para(src.slice(last));
}
const TOOL_WORDS = { web_search: ["Searching the web for", "Searched the web for"], read_page: ["Reading", "Read"], calculate: ["Calculating", "Calculated"] };
function toolHtml(t) {
  const w = TOOL_WORDS[t.name] || ["Using", "Used"];
  const links = (t.sources || []).filter(s => /^https?:\/\//i.test(s.url)).map(s => '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(s.title.slice(0, 70)) + "</a>").join("");
  return '<div class="tool' + (t.done ? "" : " busy") + '"><span>' + (t.done ? (t.ok === false ? "Couldn\'t finish: " : "") + w[1] : w[0]) + " <b>" + esc(t.arg) + "</b></span>" + (links ? '<div class="src">' + links + "</div>" : "") + "</div>";
}

/* ---------- messages ---------- */
function msgHtml(m) {
  if (m.role === "user") return "";
  let h = "";
  if (m.think) h += '<details class="think"><summary>Thinking</summary><div>' + esc(m.think) + "</div></details>";
  if (m.tools) h += m.tools.map(toolHtml).join("");
  if (m.content) h += md(m.content, m);
  else if (m.err) h += "";
  else if (m.queue) h += '<div class="wait"><i></i>You are number ' + m.queue + " in line...</div>";
  else if (!m.think && !m.tools) h += '<div class="wait"><i></i>Thinking...</div>';
  if (m.cut) h += '<div class="cut">The reply was cut off. Say "continue" and it will carry on.</div>';
  if (m.err) h += '<div class="merr">' + esc(m.err) + "</div>";
  if (m.wrote && m.wrote.length) h += '<button class="wsopen" data-act="ws">&#128193; Open workspace <span>' + esc(m.wrote.join(", ").slice(0, 90)) + "</span></button>";
  return h;
}
function userBubble(d, m) {
  d.textContent = m.content || "";
  const imgs = m.images || [], n = m.imgN || imgs.length, files = m.files || [];
  if (!n && !files.length) return;
  const row = document.createElement("div"); row.className = "att";
  imgs.forEach(src => { const i = document.createElement("img"); i.src = src; i.alt = "attached picture"; row.appendChild(i); });
  if (!imgs.length) for (let k = 0; k < n; k++) { const c = document.createElement("span"); c.className = "fchip"; c.textContent = "Picture"; row.appendChild(c); }
  files.forEach(f => { const c = document.createElement("span"); c.className = "fchip"; c.textContent = f.name; row.appendChild(c); });
  d.appendChild(row);
}
function renderMsgs() {
  const box = $("#msgs"); box.innerHTML = ""; const list = cur ? cur.messages : [];
  $("#main").classList.toggle("home", list.length === 0); grow();
  for (const m of list) {
    const d = document.createElement("div"); d.className = "m " + (m.role === "user" ? "u" : "a");
    if (m.role === "user") userBubble(d, m); else d.innerHTML = msgHtml(m);
    m.el = d; box.appendChild(d);
  }
  wsButton(); scrollEnd(true);
}
let rafOn = false;
/* Re-drawing a streaming reply must not undo what the reader is doing: keep every code box and the thinking box scrolled where they left it
   (or following the newest line if they were at the bottom), and only pull the page down if they haven't scrolled up. */
function innerScrollers(el) { return [...el.querySelectorAll(".code pre, details.think div")]; }
function paint(m) {
  if (rafOn) return; rafOn = true;
  requestAnimationFrame(() => {
    rafOn = false;
    if (Date.now() < holdUntil) { setTimeout(() => paint(m), 90); return; }   // the reader is scrolling right now: don't swap the page under their finger
    const open = m.el.querySelector(".think[open]");
    const saved = innerScrollers(m.el).map(p => ({ t: p.scrollTop, l: p.scrollLeft, end: p.scrollHeight - p.scrollTop - p.clientHeight < 24 }));
    m.el.innerHTML = msgHtml(m);
    if (open) { const t = m.el.querySelector(".think"); if (t) t.open = true; }
    innerScrollers(m.el).forEach((p, i) => { const s = saved[i]; if (!s) { p.scrollTop = p.scrollHeight; return; } p.scrollLeft = s.l; p.scrollTop = s.end ? p.scrollHeight : s.t; });
    scrollEnd();
  });
}
let holdUntil = 0;
const hold = ms => { holdUntil = Date.now() + ms; };
/* Scrolling over a code box: the box scrolls while it can, and as soon as it can't (or the reader scrolls the other way) the chat scrolls instead. */
$("#scroll").addEventListener("wheel", e => {
  hold(260);
  const p = e.target.closest && e.target.closest(".code pre, details.think div"); if (!p) return;
  let dy = e.deltaY; if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= p.clientHeight;
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  const up = p.scrollTop > 0, down = p.scrollTop + p.clientHeight < p.scrollHeight - 1;
  if ((dy < 0 && up) || (dy > 0 && down)) return;
  e.preventDefault(); $("#scroll").scrollTop += dy;
}, { passive: false });
["touchstart", "touchmove"].forEach(t => $("#scroll").addEventListener(t, () => hold(400), { passive: true }));
$("#scroll").addEventListener("touchend", () => hold(350), { passive: true });
let stick = true;
$("#scroll").addEventListener("scroll", () => { const s = $("#scroll"); stick = s.scrollHeight - s.scrollTop - s.clientHeight < 90; }, { passive: true });
function scrollEnd(force) { const s = $("#scroll"); if (force) stick = true; if (stick) s.scrollTop = s.scrollHeight; }

$("#msgs").addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return; if (b.dataset.act === "ws") { openWorkspace(); return; }
  const code = b.closest(".code").querySelector("code").textContent;
  if (b.dataset.act === "copy") { navigator.clipboard.writeText(code).then(() => toast("Copied"), () => toast("Couldn't copy")); }
  if (b.dataset.act === "play") play(code);
  if (b.dataset.act === "dl") { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([code], { type: "text/html" })); a.download = "neumann-ai-game.html"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
});

/* ---------- playing a game: a sandboxed box with no network and no access to this page, your login or your chats ---------- */
let panelDoc = null, panelFile = "";
async function show(files, entry) {
  $("#play").classList.remove("hidden"); $("#app").classList.add("playing"); closeSide();
  try { panelDoc = await T.buildDoc(files, entry); $("#frame").srcdoc = panelDoc; }
  catch (e) { toast(e.message || "Couldn't build the preview."); }
}
function setTab(t) {
  const files = t === "files"; $("#frame").classList.toggle("hidden", files); $("#filesView").classList.toggle("hidden", !files);
  document.querySelectorAll("#pTabs button").forEach(b => b.classList.toggle("on", b.dataset.t === t));
}
function drawFiles() {
  const f = (cur && cur.files) || {}, names = Object.keys(f).sort(), list = $("#fList"); list.innerHTML = "";
  if (!(panelFile in f)) panelFile = T.entryOf(f) || names[0] || "";
  names.forEach(n => { const b = document.createElement("button"); b.textContent = n; b.className = n === panelFile ? "on" : ""; b.onclick = () => { panelFile = n; drawFiles(); }; list.appendChild(b); });
  $("#fCode").textContent = f[panelFile] || "";
}
function openWorkspace() {
  const f = (cur && cur.files) || {}; if (!Object.keys(f).length) return;
  $("#play").classList.add("ws"); drawFiles(); const entry = T.entryOf(f);
  if (entry) { setTab("preview"); show(f, entry); } else { setTab("files"); $("#play").classList.remove("hidden"); $("#app").classList.add("playing"); closeSide(); }
}
function play(code) { $("#play").classList.remove("ws"); setTab("preview"); show({ "index.html": code }, "index.html"); }
function closePanel() { $("#frame").srcdoc = ""; panelDoc = null; $("#play").classList.add("hidden"); $("#app").classList.remove("playing"); }
function wsButton() { $("#wsBtn").classList.toggle("hidden", !(cur && cur.files && Object.keys(cur.files).length)); }
$("#pClose").onclick = closePanel;
$("#wsBtn").onclick = () => $("#play").classList.contains("hidden") ? openWorkspace() : closePanel();
$("#pTabs").onclick = e => { const b = e.target.closest("[data-t]"); if (!b) return; if (b.dataset.t === "preview") openWorkspace(); else { drawFiles(); setTab("files"); } };
$("#pReload").onclick = () => { if (panelDoc) $("#frame").srcdoc = panelDoc; };
$("#pZip").onclick = () => { const f = cur && cur.files; if (!f) return; const a = document.createElement("a"); a.href = URL.createObjectURL(T.zip(f)); a.download = "neumann-workspace.zip"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
$("#pFull").onclick = () => { const f = $("#frame"); (f.requestFullscreen || f.webkitRequestFullscreen || (() => toast("Fullscreen isn't available here"))).call(f); };

/* ---------- memory: a few facts kept in this browser ---------- */
const memKey = () => "nai_mem_" + user;
function memories() { try { const a = JSON.parse(localStorage.getItem(memKey()) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function drawMem() {
  const m = memories(), box = $("#memList"); $("#memN").textContent = m.length; box.innerHTML = "";
  if (!m.length) { box.textContent = "Nothing saved. Ask it to remember something."; return; }
  m.forEach((t, i) => { const d = document.createElement("div"); d.innerHTML = "<span></span><button aria-label='Forget'>&times;</button>"; d.firstChild.textContent = t; d.lastChild.onclick = ev => { ev.stopPropagation(); const a = memories(); a.splice(i, 1); localStorage.setItem(memKey(), JSON.stringify(a)); drawMem(); }; box.appendChild(d); });
}
function remember(lines) {
  const a = memories(); for (const l of lines) { const t = l.replace(/^\s*[-*]\s*/, "").trim().slice(0, 200); if (t && !a.includes(t)) a.push(t); }
  try { localStorage.setItem(memKey(), JSON.stringify(a.slice(-30))); } catch (e) {} drawMem();
}

/* ---------- web search switch ---------- */
function drawWeb() { $("#webBtn").classList.toggle("on", webOn); $("#webBtn").setAttribute("aria-pressed", webOn); }
$("#webBtn").onclick = () => { webOn = !webOn; localStorage.setItem("nai_web", webOn ? "on" : "off"); drawWeb(); toast(webOn ? "Web search is on" : "Web search is off"); };

/* ---------- what happens once a reply is complete ---------- */
function workspaceText(files) {
  const names = Object.keys(files || {}); if (!names.length) return "";
  let room = 38000, out = "Files: " + names.join(", ");
  for (const n of names) { const block = "\n\n=== " + n + " ===\n" + files[n]; if (block.length <= room) { out += block; room -= block.length; } else out += "\n\n=== " + n + " === (too long to include)"; }
  return out;
}
async function finishReply(a, chat) {
  const found = T.blocks(a.content), wrote = [];
  for (const b of found) {
    if (b.name) { chat.files = chat.files || {}; if (b.code.length <= 200000 && (Object.keys(chat.files).length < 40 || b.name in chat.files)) { chat.files[b.name] = b.code; wrote.push(b.name); } }
    else if (b.lang === "memory") remember(b.code.split("\n"));
  }
  if (wrote.length) a.wrote = [...new Set(wrote)];
  const runs = found.filter(b => !b.name && b.lang === "run");
  if (runs.length) { a.runs = []; for (const b of runs.slice(0, 3)) a.runs.push(await T.run(b.code)); }
  if (a.wrote && chat === cur && T.entryOf(chat.files) && window.innerWidth > 900) openWorkspace();
}

/* ---------- sending ---------- */
const ARROW = $("#send").innerHTML, STOP = '<svg viewBox="0 0 24 24" width="16" height="16"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>';
function setBusy(b) { busy = b; const s = $("#send"); s.classList.toggle("stop", b); s.innerHTML = b ? STOP : ARROW; s.disabled = false; $("#inp").disabled = false; if (!b) tick(); }
const withFiles = m => (m.content || "") + (m.files || []).map(f => "\n\n[Attached file: " + f.name + "]\n```\n" + f.text + "\n```").join("");
async function send(text) {
  text = text.trim(); const at = pend; if (busy || (!text && !at.images.length && !at.files.length)) return;
  if (status && status.blocked) { tick(); return; }
  if (!cur) { cur = { id: Date.now(), title: "", messages: [] }; chats.unshift(cur); }
  if (!cur.title) cur.title = (text || (at.files[0] && at.files[0].name) || "Picture").slice(0, 40);
  cur.messages.push({ role: "user", content: text, images: at.images, imgN: at.images.length, files: at.files }); const a = { role: "assistant", content: "", think: "" }; cur.messages.push(a);
  pend = { images: [], files: [] }; drawTray();
  $("#inp").value = ""; grow(); setBusy(true); renderSide(); renderMsgs();
  const chat = cur; let ran = "";
  const history = cur.messages.slice(0, -1).filter(m => m.content || (m.images && m.images.length) || (m.files && m.files.length)).map(m => {
    let content = m.role === "user" ? withFiles(m) : T.compact(m.content);
    if (m.role === "user" && ran) { content = "[Output of the code you ran]\n" + ran + "\n\n" + content; ran = ""; }
    if (m.role !== "user" && m.runs) ran = m.runs.join("\n---\n").slice(0, 3000);
    return { role: m.role, content, images: m.images || [] };
  });
  ctrl = new AbortController();
  try {
    let r;
    try { r = await fetch(API + "/api/chat", { method: "POST", signal: ctrl.signal, headers: hdr(true), body: JSON.stringify({ messages: history, effort, web: webOn, workspace: workspaceText(chat.files), memory: memories().join("\n") }) }); }
    catch (e) { if (e.name === "AbortError") throw e; throw new Error("Neumann Ai is unavailable right now. Please try again in a bit."); }
    if (!r.ok) { const d = await r.json().catch(() => ({})); if (r.status === 401) { logout(true); return; } if (d.code === "terms") { showTerms(); throw new Error(d.error); } if (d.status) setUsage(d.status); throw new Error(d.error || "Something went wrong."); }
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { done, value } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const blk = buf.slice(0, i); buf = buf.slice(i + 2); if (!blk.startsWith("data:")) continue; let ev; try { ev = JSON.parse(blk.slice(5)); } catch (e) { continue; }
        if (ev.type === "queue") a.queue = ev.position;
        else if (ev.type === "think") { a.queue = 0; a.think += ev.text; }
        else if (ev.type === "text") { a.queue = 0; a.content += ev.text; }
        else if (ev.type === "tool") { a.queue = 0; (a.tools = a.tools || []).push({ name: ev.name, arg: ev.arg }); if (a.content) a.content += "\n\n"; }
        else if (ev.type === "tool_done") { const t = a.tools && a.tools[a.tools.length - 1]; if (t) { t.done = true; t.ok = ev.ok; t.sources = ev.sources; } }
        else if (ev.type === "cut") a.cut = true;
        else if (ev.type === "error") a.err = ev.error;
        else if (ev.type === "usage") setUsage(ev.status);
        if (ev.type !== "usage" && ev.type !== "done") paint(a);
      }
    }
  } catch (e) { if (e.name !== "AbortError") a.err = e.message; else a.stopped = true; }
  finally {
    a.queue = 0; if (!a.content && !a.think && !a.err) a.err = a.stopped ? "Stopped." : "No reply. Try again.";
    (a.tools || []).forEach(t => { if (!t.done) { t.done = true; t.ok = false; } });
    if (!a.stopped) try { await finishReply(a, chat); } catch (e) {}
    if (a.el) { const sv = innerScrollers(a.el).map(p => ({ t: p.scrollTop, end: p.scrollHeight - p.scrollTop - p.clientHeight < 24 })); a.el.innerHTML = msgHtml(a); innerScrollers(a.el).forEach((p, i) => { const s = sv[i]; if (s) p.scrollTop = s.end ? p.scrollHeight : s.t; }); } save(); ctrl = null; setBusy(false); wsButton(); refreshMe(); scrollEnd();
  }
}
function stop() { if (ctrl) ctrl.abort(); }
$("#send").onclick = () => busy ? stop() : send($("#inp").value);
$("#inp").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!busy) send($("#inp").value); } });
function grow() { const t = $("#inp"); t.style.height = "auto"; t.style.height = Math.min(190, t.scrollHeight) + "px"; }
$("#inp").addEventListener("input", grow);
document.querySelectorAll(".chip").forEach(c => c.onclick = () => send(c.dataset.p || c.textContent));

/* ---------- attaching pictures and small files (paste, drag in, or the + button) ---------- */
const MAX_IMG = 3, MAX_FILES = 3, MAX_FILE_CHARS = 40000;
const TEXT_EXT = /\.(txt|md|csv|json|js|ts|py|html?|css|java|c|h|cpp|cs|go|rs|rb|php|sh|bat|xml|ya?ml|ini|log|sql|svg)$/i;
function drawTray() {
  const t = $("#tray"); t.innerHTML = ""; t.classList.toggle("hidden", !pend.images.length && !pend.files.length);
  pend.images.forEach((src, i) => { const w = document.createElement("div"); w.className = "thumb"; w.innerHTML = '<img alt="picture"><button aria-label="Remove">&times;</button>'; w.firstChild.src = src; w.lastChild.onclick = () => { pend.images.splice(i, 1); drawTray(); }; t.appendChild(w); });
  pend.files.forEach((f, i) => { const w = document.createElement("div"); w.className = "fchip rm"; w.innerHTML = "<span></span><button aria-label='Remove'>&times;</button>"; w.firstChild.textContent = f.name; w.lastChild.onclick = () => { pend.files.splice(i, 1); drawTray(); }; t.appendChild(w); });
}
function shrink(file) {                       // makes a smaller copy of the picture so it uploads fast
  return new Promise((ok, bad) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => { const k = Math.min(1, 1280 / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL("image/jpeg", 0.85)); };
    im.onerror = () => { URL.revokeObjectURL(url); bad(new Error("bad")); }; im.src = url;
  });
}
async function addFiles(list) {
  for (const f of list) {
    if (f.type && f.type.startsWith("image/")) {
      if (!vision) { toast("Pictures aren't available right now."); continue; }
      if (pend.images.length >= MAX_IMG) { toast("Up to " + MAX_IMG + " pictures per message."); continue; }
      try { pend.images.push(await shrink(f)); } catch (e) { toast("Couldn't read that picture."); }
    } else if (TEXT_EXT.test(f.name) || (f.type || "").startsWith("text/")) {
      if (pend.files.length >= MAX_FILES) { toast("Up to " + MAX_FILES + " files per message."); continue; }
      if (f.size > 200000) { toast(f.name + " is too big. Small text files only."); continue; }
      let txt = await f.text(); if (txt.includes("\u0000")) { toast(f.name + " isn't a text file."); continue; }
      if (txt.length > MAX_FILE_CHARS) { txt = txt.slice(0, MAX_FILE_CHARS) + "\n...(cut off: file too long)"; toast(f.name + " was long, so only the start is sent."); }
      pend.files.push({ name: f.name.slice(0, 60), text: txt });
    } else toast("I can read pictures and plain text files, not " + (f.name.split(".").pop() || "that type") + ".");
  }
  drawTray();
}
$("#attach").onclick = () => $("#fileIn").click();
$("#fileIn").onchange = e => { addFiles([...e.target.files]); e.target.value = ""; };
$("#inp").addEventListener("paste", e => { const fs = [...(e.clipboardData ? e.clipboardData.files : [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } });
const cb = document.querySelector(".cbox");
["dragenter", "dragover"].forEach(n => cb.addEventListener(n, e => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { e.preventDefault(); cb.classList.add("drop"); } }));
["dragleave", "drop"].forEach(n => cb.addEventListener(n, () => cb.classList.remove("drop")));
cb.addEventListener("drop", e => { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); addFiles([...e.dataTransfer.files]); } });

/* ---------- start ---------- */
setMode("login");
if (token && user) { enter(); } else { $("#auth").classList.remove("hidden"); ping(); }
/* ---------- agree again when the Terms or Privacy Policy change ---------- */
function showTerms() { const g = $("#termsGate"); if (!g.classList.contains("hidden")) return; $("#tgAgree").checked = false; $("#tgGo").disabled = true; $("#tgErr").textContent = ""; g.classList.remove("hidden"); }
function hideTerms() { $("#termsGate").classList.add("hidden"); }
$("#tgAgree").onchange = () => { $("#tgGo").disabled = !$("#tgAgree").checked; };
$("#tgGo").onclick = async () => {
  const b = $("#tgGo"); b.disabled = true; $("#tgErr").textContent = "";
  try { await api("/api/agree", { agree: true }); hideTerms(); refreshMe(); toast("Thanks, you're all set"); }
  catch (e) { $("#tgErr").textContent = e.message; b.disabled = !$("#tgAgree").checked; }
};
$("#tgOut").onclick = () => { hideTerms(); logout(false); };
})();
