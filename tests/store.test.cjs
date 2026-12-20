const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const vm = require('node:vm');
const path = require('node:path');

// 실제 main.js 를 임시 데이터 폴더로 한 번 실행한 것과 같은 상태를 만든다
const SRC = process.env.AIUD_MAIN || path.join(__dirname, '../src/main.js');
function boot(dir, fsOverride) {
  const app = { userAgentFallback: '', requestSingleInstanceLock: () => true, setPath() {},
    getPath: () => dir, getVersion: () => '0', whenReady: () => ({ then() {} }), on() {} };
  const ipc = {};
  const electron = { app, ipcMain: { on(n, f) { ipc[n] = f; }, handle() {} } };
  const c = { require: n => n === 'electron' ? electron : n === 'fs' && fsOverride ? fsOverride : n === 'ws' ? class {} : require(n),
    process: { ...process, execPath: path.join(dir, 'electron.exe') },
    __dirname: path.join(__dirname, '../src'), Buffer, URL, setTimeout, clearTimeout, setInterval, clearInterval };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(SRC, 'utf8'), c);
  c.load();
  return { c, ipc, run: code => vm.runInContext(code, c), ids: () => [...vm.runInContext('store.accounts.map(a => a.id)', c)] };
}
function seeded(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiud-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  boot(dir).run("store.accounts.push({ id: 'a1', service: 'claude', label: 'one' }, { id: 'a2', service: 'codex', label: 'two' }); publish();");
  return { dir, main: path.join(dir, 'data.json') };
}
const damage = {
  'zero-filled': p => fs.writeFileSync(p, Buffer.alloc(900)),
  empty: p => fs.writeFileSync(p, ''),
  truncated: p => fs.writeFileSync(p, fs.readFileSync(p, 'utf8').slice(0, 60)),
  missing: p => fs.rmSync(p),
};
for (const [name, hit] of Object.entries(damage)) {
  test(`accounts survive a ${name} data.json after a power cut, across restarts`, t => {
    const { dir, main } = seeded(t); hit(main);
    const b = boot(dir);
    assert.deepEqual(b.ids(), ['a1', 'a2']);
    b.run('publish()');
    assert.deepEqual(JSON.parse(fs.readFileSync(main, 'utf8')).accounts.map(a => a.id), ['a1', 'a2']);
    assert.deepEqual(boot(dir).ids(), ['a1', 'a2']);
  });
}
test('a power cut while saving leaves the previous file intact', t => {
  const { dir, main } = seeded(t);
  const before = fs.readFileSync(main, 'utf8');
  boot(dir, { ...fs, renameSync() { throw new Error('power cut'); } }).run("store.accounts[0].label = 'changed'; publish();");
  assert.equal(fs.readFileSync(main, 'utf8'), before);
  assert.deepEqual(boot(dir).ids(), ['a1', 'a2']);
});
test('deleting every account on purpose stays deleted', t => {
  const { dir } = seeded(t);
  boot(dir).run('store.accounts = []; publish()');
  assert.deepEqual(boot(dir).ids(), []);
});
test('an unreadable file with no backup is kept aside, not overwritten', t => {
  const { dir, main } = seeded(t);
  fs.rmSync(main + '.bak', { force: true }); fs.writeFileSync(main, '{"accounts": [broken');
  boot(dir).run('publish()');
  const kept = fs.readdirSync(dir).find(n => n.includes('.corrupt-'));
  assert.ok(kept);
  assert.equal(fs.readFileSync(path.join(dir, kept), 'utf8'), '{"accounts": [broken');
});

const until = async f => { for (let i = 0; i < 60 && !f(); i++) await new Promise(r => setTimeout(r, 50)); };
function withProfiles(t) {
  const { dir } = seeded(t), p = id => path.join(dir, 'profiles', id);
  for (const id of ['a1', 'a2', 'orphan']) { fs.mkdirSync(path.join(p(id), 'Default'), { recursive: true }); fs.writeFileSync(path.join(p(id), 'Default', 'Cookies'), 'x'); }
  return { dir, p };
}
test('deleting an account removes only its own login folder', async t => {
  const { dir, p } = withProfiles(t), b = boot(dir);
  b.ipc.remove(null, 'a1');
  await until(() => !fs.existsSync(p('a1')) && !b.run('store.settings.deletedProfiles.length'));
  assert.equal(fs.existsSync(p('a1')), false);
  assert.ok(fs.existsSync(p('a2')) && fs.existsSync(p('orphan')));
  assert.deepEqual(boot(dir).ids(), ['a2']);
  assert.equal(boot(dir).run('store.settings.deletedProfiles.length'), 0);
});
test('login folder deletion waits for a running read and closes an open login window', async t => {
  const { dir, p } = withProfiles(t), b = boot(dir);
  b.run("busy.add('a1'); loginSessions.set('a1', true); var closed = 0; recoverProfileBrowser = async () => { closed++; return true; };");
  b.ipc.remove(null, 'a1');
  await new Promise(r => setTimeout(r, 400));
  assert.ok(fs.existsSync(p('a1')));
  assert.deepEqual(boot(dir).run('[...store.settings.deletedProfiles].join()'), 'a1'); // 중간에 꺼져도 다음 실행에서 이어서 지운다
  b.run("busy.delete('a1')");
  await until(() => !fs.existsSync(p('a1')));
  assert.equal(fs.existsSync(p('a1')), false); assert.equal(b.run('closed'), 1);
});
test('unsafe ids and ids still in use never delete a folder', async t => {
  const { dir, p } = withProfiles(t), b = boot(dir);
  for (const id of ['a2', '..', '', '../profiles']) await b.c.removeProfile(id);
  assert.ok(fs.existsSync(p('a1')) && fs.existsSync(p('a2')) && fs.existsSync(p('orphan')));
});
