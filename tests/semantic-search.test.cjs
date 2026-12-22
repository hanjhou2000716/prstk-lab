const test = require('node:test');
const assert = require('node:assert/strict');
const tools = require('../src/data/tools.json');

const normalise = value => String(value || '').normalize('NFKC').toLocaleLowerCase('zh-TW').replace(/\s+/g, '');
const score = (tool, rawQuery) => {
  const query = normalise(rawQuery);
  const name = normalise(tool.name);
  const brand = normalise(tool.brandName);
  const aliases = (tool.aliases || []).map(normalise);
  const tags = (tool.tags || []).map(normalise);
  let value = 0;
  if (name === query) value += 10;
  if (brand === query) value += 9;
  if (aliases.some(item => item === query)) value += 8;
  if (name.includes(query) || brand.includes(query)) value += 6;
  if (aliases.some(item => item.includes(query))) value += 4;
  if (tags.some(item => item === query)) value += 5;
  if (tags.some(item => item.includes(query))) value += 3;
  if (normalise(tool.summary).includes(query)) value += 2;
  if (normalise(tool.description).includes(query)) value += 1;
  return value;
};

const acceptanceQueries = ['ETF', 'ETF 重疊', '台股 ETF', '法人', '法人籌碼', '退休', '槓桿', 'AI', '台股', '美股', '回測', '量化', '選股', '技術分析', '風控', '資產配置', '產業輪動', '資金流', 'SMC', '聰明錢', 'Order Block', 'EasyStock', '台股數據', 'DigitalGarden', '數園智庫', 'TWRS', '相對強度', 'AIS Cloud', '智策極光', 'ClecTW', '智集量化', '台股量化', 'SteadyGo', '穩舵智控', '資產巡航', 'FinGuider', '美股智導', '投資導航', 'Quants.tw', '籌碼異動', 'Pod Summarist', 'Podcast 摘要', 'KaiNotes', '財經週報'];

for (const query of acceptanceQueries) {
  test(`semantic search: ${query}`, () => {
    const ranked = tools.map(tool => ({ tool, score: score(tool, query) }))
      .filter(item => item.score > 0)
      .sort((left, right) => right.score - left.score || left.tool.name.localeCompare(right.tool.name, 'zh-TW'));
    assert.ok(ranked.length > 0, `expected a result for ${query}`);
    assert.ok(ranked.slice(0, 3).some(item => item.score >= 3), `expected a relevant top-three result for ${query}`);
  });
}

test('retired brand searches cannot return the removed cards', () => {
  for (const query of ['TWETQ', 'RocketStock', 'Solitude', 'Margin Copilot']) {
    assert.equal(tools.some(tool => score(tool, query) > 0), false, query);
  }
});
