const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseArgs, run } = require('../lib/cli');

test('defaults to help', () => {
  assert.deepEqual(parseArgs([]), { command: 'help', flags: {}, rest: [] });
});

test('consumes own flags in both forms, passes the rest through in order', () => {
  assert.deepEqual(parseArgs(['test', '--target', 'prod', '--project=mobile', '-g', 'home', '--config=x.js']), {
    command: 'test', flags: { target: 'prod', config: 'x.js' }, rest: ['--project=mobile', '-g', 'home'],
  });
});

test('rejects unknown command, missing value, target+url', () => {
  assert.throws(() => parseArgs(['tset']), /Unknown command "tset"/);
  assert.throws(() => parseArgs(['test', '--target']), /--target needs a value/);
  assert.throws(() => parseArgs(['test', '--url=']), /--url needs a value/);
  assert.throws(() => parseArgs(['test', '--target', 'a', '--url', 'http://x']), /either --target or --url/);
});

test('init writes template once, refuses overwrite', async (t) => {
  const tmp = path.join(__dirname, '..', '.tmp');
  fs.mkdirSync(tmp, { recursive: true });
  const dir = fs.mkdtempSync(path.join(tmp, 'init-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  t.mock.method(console, 'log', () => {});
  assert.equal(await run(['init'], { cwd: dir }), 0);
  const cfg = require(path.join(dir, 'screenshot-drift.config.js'));
  assert.ok(cfg.targets && cfg.pages);
  await assert.rejects(run(['init'], { cwd: dir }), /already exists/);
});

test('missing config gives actionable error', async () => {
  await assert.rejects(run(['test'], { cwd: '/nonexistent-dir', env: {} }), /not found\. Run "screenshot-drift init"/);
});
