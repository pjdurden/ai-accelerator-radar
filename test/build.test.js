const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BUILD = path.join(__dirname, '..', 'build.js');

// 30 companies per batch, enough to pass the "real cohort" (20) and curve (25) cut-offs.
const cohort = (batch, extra = {}) => Array.from({ length: 30 }, (_, i) => ({
  name: `${batch} ${i}`, slug: `${batch}-${i}`, batch, status: 'Active', stage: 'Early',
  team_size: 3, tags: ['AI'], industries: ['B2B'], industry: 'B2B',
  one_liner: 'AI for invoices', url: 'https://example.com', all_locations: '', ...extra,
}));

function build(companies, lastUpdated) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-'));
  const all = path.join(dir, 'all.json'), meta = path.join(dir, 'meta.json'), out = path.join(dir, 'out');
  fs.writeFileSync(all, JSON.stringify(companies));
  fs.writeFileSync(meta, JSON.stringify({ last_updated: lastUpdated }));
  fs.mkdirSync(out);
  const run = spawnSync(process.execPath, [BUILD, all, meta, out], { encoding: 'utf8' });
  const read = f => fs.readFileSync(path.join(out, f), 'utf8');
  return { run, read };
}

test('reads the given files and takes the snapshot date from meta.json', () => {
  const { run, read } = build(cohort('Winter 2024'), '2027-02-03T03:55:28.236Z');
  assert.strictEqual(run.status, 0, run.stderr);
  const data = JSON.parse(read('data.json'));
  assert.strictEqual(data.source.lastUpdated, '2027-02-03');
  assert.strictEqual(data.source.totalCompanies, 30);
});

test('batch age is counted from the snapshot season, not a fixed one', () => {
  const years = date => {
    const { run, read } = build(cohort('Winter 2024'), date);
    assert.strictEqual(run.status, 0, run.stderr);
    return JSON.parse(read('data.json')).curveAI.map(d => d.years);
  };
  assert.deepStrictEqual(years('2026-08-12T00:00:00Z'), [2]);
  assert.deepStrictEqual(years('2026-12-31T23:59:59Z'), [2]);
  assert.deepStrictEqual(years('2027-01-01T00:00:00Z'), [3]);
});

test('index.html embeds the same data, whatever characters it holds', () => {
  const one = "AI that costs $& or $' </script><b>";
  const { run, read } = build(cohort('Winter 2024', { one_liner: one }), '2026-08-12T00:00:00Z');
  assert.strictEqual(run.status, 0, run.stderr);
  const payload = /<script id="payload" type="application\/json">(.*?)<\/script>/s.exec(read('index.html'))[1];
  assert.deepStrictEqual(JSON.parse(payload), JSON.parse(read('data.json')));
  assert.strictEqual(JSON.parse(payload).aiCompanies[0].d, one);
});

test('fails without writing when the download is not usable', () => {
  for (const [companies, date] of [[[], '2026-08-12T00:00:00Z'], [cohort('Winter 2024'), undefined]]) {
    const { run, read } = build(companies, date);
    assert.notStrictEqual(run.status, 0);
    assert.throws(() => read('data.json'), { code: 'ENOENT' });
  }
});
