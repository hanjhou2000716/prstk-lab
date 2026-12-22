const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const tools = JSON.parse(fs.readFileSync(path.join(root, 'src', 'data', 'tools.json'), 'utf8'));

test('catalog has 35 active tools with unique IDs and slugs', () => {
  assert.equal(tools.length, 35);
  assert.equal(new Set(tools.map(tool => tool.id)).size, tools.length);
  assert.equal(new Set(tools.map(tool => tool.slug)).size, tools.length);
});

test('every tool has a safe HTTPS destination and category', () => {
  for (const tool of tools) {
    assert.match(tool.url, /^https:\/\//, tool.id);
    assert.ok(tool.categories.length > 0, tool.id);
    assert.ok(tool.name && tool.brandName, tool.id);
  }
});

test('new catalog entries replace unavailable TradeLens without changing featured tools', () => {
  assert.equal(tools.find(tool => tool.id === 'tradelens'), undefined);
  const expected = {
    'digital-garden': 'research',
    'twrs-matrix': 'strategy',
    'ais-cloud': 'risk'
  };
  for (const [id, category] of Object.entries(expected)) {
    const tool = tools.find(entry => entry.id === id);
    assert.ok(tool, `missing ${id}`);
    assert.deepEqual(tool.categories, [category]);
    assert.equal(tool.status, 'pending-verification');
    assert.equal(tool.featured, false);
  }
  assert.equal(tools.filter(tool => tool.featured).length, 3);
});

test('legacy numeric favorites resolve through the frozen pre-ID catalog', () => {
  const legacy = require('../project-docs/release-0/baseline-tools.json').tools;
  assert.equal(legacy[15].id, 'solitude');
  assert.equal(legacy[19].id, 'margin-copilot');
  assert.equal(legacy[20].id, 'stockvision-ai');
  assert.deepEqual(require('../src/data/legacy-tool-ids.json'), legacy.map(tool => tool.id));
  const main = fs.readFileSync(path.join(root,'src/scripts/main.ts'),'utf8');
  assert.match(main,/legacyToolIds\[index\]/);
  assert.match(main,/toolById\.has\(id\)/);
});

test('remove exactly the selected obsolete cards and add detailed external tool cards', () => {
  for (const id of ['solitude','margin-copilot','rocketstock-ai','echoequity']) {
    assert.equal(tools.some(tool=>tool.id===id),false,id);
  }
  for (const [id, url, category] of [
    ['quants-tw','https://quants.tw/','strategy'],
    ['pod-summarist','https://pod-summarist.rock070.dev/','research'],
    ['kainotes','https://kainotes.app/','research'],
  ]) {
    const t=tools.find(tool=>tool.id===id);
    assert.equal(t.url,url);
    assert.deepEqual(t.categories,[category]);
    assert.equal(t.featured,false);
    assert.equal(t.features.length,2);
    assert.equal(t.targetUsers.length,2);
    assert.ok(t.brandName && t.limitations.length>0);
  }
});

test('new catalog tools remain unfeatured and use the requested categories', () => {
  const expected = {
    'clec-tw': 'research'
  };
  for (const [id, category] of Object.entries(expected)) {
    const tool = tools.find(item => item.id === id);
    assert.ok(tool, `missing ${id}`);
    assert.deepEqual(tool.categories, [category]);
    assert.equal(tool.status, 'pending-verification');
    assert.equal(tool.featured, false);
    assert.match(tool.url, /^https:\/\//);
  }
  assert.equal(tools.filter(tool => tool.featured).length, 3);
});

test('SteadyGo and FinGuider keep their existing categories', () => {
  const expected = { steadygo: 'allocation', finguider: 'explore' };
  for (const [id, category] of Object.entries(expected)) {
    const tool = tools.find(item => item.id === id);
    assert.ok(tool, `missing ${id}`);
    assert.deepEqual(tool.categories, [category]);
    assert.equal(tool.status, 'pending-verification');
    assert.equal(tool.featured, false);
    assert.match(tool.url, /^https:\/\//);
  }
  assert.equal(tools.filter(tool => tool.featured).length, 3);
});
