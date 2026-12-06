// MediFind: download the DDInter interaction list and keep only pairs of medicines that are in MediFind.
// Runs on GitHub with the weekly FDA refresh. Output: ddinter.json, which the Interaction Checker loads.
//
// DDInter 2.0 (https://ddinter2.scbdd.com) by the Computational Biology and Drug Design group, Central South University.
// License: CC BY-NC-SA 4.0 (non-commercial use, give credit, share alike).
// CSV columns: DDInterID_A, Drug_A, DDInterID_B, Drug_B, Level (Major / Moderate / Minor / Unknown).

import fs from "node:fs";

const BASES = ["https://ddinter2.scbdd.com/static/media/download/", "http://ddinter.scbdd.com/static/media/download/"];
const CODES = (process.env.DDINTER_CODES || "A,B,C,D,G,H,J,L,M,N,P,R,S,V").split(",");
const LOCAL = process.env.DDINTER_DIR || "";     // for testing: read CSVs from a folder instead of downloading

// Salt and form words, so "sertraline hydrochloride" and "Sertraline" match.
const SALTS = new Set(("hydrochloride hcl dihydrochloride sodium potassium calcium magnesium sulfate sulphate maleate mesylate besylate tartrate bitartrate succinate citrate acetate fumarate phosphate bromide hydrobromide monohydrate dihydrate trihydrate hemihydrate anhydrous hyclate propionate dipropionate valerate furoate lactate gluconate nitrate oxalate tosylate edisylate napsylate pamoate xinafoate disodium dipotassium hydrate trometamol tromethamine meglumine lysine benzoate stearate palmitate decanoate enanthate cypionate undecanoate camsylate ethylsuccinate estolate bisulfate besilate mesilate sesquihydrate pentahydrate hexahydrate heptahydrate decahydrate hemisulfate hemitartrate subsalicylate base free").split(" "));
// International and US names for the same medicine (DDInter often uses the international one).
const SYN = {"acetylsalicylic acid":"aspirin","aciclovir":"acyclovir","adrenaline":"epinephrine","alendronic acid":"alendronate","amfetamine":"amphetamine","amoxycillin":"amoxicillin","beclomethasone":"beclomethasone dipropionate","bendrofluazide":"bendroflumethiazide","benzylpenicillin":"penicillin g","botulinum toxin type a":"onabotulinumtoxina","cefalexin":"cephalexin","chlorphenamine":"chlorpheniramine","ciclosporin":"cyclosporine","clomifene":"clomiphene","colecalciferol":"cholecalciferol","cotrimoxazole":"sulfamethoxazole","cyclosporin":"cyclosporine","dabigatran etexilate":"dabigatran","dexamfetamine":"dextroamphetamine","dexchlorphenamine":"dexchlorpheniramine","dextropropoxyphene":"propoxyphene","divalproex":"valproic acid","eformoterol":"formoterol","estradiol valerate":"estradiol","ethinylestradiol":"ethinyl estradiol","flucloxacillin":"dicloxacillin","frusemide":"furosemide","glibenclamide":"glyburide","glyceryl trinitrate":"nitroglycerin","glycopyrronium":"glycopyrrolate","hyoscine":"scopolamine","hyoscine butylbromide":"scopolamine","ibandronic acid":"ibandronate","insulin human":"insulin regular","isoprenaline":"isoproterenol","levonorgestrel butanoate":"levonorgestrel","levosalbutamol":"levalbuterol","lignocaine":"lidocaine","lithium carbonate":"lithium","lithium cation":"lithium","medroxyprogesterone acetate":"medroxyprogesterone","metamizole":"dipyrone","methylthioninium":"methylene blue","moxisylyte":"thymoxamine","mycophenolate mofetil":"mycophenolate","mycophenolic acid":"mycophenolate","noradrenaline":"norepinephrine","norethisterone":"norethindrone","norethisterone acetate":"norethindrone","oestradiol":"estradiol","orciprenaline":"metaproterenol","paracetamol":"acetaminophen","pethidine":"meperidine","phenobarbitone":"phenobarbital","phenoxymethylpenicillin":"penicillin v","rifampicin":"rifampin","risedronic acid":"risedronate","salbutamol":"albuterol","sodium valproate":"valproic acid","sulphasalazine":"sulfasalazine","tetracosactide":"cosyntropin","thyroxine":"levothyroxine","valaciclovir":"valacyclovir","valproate":"valproic acid"};
const ANIONS = new Set("chloride carbonate bicarbonate oxide hydroxide iodide fluoride phosphate sulfate citrate acetate gluconate lactate sulfide bromide".split(" "));
export function keyOf(name) {
  const w = name.toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^a-z0-9\- ]+/g, " ").split(/\s+/).filter(Boolean);
  const full = w.join(" "); if (SYN[full]) return SYN[full];
  const core = w.filter(x => !SALTS.has(x));
  // "potassium chloride" must not shrink to just "chloride" (that would match sodium chloride too)
  const k = (core.length && !core.every(x => ANIONS.has(x)) ? core : w).join(" ");
  return SYN[k] || k;
}

function parseCSV(text) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.length > 1);
}

async function getCSV(code) {
  const file = `ddinter_downloads_code_${code}.csv`;
  if (LOCAL) return fs.existsSync(`${LOCAL}/${file}`) ? fs.readFileSync(`${LOCAL}/${file}`, "utf8") : null;
  for (const base of BASES) {
    try { const r = await fetch(base + file); if (r.ok) { const t = await r.text(); if (t.startsWith("DDInterID")) return t; } } catch (e) {}
  }
  return null;
}

// MediFind ingredients
const gens = JSON.parse(fs.readFileSync("tools/generics.json", "utf8"));
const ours = new Set(); for (const g of gens) for (const c of g.split(";")) ours.add(keyOf(c));

const LEVEL = { major: "M", moderate: "O", minor: "N", unknown: "U" }, RANK = { M: 3, O: 2, N: 1, U: 0 };
const names = [], idx = new Map(), pairs = new Map();
const id = k => { if (!idx.has(k)) { idx.set(k, names.length); names.push(k); } return idx.get(k); };
let files = 0, rowsRead = 0;
for (const code of CODES) {
  const t = await getCSV(code); if (!t) { console.log(`Could not get file ${code}`); continue; }
  files++;
  const rows = parseCSV(t), h = rows[0].map(x => x.trim()), A = h.indexOf("Drug_A"), B = h.indexOf("Drug_B"), L = h.indexOf("Level");
  for (const r of rows.slice(1)) {
    rowsRead++;
    const a = keyOf(r[A] || ""), b = keyOf(r[B] || ""), lv = LEVEL[(r[L] || "").trim().toLowerCase()];
    if (!a || !b || a === b || !lv || !ours.has(a) || !ours.has(b)) continue;
    const ia = id(a), ib = id(b), k = ia < ib ? ia + "," + ib : ib + "," + ia;
    if (!pairs.has(k) || RANK[lv] > RANK[pairs.get(k)]) pairs.set(k, lv);
  }
}
console.log(`DDInter: read ${files} files, ${rowsRead} rows; kept ${pairs.size} pairs among ${names.length} MediFind ingredients.`);
if (!files || !pairs.size) { console.log("Nothing usable downloaded; keeping the old ddinter.json."); process.exit(0); }
const b36 = n => n.toString(36);
const enc = [...pairs].map(([k, lv]) => k.split(",").map(Number).map(b36).join(",") + lv).join(";");
fs.writeFileSync("ddinter.json", JSON.stringify({
  source: "DDInter 2.0, ddinter2.scbdd.com (CC BY-NC-SA 4.0)",
  updated: new Date().toISOString().slice(0, 10).replace(/-/g, ""),
  names, pairs: enc
}));
