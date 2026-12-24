"use strict";
/* ==========================================================================
   Moteur : ce que contient le PEA, ce qu'il risque, et les options proposées
   ========================================================================== */

/* ---------- zones ---------- */
const ZONES = {us: "États-Unis", eu: "Europe", em: "Émergents", jp: "Japon", ot: "Autres pays", cash: "Zone euro (monétaire)"};
const ZK = Object.keys(ZONES), ACT = ["us", "eu", "jp", "em"];      // ACT : les zones que le site répartit
const COUNTRY_ZONE = (() => {
  const m = {"États-Unis": "us", "Japon": "jp", "Monétaire": "cash"};
  "France,Allemagne,Royaume-Uni,Pays-Bas,Suisse,Espagne,Italie,Suède,Danemark,Finlande,Norvège,Belgique,Irlande,Autriche,Portugal,Grèce,Luxembourg".split(",").forEach(c => { m[c] = "eu"; });
  "Chine,Taïwan,Inde,Corée du Sud,Brésil,Mexique,Afrique du Sud,Arabie saoudite,Émirats arabes unis,Indonésie,Thaïlande,Malaisie,Philippines,Turquie,Chili,Koweït,Qatar,Pologne,Hongrie,Tchéquie,Égypte,Colombie,Pérou".split(",").forEach(c => { m[c] = "em"; });
  return m;
})();
const zoneOf = c => COUNTRY_ZONE[c] || "ot";
const isCash = a => a.cat === "Obligations / monétaire";

/* parts par zone d'un titre, ramenées à 100 % */
const _zm = new Map();
function zoneMix(a) {
  if (_zm.has(a.id)) return _zm.get(a.id);
  const z = {}; ZK.forEach(k => { z[k] = 0; });
  let tot = 0;
  (a.countries || []).forEach(([n, w]) => { z[zoneOf(n)] += w; tot += w; });
  if (tot > 0.2) ZK.forEach(k => { z[k] /= tot; });
  else { ZK.forEach(k => { z[k] = 0; }); z[isCash(a) ? "cash" : {"États-Unis": "us", "Japon": "jp", "Émergents": "em", "Asie": "em", "Chine": "em", "Inde": "em", "Amérique latine": "em", "Monde": "us", "Autre": "ot"}[a.zone] || "eu"] = 1; }
  _zm.set(a.id, z);
  return z;
}
function zonesOf(items) {
  const z = {}, tot = items.reduce((s, x) => s + x[1], 0) || 1;
  ZK.forEach(k => { z[k] = items.reduce((s, [a, w]) => s + w / tot * zoneMix(a)[k], 0); });
  return z;
}

/* ---------- un ETF large par zone ---------- */
const accum = a => /acc|capi/i.test(a.type || "") || /acc\b|capi/i.test(a.name);
const herf = a => (a.countries || []).reduce((s, x) => s + x[1] * x[1], 0);
function broadScore(a) {                                        // plus petit = plus large, moins cher, plus gros
  return (a.top10 || []).reduce((s, x) => s + x[1], 0) + herf(a) + 0.2 * (a.ter || 0) + 0.15 * Math.max(0, Math.log10(1e9 / Math.max(a.aum || 1e6, 1e6)))
    + (a.esg ? 0.05 : 0) + (/hedg/i.test(a.name) ? 0.3 : 0) + (accum(a) ? 0 : 0.1) + (/\bS\s*-\s*Acc/i.test(a.name + " " + a.type) ? 0.01 : 0);
}
const BROAD = {};
ZK.forEach(z => {
  BROAD[z] = A.filter(a => a.k === "etf" && a.pea !== false && PX(a) && !a.stale && zoneMix(a)[z] >= 0.85
    && (z === "cash" ? isCash(a) : a.cat === "Indice large" && maxWeeks(a) >= 104 && !/russell|small|mdax/i.test(a.name)))
    .sort((x, y) => broadScore(x) - broadScore(y));
});
/* l'ETF d'une zone : une part du même indice déjà détenue passe d'abord */
function refOf(z, held) {
  const out = new Set((S.set.crit.excl || []).map(id => (BY.get(id) || {}).fam)), best = BROAD[z].find(a => !out.has(a.fam)) || BROAD[z][0]; if (!best) return null;
  return (held && [...held].map(id => BY.get(id)).find(a => a && a.fam === best.fam)) || best;
}

/* ---------- rendements complétés ----------
   Un titre trop récent emprunte, avant sa création, les rendements des ETF larges de ses zones. */
const ZRET = {};
ZK.forEach(z => {
  const r = new Float64Array(T);
  if (z !== "cash") for (let t = 1; t < T; t++) {
    const a = BROAD[z].find(x => !isNaN(RET[x.i][t])) || (z === "ot" ? null : A.find(x => x.k === "etf" && x.cat !== "Levier / short" && zoneMix(x)[z] >= 0.7 && !isNaN(RET[x.i][t])));
    r[t] = a ? RET[a.i][t] : NaN;
  }
  ZRET[z] = r;
});
for (let t = 1; t < T; t++) {                                  // à défaut de tout ETF : moyenne des autres zones
  const k = ACT.map(z => ZRET[z][t]).filter(x => !isNaN(x)), m = k.length ? k.reduce((s, x) => s + x, 0) / k.length : 0;
  ZK.forEach(z => { if (isNaN(ZRET[z][t])) ZRET[z][t] = m; });
}
/* €STR (EONIA avant 2019) à chaque changement de taux de la BCE, pour le fonds monétaire avant qu'il existe sous cette forme */
const RATES = [["2016-01-01", -0.45], ["2019-10-01", -0.55], ["2022-07-27", -0.08], ["2022-09-14", 0.66], ["2022-11-02", 1.4], ["2022-12-21", 1.9], ["2023-02-08", 2.4], ["2023-03-22", 2.9], ["2023-05-10", 3.15], ["2023-06-21", 3.4], ["2023-08-02", 3.65], ["2023-09-20", 3.9], ["2024-06-12", 3.66], ["2024-09-18", 3.41], ["2024-10-23", 3.16]].map(([d, x]) => [dayOf(d), x / 100]);
const rateAt = day => { let x = RATES[0][1]; RATES.forEach(r => { if (r[0] <= day) x = r[1]; }); return x; };
const _fill = new Map();
function fill(a) {
  if (_fill.has(a.id)) return _fill.get(a.id);
  const r = new Float64Array(T), z = zoneMix(a);
  if (isCash(a)) {                                              // l'ETF monétaire suivait des obligations d'État avant fin 2024 : le taux du moment, moins ses frais, le remplace
    let t = T - 1; for (; t > 0 && Math.abs(RET[a.i][t]) < 0.003; t--) r[t] = RET[a.i][t];
    for (; t > 0; t--) r[t] = (rateAt(DATA.weeks[t]) - (a.ter || 0) / 100) / 52.18;
  } else for (let t = 1; t < T; t++) { const x = RET[a.i][t]; r[t] = !isNaN(x) ? x : ZK.reduce((s, k) => s + z[k] * ZRET[k][t], 0); }
  _fill.set(a.id, r);
  return r;
}

/* ---------- le portefeuille rejoué avec ses poids actuels ---------- */
const VOLW = Math.min(156, T - 1);                              // 3 ans
const sdOf = r => { let m = 0, v = 0; const s = T - VOLW; for (let t = s; t < T; t++) m += r[t]; m /= VOLW; for (let t = s; t < T; t++) v += (r[t] - m) * (r[t] - m); return Math.sqrt(v / (VOLW - 1) * 52); };
function replay(items) {
  const tot = items.reduce((s, x) => s + x[1], 0) || 1, r = new Float64Array(T);
  items.forEach(([a, w]) => { const f = fill(a); for (let t = 1; t < T; t++) r[t] += w / tot * f[t]; });
  return r;
}
const wk = iso => weekAt(dayOf(iso));
const CRISES = [
  {id: "d20", name: "Krach de mars 2020", from: wk("2020-02-10"), to: wk("2020-05-01"), peak: true},
  {id: "d22", name: "Année 2022", from: wk("2021-12-31"), to: wk("2022-12-30")}
].filter(c => c.from > 1 && c.to > c.from + 4);
function drop(r, c) {                                           // pire baisse dans la période, ou résultat de l'année
  let v = 1, pk = 1, dd = 0;
  for (let t = c.from + 1; t <= c.to; t++) { v *= 1 + r[t]; pk = Math.max(pk, v); dd = Math.min(dd, v / pk - 1); }
  return c.peak ? dd : v - 1;
}
/* rendement par an sur les y dernières années */
function yearly(r, y) { const n = Math.min(T - 1, Math.round(y * 52.18)); let v = 1; for (let t = T - n; t < T; t++) v *= 1 + r[t]; return Math.pow(v, 52.18 / n) - 1; }
/* tout ce que l'écran affiche pour un ensemble de lignes (Map id -> valeur) */
function measure(values) {
  const items = [...values.entries()].map(([id, v]) => [BY.get(id), v]).filter(([a, v]) => a && v > 0.5);
  if (!items.length) return null;
  const tot = items.reduce((s, x) => s + x[1], 0), r = replay(items), vol = sdOf(r);
  const out = {items, tot, z: zonesOf(items), vol, ter: items.reduce((s, [a, v]) => s + v / tot * (a.ter || 0), 0), drops: {}};
  CRISES.forEach(c => { out.drops[c.id] = drop(r, c); });
  out.perf = {1: yearly(r, 1), 5: yearly(r, 5), 10: yearly(r, 10)};
  out.worst = Math.min(0, ...Object.values(out.drops));
  return out;
}

/* ---------- répartition entre zones ---------- */
/* chaque zone apporte la même part du risque */
function equalRiskOf(assets) {
  const R = assets.map(fill), n = assets.length, S = [];
  const mean = R.map(r => { let m = 0; for (let t = T - VOLW; t < T; t++) m += r[t]; return m / VOLW; });
  for (let i = 0; i < n; i++) { S.push([]); for (let j = 0; j < n; j++) { let v = 0; for (let t = T - VOLW; t < T; t++) v += (R[i][t] - mean[i]) * (R[j][t] - mean[j]); S[i].push(v / (VOLW - 1)); } }
  const x = S.map((row, i) => 1 / Math.sqrt(row[i]));
  for (let it = 0; it < 200; it++) for (let i = 0; i < n; i++) {
    let c = 0; for (let j = 0; j < n; j++) if (j !== i) c += S[i][j] * x[j];
    x[i] = (-c + Math.sqrt(c * c + 4 * S[i][i] / n)) / (2 * S[i][i]);
  }
  const s = x.reduce((p, v) => p + v, 0);
  return x.map(v => v / s);
}
const ZKEYS = ACT.filter(z => refOf(z));

/* ---------- thèmes ----------
   Ce qu'on peut vouloir ou éviter. x : part d'un titre exposée au thème, à travers ses pays, ses secteurs ou
   ses premières lignes. cars : les ETF pour l'acheter, par ordre de préférence. pick : à défaut, des actions. */
const sectorOf = (...n) => a => (a.sectors || []).reduce((s, x) => s + (n.includes(x[0]) ? x[1] : 0), 0);
const countryOf = c => a => (a.countries || []).reduce((s, x) => s + (x[0] === c ? x[1] : 0), 0);
const firmsOf = re => a => a.k === "act" ? (re.test(a.name) ? 1 : 0) : (a.top10 || []).reduce((s, x) => s + (re.test(FIRM.name(x[0])) ? x[1] : 0), 0);
const isFam = id => a => BY.get(id) && a.fam === BY.get(id).fam ? 1 : 0;
const LUXE = /^(LVMH|Hermès|Kering|Richemont|Cie Financiere Richemo|Christian Dior|Burberry|Moncler|Prada|Ferrari)/i;
const THEMES = [
  ["Marchés", [
    {k: "us", n: "États-Unis", x: a => zoneMix(a).us, cars: ["FR0011871128", "FR0011869270"], re: /\b(etats?[- ]unis|usa?|u\.s\.a?|ameri(que|cain\w*)|s&?p ?500|wall street)\b/},
    {k: "eu", n: "Europe", x: a => zoneMix(a).eu, cars: ["FR0013412038"], re: /\b(europe|europeen\w*|zone euro)\b/},
    {k: "fr", n: "France", x: countryOf("France"), cars: ["FR0013380607"], pick: a => a.country === "France", re: /\b(france|francais\w*|cac ?40|cac)\b/},
    {k: "de", n: "Allemagne", x: countryOf("Allemagne"), cars: ["LU0252633754"], re: /\b(allemagne|allemand\w*|dax)\b/},
    {k: "it", n: "Italie", x: countryOf("Italie"), cars: ["LU1681037518"], re: /\b(italie|italien\w*)\b/},
    {k: "es", n: "Espagne", x: countryOf("Espagne"), cars: ["FR0010655746"], re: /\b(espagne|espagnol\w*)\b/},
    {k: "jp", n: "Japon", x: a => zoneMix(a).jp, cars: ["FR0013411980"], re: /\b(japon|japonais\w*)\b/},
    {k: "em", n: "Émergents", x: a => zoneMix(a).em, cars: ["FR0013412020", "FR0011869320", "FR0011440478", "FR0013412004"], re: /\bemergent\w*\b/},
    {k: "cn", n: "Chine", x: countryOf("Chine"), cars: ["FR0011871078"], re: /\b(chine|chinois\w*)\b/},
    {k: "in", n: "Inde", x: countryOf("Inde"), cars: ["FR0011869320"], re: /\b(inde|indien\w*)\b/},
    {k: "as", n: "Asie émergente", x: a => ["Chine", "Taïwan", "Inde", "Corée du Sud", "Indonésie", "Thaïlande", "Malaisie", "Philippines"].reduce((s, c) => s + countryOf(c)(a), 0), cars: ["FR0013412012", "FR0011869320"], re: /\b(asie|asiatique\w*|taiwan|coree)\b/},
    {k: "la", n: "Amérique latine", x: a => ["Brésil", "Mexique", "Chili", "Pérou", "Colombie"].reduce((s, c) => s + countryOf(c)(a), 0), cars: ["FR0013412004"], re: /\b(amerique latine|bresil\w*|mexique|latam)\b/}]],
  ["Secteurs", [
    {k: "tech", n: "Tech", x: sectorOf("Technologie"), cars: ["FR0013412269", "LU1834988518"], re: /\b(tech\w*|ia|intelligence artificielle|semi[- ]?conducteurs?|nasdaq|gafam)\b/},
    {k: "fin", n: "Banques", x: sectorOf("Finance"), cars: ["LU1834983477"], re: /\b(banques?|bancaire\w*|financ\w*|assurances?)\b/},
    {k: "san", n: "Santé", x: sectorOf("Santé"), cars: ["LU1834986900"], re: /\b(sante|pharma\w*|medical\w*)\b/},
    {k: "lux", n: "Luxe", swap: 1, x: a => a.id === "FR001400S9V0" ? 1 : firmsOf(LUXE)(a), cars: ["FR001400S9V0"], pick: a => LUXE.test(a.name), re: /\bluxe\b/},
    {k: "ind", n: "Industrie", x: sectorOf("Industrie"), cars: ["LU1834987890", "FR0011869270"], re: /\b(industri\w*)\b/},
    {k: "ene", n: "Énergie", x: sectorOf("Énergie"), cars: [], pick: a => a.sector === "Énergie", re: /\b(energie|petrole|gaz)\b/},
    {k: "mat", n: "Matières premières", x: sectorOf("Matériaux"), cars: ["LU1834983550"], re: /\b(matieres? premieres?|mines?|minier\w*|metaux)\b/},
    {k: "con", n: "Consommation", x: sectorOf("Conso. de base"), cars: ["LU1834985845", "FR001400KE06"], re: /\b(conso\w*|alimentaire|alimentation)\b/},
    {k: "uti", n: "Services publics", x: sectorOf("Services publics"), cars: ["LU1834988864"], re: /\b(services publics|electricite|utilities)\b/},
    {k: "imm", n: "Immobilier", x: sectorOf("Immobilier"), cars: ["FR0011869304"], pick: a => a.sector === "Immobilier", re: /\b(immobilier|foncieres?)\b/}]],
  ["Styles", [
    {k: "div", n: "Dividendes", x: isFam("FR0010717090"), cars: ["FR0010717090"], only: 1, re: /\bdividendes?\b/},
    {k: "sma", n: "Petites entreprises", x: a => isFam("LU1598689153")(a) || isFam("LU1681038672")(a), cars: ["LU1598689153", "LU1681038672"], only: 1, re: /\b(petites? (entreprises?|boites?|valeurs?|capi\w*)|small ?caps?)\b/},
    {k: "sov", n: "Souveraineté européenne", x: isFam("LU3180074463"), cars: ["LU3180074463"], only: 1, re: /\b(souverainete|defense|autonomie strategique|armement)\b/},
    {k: "eau", n: "Eau", x: isFam("FR0011882364"), cars: ["FR0011882364"], only: 1, re: /\beau\b/}]]
];
const THEME = new Map(THEMES.flatMap(g => g[1]).map(t => [t.k, t]));
/* un titre précis se comporte comme un thème */
function themeOf(k) {
  if (THEME.has(k)) return THEME.get(k);
  const a = BY.get(k); if (!a) return null;
  return {k, n: nick(a), title: true, cars: [k], x: b => b.id === k || (a.k === "etf" && b.fam === a.fam) ? 1 : a.k === "act" && b.k === "etf" ? b.top10.reduce((s, x) => s + (FIRM.name(x[0]) === a.name ? x[1] : 0), 0) : 0};
}
const expoTo = (t, st) => st ? st.items.reduce((s, [a, v]) => s + v / st.tot * t.x(a), 0) : 0;

/* ---------- construction ----------
   Ce qui est voulu prend la plus grosse part ; le reste est réparti entre les zones non évitées, à risque égal ;
   chaque ETF est remplacé quand il contient trop de ce qui est évité ; le fonds monétaire règle le risque. */
const RISKS = [{n: "Prudent", vol: 0.06}, {n: "Modéré", vol: 0.1}, {n: "Dynamique"}, {n: "Offensif", hot: true}];
const BASE = {us: ["FR0011871128", "FR0011869270", "FR001400KE06"], eu: ["FR0013412038", "LU0252633754", "FR0010655746"], jp: ["FR0013411980"], em: ["FR0013412020", "FR0011869320", "FR0011440478", "FR0013412004", "FR0013412012"]};
const BRICKS = {us: ["FR0013412269", "FR0011869270", "FR001400KE06"], eu: ["LU1834987890", "LU1834986900", "LU1834983477", "LU1834985845", "LU1834988518", "LU1834988864"]};   // une zone en morceaux, quand un secteur est évité
/* grandes valeurs françaises, de la plus grosse à la plus petite dans le CAC 40 */
const BIG = "LVMH,TotalEnergies,Hermès,Schneider Electric,L'Oréal,Airbus,Sanofi,Safran,Air Liquide,EssilorLuxottica,BNP Paribas,AXA,Vinci,Danone,Saint-Gobain,Engie,Société Générale,Thales,Legrand,Orange,Crédit Agricole,Veolia,Capgemini,Publicis,Kering,Michelin,Pernod Ricard,Dassault Systèmes,STMicroelectronics,ArcelorMittal,Unibail-Rodamco-Westfield,Klépierre,Gecina,Technip Energies,GTT".split(",");
const HOT = {us: ["FR0011871110", "FR0013412269"], eu: ["LU1829219390", "LU1834988518", "LU1834983550"], jp: [], em: ["FR0013412012", "FR0011871078"]};
const WANTED = [0, 0.5, 0.7, 0.8, 0.85];                          // part totale donnée à 1, 2, 3, 4 envies et plus

/* La vision complète. Un plafond (« 20 % max ») mélange le portefeuille sans ce thème et celui qui l'ignore, juste
   ce qu'il faut pour l'atteindre ; une envie chiffrée (« 30 % ») est ajustée jusqu'à tomber dessus. */
function build(vis, held, amount) {
  const on = Object.keys(vis.t).map(k => ({t: themeOf(k), s: vis.t[k], q: vis.q[k]})).filter(x => x.t), want = on.filter(x => x.s > 0), aim = want.filter(x => x.q != null), caps = on.filter(x => x.s < 0).concat(aim), zone = t => THEMES[0][1].includes(t), share = new Map(aim.map(x => [x.t.k, zone(x.t) ? x.q : 0]));
  const base = avoid => compose(want.map(x => ({t: x.t, u: share.get(x.t.k)})), avoid, RISKS[vis.risk], vis.only, held, amount);
  const mixed = (i, avoid) => {
    if (i === caps.length) return base(avoid);
    const {t, q, s} = caps[i], A0 = z => mixed(i + 1, avoid.concat({t, z, rest: s > 0})); if (!q) return A0();
    const B = mixed(i + 1, avoid), eB = expoTo(t, B.st); if (eB <= q + (s > 0 ? 0.015 : 0.002)) return B;
    if (s > 0 && zone(t)) return A0();                          // une envie chiffrée suffit : la diversification n'en rajoute pas
    if (!zone(t)) {                            // un secteur : on remplace l'ETF large d'une zone, puis d'une autre, jusqu'à passer sous le plafond
      const z = ACT.filter(k => refOf(k)).sort((x, y) => t.x(refOf(y)) * B.st.z[y] - t.x(refOf(x)) * B.st.z[x]);
      for (let k = 1; k <= z.length; k++) { const P = A0(z.slice(0, k)); if (expoTo(t, P.st) <= q + 0.002) return P; }
      return A0();
    }
    const A1 = A0(), eA = expoTo(t, A1.st); if (eA >= q) return A1;
    const l = (eB - q) / (eB - eA), m = new Map(); [[A1, l], [B, 1 - l]].forEach(([P, k]) => P.lines.forEach(x => { const y = m.get(x.a.id); if (y) { y.w += x.w * k; x.why.forEach(w => { if (!y.why.includes(w)) y.why.push(w); }); } else m.set(x.a.id, {a: x.a, w: x.w * k, why: x.why.slice()}); }));
    return folio([...m.values()], A1.no.filter(x => B.no.includes(x)));
  };
  let out, best = Infinity; const room = Math.max(0.5, 1 - 0.15 * (want.length - aim.length));      // les envies sans pourcentage gardent une place
  for (let k = 0; k < 8; k++) {
    const P = mixed(0, []), gap = x => P.no.includes(x.t) ? 0 : x.q - expoTo(x.t, P.st), e = aim.reduce((m, x) => m + Math.abs(gap(x)), 0); if (e < best - 0.001) { best = e; out = P; }
    let off = 0; aim.forEach(x => { const d = gap(x), a = share.get(x.t.k), u = Math.max(0, Math.min(1, a + d * (d > 0 && RISKS[vis.risk].vol ? 1.6 : 1))); if (Math.abs(u - a) > 0.004) off = 1; share.set(x.t.k, u); });
    const tot = [...share.values()].reduce((m, x) => m + x, 0); if (tot > room && want.length > aim.length) share.forEach((x, k) => share.set(k, x * room / tot));
    if (!off) break;
  }
  return Object.assign(out, {on});
}
function folio(lines, no) {
  const out = lines.filter(x => x.w >= 0.015), s = out.reduce((q, x) => q + x.w, 0); out.forEach(x => { x.w /= s; });
  return {lines: out.sort((x, y) => y.w - x.w), no, st: measure(new Map(out.map(x => [x.a.id, x.w * 1e4])))};
}
/* un portefeuille pour des envies {t, u: part imposée ou rien} et des thèmes évités {t, z: zones concernées, rest: seulement hors des envies} */
function compose(wants, avoid, risk, only, held, amount) {
  const want = wants.map(x => x.t);
  let cur = null;                                               // zone en train d'être remplie (aucune : les envies)
  const now = () => avoid.filter(x => x.z ? x.z.includes(cur) : cur || !x.rest).map(x => x.t);
  const bad = a => now().reduce((s, t) => s + Math.max(t.x(a), t.swap && ["FR0013412038", "FR0013380607"].includes(a.id) ? 0.03 : 0), 0), lines = new Map();
  const sect = () => now().some(t => !THEMES[0][1].includes(t)), out0 = a => sect() && bad(a) > 0.02;     // un secteur évité ne doit pas rester caché dans un ETF large d'Europe ou de France
  const own = a => (held && [...held.keys()].map(id => BY.get(id)).find(b => b && b.fam === a.fam && b.k === a.k)) || a;     // une part du même indice déjà détenue suffit
  const live = l => l.map(id => BY.get(id)).filter(a => a && PX(a) && !a.stale);
  const put = (a, w, why) => { a = own(a); const x = lines.get(a.id); if (x) { x.w += w; if (!x.why.includes(why)) x.why.push(why); } else lines.set(a.id, {a, w, why: [why]}); };
  const LIM = 0.12, clean = (l, max) => { const s = l.slice().sort((x, y) => bad(x) - bad(y)); return l.find(a => bad(a) <= LIM) || (s[0] && bad(s[0]) <= max ? s[0] : null); }, no = [];
  // une zone sans le secteur évité : ses autres secteurs, séparément
  const bricks = (k, ref) => { if (!sect() || !BRICKS[k] || !ref || bad(ref) <= (k === "us" ? 0.04 : 0.02)) return null; const l = live(BRICKS[k]).filter(a => bad(a) <= 0.02).slice(0, amount < 6000 ? 3 : 5); return l.length > 1 ? l : null; };
  const few = (l, w) => l.slice(0, Math.max(1, Math.floor(w * (risk.vol ? risk.vol / 0.125 : 1) / 0.05)));                                         // pas de ligne minuscule
  // les envies
  const units = want.map(t => t.title && BY.get(t.k).k === "act" ? 0.3 : 1), nW = units.reduce((s, x) => s + x, 0), i = Math.min(4, nW), auto = !want.length ? 0 : WANTED[Math.floor(i)] + (i - Math.floor(i)) * ((WANTED[Math.ceil(i)] || 0.85) - WANTED[Math.floor(i)]);
  const set = wants.reduce((s, x) => s + (x.u || 0), 0), over = Math.max(1, set), nA = units.reduce((s, x, k) => s + (wants[k].u == null ? x : 0), 0), free = Math.max(0, 1 - set / over), each = nA ? (only ? free : Math.min(free, auto * nA / nW)) / nA : 0;
  const part = wants.map((x, k) => x.u != null ? x.u / over : units[k] * each), W = part.reduce((s, x) => s + x, 0);
  let lost = 0;
  want.forEach((t, k) => {
    const w = part[k], others = now().filter(o => o !== t), ok = clean(live(t.cars), LIM);
    if (w < 0.001) return;
    const br = bricks(t.k, live(t.cars)[0]); if (br) return few(br, w).forEach((a, i, l) => put(a, w / l.length, t.n));
    if (ok && !(t.k === "fr" && out0(ok))) return put(ok, w, t.n);
    // pas d'ETF propre : les plus grosses actions du thème, sans celles qu'on évite
    const l = t.pick ? BIG.map(n => A.find(a => a.k === "act" && a.name === n)).filter(a => a && PX(a) && a.pea !== false && t.pick(a) && others.every(o => o.x(a) < 0.5)).slice(0, 6) : [];
    if (l.length > 1) l.forEach(a => put(a, w / l.length, t.n)); else { no.push(t); lost += w; }
  });
  // le reste, réparti entre les zones
  const rest = 1 - W + lost;
  if (rest > 0.001 && only && want.length > no.length) put(refOf("cash"), rest, "Sécurité");
  else if (rest > 0.001) {
    let z = ACT.map(k => { cur = k; const ref = live(BASE[k])[0], hot = risk.hot && live(HOT[k]).find(a => bad(a) <= LIM), as = hot ? [hot] : bricks(k, ref) || [clean(live(BASE[k]), 0.2)].filter(Boolean); return as.length ? {k, as, a: as[0], hot} : null; }).filter(Boolean);
    if (risk.hot && z.filter(x => x.hot).length > 1) z = z.filter(x => x.hot);              // offensif : seulement les zones qui bougent le plus
    if (z.length) { const got = {}; ACT.forEach(k => { got[k] = [...lines.values()].reduce((q, x) => q + x.w * zoneMix(x.a)[k], 0); });       // ce que les envies couvrent déjà
      const n = equalRiskOf(z.map(x => x.a)).map((x, k) => { cur = z[k].k; return x * (1 - bad(z[k].a)); }), w = n.map((x, k) => Math.max(0, x - got[z[k].k])), s = w.reduce((q, x) => q + x, 0), use = s > 0.001 ? w : n, u = use.reduce((q, x) => q + x, 0);
      z.forEach((x, k) => { const w = rest * use[k] / u; if (w > 0.001) few(x.as, w).forEach((a, i, l) => put(a, w / l.length, "Diversification")); }); }
    else put(refOf("cash"), rest, "Sécurité");
  }
  // le niveau de risque
  if (risk.vol) {
    const m = measure(new Map([...lines.values()].map(x => [x.a.id, x.w * 1e4]))), e = Math.min(1, risk.vol / m.vol);
    lines.forEach(x => { x.w *= e; }); if (e < 0.995) put(refOf("cash"), 1 - e, "Sécurité");
  }
  return folio([...lines.values()], no);
}

/* Montants à détenir pour se rapprocher du portefeuille B avec ce qu'on a déjà et ce qu'on ajoute.
   Sans vente, une ligne ne peut que grossir : l'argent neuf va là où il corrige le plus. */
function aimFor(P, B, budget, sell, locks) {
  const held = new Map(P.rows.map(r => [r.a.id, r])), V = P.total + budget, T = B.on.map(x => x.t), own = B.lines.filter(x => x.why.some(w => w !== "Diversification"));
  const vec = a => ZK.map(z => zoneMix(a)[z]).concat(T.map(t => t.x(a)), own.map(o => o.a.id === a.id ? 1 : 0)), want = ZK.map(z => B.st.z[z]).concat(T.map(t => expoTo(t, B.st)), own.map(o => o.w)), q = ZK.map(z => z === "ot" ? 0.3 : 1).concat(T.map(() => 1), own.map(() => 1.5));
  const caps = B.on.map((x, k) => x.s < 0 ? [ZK.length + k, Math.max(x.q || 0, want[ZK.length + k])] : null).filter(Boolean);
  let goal;
  if (sell || !held.size) {
    goal = B.lines.map(x => ({a: x.a, want: x.w * V})); held.forEach(h => { if (!B.lines.some(x => x.a.id === h.a.id)) goal.push({a: h.a, want: 0}); });
    const kept = goal.filter(x => locks.has(x.a.id) && held.has(x.a.id)), over = kept.reduce((s, x) => { const v = held.get(x.a.id).value, d = Math.max(0, v - x.want); x.want = Math.max(v, x.want); return s + d; }, 0), free = goal.filter(x => !kept.includes(x)), sum = free.reduce((s, x) => s + x.want, 0);
    if (over > 0 && sum > 0) free.forEach(x => { x.want *= Math.max(0, 1 - over / sum); });
  } else {
    const list = [...held.values()].map(h => ({a: h.a, h: h.value / V, lo: h.value / V, hi: h.value / V}));
    B.lines.forEach(x => { const y = list.find(q => q.a.id === x.a.id); if (y) y.hi = 1; else list.push({a: x.a, h: 0, lo: 0, hi: 1}); });
    const w = nearest(list, list.map(x => vec(x.a)), want, q); goal = list.map((x, i) => ({a: x.a, want: w[i] * V}));
  }
  goal.forEach(x => { x.f = vec(x.a); });
  return {goal, held, V, budget, want, q, caps, free: sell, locks};
}
function ordersFor(P, B, budget, sell, locks) {
  if (!(P.total + budget > 0)) return null;
  const r = settle(aimFor(P, B, budget, sell, new Set(locks))); return Object.assign(r, {st: measure(r.after)});
}
/* versement à partir duquel la vision est tenue sans rien vendre ; null si aucun montant raisonnable n'y suffit */
function neededFor(P, B, locks) {
  if (!P.rows.length) return Math.ceil(Math.max(...B.lines.map(x => Math.ceil(FEES.minBuy / PX(x.a) - 1e-9) * PX(x.a) / x.w)) / 10) * 10;      // de quoi acheter chaque ligne
  const L = new Set(locks), on = B.on.filter(x => !B.no.includes(x.t)); if (!on.length) return null;
  const ok = m => { const A = aimFor(P, B, m + P.cash, false, L); return on.every(x => { const e = A.goal.reduce((s, y) => s + y.want * x.t.x(y.a), 0) / A.V, g = expoTo(x.t, B.st); return x.s < 0 ? e <= Math.max(x.q || 0, g) + 0.002 : e >= g - 0.03; }); };
  if (ok(0)) return 0;
  let hi = Math.max(100, P.total / 4); while (!ok(hi)) { hi *= 2; if (hi > 10 * P.total || hi + P.total > 150000) return null; }
  let lo = hi > Math.max(100, P.total / 4) ? hi / 2 : 0; for (let k = 0; k < 7; k++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; }
  const u = hi < 1000 ? 10 : hi < 5000 ? 50 : 100; return Math.ceil(hi / u) * u;
}
/* moindres carrés sous contraintes, avec un petit coût à la vente */
function nearest(list, F, goal, q) {
  const n = list.length, lo = Float64Array.from(list.map(x => x.lo)), hi = Float64Array.from(list.map(x => x.hi)), C = 0.02, sLo = lo.reduce((s, x) => s + x, 0);
  if (sLo > 1) for (let i = 0; i < n; i++) lo[i] /= sLo;
  const L = 2 * F.reduce((s, e) => s + e.reduce((p, v, k) => p + q[k] * v * v, 0), 0) + 1e-9;
  let w = project(Float64Array.from(list.map(x => x.h)), lo, hi), y = Float64Array.from(w), t = 1;
  for (let it = 0; it < 3000; it++) {
    const g = goal.map((v, k) => { let s = -v; for (let i = 0; i < n; i++) s += F[i][k] * y[i]; return 2 * q[k] * s; });
    const z = new Float64Array(n);
    for (let i = 0; i < n; i++) z[i] = y[i] - (F[i].reduce((s, e, k) => s + e * g[k], 0) - (y[i] < list[i].h - 1e-9 ? C : 0)) / L;
    const wn = project(z, lo, hi), tn = (1 + Math.sqrt(1 + 4 * t * t)) / 2; let d = 0;
    for (let i = 0; i < n; i++) { y[i] = wn[i] + (t - 1) / tn * (wn[i] - w[i]); d = Math.max(d, Math.abs(wn[i] - w[i])); }
    w = wn; t = tn;
    if (d < 1e-9) break;
  }
  return w;
}
/* projection sur {lo <= w <= hi, somme(w) = 1} */
function project(v, lo, hi) {
  let a = Infinity, b = -Infinity;
  for (let i = 0; i < v.length; i++) { a = Math.min(a, v[i] - hi[i]); b = Math.max(b, v[i] - lo[i]); }
  const out = new Float64Array(v.length);
  for (let it = 0; it < 60; it++) { const m = (a + b) / 2; let s = 0; for (let i = 0; i < v.length; i++) s += Math.min(hi[i], Math.max(lo[i], v[i] - m)); if (s > 1) a = m; else b = m; }
  for (let i = 0; i < v.length; i++) out[i] = Math.min(hi[i], Math.max(lo[i], v[i] - (a + b) / 2));
  return out;
}

/* Des montants visés aux ordres : parts entières, 100 € minimum par achat, frais compris. Avec un petit budget on ne peut pas
   tout acheter : chaque combinaison de lignes est essayée, puis ajustée part par part pour finir au plus près de la vision. */
function settle({goal, held, V, budget, want, q, caps, free, locks}) {
  const X = goal.map(g => { const h = held.get(g.a.id); return {a: g.a, f: g.f, want: g.want, px: PX(g.a), v: h ? h.value : 0, q: h ? h.q : 0, sell: free && !locks.has(g.a.id)}; }).filter(x => x.px), n = X.length, K = want.length;
  const low = x => Math.ceil(FEES.minBuy / x.px - 1e-9), cost = (x, d) => !d ? 0 : d > 0 ? d * x.px + buyFee(x.a, d * x.px) : d * x.px + sellFee(x.a, -d * x.px), spent = d => { let s = 0; for (let i = 0; i < n; i++) s += cost(X[i], d[i]); return s; };
  const score = d => {                                          // écart à la vision, plafonds d'abord, puis argent qui dort et nombre d'ordres
    let tot = 0, extra = 0; const e = new Float64Array(K);
    for (let i = 0; i < n; i++) { const v = X[i].v + d[i] * X[i].px; tot += v; for (let k = 0; k < K; k++) e[k] += v * X[i].f[k]; if (d[i]) extra += 0.0003 + (d[i] < 0 ? -0.01 * d[i] * X[i].px / V : 0); }
    if (!(tot > 0)) return 9;
    let s = extra + 0.6 * Math.pow(Math.max(0, budget - spent(d)) / V, 2); for (let k = 0; k < K; k++) s += q[k] * Math.pow(e[k] / tot - want[k], 2);
    caps.forEach(([k, m]) => { s += 25 * Math.pow(Math.max(0, e[k] / tot - m - 0.003), 2); });
    return s;
  };
  const base = X.map(x => { const over = x.v - x.want; return !x.sell || over < Math.max(Math.min(FEES.minBuy, 0.05 * V), 0.01 * V) ? 0 : x.want < x.px / 2 ? -x.q : -Math.min(x.q, Math.round(over / x.px)); });
  const cash = budget - spent(base), cand = X.map((x, i) => i).filter(i => X[i].want - X[i].v > 0.005 * V && low(X[i]) * X[i].px <= cash + 1e-9).sort((i, j) => X[j].want - X[j].v - X[i].want + X[i].v);
  const fill = set => {
    const d = base.slice(), need = set.reduce((s, i) => s + X[i].want - X[i].v, 0), goalOf = i => cash * (X[i].want - X[i].v) / need;
    set.forEach(i => { d[i] = Math.max(low(X[i]), Math.floor(goalOf(i) / X[i].px + 1e-9)); });
    let left = budget - spent(d);
    while (left < -1e-9) { const i = set.filter(i => d[i] > low(X[i])).sort((i, j) => d[j] * X[j].px - goalOf(j) - d[i] * X[i].px + goalOf(i))[0]; if (i == null) return null; const c = cost(X[i], d[i]), m = Math.max(1, Math.min(d[i] - low(X[i]), Math.ceil(-left / X[i].px))); d[i] -= m; left += c - cost(X[i], d[i]); }
    for (let g = 0; g < 2000; g++) { let b = null; set.forEach(i => { const c = cost(X[i], d[i] + 1) - cost(X[i], d[i]), gap = goalOf(i) - d[i] * X[i].px; if (c <= left + 1e-9 && (!b || gap > b.gap)) b = {i, c, gap}; }); if (!b) break; d[b.i]++; left -= b.c; }
    return d;
  };
  const sets = [[]], h = Math.min(cand.length, 6); for (let m = 1; m < 1 << h; m++) sets.push(cand.slice(0, h).filter((_, k) => m >> k & 1)); for (let k = h + 1; k <= cand.length; k++) sets.push(cand.slice(0, k));
  const tries = sets.map(z => z.length ? fill(z) : base.slice()).filter(Boolean).map(d => ({d, s: score(d)})).sort((a, b) => a.s - b.s).slice(0, 3);
  const up = (i, d) => d >= 0 && d < low(X[i]) ? low(X[i]) : Math.min(d + 1, d < 0 ? 0 : Infinity), down = (i, d) => d > 0 ? d <= low(X[i]) ? 0 : d - 1 : X[i].sell && X[i].q + d > 1e-9 ? Math.max(-X[i].q, d - 1) : d, buy = new Set(cand);
  tries.forEach(t => {
    for (let it = 0; it < 60; it++) {
      let b = null; const test = d => { if (spent(d) > budget + 1e-9) return; const s = score(d); if (s < t.s - 1e-6 && (!b || s < b.s)) b = {d, s}; };
      for (let i = 0; i < n; i++) {
        const D = down(i, t.d[i]), one = t.d.slice(); if (D !== t.d[i]) { one[i] = D; test(one); }
        if (buy.has(i) || t.d[i] < 0) { const o = t.d.slice(); o[i] = up(i, o[i]); test(o); }
        if (D !== t.d[i]) buy.forEach(j => { if (j === i) return; const o = one.slice(); o[j] = up(j, o[j]); const room = Math.floor((budget - spent(o)) / X[j].px); if (room > 0 && room < 40) o[j] += room; test(o); });
      }
      if (!b) break; t.d = b.d; t.s = b.s;
    }
  });
  const d = tries.sort((a, b) => a.s - b.s)[0].d, orders = [], after = new Map();
  X.forEach((x, i) => { const v = x.v + d[i] * x.px; if (v > 0.01) after.set(x.a.id, v); if (d[i]) { const amt = Math.abs(d[i]) * x.px; orders.push({k: d[i] > 0 ? "A" : "V", a: x.a, n: Math.abs(d[i]), amt, fee: d[i] > 0 ? buyFee(x.a, amt) : sellFee(x.a, amt)}); } });
  return {orders: orders.sort((a, b) => a.k === b.k ? b.amt - a.amt : a.k === "V" ? -1 : 1), after, fees: orders.reduce((s, o) => s + o.fee, 0), left: Math.max(0, budget - spent(d))};
}

/* nom court d'un titre : l'indice suivi plutôt que le nom commercial (le code le suit toujours à l'écran) */
function nick(a) {
  if (a.k === "act") return a.name;
  if (isCash(a)) return "Fonds monétaire";
  let n = short(a.name).replace(/^PEA /, "").replace(/\s(UCITS ETF|Acc|Dist|Capi|S)\b/g, "").replace(/\sEUR\b/, "");
  const m = n.match(/^(.*?)\s*\((.+?)\)\s*(.*)$/); if (m) n = `${/msci|s&p|stoxx/i.test(m[2]) ? "" : m[1] + " "}${m[2]} ${m[3]}`;
  return n.replace(/\s+/g, " ").trim();
}

/* ---------- noms d'entreprises ----------
   Les ETF donnent « ALPHABET INC CL A » : on nettoie, et on réunit les doublons. */
const FIRM_FIX = {"TAIWAN SEMICONDUCTOR MANUFAC": "TSMC", "TAIWAN SEMICONDUCTOR": "TSMC", "ADVANCED MICRO DEVICES": "AMD", "META PLATFORMS": "Meta", "SPACE EXPLORATION TECH": "SpaceX", "NVIDIA": "Nvidia",
  "BANCO BILBAO VIZCAYA ARGENTA": "BBVA", "BANCO BILBAO VIZCAYA ARGENTARIA": "BBVA", "BANCO SANTANDER": "Santander", "MITSUBISHI UFJ FINANCIAL": "Mitsubishi UFJ", "SUMITOMO MITSUI FINANCIAL": "Sumitomo Mitsui",
  "SCHNEIDER ELECT": "Schneider Electric", "ROCHE GENUSS": "Roche", "ELI LILLY": "Eli Lilly", "BERKSHIRE HATHAWAY": "Berkshire Hathaway", "JPMORGAN CHASE": "JPMorgan", "LVMH MOET HENNESSY LOUIS VUI": "LVMH", "SAMSUNG ELECTRONIC": "Samsung", "SAMSUNG ELECTRONICS": "Samsung", "TOYOTA MOTOR": "Toyota", "ASTRAZENECA": "AstraZeneca", "NESTLE": "Nestlé", "COCA COLA": "Coca-Cola",
  "MICRON TECHNOLOGY": "Micron", "BAYERISCHE MOTOREN WERKE": "BMW", "UNICREDIT": "UniCredit", "MIZUHO FINANCIAL": "Mizuho", "INDUSTRIA DISENO TEXTIL": "Inditex", "ANHEUSER BUSCH INBEV": "AB InBev", "KONINKLIJKE AHOLD DELHAIZE": "Ahold Delhaize", "ABN AMRO BANK": "ABN Amro", "MEDIATEK": "MediaTek"};
const UPPER = new Set("ASML SAP HSBC BP AXA BMW BNP LVMH ING TSMC AMD RWE BASF KBC ABB UBS GSK IBM SK BHP SSE BAE ABN ENI ENEL NXP AIA HDFC ICICI BBVA KDDI DSV STMICRO UCB AIB MTN ACS CRH RELX".split(" "));
function firmKey(n) {
  return String(n).toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\(.*?\)/g, " ").replace(/\s[-/]\s.*$/, " ").replace(/\.COM\b/g, " ").replace(/[^A-Z0-9&]+/g, " ")
    .replace(/\b(INC|CORP|CORPORATION|LTD|LIMITED|PLC|SA|S A|AG|SE|NV|SPA|CO|COMPANY|GROUP|GROEP|HOLDINGS?|HLDGS?|CL|CLASS|REG|NOM|A S|AS|AB|ASA|OYJ|THE|XETRA|MADRID|PARIS|PFD|JT|JPY50|Y50|ORD|SHS|ADR|SPONSORED|TBK PT|DE|A|B|C|H|GBP|HELSINKI|MILAN|NAMEN|SHARES|ABP|AMSTERDAM|NOK20|25P|BRUXELLES|LONDON|VOR|SME|NOMINATIVE|LM|REGR|CVA|SHRS|UBD|CPO)\b/g, " ").replace(/&\s*$/, "").replace(/\s+/g, " ").trim() || String(n).toUpperCase();
}
const FIRM = (() => {
  const stock = A.filter(a => a.k === "act").map(a => [firmKey(a.name), a.name]), memo = new Map();
  const pretty = k => k.split(" ").map(w => UPPER.has(w) ? w : w.charAt(0) + w.slice(1).toLowerCase()).join(" ");
  return {name: raw => {
    if (!memo.has(raw)) { const k = firmKey(raw), x = stock.find(x => k === x[0] || k.startsWith(x[0] + " ") && x[0].length > 3); memo.set(raw, FIRM_FIX[k] || (x ? x[1] : pretty(k))); }
    return memo.get(raw);
  }};
})();
