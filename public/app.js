// Steady — seizure log for families. Held Legacy LLC.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { TYPE_GROUPS, MEDS, SYMPTOMS, TRIGGERS, isSeizure, isMigraine, parseSpeech, localInput } from "./parse.js";

const CFG = window.STEADY_CONFIG || {};
const VERSION = "0.11.1";

const S = {
  view: "loading",       // loading | setup | signin | sent | app | account
  email: "", user: null,
  people: [], events: [], personId: null,
  form: null, timerStart: null, timerDone: null, saving: false,
  notice: "", confirmDel: null, adding: false, busy: false,
  listening: false, heard: "", confirmAccountDelete: false,
  quick: null, quickToSave: false, quickConfirmDiscard: false, fromQuick: false, quickStale: false, quickEditDur: false, quickOpen: false
};
let sb = null, tick = null, rec = null;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;

// ---------- helpers ----------
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => (n < 10 ? "0" : "") + n;
const fmtDur = (s) => { if (s == null || s === "") return ""; s = Math.round(s); const m = Math.floor(s / 60), r = s % 60; return m ? m + "m " + pad(r) + "s" : r + "s"; };
const fmtWhen = (iso) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const daysAgo = (iso) => { const d = (Date.now() - new Date(iso).getTime()) / 86400000; if (d < 1) return "today"; const n = Math.floor(d); return n === 1 ? "1 day ago" : n + " days ago"; };
const person = () => S.people.find((p) => p.id === S.personId) || null;
const eventsFor = (pid) => S.events.filter((e) => e.person_id === pid);
const newForm = () => ({ person_id: S.personId, when: localInput(new Date()), type: "", min: "", sec: "", med: "None", med_name: "", med_time: "", pain_level: "", symptoms: [], triggers: [], notes: "" });
const SELECT_COLS = "id,person_id,started_at,type,duration_sec,med,med_name,med_time,pain_level,symptoms,triggers,notes";
const icon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="vertical-align:-3px;margin-right:6px"><rect x="9" y="3" width="6" height="11" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0M12 18v3"></path></svg>';

function setNotice(msg) { S.notice = msg; render(); }

// ---------- quick timer (works without signing in; kept only on this device) ----------
const QKEY = "steady_quick";
const SEEN = ["Shaking or convulsing", "Stiffening", "Jerking or twitching", "Staring / not responding", "Eyes or head turned", "Blinking or lip smacking", "Fell", "Breathing changes", "Lips or face turning blue", "Injury"];
function loadQuick() { try { const q = JSON.parse(localStorage.getItem(QKEY) || "null"); return q && q.start ? q : null; } catch (e) { return null; } }
function saveQuick() { try { if (S.quick) localStorage.setItem(QKEY, JSON.stringify(S.quick)); else localStorage.removeItem(QKEY); } catch (e) {} }
function clearQuick() { S.quick = null; S.quickToSave = false; S.quickConfirmDiscard = false; S.quickStale = false; S.quickEditDur = false; saveQuick(); }
function quickSecs() { const q = S.quick; if (!q) return 0; if (q.end && q.dur != null) return q.dur; return Math.floor(((q.end || Date.now()) - q.start) / 1000); }
// If someone comes back to a timer that has been running a long time, ask instead of assuming.
function agoText(secs) { const m = Math.round(secs / 60); if (m < 60) return m + " minutes ago"; const h = Math.round(m / 6) / 10; return "about " + h + (h === 1 ? " hour" : " hours") + " ago"; }
const quickUnknown = (q) => q.endedLate && !q.dur;
// A timer left running is stopped after 2 hours. "Keep timing" only holds the question off for 10 minutes.
const QMAX = 2 * 60 * 60 * 1000, QASK = 10 * 60 * 1000;
function autoEndOld() {
  const q = S.quick;
  if (!q || q.end || Date.now() - q.start < QMAX) return false;
  q.end = Date.now(); q.endedLate = true; q.dur = 0; q.autoEnded = true; delete q.staleOk;
  S.quickStale = false; S.quickEditDur = true; saveQuick(); stopQuickTick();
  return true;
}
function checkStale() {
  const q = S.quick;
  if (!q || q.end) return;
  if (autoEndOld()) { render(); return; }
  const since = typeof q.staleOk === "number" ? q.staleOk : q.start;
  if (Date.now() - since > QASK && !S.quickStale) { S.quickStale = true; render(); }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkStale(); });
function quickNotes(q) {
  const parts = [];
  if (q.seen && q.seen.length) parts.push("Seen: " + q.seen.join(", ") + ".");
  if (q.notes && q.notes.trim()) parts.push(q.notes.trim());
  parts.push("(Timed with Steady's quick timer.)");
  return parts.join("\n");
}
// Turn a finished (or still running) quick timer into a filled-in event form after sign-in.
function adoptQuick() {
  const q = S.quick; if (!q || !S.people.length) return false;
  S.form = newForm();
  S.form.when = localInput(new Date(q.start));
  if (q.end && quickUnknown(q)) { S.timerStart = null; S.timerDone = null; }
  else if (q.end) { const t = quickSecs(); S.form.min = String(Math.floor(t / 60)); S.form.sec = String(t % 60); S.timerDone = t; S.timerStart = null; }
  else { S.timerStart = q.start; S.timerDone = null; startTick(); }
  if ((q.seen || []).indexOf("Injury") >= 0) S.form.symptoms.push("Injury");
  S.form.notes = quickNotes(q);
  S.fromQuick = true; S.quickToSave = false;
  S.notice = "Your timed event is filled in. Choose who it was for and the type, then tap Save event.";
  return true;
}
function quickBanner(signedIn) {
  const q = S.quick; if (!q || !q.end) return "";
  const when = new Date(q.start).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const len = quickUnknown(q) ? "" : " (" + fmtDur(quickSecs()) + ")";
  let h = '<div class="qbanner" role="status"><b>You have an unsaved timer</b> from ' + esc(when) + esc(len) + ".";
  h += S.quickConfirmDiscard
    ? ' <span>Discard it for good?</span><div class="row"><button class="danger-btn" data-act="qdiscard">Yes, discard it</button><button class="ghost" data-act="qkeep">Keep it</button></div>'
    : '<div class="row"><button class="primary" data-act="' + (signedIn ? "qadopt" : "qview") + '">' + (signedIn ? "Add it to the log" : "View or save it") + '</button><button class="ghost" data-act="qaskdiscard">Discard</button></div>' + (signedIn ? "" : '<small>Starting a new timer replaces it.</small>');
  return h + "</div>";
}
function quick911(secs) {
  const long = secs >= 300;
  return '<div class="q911' + (long ? " long" : "") + '" role="note"><b>' + (long ? "It’s been over 5 minutes." : "Call 911 if:") + "</b>" + (long ? " If this is a convulsive seizure, call 911 now, or follow your care plan." : "") +
    '<ul><li>A convulsive seizure lasts more than 5 minutes</li><li>It’s their first seizure</li><li>Seizures happen back to back</li><li>They have trouble breathing, are hurt, or it happened in water</li></ul><small>Or follow your care plan. Steady doesn’t contact anyone for you.</small></div>';
}
function quickView() {
  const q = S.quick, running = !q.end, secs = quickSecs();
  let h = '<div class="card quick">';
  if (running && S.quickStale) {
    h += '<div class="qstale" role="alert"><b>Is this still going?</b> This timer started at ' + esc(new Date(q.start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })) + ", " + esc(agoText(secs)) + "." +
      '<div class="row"><button class="primary" data-act="qstill">Yes, keep timing</button><button class="ghost" data-act="qended">No, it already ended</button></div>' +
      '<button class="link" data-act="qrestart">Start a new timer instead</button></div>';
  }
  h += '<div class="qhead"><div><div class="clock qclock">' + (!running && quickUnknown(q) ? "—" : fmtDur(secs)) + '</div><small style="color:var(--muted)" aria-live="polite">' +
    (running ? "Timing since " + esc(new Date(q.start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })) + ". Tap Stop when it ends. It keeps running if you leave this screen." : (quickUnknown(q) ? "Stopped. Enter about how long it lasted below. Started " + esc(new Date(q.start).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })) + "." : "Stopped. It lasted " + esc(fmtDur(secs)) + ", starting " + esc(new Date(q.start).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })) + ".")) +
    "</small></div>" + (running ? '<button class="primary qstop" data-act="qstop">Stop timer</button>' : "") + "</div>";
  if (!running && q.autoEnded) h += '<div class="qstale" role="status">This timer was still running after 2 hours, so Steady stopped it. If it was a real seizure, enter about how long it lasted. If not, you can discard it.</div>';
  if (!running) {
    if (S.quickEditDur) {
      const t = quickSecs();
      h += '<div class="qdur"><label>' + (q.endedLate ? "About how long did it last?" : "How long did it last?") + '</label><div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center"><input aria-label="Minutes" inputmode="numeric" data-q="min" placeholder="0" value="' + (quickUnknown(q) ? "" : Math.floor(t / 60)) + '"><span>min</span><input aria-label="Seconds" inputmode="numeric" data-q="sec" placeholder="0" value="' + (quickUnknown(q) ? "" : t % 60) + '"><span>sec</span><button class="ghost" data-act="qdurdone">Done</button></div></div>';
    } else h += '<div style="margin:-6px 0 12px"><button class="link" data-act="qfixdur">Fix how long it lasted</button></div>';
    h += '<div class="qsave"><button class="primary big" data-act="qsave">Save this to Steady</button>' +
      '<p class="tag" style="margin:8px 0 0">Right now, this timer is saved only on this phone or computer. Save it to Steady to keep it in your log and share it with the doctor. Or take a screenshot of this page to show them.</p></div>';
  }
  if (running || secs >= 300) h += quick911(secs);
  h += '<fieldset><legend>What are you seeing? <span class="small" style="color:var(--muted);font-weight:400">· optional, tap any</span></legend><div class="chips">';
  SEEN.forEach((t) => { h += '<button type="button" class="chip" data-act="qseen" data-t="' + esc(t) + '" aria-pressed="' + ((q.seen || []).indexOf(t) >= 0) + '">' + esc(t) + "</button>"; });
  h += '</div></fieldset><div style="margin-top:12px"><label for="q-notes">Quick notes <span class="small" style="color:var(--muted);font-weight:400">· optional</span></label><textarea id="q-notes" maxlength="2000" placeholder="Anything you want to remember">' + esc(q.notes || "") + "</textarea></div>";
  if (!running) {
    h += '<div class="row"><button class="ghost" data-act="qrestart">Start a new timer</button></div>';
    h += S.quickConfirmDiscard
      ? '<div class="row"><button class="danger-btn" data-act="qdiscard">Yes, discard it</button><button class="ghost" data-act="qkeep">Keep it</button></div>'
      : '<div><button class="link" data-act="qaskdiscard">Discard</button></div>';
  }
  h += "</div>";
  // Always-visible controls so Stop (or Save) is one tap away while scrolling through taps and notes.
  h += running ? stickyBar('<span class="clock qbarclock" aria-hidden="true">' + fmtDur(secs) + '</span><button class="primary" data-act="qstop">Stop timer</button>')
    : (S.quickEditDur ? "" : stickyBar('<button class="primary" data-act="qsave">Save this to Steady</button>'));
  return h;
}
function stickyBar(inner) { return '<div class="stickybar" role="region" aria-label="Timer controls">' + inner + "</div>"; }
function friendly(err, what) {
  console.error(err);
  if (!navigator.onLine) return "You're offline, so the " + what + " wasn't saved. Try again when you're connected.";
  return "Couldn't save the " + what + ". Please try again.";
}

// ---------- rendering ----------
function header() {
  return '<nav class="sitenav" aria-label="Steady"><a class="navbrand" href="/">Steady</a><div class="navlinks"><a href="/" aria-current="page">Home</a><a href="/about.html">About</a><a href="/roadmap.html">Roadmap</a><a href="/seizure-types.html">Seizure types</a><a href="/printables.html">Free printables</a><a href="/community.html">Community</a><a class="navsupport" href="/support.html">Support</a></div><details class="navmenu"><summary>Menu</summary><div class="navdrop"><a href="/" aria-current="page">Home</a><a href="/about.html">About</a><a href="/roadmap.html">Roadmap</a><a href="/seizure-types.html">Seizure types</a><a href="/printables.html">Free printables</a><a href="/community.html">Community</a><a class="navsupport" href="/support.html">Support</a></div></details></nav>' + '<header class="brand"><div><div class="brandrow"><h1 class="wordmark">Steady</h1><span class="earlyproto">Early prototype</span></div>' +
    '<div class="subtitle">A seizure logging app</div></div>' +
    (S.user ? '<div class="topbar"><button class="ghost small" data-act="account">Account</button></div>' : "") +
    "</header>";
}
function footer() {
  return '<footer class="foot"><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a>' +
    (CFG.supportEmail ? '<a href="mailto:' + esc(CFG.supportEmail) + '">Contact</a>' : "") + "<a href=\"https://www.facebook.com/profile.php?id=61597222685145\" target=\"_blank\" rel=\"noopener\">Facebook</a><a href=\"/releases.html\">Release notes (v" + VERSION + ")</a><span class=\"tag\">© Held Legacy LLC</span></footer>" +
    '<p class="tag" style="margin-top:12px">Steady is a personal seizure log. Entries are not monitored in real time, and logging an event does not notify your care team or emergency services. Steady doesn’t diagnose or give medical advice, but a clear record of what happened can help your care team with diagnosis and treatment. Call 911 if it’s someone’s first seizure, a convulsive seizure lasts over 5 minutes, seizures happen back to back, or there’s trouble breathing, or follow your care plan.</p>';
}

function render() {
  const app = document.getElementById("app");
  let h = header();
  if (S.user) h += '<div class="proto" role="note"><b>Prototype.</b> Steady is an early test version being tried by a small group of families. Features may change or break, so export a CSV of anything important. It is not a medical device, entries are not monitored in real time, and logging an event does not notify your care team or emergency services.</div>';
  if (S.notice) h += '<div class="notice" role="status">' + esc(S.notice) + "</div>";

  if (S.view === "loading") { app.innerHTML = h + '<p class="empty">Opening Steady…</p>'; return; }
  if (S.view === "setup") { app.innerHTML = h + '<div class="card"><h2>Almost there</h2><p class="empty">Add your Supabase project URL and key to <b>config.js</b>, then reload.</p></div>'; return; }

  if ((S.view === "signin" || S.view === "sent") && S.quick && !S.quickToSave && (!S.quick.end || S.quickOpen)) {
    app.innerHTML = h + quickView() + footer(); return;
  }
  if (S.view === "signin" || S.view === "sent") {
    if (S.quickToSave && S.quick) h += '<div class="notice" role="status">Your timed event (' + esc(fmtDur(quickSecs())) + ') is kept on this device. Sign in or create a free account to save it to your log. <button class="link" data-act="qback">Back to the timer</button></div>';
    h += '<div class="card center">';
    if (S.view === "sent") {
      h += '<h2>Check your email</h2>' + (S.linkFailed ? '<p class="warnline">That sign-in link didn’t work here. This often happens when the email opens in a different app or browser. Enter the code from the email instead.</p>' : "") +
        (S.email ? '<p>We sent a sign-in code to <b>' + esc(S.email) + '</b>.</p>' : "") +
        '<form id="otp" class="otpform"><label for="otpcode">Enter the 8-digit code from the email</label><input id="otpcode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="10" placeholder="12345678"' + (S.busy ? " disabled" : "") + '>' +
        (S.email ? "" : '<label for="otpemail" style="margin-top:10px">Your email</label><input id="otpemail" type="email" autocomplete="email" required>') +
        '<div class="row"><button class="primary" type="submit"' + (S.busy ? " disabled" : "") + '>Sign in</button></div></form>' +
        '<p class="tag" style="margin-top:14px">The email also has a sign-in link, which works best on the same phone or computer and in the same browser you used here. Can’t find the email? Check spam. It comes from signin@mail.heldlegacy.com.</p><button class="link" data-act="back">Send a new email</button>';
    } else {
      h = h.replace('<div class="card center">', (S.quickToSave ? "" : '<div class="card quickstart"><h2>Seizure happening now?</h2><p class="qwith">We’re here with you.</p><button class="primary big" data-act="qstart">Start timer</button><p class="tag" style="margin:10px 0 0">No account needed. It times the seizure and keeps quick notes on this phone or computer. Nothing is sent anywhere unless you choose to save it.</p></div>' + quickBanner(false)) + '<div class="center intro"><p>Steady gives people with seizures and their caregivers a quick, quiet way to record what happened while it’s still fresh. The interface is designed to stay simple, with no flashing.</p><p>Steady is for personal recordkeeping. Entries aren’t monitored in real time, and logging an event doesn’t alert your care team or emergency services.</p></div><div class="card center">');
      h += '<h2>Sign in</h2><p class="empty" style="margin:0 0 14px">Enter your email and we’ll send you a sign-in code. No password needed.</p>' +
        '<form id="signin"><label for="email">Email</label><input id="email" type="email" autocomplete="email" required value="' + esc(S.email) + '">' +
        '<p class="tag" style="margin:8px 0 0">Any email works, even a private or alias one (like Apple’s Hide My Email). Steady never needs real names.</p>' +
        '<label class="check"><input type="checkbox" id="signupdates"' + (S.wantUpdates ? " checked" : "") + '> Email me Steady updates (new tools and important changes, a few times a year)</label>' +
        '<div class="row"><button class="primary" type="submit"' + (S.busy ? " disabled" : "") + ">" + (S.busy ? "Sending…" : "Email me a code") + "</button></div></form>" +
        '<p class="tag" style="margin-top:14px">By signing in you agree to the <a href="/terms.html">Terms</a> and <a href="/privacy.html">Privacy Policy</a>.</p>';
    }
    app.innerHTML = h + "</div>" + footer(); return;
  }

  if (S.view === "account") {
    h += '<div class="card"><h2>Account</h2><p>Signed in as <b>' + esc(S.user && S.user.email) + "</b></p>" +
      '<label class="check"><input type="checkbox" id="emailupdates"' + (S.user && S.user.user_metadata && S.user.user_metadata.email_updates ? " checked" : "") + (S.busy ? " disabled" : "") + '> Email me Steady updates</label>' +
      '<p class="tag" style="margin:4px 0 12px">New tools and important changes, a few times a year. Uncheck any time. We’ll still email you about your account and important changes to Steady, as the <a href="/privacy.html">Privacy Policy</a> says.</p>' +
      '<div class="row"><button class="ghost" data-act="home">Back to log</button><button class="ghost" data-act="signout">Sign out</button></div></div>';
    h += '<div class="card"><h2>Delete account</h2><p class="empty">This permanently deletes your account and every event and name you’ve logged. It can’t be undone. Export your CSVs first if you want a copy.</p>';
    h += S.confirmAccountDelete
      ? '<div class="row"><button class="danger-btn" data-act="deleteaccount"' + (S.busy ? " disabled" : "") + '>Yes, delete everything</button><button class="ghost" data-act="canceldelete">Keep my account</button></div>'
      : '<div class="row"><button class="danger-btn" data-act="askdeleteaccount">Delete my account</button></div>';
    app.innerHTML = h + "</div>" + footer(); return;
  }

  // ---- main app ----
  if (!S.people.length) {
    h += '<div class="card"><h2>Who are you tracking?</h2><p class="empty" style="margin:0 0 12px">Add yourself, your child, your partner, or anyone you log for. Nicknames are fine. You can add more later.</p>' +
      '<form id="addfirst" style="display:flex;gap:8px"><label class="sr" for="firstname">Name</label><input id="firstname" maxlength="40" placeholder="Name" required><button class="primary" type="submit"' + (S.busy ? " disabled" : "") + ">Add</button></form></div>";
    app.innerHTML = h + footer(); return;
  }

  const p = person(), list = eventsFor(p.id), cutoff = Date.now() - 30 * 86400000;
  const recent = list.filter((e) => new Date(e.started_at).getTime() >= cutoff);
  const seiz = recent.filter((e) => isSeizure(e.type)).length;
  const conv = recent.filter((e) => /Convulsive/.test(e.type)).length;
  const meds = recent.filter((e) => e.med && e.med !== "None").length;
  const tc = {}; recent.forEach((e) => (e.triggers || []).forEach((t) => { tc[t] = (tc[t] || 0) + 1; }));
  const top = Object.keys(tc).sort((a, b) => tc[b] - tc[a]).slice(0, 3);

  let statsCard = '<div class="card"><h2>' + esc(p.name) + ' · last 30 days</h2><div class="stats">' +
      '<div class="stat"><b>' + seiz + '</b><small>seizures' + (recent.length > seiz ? " · " + recent.length + " events logged" : "") + '</small></div><div class="stat"><b>' + conv + "</b><small>convulsive</small></div>" +
      '<div class="stat"><b>' + meds + '</b><small>times meds given</small></div><div class="stat"><b>' + (list[0] ? esc(daysAgo(list[0].started_at)) : "—") + "</b><small>last event</small></div></div>";
  if (top.length) statsCard += '<p class="small" style="margin:12px 0 0;color:var(--muted)">Most-noted possible triggers: ' + top.map((t) => esc(t) + " (" + tc[t] + ")").join(", ") + "</p>";
  statsCard += "</div>";
  h += '<div class="tabs" role="group" aria-label="Who">';
  S.people.forEach((x) => { h += '<button class="tab" data-act="person" data-id="' + esc(x.id) + '" aria-pressed="' + (x.id === p.id) + '">' + esc(x.name) + "</button>"; });
  h += '<button class="tab" data-act="addperson">+ Add</button></div>';
  if (S.adding) h += '<form id="addperson" class="card" style="display:flex;gap:8px"><label class="sr" for="newname">Name</label><input id="newname" maxlength="40" placeholder="Name" required><button class="primary" type="submit">Add</button><button class="ghost" type="button" data-act="addcancel">Cancel</button></form>';

  if (!S.form) {
    h += quickBanner(true);
    h += '<div class="card"><button class="primary big" data-act="open">Log an event for ' + esc(p.name) + "</button>" +
      '<button class="ghost big" style="margin-top:10px" data-act="openstart">Seizure happening? Start timer now</button>' +
      (SR ? '<div style="margin-top:10px"><button class="ghost big" data-act="openvoice">' + icon + "Speak an update <span class=\"beta\">Beta</span></button><p class=\"tag\" style=\"margin:8px 0 0\">Say what happened, who, how long, any meds, and what might have set it off. Steady fills in the form for you to check.</p><p class=\"tag\" style=\"margin:6px 0 0\"><b>Voice is in beta and still learning.</b> Short phrases work best, like “myoclonic jerks, 10 seconds, no meds.” Always check the form before you save.</p>" + "</div>" : "") + "</div>";
    h += '<p class="tag observer-tip"><b>Even small things count.</b> A blink, a head turn, a few seconds of staring, a sudden strange feeling: if it seemed off, log it. Your notes help the doctor see what you saw. <a href="/seizure-types.html">What to look for</a></p>';
    h += statsCard;
  } else {
    const f = S.form, el = S.timerStart ? Math.floor((Date.now() - S.timerStart) / 1000) : null;
    h += '<div class="card"><div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:center;margin-bottom:12px"><h2 style="margin:0">New event</h2>' +
      (SR && !S.listening ? '<button class="ghost" data-act="mic">' + icon + "Speak it <span class=\"beta\">Beta</span></button>" : "") + "</div>";
    if (S.listening) {
      h += '<div class="timer listening" style="flex-direction:column;align-items:stretch;border:1px solid var(--warn)"><div><b style="color:var(--warn)">● Listening</b> <span class="small" style="color:var(--muted)">Tell me what happened, then tap Done. Voice is still learning: short phrases work best, like “myoclonic jerks, 10 seconds, no meds.”</span></div>' +
        '<div class="heard notes" aria-live="polite" style="min-height:44px">' + esc(S.heard || "") + "</div>" +
        '<div class="row" style="margin-top:4px"><button class="primary" data-act="micdone">Done — fill it in</button><button class="ghost" data-act="miccancel">Cancel</button></div></div>';
    }
    const done = !S.timerStart && S.timerDone != null;
    const tHelp = S.timerStart ? "Timing… tap Stop when it ends." : done ? "Stopped. " + fmtDur(S.timerDone) + " is filled in under Duration below." : "Tap Start when it begins and Stop when it ends. The time fills in Duration below.";
    h += '<div class="timer"><div><div class="clock">' + (el != null ? fmtDur(el) : done ? fmtDur(S.timerDone) : "0s") + '</div><small style="color:var(--muted)" aria-live="polite">' + tHelp + "</small></div>" +
      (S.timerStart ? '<button class="primary" data-act="stop">Stop timer</button>' : '<button class="ghost" data-act="start">' + (done ? "Start over" : "Start timer") + "</button>") + "</div>";
    h += '<div class="grid">' +
      '<div><label for="f-person">Who</label><select id="f-person" data-f="person_id">' + S.people.map((x) => '<option value="' + esc(x.id) + '"' + (x.id === f.person_id ? " selected" : "") + ">" + esc(x.name) + "</option>").join("") + "</select></div>" +
      '<div><label for="f-when">Started</label><input id="f-when" type="datetime-local" data-f="when" value="' + esc(f.when) + '"></div>' +
      '<div><label for="f-type">Type <a href="/seizure-types.html" target="_blank" rel="noopener" style="font-size:13px;margin-left:6px">What do these mean?</a></label><select id="f-type" data-f="type"><option value=""' + (f.type ? "" : " selected") + ">Choose type…</option>" + TYPE_GROUPS.map((g) => '<optgroup label="' + esc(g[0]) + '">' + g[1].map((t) => "<option" + (t === f.type ? " selected" : "") + ">" + esc(t) + "</option>").join("") + "</optgroup>").join("") + "</select></div>" +
      '<div><label>Duration <span class="small" style="color:var(--muted);font-weight:400">' + (done ? "· from the timer" : "(min, sec)") + '</span></label><div style="display:flex;gap:8px"><input aria-label="Minutes" inputmode="numeric" placeholder="min" data-f="min"' + (done ? ' class="fromtimer"' : "") + ' value="' + esc(f.min) + '"><input aria-label="Seconds" inputmode="numeric" placeholder="sec" data-f="sec"' + (done ? ' class="fromtimer"' : "") + ' value="' + esc(f.sec) + '"></div></div>' +
      '<div><label for="f-med">Med given</label><select id="f-med" data-f="med">' + MEDS.map((m) => "<option" + (m === f.med ? " selected" : "") + ">" + m + "</option>").join("") + "</select></div>" +
      '<div><label for="f-medname">Med name (optional)</label><input id="f-medname" maxlength="80" data-f="med_name" value="' + esc(f.med_name) + '"></div>' +
      '<div><label for="f-medtime">Med time</label><input id="f-medtime" type="time" data-f="med_time" value="' + esc(f.med_time) + '"></div></div>';
    h += '<fieldset><legend>Symptoms</legend><div class="chips">';
    SYMPTOMS.forEach((t) => { h += '<button type="button" class="chip" data-act="sym" data-t="' + esc(t) + '" aria-pressed="' + (f.symptoms.indexOf(t) >= 0) + '">' + esc(t) + "</button>"; });
    h += "</div></fieldset>";
    h += '<fieldset><legend>Possible triggers</legend><div class="chips">';
    TRIGGERS.forEach((t) => { h += '<button type="button" class="chip" data-act="trig" data-t="' + esc(t) + '" aria-pressed="' + (f.triggers.indexOf(t) >= 0) + '">' + esc(t) + "</button>"; });
    h += '</div></fieldset><div style="margin-top:14px"><label for="f-notes">Notes (what it looked like, how they were after)</label><textarea id="f-notes" data-f="notes" maxlength="4000">' + esc(f.notes) + '</textarea><div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:8px"><button type="button" class="ghost" data-act="parsenotes">Fill in from notes</button><span class="small" style="color:var(--muted)">Tip: dictate here with your keyboard’s microphone, then tap this.</span></div></div>';
    h += '<p class="tag" style="margin:14px 0 0">Saving this event does not notify your care team or emergency services. Entries are not monitored in real time.</p>';
    h += '<div class="row"><button class="primary" data-act="save"' + (S.saving ? " disabled" : "") + ">" + (S.saving ? "Saving…" : "Save event") + '</button><button class="ghost" data-act="cancel">Cancel</button></div></div>';
    if (S.timerStart) h += stickyBar('<span class="clock barclock" aria-hidden="true">' + fmtDur(el) + '</span><button class="primary" data-act="stop">Stop timer</button>');
    h += statsCard;
  }

  h += '<div class="card"><div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:center;margin-bottom:12px"><h2 style="margin:0">History</h2>' +
    '<div class="topbar"><button class="ghost small" data-act="print">Print report</button><button class="ghost small" data-act="csv">Export CSV</button></div></div>';
  if (!list.length) h += '<p class="empty">No events logged for ' + esc(p.name) + " yet.</p>";
  list.forEach((e) => {
    h += '<div class="entry"><div class="top"><span class="type">' + esc(e.type === "Other" ? "Other (older entry)" : e.type) + (isSeizure(e.type) ? "" : ' <span class="small" style="color:var(--muted);font-weight:400">· not counted as a seizure</span>') + '</span><span class="meta">' + esc(fmtWhen(e.started_at)) + (e.duration_sec != null ? " · " + esc(fmtDur(e.duration_sec)) : "") + "</span></div>";
    if (e.pain_level != null) h += '<span class="pill">Pain ' + esc(e.pain_level) + "/10</span>";
    if (e.med && e.med !== "None") h += '<span class="pill med">' + esc(e.med_name || e.med) + (e.med_time ? " at " + esc(e.med_time) : "") + "</span>";
    (e.symptoms || []).forEach((t) => { h += '<span class="pill">' + esc(t) + "</span>"; });
    (e.triggers || []).forEach((t) => { h += '<span class="pill">' + esc(t) + "</span>"; });
    if (e.notes) h += '<div class="notes">' + esc(e.notes) + "</div>";
    h += S.confirmDel === e.id
      ? '<div><button class="link danger" data-act="del" data-id="' + esc(e.id) + '">Yes, delete this event</button> <button class="link" data-act="nodel">Keep it</button></div>'
      : '<div><button class="link" data-act="askdel" data-id="' + esc(e.id) + '">Delete</button></div>';
    h += "</div>";
  });
  h += "</div>" + footer();
  app.innerHTML = h;
}

// ---------- data ----------
async function loadData() {
  const [pr, ev] = await Promise.all([
    sb.from("people").select("id,name,created_at").order("created_at"),
    sb.from("events").select(SELECT_COLS).order("started_at", { ascending: false }).limit(2000)
  ]);
  if (pr.error || ev.error) { console.error(pr.error || ev.error); setNotice("Couldn’t load your log. Check your connection and reload."); return; }
  S.people = pr.data; S.events = ev.data;
  if (!S.people.some((x) => x.id === S.personId)) S.personId = S.people[0] ? S.people[0].id : null;
  S.view = "app";
  if (S.quick && !S.form && (!S.quick.end || S.quick.wantSave)) adoptQuick();
  render();
}

async function addPerson(name) {
  name = name.trim().slice(0, 40);
  if (!name || S.people.some((x) => x.name.toLowerCase() === name.toLowerCase())) return;
  S.busy = true; render();
  const { data, error } = await sb.from("people").insert({ name }).select("id,name,created_at").single();
  S.busy = false;
  if (error) return setNotice(friendly(error, "name"));
  S.people.push(data); S.personId = data.id; S.adding = false; S.notice = "";
  if (S.quick && !S.form && (!S.quick.end || S.quick.wantSave)) adoptQuick();
  render();
}

async function saveEvent() {
  const f = S.form;
  const m = parseInt(f.min, 10) || 0, s = parseInt(f.sec, 10) || 0;
  const when = new Date(f.when);
  if (!f.type) return setNotice("Please choose a type before saving.");
  if (isNaN(when)) return setNotice("Please check the start date and time.");
  const row = {
    person_id: f.person_id, started_at: when.toISOString(), type: f.type,
    duration_sec: f.min === "" && f.sec === "" ? null : m * 60 + s,
    med: f.med, med_name: f.med !== "None" && f.med_name.trim() ? f.med_name.trim() : null, med_time: f.med_time || null,
    pain_level: f.pain_level === "" ? null : parseInt(f.pain_level, 10), symptoms: f.symptoms.slice(),
    triggers: f.triggers.slice(), notes: f.notes.trim() || null
  };
  stopListening(); stopTick(); S.timerStart = null; S.timerDone = null; S.saving = true; render();
  const { data, error } = await sb.from("events").insert(row).select(SELECT_COLS).single();
  S.saving = false;
  if (error) return setNotice(friendly(error, "event"));
  S.events.push(data); S.events.sort((a, b) => (a.started_at < b.started_at ? 1 : -1));
  if (S.fromQuick) { clearQuick(); S.fromQuick = false; }
  S.personId = data.person_id; S.form = null; S.notice = "Saved."; render();
}

async function deleteEvent(id) {
  const { error } = await sb.from("events").delete().eq("id", id);
  S.confirmDel = null;
  if (error) return setNotice(friendly(error, "deletion"));
  S.events = S.events.filter((e) => e.id !== id); render();
}

// ---------- voice (browser speech recognition, then on-device parsing) ----------
let heardTimer = null, heardBase = "";
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function newRec() {
  const r = new SR();
  r.lang = navigator.language || "en-US";
  // iPhone Safari often returns nothing in continuous mode, so listen in short bursts there and restart
  r.continuous = !IOS; r.interimResults = true;
  r._done = false;
  r.onresult = (ev) => {
    let session = "";
    for (let i = 0; i < ev.results.length; i++) session += (session ? " " : "") + ev.results[i][0].transcript.trim();
    S.heard = (heardBase + " " + session).trim();
    const el = document.querySelector(".heard"); if (el) el.textContent = S.heard;
    clearTimeout(heardTimer); heardTimer = setTimeout(() => { if (S.listening) finishListening(); }, 8000);
  };
  r.onerror = (ev) => {
    if (ev.error === "not-allowed" || ev.error === "service-not-allowed") { S.notice = "Microphone access is blocked for Steady. Allow it in your browser settings, or use your keyboard's microphone in Notes."; r._done = true; S.listening = false; }
    else if (ev.error === "no-speech") { if (!IOS) S.notice = "I didn’t hear anything. Tap Speak it and try again."; }
    else if (ev.error !== "aborted") S.notice = "Voice stopped unexpectedly. Try again, or use your keyboard's microphone in Notes.";
  };
  r.onend = () => {
    const done = r._done; rec = null;
    if (!S.listening) { if (!done) render(); return; }
    if (IOS && !done) { heardBase = S.heard || heardBase; setTimeout(() => { if (S.listening && !rec) { try { rec = newRec(); rec.start(); } catch (e) { applyHeard(); } } }, 150); return; }
    clearTimeout(heardTimer); applyHeard();
  };
  return r;
}
function startListening() {
  if (!SR || S.listening) return;
  try {
    heardBase = ""; S.heard = "";
    rec = newRec(); rec.start(); S.listening = true;
    clearTimeout(heardTimer); heardTimer = setTimeout(() => { if (S.listening) finishListening(); }, IOS ? 20000 : 15000);
  } catch (e) { console.error(e); S.listening = false; S.notice = "Voice isn’t available in this browser. Use your keyboard's microphone in Notes, then tap Fill in from notes."; }
}
function finishListening() {
  clearTimeout(heardTimer);
  if (rec) { rec._done = true; try { rec.stop(); } catch (e) { applyHeard(); } } else applyHeard();
}
function cancelListening() { clearTimeout(heardTimer); S.listening = false; S.heard = ""; heardBase = ""; if (rec) { rec._done = true; try { rec.abort(); } catch (e) {} } }
function stopListening() { if (S.listening) cancelListening(); }
function applyParsed(said, addToNotes) {
  const r = parseSpeech(said, S.people);
  const f = S.form;
  if (r.person_id) f.person_id = r.person_id;
  if (r.type) f.type = r.type;
  if (r.when) f.when = r.when;
  if (r.duration_sec != null) { f.min = String(Math.floor(r.duration_sec / 60)); f.sec = String(r.duration_sec % 60); }
  if (r.med) f.med = r.med;
  if (r.med_name) f.med_name = r.med_name;
  if (r.med_time) f.med_time = r.med_time;
  r.symptoms.forEach((x) => { if (f.symptoms.indexOf(x) < 0) f.symptoms.push(x); });
  r.triggers.forEach((x) => { if (f.triggers.indexOf(x) < 0) f.triggers.push(x); });
  if (addToNotes) f.notes = (f.notes ? f.notes.replace(/\s+$/, "") + "\n" : "") + said;
  const got = Array.from(new Set(r.filled));
  S.notice = got.length ? "Filled in " + got.join(", ") + ". Check everything, then tap Save event." : "I couldn’t pick out the details" + (addToNotes ? ", so I put what you said in Notes" : "") + ". Fill in the rest, then save.";
  if (!f.type) S.notice += " Choose a type before saving.";
}
function applyHeard() {
  S.listening = false; clearTimeout(heardTimer);
  const said = (S.heard || "").trim(); S.heard = ""; heardBase = "";
  if (!said || !S.form) { if (!said) S.notice = S.notice || "I didn’t catch anything. Try again, or tap Notes and use your keyboard's microphone, then tap Fill in from notes."; render(); return; }
  applyParsed(said, true);
  render();
}

// ---------- export / print ----------
function csvCell(v) { v = String(v == null ? "" : v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }
function exportCsv() {
  const p = person(); if (!p) return;
  const rows = [["Person", "Started", "Type", "Duration (sec)", "Symptoms", "Med given", "Med name", "Med time", "Possible triggers", "Notes"]];
  eventsFor(p.id).forEach((e) => rows.push([p.name, localInput(new Date(e.started_at)).replace("T", " "), e.type, e.duration_sec == null ? "" : e.duration_sec, (e.symptoms || []).join("; "), e.med, e.med_name || "", e.med_time || "", (e.triggers || []).join("; "), e.notes || ""]));
  const blob = new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "steady-" + p.name.replace(/[^A-Za-z0-9]+/g, "-") + "-" + localInput(new Date()).slice(0, 10) + ".csv";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function printReport() {
  const p = person(); if (!p) return;
  const since = Date.now() - 90 * 86400000;
  const list = eventsFor(p.id).filter((e) => new Date(e.started_at).getTime() >= since);
  let h = "<h1>Seizure log: " + esc(p.name) + "</h1><div>Last 90 days · printed " + esc(new Date().toLocaleString()) + " · " + list.length + " events</div>";
  h += "<table><thead><tr><th>Started</th><th>Type</th><th>Duration</th><th>Symptoms</th><th>Med</th><th>Possible triggers</th><th>Notes</th></tr></thead><tbody>";
  list.forEach((e) => { h += "<tr><td>" + esc(fmtWhen(e.started_at)) + "</td><td>" + esc(e.type) + "</td><td>" + esc(fmtDur(e.duration_sec)) + "</td><td>" + esc((e.symptoms || []).join(", ")) + "</td><td>" + esc(e.med !== "None" ? (e.med_name || e.med) + (e.med_time ? " at " + e.med_time : "") : "") + "</td><td>" + esc((e.triggers || []).join(", ")) + "</td><td>" + esc(e.notes || "") + "</td></tr>"; });
  h += "</tbody></table><p style=\"margin-top:10pt;font-size:9pt\">Recorded by a family member in Steady. A personal log, not a medical record.</p>";
  document.getElementById("report").innerHTML = h;
  window.print();
}

// ---------- events ----------
function readForm() { if (!S.form) return; document.querySelectorAll("[data-f]").forEach((el) => { S.form[el.getAttribute("data-f")] = el.value; }); }
document.addEventListener("input", (ev) => {
  if (ev.target.id === "q-notes" && S.quick) { S.quick.notes = ev.target.value; saveQuick(); }
  const dq = ev.target.getAttribute && ev.target.getAttribute("data-q");
  if (dq && S.quick) {
    const box = ev.target.closest(".qdur"), m = parseInt(box.querySelector('[data-q="min"]').value, 10) || 0, sc = parseInt(box.querySelector('[data-q="sec"]').value, 10) || 0;
    S.quick.dur = Math.max(0, m * 60 + sc); saveQuick();
    const c = document.querySelector(".qclock"); if (c) c.textContent = fmtDur(S.quick.dur);
  }
});
function onField(ev) { const k = ev.target.getAttribute && ev.target.getAttribute("data-f"); if (k && S.form) { S.form[k] = ev.target.value; if ((k === "min" || k === "sec") && S.timerDone != null) { S.timerDone = null; ev.target.classList.remove("fromtimer"); } } }
document.addEventListener("input", onField);
document.addEventListener("change", onField);
document.addEventListener("change", (ev) => {
  if (ev.target.id === "signupdates") { S.wantUpdates = ev.target.checked; return; }
  if (ev.target.id !== "emailupdates" || !sb) return;
  const on = ev.target.checked; S.busy = true; S.notice = ""; render();
  sb.auth.updateUser({ data: { email_updates: on, email_updates_at: new Date().toISOString() } }).then(({ data, error }) => {
    S.busy = false;
    if (error) { console.error(error); return setNotice("Couldn’t save that. Check your connection and try again."); }
    if (data && data.user) S.user = data.user;
    setNotice(on ? "You’re signed up for Steady updates." : "You won’t get Steady update emails.");
  });
});

document.addEventListener("submit", (ev) => {
  ev.preventDefault();
  const id = ev.target.id;
  if (id === "signin") {
    const email = document.getElementById("email").value.trim();
    if (!email) return;
    S.email = email; S.busy = true; S.notice = ""; render();
    const opts = { emailRedirectTo: location.origin + "/" };
    if (S.wantUpdates) opts.data = { email_updates: true, email_updates_at: new Date().toISOString() };
    sb.auth.signInWithOtp({ email, options: opts }).then(({ error }) => {
      S.busy = false;
      if (error) { console.error(error); return setNotice(/rate/i.test(error.message || "") ? "Too many sign-in emails just now. Wait a minute and try again." : "Couldn’t send the email. Check the address and try again."); }
      S.view = "sent"; render();
    });
  } else if (id === "otp") {
    const token = document.getElementById("otpcode").value.replace(/\D/g, "");
    const em = S.email || (document.getElementById("otpemail") ? document.getElementById("otpemail").value.trim() : "");
    if (!em) return;
    if (token.length < 6) return setNotice("Enter the 8-digit code from your email.");
    S.email = em; S.busy = true; S.notice = ""; render();
    sb.auth.verifyOtp({ email: em, token, type: "email" }).then(({ error }) => {
      S.busy = false;
      if (error) { console.error(error); return setNotice(/expired/i.test(error.message || "") ? "That code has expired or was already used. Tap “Send a new email” to get a new one." : "That code didn’t work. Check the digits and try again."); }
      S.linkFailed = false; S.notice = ""; render();
    });
  } else if (id === "addfirst") addPerson(document.getElementById("firstname").value);
  else if (id === "addperson") addPerson(document.getElementById("newname").value);
});

document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-act]"); if (!b) return;
  const a = b.getAttribute("data-act");
  readForm();
  switch (a) {
    case "back": S.view = "signin"; S.linkFailed = false; S.notice = ""; break;
    case "account": S.view = "account"; S.notice = ""; S.confirmAccountDelete = false; break;
    case "home": S.view = "app"; break;
    case "signout": sb.auth.signOut(); return;
    case "askdeleteaccount": S.confirmAccountDelete = true; break;
    case "canceldelete": S.confirmAccountDelete = false; break;
    case "deleteaccount":
      S.busy = true; render();
      sb.rpc("delete_my_account").then(({ error }) => {
        S.busy = false;
        if (error) { console.error(error); return setNotice("Couldn’t delete your account. Please try again or contact us."); }
        sb.auth.signOut(); S.people = []; S.events = []; S.notice = "Your account and data were deleted.";
      });
      return;
    case "person": S.personId = b.getAttribute("data-id"); if (S.form) S.form.person_id = S.personId; break;
    case "addperson": S.adding = true; render(); { const n = document.getElementById("newname"); if (n) n.focus(); } return;
    case "addcancel": S.adding = false; break;
    case "open": S.notice = ""; S.form = newForm(); break;
    case "openvoice": S.form = newForm(); S.notice = ""; startListening(); break;
    case "mic": S.notice = ""; startListening(); break;
    case "micdone": finishListening(); return;
    case "miccancel": cancelListening(); break;
    case "sym": { const t = b.getAttribute("data-t"), i = S.form.symptoms.indexOf(t); if (i >= 0) S.form.symptoms.splice(i, 1); else S.form.symptoms.push(t); break; }
    case "parsenotes": readForm(); if (S.form && (S.form.notes || "").trim()) { applyParsed(S.form.notes.trim(), false); } else { S.notice = "Type or dictate what happened in Notes first, then tap Fill in from notes."; } break;
    case "cancel": stopListening(); S.form = null; stopTick(); S.timerStart = null; S.timerDone = null; if (S.fromQuick) { S.fromQuick = false; if (S.quick) { S.quick.wantSave = false; saveQuick(); } S.notice = "Your timer is still saved on this device. You can add it to the log or discard it from the home screen."; } break;
    case "openstart": S.form = newForm(); S.notice = ""; S.timerDone = null; S.timerStart = Date.now(); S.form.when = localInput(new Date()); startTick(); break;
    case "qstart": S.notice = ""; S.quick = { start: Date.now(), end: null, seen: [], notes: "" }; S.quickToSave = false; S.quickStale = false; S.quickEditDur = false; saveQuick(); startQuickTick(); window.scrollTo(0, 0); break;
    case "qstop": S.quickOpen = true; if (S.quick) { S.quick.end = Date.now(); saveQuick(); } stopQuickTick(); window.scrollTo(0, 0); break;
    case "qseen": { const t = b.getAttribute("data-t"), arr = S.quick.seen || (S.quick.seen = []), i = arr.indexOf(t); if (i >= 0) arr.splice(i, 1); else arr.push(t); saveQuick(); break; }
    case "qsave": if (S.quick) { S.quick.wantSave = true; saveQuick(); } S.quickToSave = true; S.view = S.view === "sent" ? "sent" : "signin"; window.scrollTo(0, 0); break;
    case "qback": S.quickToSave = false; S.quickOpen = true; break;
    case "qview": S.quickOpen = true; S.quickConfirmDiscard = false; window.scrollTo(0, 0); break;
    case "qadopt": adoptQuick(); window.scrollTo(0, 0); break;
    case "qstill": if (S.quick) { S.quick.staleOk = Date.now(); saveQuick(); } S.quickStale = false; break;
    case "qended": S.quickOpen = true; if (S.quick) { S.quick.end = Date.now(); S.quick.endedLate = true; S.quick.dur = 0; saveQuick(); } S.quickStale = false; S.quickEditDur = true; stopQuickTick(); window.scrollTo(0, 0); break;
    case "qfixdur": S.quickEditDur = true; break;
    case "qdurdone": S.quickEditDur = false; break;
    case "qrestart": S.notice = ""; S.quick = { start: Date.now(), end: null, seen: [], notes: "" }; S.quickConfirmDiscard = false; S.quickStale = false; S.quickEditDur = false; saveQuick(); startQuickTick(); break;
    case "qaskdiscard": S.quickConfirmDiscard = true; break;
    case "qkeep": S.quickConfirmDiscard = false; break;
    case "qdiscard": clearQuick(); stopQuickTick(); S.quickOpen = false; S.notice = "Discarded."; break;
    case "start": S.timerDone = null; S.timerStart = Date.now(); S.form.when = localInput(new Date()); startTick(); break;
    case "stop": { const s = Math.floor((Date.now() - S.timerStart) / 1000); S.form.min = String(Math.floor(s / 60)); S.form.sec = String(s % 60); S.timerStart = null; S.timerDone = s; stopTick(); break; }
    case "trig": { const t = b.getAttribute("data-t"), i = S.form.triggers.indexOf(t); if (i >= 0) S.form.triggers.splice(i, 1); else S.form.triggers.push(t); break; }
    case "askdel": S.confirmDel = b.getAttribute("data-id"); break;
    case "nodel": S.confirmDel = null; break;
    case "del": deleteEvent(b.getAttribute("data-id")); return;
    case "save": saveEvent(); return;
    case "csv": exportCsv(); return;
    case "print": printReport(); return;
  }
  render();
});

function startTick() { stopTick(); tick = setInterval(() => { if (!S.timerStart) return; const t = fmtDur(Math.floor((Date.now() - S.timerStart) / 1000)); document.querySelectorAll(".clock").forEach((c) => { c.textContent = t; }); }, 1000); }
function stopTick() { if (tick) { clearInterval(tick); tick = null; } }
let qtick = null, qlong = false;
function startQuickTick() {
  stopQuickTick(); qlong = quickSecs() >= 300;
  qtick = setInterval(() => {
    if (!S.quick || S.quick.end) return stopQuickTick();
    checkStale(); if (S.quick.end) return;
    document.querySelectorAll(".qclock,.qbarclock").forEach((c) => { c.textContent = fmtDur(quickSecs()); });
    if (!qlong && quickSecs() >= 300) { qlong = true; render(); } // switch the 911 box to its 5-minute message once, no flashing
  }, 1000);
}
function stopQuickTick() { if (qtick) { clearInterval(qtick); qtick = null; } }

// ---------- start ----------
async function start() {
  S.quick = loadQuick();
  if (S.quick && !S.quick.end && !autoEndOld()) { startQuickTick(); checkStale(); }
  if (!CFG.supabaseUrl || /YOUR-/.test(CFG.supabaseUrl + CFG.supabaseAnonKey)) { S.view = "setup"; render(); return; }
  const qp = new URLSearchParams(location.search), hp = new URLSearchParams(location.hash.slice(1));
  const cameFromLink = qp.has("code") || qp.has("error") || hp.has("error") || qp.has("error_description") || hp.has("error_description");
  sb = createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" } });
  sb.auth.onAuthStateChange((event, session) => {
    const u = session ? session.user : null;
    const changed = (u && u.id) !== (S.user && S.user.id);
    S.user = u;
    if (!u) { S.view = S.view === "sent" ? "sent" : "signin"; S.people = []; S.events = []; S.form = null; render(); return; }
    if (changed) { S.view = "loading"; render(); setTimeout(loadData, 0); }
  });
  const { data } = await sb.auth.getSession();
  if (cameFromLink) { try { history.replaceState(null, "", location.pathname); } catch (e) {} }
  if (!data.session) {
    if (cameFromLink) { S.linkFailed = true; S.view = "sent"; } else S.view = "signin";
    render();
  }
}
start();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); });
}
