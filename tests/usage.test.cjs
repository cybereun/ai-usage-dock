const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function load(overrides = {}, dependencies = {}) {
  const app = { userAgentFallback: '', requestSingleInstanceLock: () => true, setPath() {},
    getPath: () => path.join(__dirname, '../.test-data'), whenReady: () => ({ then() {} }), on() {} };
  const electron = { app, ipcMain: { on() {}, handle() {} } };
  const context = { require: n => n === 'electron' ? electron : dependencies[n] || require(n),
    process: { ...process, execPath: path.join(__dirname, '../.test-data/electron.exe') },
    __dirname: path.join(__dirname, '../src'), Buffer, URL, setTimeout, clearTimeout, setInterval, clearInterval, ...overrides };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8'), context);
  return context;
}
const plain = v => JSON.parse(JSON.stringify(v));

test('Codex weekly reset preserves days and does not borrow the next section percentage', () => {
  const c = load();
  const usage = c.parseUsage('5시간 단위 한도\n1시간 38분 후 초기화됩니다\n30% 남음\n주간 사용 한도\n6일 20시간 후 초기화됩니다\n89% 남음\n크레딧\n최대 40% 할인');
  assert.equal(usage.h5.pct, 70);
  assert.equal(usage.wk.pct, 11);
  assert.equal(usage.wk.reset, '6일 20시간 후 초기화됩니다');
  assert.equal(c.parseUsage('5-hour limit\nWeekly limit\n80% remaining').h5.na, true);
});

test('Codex supports spaced Korean windows, remaining prefixes, and missing allowances', () => {
  const c = load();
  const v = c.parseUsage('5시간 사용 한도\n남은 사용량 73%\n주간 사용 한도\n사용량 18%');
  assert.equal(v.h5.pct, 27);
  assert.equal(v.wk.pct, 18);
  assert.equal(c.parseUsage('Weekly limit\n80% remaining').h5.na, true);
  assert.equal(c.parseUsage('Weekly limit\nNo allowance information\nCredits\nSave 40%'), null);
});

test('Claude session and weekly usage remain supported', () => {
  const c = load();
  const v = c.parseUsage('Current session\n9% used\nResets in 3 hr 20 min\nWeekly limits\nAll models\n44% used\nResets Dec 9 at 10:00 AM');
  assert.equal(v.h5.pct, 9);
  assert.equal(v.wk.pct, 44);
  assert.equal(v.h5.reset, 'in 3 hr 20 min');
});

test('Antigravity reads structured quotas and model descriptions without rounded remaining loss', () => {
  const c = load();
  const out = JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [
    { name: 'Gemini Models', description: 'Models within this group: Gemini 4 Neon, Orchestrator (Argon)', buckets: [
      { window: 'weekly', remaining_fraction: 0.856, reset_time: '2099-12-08T14:05:22Z' },
      { window: '5h', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' }] },
    { name: 'New Models', buckets: [{ window: 'weekly', remaining_fraction: 0, reset_time: '' }] }
  ] } } });
  const groups = c.parseAgy(out);
  assert.equal(groups['Gemini Models'].wk.pct, 14);
  assert.match(groups['Gemini Models'].models, /Gemini 4 Neon/);
  assert.equal(groups['Gemini Models'].h5.pct, 0);
  assert.equal(groups['New Models'].wk.pct, 100);
});

test('Antigravity keeps legacy TSV support and rejects incomplete values', () => {
  const c = load();
  const groups = c.parseAgy('Gemini Models\tWeekly Limit Remaining\t86%\t2099-12-08T14:05:22Z\nBad\tWeekly Limit Remaining\tNaN\t\nBad\tFive Hour Limit Remaining\t125%\t');
  assert.equal(groups['Gemini Models'].wk.pct, 14);
  assert.equal(groups.Bad, undefined);
});

test('Retired Antigravity groups are replaced even when the refreshed card no longer exists upstream', async () => {
  const c = load();
  vm.runInContext(`store = { accounts: [
    {id:'old',service:'antigravity',mode:'cli',group:'Gemini 4 Argon',label:'개인 · Gemini 4 Argon'},
    {id:'manual',service:'antigravity',mode:'manual',group:'Custom'}
  ], settings: {} }; publish = () => {};`, c);
  vm.runInContext(`globalThis.runSync = () => syncAgyAccounts(store.accounts[0], {
    'Gemini Models': {wk:{pct:14,reset:''},models:'Gemini 4 Neon'},
    'Claude and GPT models': {wk:{pct:0,reset:''},models:'Claude Opus 5.5'}
  });`, c);
  c.runSync();
  const accounts = plain(vm.runInContext('store.accounts', c));
  assert.deepEqual(accounts.filter(a => a.mode === 'cli').map(a => a.group), ['Gemini Models', 'Claude and GPT models']);
  assert.equal(accounts.find(a => a.id === 'manual').group, 'Custom');
  assert.equal(accounts.find(a => a.group === 'Gemini Models').wk.pct, 14);
});

test('Refresh releases a failed account and allows a retry', async () => {
  const c = load();
  vm.runInContext(`store.accounts = [{id:'broken'}]; publish = () => {}; logErr = () => {};
    readAccount = async () => { throw new Error('reader failed'); };`, c);
  await c.refresh();
  assert.equal(vm.runInContext('busy.size', c), 0);
  assert.equal(vm.runInContext('store.accounts[0].loading', c), false);
  assert.equal(vm.runInContext('store.accounts[0].status', c), 'error');
  vm.runInContext(`readAccount = async a => { a.status = 'ok'; };`, c);
  await c.refresh();
  assert.equal(vm.runInContext('store.accounts[0].status', c), 'ok');
});

test('Reader kills its owned browser even when CDP close fails', async () => {
  const { EventEmitter } = require('node:events');
  let kills = 0;
  const child = new EventEmitter(); child.pid = 123; child.kill = () => { kills++; };
  const http = { get(options, callback) {
    const req = new EventEmitter(); req.setTimeout = () => {};
    process.nextTick(() => {
      const res = new EventEmitter(); callback(res);
      res.emit('data', JSON.stringify(options.path === '/json' ? [
        { type: 'page', url: 'https://chatgpt.com/settings/usage', webSocketDebuggerUrl: 'ws://127.0.0.1/page' }
      ] : { webSocketDebuggerUrl: 'ws://127.0.0.1/browser' }));
      res.emit('end');
    });
    return req;
  } };
  const c = load({ setTimeout: (fn, ms) => ms === 3000 ? 0 : setTimeout(fn, 0) }, {
    http, child_process: { ...require('node:child_process'), spawn: () => child }
  });
  vm.runInContext(`cdp = async (_, method) => {
    if (method === 'Browser.close') throw new Error('disconnected');
    return {result:{value:'5-hour limit\\n80% remaining\\nWeekly limit\\n90% remaining'}};
  };`, c);
  await assert.rejects(c.readAccount({ id: 'test', mode: 'auto', url: 'https://chatgpt.com/settings/usage' }), /disconnected/);
  assert.equal(kills, 1, 'The owned hidden launcher must be killed on every exit path');
});

test('Ignored Antigravity groups stay removed and malformed responses preserve saved cards', () => {
  const c = load();
  vm.runInContext(`store = {accounts:[{id:'keep',service:'antigravity',mode:'cli',group:'Gemini Models'}],settings:{ignoredGroups:['New Models']}};`, c);
  vm.runInContext(`syncAgyAccounts(store.accounts[0], {'Gemini Models':{wk:{pct:14}},'New Models':{wk:{pct:50}}});`, c);
  assert.equal(vm.runInContext('store.accounts.length', c), 1);
  assert.throws(() => vm.runInContext('syncAgyAccounts(store.accounts[0], {})', c));
  assert.equal(vm.runInContext('store.accounts[0].id', c), 'keep');
});

test('A stale browser from the previous version is recovered using only the affected profile', async () => {
  const { EventEmitter } = require('node:events');
  let launches = 0, recoveryProfile;
  const http = { get(options, callback) {
    const req = new EventEmitter(); req.setTimeout = () => {};
    process.nextTick(() => {
      const res = new EventEmitter(); callback(res);
      res.emit('data', JSON.stringify(launches < 2 ? null : options.path === '/json' ? [
        { type: 'page', url: 'https://chatgpt.com/settings/usage', webSocketDebuggerUrl: 'ws://127.0.0.1/page' }
      ] : { webSocketDebuggerUrl: 'ws://127.0.0.1/browser' }));
      res.emit('end');
    });
    return req;
  } };
  const c = load({ setTimeout: (fn, ms) => ms === 3000 ? 0 : setTimeout(fn, 0) }, {
    http, child_process: { ...require('node:child_process'),
      spawn() { launches++; const p = new EventEmitter(); p.pid = 123; p.kill = () => {};
        if (launches === 1) process.nextTick(() => p.emit('exit', 0)); return p; },
      execFile(exe, args, options, callback) { recoveryProfile = options.env.AIUD_PROFILE; callback(null, '1'); }
    }
  });
  vm.runInContext(`cdp = async (_, method) => method === 'Browser.close' ? null : {result:{value:'5-hour limit\\n80% remaining\\nWeekly limit\\n90% remaining'}};`, c);
  const account = { id: 'stale', mode: 'auto', url: 'https://chatgpt.com/settings/usage' };
  await c.readAccount(account);
  assert.equal(account.status, 'ok');
  assert.equal(launches, 2);
  assert.equal(recoveryProfile, path.join(__dirname, '../.test-data/profiles/stale'));
});

function workerFixture(reply) {
  const { EventEmitter } = require('node:events');
  const stats = { starts: 0, commands: [] };
  return { stats, dependencies: { child_process: { ...require('node:child_process'),
    execFile() { throw new Error('Reload must use the persistent worker'); },
    spawn(exe, args, options) {
      stats.starts++; assert.equal(args[0], '--usage-server');
      assert.equal(options.env?.AGY_CLI_DISABLE_AUTO_UPDATE, 'true', 'Quota reads must not launch the CLI auto-updater');
      const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter();
      stats.worker = p;
      p.unref = () => {}; p.kill = () => { process.nextTick(() => p.emit('exit', 0)); };
      p.stdin = { on() {}, write(line) {
        const command = line.trim(); stats.commands.push(command);
        const r = reply(command, stats.commands.length);
        process.nextTick(() => p.stdout.emit('data', Buffer.from([r.code || 0, Buffer.from(r.out || '').toString('base64'), Buffer.from(r.err || '').toString('base64')].join('\t') + '\n')));
      } };
      return p;
    }
  } } };
}

test('Concurrent Antigravity cards reuse one background worker across refreshes', async () => {
  let calls = 0;
  const fixture = workerFixture(command => {
    calls++;
    assert.equal(command, 'usage');
    return {out: JSON.stringify({ status: 'SUCCESS', command: { data: { groups: [
      {name:'Gemini Models',buckets:[{window:'weekly',remaining_fraction:0.75}]},
      {name:'Claude and GPT models',buckets:[{window:'5h',remaining_fraction:0.5}]}
    ] } } })};
  });
  const c = load({}, fixture.dependencies);
  vm.runInContext(`store.accounts = [
    {id:'a',service:'antigravity',mode:'cli',group:'Gemini Models'},
    {id:'b',service:'antigravity',mode:'cli',group:'Claude and GPT models'}
  ]; publish = () => {};`, c);
  await c.refresh();
  assert.equal(calls, 1);
  assert.equal(vm.runInContext('store.accounts[0].wk.pct', c), 25);
  assert.equal(vm.runInContext('store.accounts[1].h5.pct', c), 50);
  await c.refresh();
  assert.equal(calls, 2);
  assert.equal(fixture.stats.starts, 1, 'Reload must not launch another worker');
});

test('Older Antigravity CLI falls back only for an unsupported command', async () => {
  let calls = 0;
  const fixture = workerFixture(command => {
    calls++;
    if (calls === 1) return {code:1,err:'unknown command usage'};
    else {
      assert.equal(command, 'legacy');
      return {out:'Gemini Models\tWeekly Limit Remaining\t80%\t'};
    }
  });
  const c = load({}, fixture.dependencies);
  vm.runInContext(`store.accounts = [{id:'a',service:'antigravity',mode:'cli',group:'Gemini Models'}]; publish = () => {};`, c);
  await c.refresh();
  assert.equal(calls, 2);
  assert.equal(vm.runInContext('store.accounts[0].wk.pct', c), 20);
});

test('An exited quota worker is restarted on the next refresh', async () => {
  const fixture = workerFixture(() => ({out:'Gemini Models\tWeekly Limit Remaining\t80%\t'}));
  const c = load({}, fixture.dependencies);
  vm.runInContext(`store.accounts = [{id:'a',service:'antigravity',mode:'cli',group:'Gemini Models'}]; publish = () => {};`, c);
  await c.refresh();
  fixture.stats.worker.emit('exit', 1);
  await c.refresh();
  assert.equal(fixture.stats.starts, 2);
  assert.equal(vm.runInContext('store.accounts[0].status', c), 'ok');
});

test('Automatic reload never falls back to visible Chrome, CLI, or PowerShell when the hidden launcher is absent', async () => {
  const { EventEmitter } = require('node:events');
  let launches = 0;
  const c = load({ setTimeout: (fn, ms) => ms === 3000 ? 0 : setTimeout(fn, 0) }, {
    fs: { ...fs, existsSync: p => String(p).endsWith('hidelaunch.exe') ? false : fs.existsSync(p) },
    child_process: { ...require('node:child_process'),
      spawn() { launches++; const p = new EventEmitter(); p.kill = () => {}; process.nextTick(() => p.emit('exit', 0)); return p; },
      execFile(exe, args, options, callback) { launches++; process.nextTick(() => callback(new Error('not available'), '', '')); }
    }
  });
  const account = { id: 'test', mode: 'auto', url: 'https://chatgpt.com/settings/usage' };
  await c.readAccount(account);
  assert.equal(account.status, 'error');
  await assert.rejects(c.readAgy({ id: 'cli', mode: 'cli' }));
  assert.equal(launches, 0, 'No external process may start without desktop isolation');
});

test('Browser CDP accepts a keepalive ping before the usage response', async () => {
  const { WebSocketServer } = require('ws');
  const server = new WebSocketServer({port:0,host:'127.0.0.1'});
  await new Promise(resolve => server.once('listening', resolve));
  server.on('connection', socket => socket.on('message', () => {
    socket.ping('keepalive');
    socket.send(JSON.stringify({id:1,result:{result:{value:'정상 사용량'}}}));
  }));
  try {
    const c = load();
    const result = await c.cdp('ws://127.0.0.1:'+server.address().port+'/devtools/page/test','Runtime.evaluate',{});
    assert.equal(result?.result?.value, '정상 사용량');
  } finally { for(const socket of server.clients)socket.terminate(); await new Promise(resolve=>server.close(resolve)); }
});
