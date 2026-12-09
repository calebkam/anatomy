// Settings codes. node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert');
const Config = require('../../shared/config.js');
const known = { peg_d: 30, top: 'head', wedge_on: false, tilt: 10 };

test('a settings code round trips and starts with the format and tool', () => {
  const code = Config.encode('pk', { peg_d: 42.5, top: 'saddle', wedge_on: true, tilt: -3 });
  assert.match(code, /^AP1\.pk\.[A-Za-z0-9_-]+$/);
  assert.deepStrictEqual(Config.decode(code, 'pk', known), { peg_d: 42.5, top: 'saddle', wedge_on: true, tilt: -3 });
  // spaces and line breaks from pasting are ignored
  assert.strictEqual(Config.decode(' ' + code.slice(0, 20) + '\n' + code.slice(20) + ' ', 'pk', known).peg_d, 42.5);
});
test('wrong tool, damaged codes, unknown keys and wrong types are refused or dropped', () => {
  const code = Config.encode('pk', { peg_d: 40, bogus: 1, top: 7 });
  assert.deepStrictEqual(Config.decode(code, 'pk', known), { peg_d: 40 });
  assert.throws(() => Config.decode(code, 'bm', known), /different tool/);
  assert.throws(() => Config.decode('hello', 'pk', known), /not a settings code/);
  assert.throws(() => Config.decode(code.slice(0, -6), 'pk', known), /damaged|no settings/);
  assert.throws(() => Config.decode(Config.encode('pk', { nothing: 1 }), 'pk', known), /no settings/);
});
test('text outside ASCII survives', () => {
  assert.strictEqual(Config.decode(Config.encode('bm', { label: 'Hirn é – 脑' }), 'bm', { label: '' }).label, 'Hirn é – 脑');
});
