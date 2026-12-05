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
