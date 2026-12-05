const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const launcher = path.join(root, 'src/bin/hidelaunch.exe');
const binary = fs.readFileSync(launcher);
assert.equal(binary.readUInt16LE(binary.readUInt32LE(0x3c) + 24 + 68), 2, 'Launcher must use GUI subsystem, not Console');
fs.mkdirSync(path.join(root, '.test-data'), { recursive: true });
const probe = path.join(root, '.test-data/HiddenDesktopProbe.exe');
execFileSync(path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
  ['/nologo', '/target:exe', '/out:' + probe, path.join(__dirname, 'HiddenDesktopProbe.cs')], { windowsHide: true });
const output = execFileSync(launcher, [probe], { windowsHide: true, encoding: 'utf8', timeout: 15000 });
const rows = output.trim().split(/\r?\n/).map(JSON.parse);
assert.equal(rows.length, 2, 'Both the CLI and its subprocess must run');
assert.match(rows[0].desktop, /^aiud-/);
assert.equal(rows[0].console, 0, 'Primary CLI must not allocate a console window');
assert.equal(rows[1].desktop, rows[0].desktop, 'CLI subprocess must remain on the hidden desktop');
console.log('Hidden launcher: GUI subsystem, no primary console, child and grandchild on private desktop: OK');

const ptyOutput = execFileSync(launcher, ['--consoleless', probe], {windowsHide:true,encoding:'utf8',timeout:15000});
const ptyRows = ptyOutput.trim().split(/\r?\n/).map(JSON.parse);
assert.equal(ptyRows.length, 2);
assert.notEqual(ptyRows[0].console, 0, 'CLI must inherit an existing pseudoconsole');
assert.equal(ptyRows[0].visible, false);
assert.equal(ptyRows[1].visible, false);
assert.equal(ptyRows[0].console, ptyRows[1].console, 'Child must reuse the same non-displayable console');
const allocation = JSON.parse(execFileSync(launcher, ['--consoleless', probe, 'allocation-check'], {windowsHide:true,encoding:'utf8',timeout:15000}));
assert.equal(allocation.allocated, false, 'An already attached CLI must not allocate a new normal console');
console.log('ConPTY: CLI and child share an invisible console; new console allocation prevented: OK');

(async () => {
  const child = require('node:child_process').spawn(launcher, ['--usage-server', probe], {windowsHide:true,env:{...process.env,AGY_CLI_DISABLE_AUTO_UPDATE:'true'}});
  const pending = [];
  let buffer = '';
  child.stdout.on('data', data => {
    buffer += data;
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end).replace(/\r$/, ''); buffer = buffer.slice(end + 1);
      pending.shift()?.resolve(line);
    }
  });
  child.on('exit', code => { for (const p of pending.splice(0)) p.reject(new Error('Worker exited: '+code)); });
  const request = () => new Promise((resolve, reject) => { pending.push({resolve,reject}); child.stdin.write('usage\n'); });
  const timer = setTimeout(() => { child.kill(); }, 10000);
  try {
    for (let n = 0; n < 2; n++) {
      const fields = (await request()).split('\t');
      assert.equal(fields[0], '0');
      const result = JSON.parse(Buffer.from(fields[1], 'base64').toString('utf8'));
      assert.match(result.desktop, /^aiud-/); assert.notEqual(result.console, 0); assert.equal(result.visible, false);
      assert.equal(result.updaterDisabled, true, 'The CLI must receive the updater-disable setting through the native launcher');
      assert.equal(child.exitCode, null, 'The same worker must remain alive for the next reload');
    }
    console.log('Persistent quota worker: two requests over the same process, no displayable console: OK');
  } finally { clearTimeout(timer); child.stdin.end(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
