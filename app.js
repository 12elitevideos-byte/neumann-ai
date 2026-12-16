/* Neumann Ai website. Plain JavaScript, no libraries. Talks only to the host address in config.js. */
(() => {
const API = ((window.NEUMANN_AI || {}).api || "").replace(/\/$/, "");
const $ = s => document.querySelector(s);
const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const SKIP = { "ngrok-skip-browser-warning": "1" };      // lets the tunnel hand our requests straight through

let token = localStorage.getItem("nai_token") || "", user = localStorage.getItem("nai_user") || "";
let chats = [], cur = null, busy = false, ctrl = null, mode = "login", status = null, effort = localStorage.getItem("nai_effort") || "low";

/* ---------- small helpers ---------- */
function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), 2600); }
const key = () => "nai_chats_" + user;
function save() { try { localStorage.setItem(key(), JSON.stringify(chats.slice(0, 30), (k, v) => k === "el" ? undefined : v)); } catch (e) { chats = chats.slice(0, 10); } }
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
  const n = $("#authNote"); n.classList.toggle("hidden", m === "login");
  n.textContent = "Pick any username (no email needed). There is no password reset, so remember it. Don't share anything private in chats. Chats are saved only in your browser.";
}
$("#tabLogin").onclick = () => setMode("login"); $("#tabSignup").onclick = () => setMode("signup");
$("#authForm").onsubmit = async e => {
  e.preventDefault(); const b = $("#authGo"); b.disabled = true; $("#authErr").textContent = "";
  try {
    const d = await api(mode === "login" ? "/api/login" : "/api/signup", { username: $("#uName").value, password: $("#uPass").value });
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
  cur = null; renderSide(); renderMsgs(); $("#acctBtn").textContent = user.slice(0, 1); setEff(); greeting(); ping(); refreshMe();
}
function greeting() { $("#greet").textContent = "Chat, learn, and build little games, right in your browser."; }
function newChat() { cur = null; renderSide(); renderMsgs(); closeSide(); $("#inp").focus(); }
function renderSide() {
  const r = $("#recents"); r.innerHTML = "";
  for (const c of chats) {
    const d = document.createElement("div"); d.className = "ci" + (c === cur ? " on" : ""); d.innerHTML = "<span></span><button title='Delete' aria-label='Delete'>&times;</button>";
    d.firstChild.textContent = c.title || "New chat";
    d.onclick = () => { if (busy) return; cur = c; renderSide(); renderMsgs(); closeSide(); };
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
    const on = h.ok && h.model, p = $("#pill");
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
function codeBlock(lang, code) {
  const web = /^(html?|)$/i.test(lang) && /<(!doctype|html|body|script|canvas)/i.test(code);
  return '<div class="code"><div class="chead"><span>' + esc(lang || "code") + '</span><span class="sp"></span>' +
    (web ? '<button class="pbtn" data-act="play">&#9654; Play</button><button data-act="dl">Download</button>' : "") + '<button data-act="copy">Copy</button></div><pre><code>' + esc(code) + "</code></pre></div>";
}
function md(src) {
  const re = /```([\w+-]*)[^\n]*\n([\s\S]*?)(?:```|$)/g; let out = "", last = 0, m;
  while ((m = re.exec(src))) { out += para(src.slice(last, m.index)) + codeBlock(m[1], m[2].replace(/\n$/, "")); last = re.lastIndex; if (!m[0].length) break; }
  return out + para(src.slice(last));
}

/* ---------- messages ---------- */
function msgHtml(m) {
  if (m.role === "user") return "";
  let h = "";
  if (m.think) h += '<details class="think"><summary>Thinking</summary><div>' + esc(m.think) + "</div></details>";
  if (m.content) h += md(m.content);
  else if (m.err) h += "";
  else if (m.queue) h += '<div class="wait"><i></i>You are number ' + m.queue + " in line...</div>";
  else if (!m.think) h += '<div class="wait"><i></i>Thinking...</div>';
  if (m.cut) h += '<div class="cut">The reply was cut off. Say "continue" and it will carry on.</div>';
  if (m.err) h += '<div class="merr">' + esc(m.err) + "</div>";
  return h;
}
function renderMsgs() {
  const box = $("#msgs"); box.innerHTML = ""; const list = cur ? cur.messages : [];
  $("#main").classList.toggle("home", list.length === 0); grow();
  for (const m of list) {
    const d = document.createElement("div"); d.className = "m " + (m.role === "user" ? "u" : "a");
    if (m.role === "user") d.textContent = m.content; else d.innerHTML = msgHtml(m);
    m.el = d; box.appendChild(d);
  }
  scrollEnd(true);
}
let rafOn = false;
function paint(m) { if (rafOn) return; rafOn = true; requestAnimationFrame(() => { rafOn = false; const open = m.el.querySelector(".think[open]"); m.el.innerHTML = msgHtml(m); if (open) { const t = m.el.querySelector(".think"); if (t) t.open = true; } scrollEnd(); }); }
function scrollEnd(force) { const s = $("#scroll"); if (force || s.scrollHeight - s.scrollTop - s.clientHeight < 160) s.scrollTop = s.scrollHeight; }

$("#msgs").addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return; const code = b.closest(".code").querySelector("code").textContent;
  if (b.dataset.act === "copy") { navigator.clipboard.writeText(code).then(() => toast("Copied"), () => toast("Couldn't copy")); }
  if (b.dataset.act === "play") play(code);
  if (b.dataset.act === "dl") { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([code], { type: "text/html" })); a.download = "neumann-ai-game.html"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
});

/* ---------- playing a game: a sandboxed box with no network and no access to this page, your login or your chats ---------- */
const CSP = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\'; style-src \'unsafe-inline\'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src \'none\'; worker-src blob:">';
function gameDoc(c) {
  if (/<head[^>]*>/i.test(c)) return c.replace(/<head[^>]*>/i, m => m + CSP);
  if (/<html[^>]*>/i.test(c)) return c.replace(/<html[^>]*>/i, m => m + "<head>" + CSP + "</head>");
  return "<!doctype html><html><head>" + CSP + '<meta name="viewport" content="width=device-width,initial-scale=1"></head><body>' + c + "</body></html>";
}
function play(code) { $("#frame").srcdoc = gameDoc(code); $("#play").classList.remove("hidden"); $("#app").classList.add("playing"); closeSide(); }
$("#pClose").onclick = () => { $("#frame").srcdoc = ""; $("#play").classList.add("hidden"); $("#app").classList.remove("playing"); };
$("#pFull").onclick = () => { const f = $("#frame"); (f.requestFullscreen || f.webkitRequestFullscreen || (() => toast("Fullscreen isn't available here"))).call(f); };

/* ---------- sending ---------- */
const ARROW = $("#send").innerHTML, STOP = '<svg viewBox="0 0 24 24" width="16" height="16"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>';
function setBusy(b) { busy = b; const s = $("#send"); s.classList.toggle("stop", b); s.innerHTML = b ? STOP : ARROW; s.disabled = false; $("#inp").disabled = false; if (!b) tick(); }
async function send(text) {
  text = text.trim(); if (busy || !text) return;
  if (status && status.blocked) { tick(); return; }
  if (!cur) { cur = { id: Date.now(), title: "", messages: [] }; chats.unshift(cur); }
  if (!cur.title) cur.title = text.slice(0, 40);
  cur.messages.push({ role: "user", content: text }); const a = { role: "assistant", content: "", think: "" }; cur.messages.push(a);
  $("#inp").value = ""; grow(); setBusy(true); renderSide(); renderMsgs();
  const history = cur.messages.slice(0, -1).filter(m => m.content).map(m => ({ role: m.role, content: m.content }));
  ctrl = new AbortController();
  try {
    let r;
    try { r = await fetch(API + "/api/chat", { method: "POST", signal: ctrl.signal, headers: hdr(true), body: JSON.stringify({ messages: history, effort }) }); }
    catch (e) { if (e.name === "AbortError") throw e; throw new Error("Neumann Ai is unavailable right now. Please try again in a bit."); }
    if (!r.ok) { const d = await r.json().catch(() => ({})); if (r.status === 401) { logout(true); return; } if (d.status) setUsage(d.status); throw new Error(d.error || "Something went wrong."); }
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { done, value } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const blk = buf.slice(0, i); buf = buf.slice(i + 2); if (!blk.startsWith("data:")) continue; let ev; try { ev = JSON.parse(blk.slice(5)); } catch (e) { continue; }
        if (ev.type === "queue") a.queue = ev.position;
        else if (ev.type === "think") { a.queue = 0; a.think += ev.text; }
        else if (ev.type === "text") { a.queue = 0; a.content += ev.text; }
        else if (ev.type === "cut") a.cut = true;
        else if (ev.type === "error") a.err = ev.error;
        else if (ev.type === "usage") setUsage(ev.status);
        if (ev.type !== "usage" && ev.type !== "done") paint(a);
      }
    }
  } catch (e) { if (e.name !== "AbortError") a.err = e.message; else a.stopped = true; }
  finally {
    a.queue = 0; if (!a.content && !a.think && !a.err) a.err = a.stopped ? "Stopped." : "No reply. Try again.";
    if (a.el) a.el.innerHTML = msgHtml(a); save(); ctrl = null; setBusy(false); refreshMe(); scrollEnd();
  }
}
function stop() { if (ctrl) ctrl.abort(); }
$("#send").onclick = () => busy ? stop() : send($("#inp").value);
$("#inp").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!busy) send($("#inp").value); } });
function grow() { const t = $("#inp"); t.style.height = "auto"; t.style.height = Math.min(190, t.scrollHeight) + "px"; }
$("#inp").addEventListener("input", grow);
$("#newchat2").onclick = () => $("#newchat").click();
document.querySelectorAll(".chip").forEach(c => c.onclick = () => send(c.dataset.p || c.textContent));

/* ---------- start ---------- */
setMode("login");
if (token && user) { enter(); } else { $("#auth").classList.remove("hidden"); ping(); }
})();
