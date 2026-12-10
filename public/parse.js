// Turns a spoken update into form fields, entirely on the device.
// Nothing is sent anywhere. The full words always go into Notes too.

export const TYPE_GROUPS = [
  ["Seizure", ["Eyelid myoclonia", "Myoclonic", "Convulsive (tonic-clonic)", "Focal", "Absence", "Other seizure"]],
  ["Other", ["Unsure"]]
];
export const TYPES = TYPE_GROUPS.flatMap((g) => g[1]);
export const MEDS = ["None", "Bridge med", "Rescue med", "Other med"];
export const SYMPTOMS = ["Warning / aura", "Confusion after", "Tired after", "Speech trouble", "Numbness / tingling", "Headache after", "Nausea", "Injury"];
export const TRIGGERS = ["Flashing lights", "Stress", "Poor sleep", "Missed med", "Skipped meal", "Hormonal changes", "Illness", "Screens", "Cold weather", "Hot weather", "Barometric pressure", "Full moon window", "Processed meat", "Dairy"];

export const isSeizure = (t) => TYPE_GROUPS[0][1].includes(t);
export const isMigraine = () => false;

const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, "forty-five": 45, fifty: 50, sixty: 60, ninety: 90, couple: 2, few: 3 };
const NUM = "(\\d+(?:\\.\\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty-five|forty|fifty|sixty|ninety|couple|few)";
const num = (w) => (w in WORDS ? WORDS[w] : parseFloat(w));

const TYPE_RULES = [
  [/eyelid|eye lid|myoclonia|(my|myo|micro|mike|mic) ?o? ?clonia|la ?conia|lakonia|laconic|eye flutter|eyes? flutter|eye roll/, "Eyelid myoclonia"],
  [/myoclonic(?! ?ia)|(\bmy|\bmyo|\bmicro|\bmike|\bmic) ?o? ?clonic(?! ?ia)|\bmy ?iconic|\bjerks?\b|\bjerked\b|\bjerking\b|\bjerky\b|twitch/, "Myoclonic"],
  [/convuls|compuls|tonic|clonic|grand mal|shaking all over|full body|big seizure|big one/, "Convulsive (tonic-clonic)"],
  [/\bfocal\b|partial seizure/, "Focal"],
  [/absence|staring spell|stared off|zoned out|spaced out/, "Absence"],
  [/seizure/, "Other seizure"]
];
const SYMPTOM_RULES = [
  ["Warning / aura", /\baura\b|warning|felt it coming|knew it was coming|deja vu|déjà vu|funny feeling|rising feeling/],
  ["Confusion after", /confus|disorient|foggy|out of it|didn'?t know where/],
  ["Tired after", /tired after|sleepy|exhausted|slept (after|for)|wiped out|fell asleep/],
  ["Speech trouble", /trouble (talking|speaking)|couldn'?t (talk|speak|get (the|his|her|my) words)|slurr|word finding|speech/],
  ["Numbness / tingling", /numb|tingl|pins and needles/],
  ["Headache after", /headache/],
  ["Nausea", /nause|queasy|sick to (my|his|her|their) stomach|threw up|vomit/],
  ["Injury", /hurt (himself|herself|themself|myself)|hit (his|her|my|their) head|fell and|bit (his|her|my|their) tongue|tongue bite|bruise|cut (his|her|my) /]
];
const TRIGGER_RULES = [
  ["Flashing lights", /flashing lights?|strobe|flicker/],
  ["Stress", /stress|anxious|anxiety|upset|overwhelmed/],
  ["Poor sleep", /(poor|bad|little|no|not enough|didn'?t|did not) sleep|stayed up|up late|slept badly|short on sleep/],
  ["Missed med", /(missed|forgot|skipped) (his |her |my |their |a |the )?(med|meds|medicine|medication|dose|pill)/],
  ["Skipped meal", /skip(ped)? (a |his |her |my )?(meal|breakfast|lunch|dinner)|didn'?t eat|hadn'?t eaten|no (breakfast|lunch|dinner)|hungry/],
  ["Hormonal changes", /\bperiod\b|hormon|menstrua|\bcycle\b/],
  ["Cold weather", /cold (weather|out|outside|day)|freezing/],
  ["Hot weather", /hot (weather|out|outside|day)|heat wave|really hot/],
  ["Barometric pressure", /barometric|pressure change|storm|weather change|weather (is|was) changing/],
  ["Full moon window", /full moon|the moon/],
  ["Processed meat", /hot ?dog|pepperoni|bacon|deli meat|salami|processed meat|lunch ?meat|\bham\b|sausage/],
  ["Dairy", /dairy|milk|cheese|ice cream|yogurt/],
  ["Illness", /fever|\bflu\b|virus|been sick|getting sick|illness/],
  ["Screens", /screen|video game|gaming|\bphone\b|tablet|ipad|\btv\b|computer/]
];
const MIGRAINE_MEDS = /sumatriptan|imitrex|rizatriptan|maxalt|zolmitriptan|zomig|eletriptan|relpax|nurtec|rimegepant|ubrelvy|ubrogepant|triptan|ibuprofen|advil|motrin|tylenol|acetaminophen|excedrin|aleve|naproxen|migraine (med|medicine|pill)/;
const RESCUE_MEDS = /rescue|nayzilam|valtoco|diastat|nasal spray|midazolam|ativan|lorazepam/;

function pad(n) { return (n < 10 ? "0" : "") + n; }
export function localInput(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()); }

// "3:10", "3 10", "310", "3 pm" -> {h, m} in 24h, picking the most recent past time when am/pm is missing
function clockTime(h, m, ampm, now) {
  h = parseInt(h, 10); m = parseInt(m || "0", 10);
  if (isNaN(h) || h > 23 || m > 59) return null;
  if (ampm) { const pm = /p/.test(ampm); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
  else if (h <= 12) {
    const cands = [h % 12, (h % 12) + 12].map((hh) => { const d = new Date(now); d.setHours(hh, m, 0, 0); return d; });
    const past = cands.filter((d) => d <= now).sort((a, b) => b - a);
    const pick = past[0] || cands[0];
    h = pick.getHours();
  }
  return { h, m };
}

export function parseSpeech(text, people, now = new Date()) {
  const t = " " + String(text || "").toLowerCase().replace(/[’]/g, "'").replace(/[.,!?]/g, " ").replace(/\s+/g, " ") + " ";
  const out = { filled: [] };

  // who
  for (const p of people || []) {
    const n = (p.name || "").toLowerCase().trim();
    if (n && new RegExp("\\b" + n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b").test(t)) { out.person_id = p.id; out.filled.push("who"); break; }
  }

  // type
  for (const [re, type] of TYPE_RULES) if (re.test(t)) { out.type = type; out.filled.push("type"); break; }

  // med
  if (/bridge/.test(t)) out.med = "Bridge med";
  else if (RESCUE_MEDS.test(t)) out.med = "Rescue med";
  else { const mm = t.match(MIGRAINE_MEDS); if (mm) { out.med = "Other med"; out.med_name = mm[0].replace(/\b\w/g, (c) => c.toUpperCase()); } }
  if (!out.med && /\b(gave|took|give|take|taking|had) (him |her |them |me )?(his |her |my |their )?(med|meds|medicine|medication|pill)/.test(t)) out.med = "Other med";
  if (/\b(no|didn'?t (give|take)|did not (give|take)) (any )?(med|meds|medicine|medication)/.test(t)) out.med = "None";
  if (out.med) out.filled.push("med");

  // times: "at 3:10 pm" — near a med word it's the med time, otherwise the start time
  const timeRe = /\bat (\d{1,2})(?::| )?(\d{2})? ?(a ?m|p ?m)?\b/g;
  let tm;
  while ((tm = timeRe.exec(t))) {
    const ct = clockTime(tm[1], tm[2], tm[3], now); if (!ct) continue;
    const before = t.slice(Math.max(0, tm.index - 45), tm.index);
    const isMed = /(med|meds|medicine|medication|bridge|rescue|spray|pill|dose|gave|took|triptan|advil|tylenol|nurtec|ubrelvy|ibuprofen|excedrin|imitrex|maxalt)/.test(before) && !/(start|began|happened|had (a|an|the))/.test(before.slice(-20));
    if (isMed && !out.med_time) { out.med_time = pad(ct.h) + ":" + pad(ct.m); out.filled.push("med time"); }
    else if (!out.when) { const d = new Date(now); d.setHours(ct.h, ct.m, 0, 0); if (d > now) d.setDate(d.getDate() - 1); out.when = localInput(d); out.filled.push("start time"); }
  }
  // "20 minutes ago", "an hour ago"
  const ago = t.match(new RegExp(NUM + " (hours?|hrs?|minutes?|mins?) ago"));
  if (ago && !out.when) { const n = num(ago[1]); const ms = (/h/.test(ago[2]) ? 3600 : 60) * 1000 * n; out.when = localInput(new Date(now.getTime() - ms)); out.filled.push("start time"); }
  if (!out.when && /\b(just now|right now|just happened|just had)\b/.test(t)) { out.when = localInput(now); }

  // duration (skip anything followed by "ago")
  let secs = 0, found = false;
  if (/half an hour|half hour/.test(t)) { secs += 1800; found = true; }
  if (/a minute and a half|one and a half minutes|1 and a half minutes/.test(t)) { secs += 90; found = true; }
  const durRe = new RegExp(NUM + " (hours?|hrs?|minutes?|mins?|seconds?|secs?)\\b(?! ago)", "g");
  let dm;
  if (!/a minute and a half/.test(t)) {
    while ((dm = durRe.exec(t))) {
      const n = num(dm[1]); if (isNaN(n)) continue;
      secs += /^h/.test(dm[2]) ? n * 3600 : /^m/.test(dm[2]) ? n * 60 : n; found = true;
    }
  }
  if (found && secs > 0 && secs < 86400) { out.duration_sec = Math.round(secs); out.filled.push("duration"); }

  // pain 0-10
  const pain = t.match(new RegExp("(?:pain|it|headache|migraine)?\\s*(?:is|was|at|of|level)?\\s*" + "(\\d{1,2}|zero|one|two|three|four|five|six|seven|eight|nine|ten) out of (?:10|ten)")) ||
               t.match(/pain (?:level |is |was |at |of )*(\d{1,2}|zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/);
  if (pain) { const v = pain[1] === "zero" ? 0 : num(pain[1]); if (v >= 0 && v <= 10) { out.pain_level = v; out.filled.push("pain"); } }

  out.symptoms = SYMPTOM_RULES.filter(([, re]) => re.test(t)).map(([s]) => s);
  if (out.symptoms.length) out.filled.push("symptoms");
  out.triggers = TRIGGER_RULES.filter(([, re]) => re.test(t)).map(([s]) => s);
  if (out.triggers.length) out.filled.push("triggers");
  return out;
}
