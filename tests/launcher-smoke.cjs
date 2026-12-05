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

(async () => {
  const child = require('node:child_process').spawn(launcher, ['--usage-server', probe], {windowsHide:true});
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
      assert.match(result.desktop, /^aiud-/); assert.equal(result.console, 0);
      assert.equal(child.exitCode, null, 'The same worker must remain alive for the next reload');
    }
    console.log('Persistent quota worker: two requests over the same process, no CLI console: OK');
  } finally { clearTimeout(timer); child.stdin.end(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
