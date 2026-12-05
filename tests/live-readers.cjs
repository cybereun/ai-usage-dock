// Explicit opt-in integration check using existing per-account browser profiles.
// Does not write data.json or print account names, cookies, or page content.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const dataDir = process.env.AIUD_TEST_DATA;
if (!dataDir) throw new Error('Set AIUD_TEST_DATA to an existing app data directory.');
const app = { userAgentFallback: '', requestSingleInstanceLock: () => true, setPath() {},
  getPath: () => dataDir, whenReady: () => ({ then() {} }), on() {} };
const electron = { app, ipcMain: { on() {}, handle() {} } };
const ctx = { require: n => n === 'electron' ? electron : require(n),
  process: { ...process, execPath: path.join(dataDir, '../AI 사용량.exe') },
  __dirname: path.join(__dirname, '../src'), Buffer, URL, setTimeout, clearTimeout, setInterval, clearInterval };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8'), ctx);
vm.runInContext('load(); publish = () => {};', ctx);
(async () => {
  let workerPid;
  for (let run = 1; run <= 2; run++) {
    await ctx.refresh();
    const accounts = vm.runInContext('store.accounts', ctx);
    const currentWorker = vm.runInContext('agyWorker && agyWorker.process.pid', ctx);
    if (workerPid) assert.equal(currentWorker, workerPid, 'Refresh must reuse the same quota worker');
    workerPid = currentWorker;
    console.log(JSON.stringify({ run, quotaWorkerPid: currentWorker, accounts: accounts.map(a => ({ id: a.id, service: a.service,
      group: a.group, models: a.models, status: a.status, msg: a.msg, loading: a.loading, h5: a.h5, wk: a.wk })) }));
    assert.equal(vm.runInContext('busy.size', ctx), 0);
    assert.ok(accounts.every(a => a.mode === 'manual' || a.status === 'ok'), 'All automatic readers must succeed');
    assert.ok(accounts.every(a => !a.loading), 'No account should remain loading');
  }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
