// Build the AI-accelerator dashboard dataset from the yc-oss/api dump.
// Usage: node build.js <all.json> <meta.json> [output dir, default: this folder]
const fs = require('fs');
const path = require('path');

const [allPath, metaPath, outDir = __dirname] = process.argv.slice(2);
if (!allPath || !metaPath) {
  console.error('usage: node build.js <all.json> <meta.json> [output dir]');
  process.exit(2);
}
const ALL = JSON.parse(fs.readFileSync(allPath, 'utf8'));
if (!Array.isArray(ALL) || !ALL.length) throw new Error(`${allPath}: expected a non-empty list of companies`);
// The dump's own timestamp, so every date below follows the download.
const SNAPSHOT = new Date(JSON.parse(fs.readFileSync(metaPath, 'utf8')).last_updated).toISOString().slice(0, 10);

// ---------- batch ordering ----------
const SEASON = { Winter: 0, Spring: 1, Summer: 2, Fall: 3 };
function batchKey(b) {
  const m = /^(Winter|Spring|Summer|Fall)\s+(\d{4})$/.exec(b || '');
  if (!m) return null;
  return { season: m[1], year: +m[2], ord: +m[2] * 4 + SEASON[m[1]], label: m[1].slice(0, 2).replace('Wi', 'W').replace('Sp', 'Sp').replace('Su', 'S').replace('Fa', 'F') + String(+m[2]).slice(2) };
}
const shortLabel = (b) => {
  const k = batchKey(b); if (!k) return b;
  const s = { Winter: 'W', Spring: 'Sp', Summer: 'S', Fall: 'F' }[k.season];
  return s + String(k.year).slice(2);
};

// ---------- AI detection ----------
const AI_TAGS = new Set(['AI', 'Generative AI', 'AI Assistant', 'Machine Learning', 'ML', 'Conversational AI',
  'AIOps', 'Computer Vision', 'NLP', 'Data Labeling', 'AI-Enhanced Learning', 'AI-powered Drug Discovery',
  'Robotic Process Automation', 'Deep Learning', 'Reinforcement Learning', 'LLM', 'AI Agents']);
const TEXT_AI = /\b(a\.?i\.?|artificial intelligence|llms?|gpt|machine learning|deep learning|neural net|foundation model|generative|copilot|agentic|ai[- ]agents?|transformer models?)\b/i;

function isAITagged(c) { return (c.tags || []).some(t => AI_TAGS.has(t)); }
function text(c) { return `${c.one_liner || ''} || ${c.long_description || ''}`; }
function mentionsAI(c) { return TEXT_AI.test(text(c)); }

// ---------- category classifier (first match wins) ----------
const CATS = [
  'Frontier & Foundation Models',
  'AI Infra & Inference',
  'AI Dev Tools & Agents',
  'B2B AI Applications',
  'Consumer AI',
  'Embodied AI & Robotics',
  'AI × Bio & Health',
];

const RX = {
  frontier: /\b(foundation models?|frontier models?|world models?|we train (our own|large)|training (our own|large) (language|foundation)|base models?|our own (llm|large language model)|pre-?train(ing|ed)? (large|our)|state-of-the-art models?|multimodal models? (for|that)|open-?source (llm|foundation|language model))\b/i,
  infra: /\b(inference|gpu|serving infrastructure|model serving|vector (database|search|db)|fine-?tun|rag\b|training (cluster|infrastructure|runs)|compute (cluster|platform|marketplace)|llmops|mlops|feature store|data pipeline|etl\b|observability|evals?\b|guardrails|prompt management|model gateway|token(s)? (cost|cheaper)|latency|quantiz|distillat|orchestrat(e|ion) (of )?models|ai infrastructure|ml infrastructure|embeddings?)\b/i,
  devtools: /\b(for (software )?(developers|engineers)|developer(s)? (tool|platform|productivity)|code review|coding agent|writes? code|pull requests?|codebase|ci\/cd|sdk\b|api for|open[- ]source (library|framework|tool)|ide\b|devops|testing (framework|automation)|qa automation|software engineer(ing)? (agent|team)|agent (framework|platform|infrastructure) )\b/i,
  bio: /\b(drug discovery|therapeutic|clinical trial|biolog|genom|protein|molecul|patient|diagnos|medical|healthcare|ehr\b|radiolog|pathol|oncolog|prior authorization|rcm\b|biotech|pharma)\b/i,
  robotics: /\b(robot|drone|autonomous vehicle|self-?driving|warehouse automation|manipulat(or|ion)|humanoid|actuator|lidar|physical (world|ai)|embodied)\b/i,
  consumer: /\b(consumers?|everyone|your (life|phone|photos|friends|family|day)|personal (assistant|ai|tutor|trainer|stylist|coach)|dating|social (app|network)|fans?|creators?|gam(ing|es|e) \b|companion|journal|fitness|meditation|shopping assistant|for (students|parents|kids|travelers|home cooks)|b2c|mobile app that)\b/i,
};

const B2B_INDUSTRIES = new Set(['B2B', 'Fintech', 'Real Estate and Construction', 'Industrials', 'Government', 'Education']);
const CONSUMER_INDUSTRIES = new Set(['Consumer']);
const BIO_INDUSTRIES = new Set(['Healthcare']);

function classify(c) {
  const t = text(c);
  const tags = new Set(c.tags || []);
  const inds = new Set(c.industries || []);

  if (RX.frontier.test(t)) return CATS[0];
  if (tags.has('Robotics') || tags.has('Drones') || tags.has('Autonomous Vehicles') || tags.has('Swarm Robotics') || RX.robotics.test(t)) return CATS[5];
  if (BIO_INDUSTRIES.has(c.industry) || tags.has('AI-powered Drug Discovery') || tags.has('Biotech')) return CATS[6];
  if (tags.has('Infrastructure') || tags.has('Data Engineering') || tags.has('Databases') || tags.has('Big Data') || tags.has('AIOps')) return CATS[1];
  if (RX.infra.test(t)) return CATS[1];
  if (tags.has('Developer Tools') || tags.has('DevOps') || tags.has('DevSecOps') || RX.devtools.test(t)) return CATS[2];
  if (RX.bio.test(t)) return CATS[6];
  if (CONSUMER_INDUSTRIES.has(c.industry) || tags.has('Consumer') || RX.consumer.test(t)) return CATS[4];
  if (B2B_INDUSTRIES.has(c.industry) || inds.has('B2B')) return CATS[3];
  return CATS[3];
}

// ---------- build the AI universe ----------
const [snapYear, snapMonth] = SNAPSHOT.split('-').map(Number);
const NOW_ORD = snapYear * 4 + Math.floor((snapMonth - 1) / 3); // same scale as batchKey().ord
const rows = [];
for (const c of ALL) {
  const k = batchKey(c.batch);
  if (!k) continue;
  const tagged = isAITagged(c);
  const mention = mentionsAI(c);
  rows.push({
    name: c.name, slug: c.slug, batch: c.batch, bord: k.ord, byear: k.year, blabel: shortLabel(c.batch),
    status: c.status, stage: c.stage, team: c.team_size || 0, top: !!c.top_company, hiring: !!c.isHiring,
    one: (c.one_liner || '').trim(), url: c.url, loc: c.all_locations || '', ind: c.industry || '',
    ai: tagged, aiText: mention, cat: (tagged || mention) ? classify(c) : null,
  });
}
const AI = rows.filter(r => r.ai || r.aiText);
const AI_STRICT = rows.filter(r => r.ai);

// ---------- batch series ----------
const batches = [...new Set(rows.map(r => r.batch))].filter(b => batchKey(b)).sort((a, b) => batchKey(a).ord - batchKey(b).ord);
// drop batches that are too small to be a real cohort (partial/in-progress)
const batchCount = {}; rows.forEach(r => batchCount[r.batch] = (batchCount[r.batch] || 0) + 1);
const realBatches = batches.filter(b => batchCount[b] >= 20);

const byBatch = realBatches.map(b => {
  const all = rows.filter(r => r.batch === b);
  const tagged = all.filter(r => r.ai);
  const ment = all.filter(r => r.ai || r.aiText);
  const cats = {}; CATS.forEach(c => cats[c] = 0);
  ment.forEach(r => { if (r.cat) cats[r.cat]++; });
  return {
    batch: b, label: shortLabel(b), ord: batchKey(b).ord, year: batchKey(b).year,
    total: all.length, aiTagged: tagged.length, aiAny: ment.length,
    shareTagged: +(100 * tagged.length / all.length).toFixed(1),
    shareAny: +(100 * ment.length / all.length).toFixed(1),
    cats,
  };
});

// ---------- outcomes: only seasoned batches (>= 2.5 yrs since demo day) ----------
const SEASONED_MAX = batchKey('Winter 2024').ord; // batches at or before W24
const seasoned = AI.filter(r => r.bord <= SEASONED_MAX);
const seasonedNonAI = rows.filter(r => !r.ai && !r.aiText && r.bord <= SEASONED_MAX);

function outcomeMix(list) {
  const o = { Public: 0, Acquired: 0, Growth: 0, Active: 0, Inactive: 0 };
  list.forEach(r => {
    if (r.status === 'Public') o.Public++;
    else if (r.status === 'Acquired') o.Acquired++;
    else if (r.status === 'Inactive') o.Inactive++;
    else if (r.stage === 'Growth') o.Growth++;
    else o.Active++;
  });
  const n = list.length || 1;
  return { n: list.length, counts: o, pct: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(100 * v / n).toFixed(1)])) };
}

const outcomesByCat = CATS.map(cat => ({ cat, ...outcomeMix(seasoned.filter(r => r.cat === cat)) }));

// AI vs non-AI must be AGE-MATCHED: the full non-AI set reaches back to 2005 and
// would otherwise show a fake acquisition edge that is really just extra years.
const MATCH_LO = batchKey('Winter 2019').ord, MATCH_HI = batchKey('Winter 2024').ord;
const inWindow = r => r.bord >= MATCH_LO && r.bord <= MATCH_HI;
const outcomeAIvsNot = {
  window: 'W19–W24',
  ai: outcomeMix(AI.filter(inWindow)),
  nonAI: outcomeMix(rows.filter(r => !r.ai && !r.aiText && inWindow(r))),
};

// YC's OWN "top company" designation — the accelerator's revealed outcome signal.
const topCos = rows.filter(r => r.top);
const topByEra = {};
topCos.forEach(r => {
  const era = r.byear <= 2012 ? '2005–2012' : r.byear <= 2017 ? '2013–2017' : r.byear <= 2021 ? '2018–2021' : '2022–2026';
  topByEra[era] = topByEra[era] || { n: 0, ai: 0 };
  topByEra[era].n++; if (r.ai || r.aiText) topByEra[era].ai++;
});
// denominator: companies funded per era, so we can show hit-rate not just count
const eraTotals = {};
rows.forEach(r => {
  const era = r.byear <= 2012 ? '2005–2012' : r.byear <= 2017 ? '2013–2017' : r.byear <= 2021 ? '2018–2021' : '2022–2026';
  eraTotals[era] = (eraTotals[era] || 0) + 1;
});
const topEra = Object.keys(eraTotals).sort().map(era => ({
  era, funded: eraTotals[era], top: (topByEra[era] || { n: 0 }).n, aiTop: (topByEra[era] || { ai: 0 }).ai,
  rate: +(100 * (topByEra[era] || { n: 0 }).n / eraTotals[era]).toFixed(2),
}));

// ---------- graduation-to-Growth by batch age (the "does it break out" curve) ----------
function gradCurve(list) {
  const byAge = {};
  list.forEach(r => {
    const ageQ = NOW_ORD - r.bord;         // quarters since batch
    const yrs = Math.floor(ageQ / 4);
    if (yrs < 0 || yrs > 10) return;
    byAge[yrs] = byAge[yrs] || { n: 0, growth: 0, dead: 0 };
    byAge[yrs].n++;
    if (r.stage === 'Growth' || r.status === 'Public' || r.status === 'Acquired') byAge[yrs].growth++;
    if (r.status === 'Inactive') byAge[yrs].dead++;
  });
  return Object.entries(byAge).map(([y, v]) => ({ years: +y, n: v.n, breakout: +(100 * v.growth / v.n).toFixed(1), dead: +(100 * v.dead / v.n).toFixed(1) }))
    .sort((a, b) => a.years - b.years).filter(d => d.n >= 25);
}
const curveAI = gradCurve(AI);
const curveNonAI = gradCurve(rows.filter(r => !r.ai && !r.aiText));

// ---------- crowding vs breakout (the apply-here quadrant) ----------
const RECENT_MIN = batchKey('Winter 2025').ord;
const recent = AI.filter(r => r.bord >= RECENT_MIN);
const quadrant = CATS.map(cat => {
  const rec = recent.filter(r => r.cat === cat);
  const sea = seasoned.filter(r => r.cat === cat);
  const om = outcomeMix(sea);
  const teamMed = median(sea.filter(r => r.team > 0).map(r => r.team));
  return {
    cat,
    recentCount: rec.length,
    recentShare: +(100 * rec.length / (recent.length || 1)).toFixed(1),
    seasonedN: sea.length,
    breakout: +(om.pct.Public + om.pct.Acquired + om.pct.Growth).toFixed(1),
    mortality: om.pct.Inactive,
    medTeam: teamMed,
  };
});
function median(a) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

// ---------- team-size (traction proxy) by category, seasoned cohorts ----------
const teamByCat = CATS.map(cat => {
  const l = seasoned.filter(r => r.cat === cat && r.team > 0).map(r => r.team).sort((a, b) => a - b);
  const p = q => l.length ? l[Math.min(l.length - 1, Math.floor(q * l.length))] : 0;
  return { cat, n: l.length, p50: median(l), p75: p(0.75), p90: p(0.90), big: l.filter(x => x >= 50).length };
});

// ---------- category mix in the last 4 batches vs 4 batches, 3 years ago ----------
const mixNow = {}, mixThen = {};
CATS.forEach(c => { mixNow[c] = 0; mixThen[c] = 0; });
AI.filter(r => r.bord >= RECENT_MIN).forEach(r => r.cat && mixNow[r.cat]++);
AI.filter(r => r.bord >= batchKey('Winter 2022').ord && r.bord <= batchKey('Winter 2023').ord).forEach(r => r.cat && mixThen[r.cat]++);

// ---------- notable companies (for the leaderboard) ----------
const notable = AI.filter(r => r.top || r.stage === 'Growth' || r.status === 'Public' || r.team >= 60)
  .sort((a, b) => (b.top - a.top) || (b.team - a.team))
  .slice(0, 120)
  .map(r => ({ name: r.name, batch: r.blabel, bord: r.bord, cat: r.cat, status: r.status, stage: r.stage, team: r.team, top: r.top, one: r.one.slice(0, 130), url: r.url }));

// ---------- geography ----------
const geo = {};
AI.filter(r => r.bord >= RECENT_MIN).forEach(r => {
  const l = r.loc.includes('San Francisco') ? 'San Francisco' : r.loc.includes('New York') ? 'New York'
    : r.loc.includes('CA, USA') ? 'Rest of Bay Area / CA' : r.loc.includes('USA') ? 'Rest of US'
      : r.loc.trim() === '' ? 'Unlisted / remote' : 'International';
  geo[l] = (geo[l] || 0) + 1;
});

const out = {
  generated: new Date().toISOString().slice(0, 10),
  source: { name: 'yc-oss/api', url: 'https://github.com/yc-oss/api', lastUpdated: SNAPSHOT, totalCompanies: ALL.length },
  cats: CATS,
  byBatch, outcomesByCat, outcomeAIvsNot, curveAI, curveNonAI, quadrant, teamByCat,
  mixNow, mixThen, notable, geo, topEra,
  topAI: topCos.filter(r => r.ai || r.aiText).sort((a, b) => b.bord - a.bord)
    .map(r => ({ name: r.name, batch: r.blabel, cat: r.cat, status: r.status, team: r.team, one: r.one.slice(0, 110), url: r.url })),
  totals: {
    all: rows.length, aiTagged: AI_STRICT.length, aiAny: AI.length,
    recentAI: recent.length, recentAll: rows.filter(r => r.bord >= RECENT_MIN).length,
    seasonedAI: seasoned.length,
  },
  aiCompanies: AI.map(r => ({ n: r.name, b: r.blabel, o: r.bord, c: r.cat, s: r.status, g: r.stage, t: r.team, u: r.url, d: r.one.slice(0, 120) })),
};

const json = JSON.stringify(out);
const template = fs.readFileSync(path.join(__dirname, 'template.html'), 'utf8');
fs.writeFileSync(path.join(outDir, 'data.json'), json);
// Function replacement: company text may hold "$&", which a plain string would expand.
fs.writeFileSync(path.join(outDir, 'index.html'), template.replace('__DATA__', () => json.replace(/</g, '\\u003c')));
console.log('AI (tagged):', AI_STRICT.length, ' AI (tag or mention):', AI.length, ' of', rows.length);
console.log('\nlatest batches:'); byBatch.slice(-8).forEach(b => console.log(b.label, 'n=' + b.total, 'aiTag=' + b.aiTagged, b.shareTagged + '%', 'aiAny=' + b.shareAny + '%'));
console.log('\nmix now (W25+):', mixNow);
console.log('mix 3y ago (W22-W23):', mixThen);
console.log('\noutcomes by cat (seasoned <=W24):'); outcomesByCat.forEach(o => console.log(o.cat.padEnd(30), 'n=' + String(o.n).padEnd(5), JSON.stringify(o.pct)));
console.log('\nAI vs nonAI:', JSON.stringify(outcomeAIvsNot.ai.pct), JSON.stringify(outcomeAIvsNot.nonAI.pct));
console.log('\nquadrant:'); quadrant.forEach(q => console.log(q.cat.padEnd(30), 'recent=' + q.recentCount, 'breakout=' + q.breakout + '%', 'dead=' + q.mortality + '%', 'medTeam=' + q.medTeam));
console.log('\ncurveAI:', JSON.stringify(curveAI));
console.log('geo:', geo);
