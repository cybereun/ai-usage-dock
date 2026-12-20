const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, globalShortcut, powerMonitor, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');

app.userAgentFallback = app.userAgentFallback.replace(/ Electron\/\S+/, '').replace(/ ai-usage-dock\/\S+/, '');
// 설정·로그인 정보는 C: 드라이브가 아니라 exe 옆 data 폴더에 저장
try { const dd = path.join(path.dirname(process.execPath), 'data'); fs.mkdirSync(dd, { recursive: true }); fs.accessSync(dd, fs.constants.W_OK); app.setPath('userData', dd); } catch {} // 쓰기 불가(예: Program Files)면 기본 위치 사용
if (!app.requestSingleInstanceLock()) app.quit();
const { spawn, execFile } = require('child_process');
// 구글 로그인은 앱 내장 브라우저를 막으므로, 설치된 Chrome(없으면 Edge)을 계정별 전용 프로필로 사용한다
const browserExe = () => [process.env.ProgramFiles + '\\Google\\Chrome\\Application\\chrome.exe', process.env['ProgramFiles(x86)'] + '\\Google\\Chrome\\Application\\chrome.exe', process.env.LOCALAPPDATA + '\\Google\\Chrome\\Application\\chrome.exe', process.env['ProgramFiles(x86)'] + '\\Microsoft\\Edge\\Application\\msedge.exe', process.env.ProgramFiles + '\\Microsoft\\Edge\\Application\\msedge.exe'].find(p => fs.existsSync(p));
const profileDir = (id) => path.join(app.getPath('userData'), 'profiles', id);

const SERVICES = {
  claude: { name: 'Claude', color: '#d97757', url: 'https://claude.ai/settings/usage', mode: 'auto' },
  codex: { name: 'Codex', color: '#10a37f', url: 'https://chatgpt.com/settings/usage?tab=overview', mode: 'auto' },
  gemini: { name: 'Gemini', color: '#4f8cff', url: 'https://gemini.google.com/app', mode: 'manual' },
  antigravity: { name: 'Antigravity', color: '#a855f7', url: '', mode: 'cli' },
  grok: { name: 'Grok', color: '#9ca3af', url: 'https://grok.com', mode: 'manual' },
  custom: { name: '기타', color: '#f59e0b', url: '', mode: 'manual' },
};

const DEFAULT_SETTINGS = { topTrigger: true, clockTrigger: true, intervalMin: 10, autoStart: false, topWidth: 420 };
let store = { accounts: [], settings: { ...DEFAULT_SETTINGS } };
let widget, settingsWin, tray;
let pinned = false, visible = false, mode = 'top', widgetH = 200, hideTimer = 0, dwell = 0;
const WIDTH = 760;

const file = () => path.join(app.getPath('userData'), 'data.json');
const backupFile = () => file() + '.bak';
let lastSaved = '';
function readStore(p) {
  const d = JSON.parse(fs.readFileSync(p, 'utf8'));
  if (!d || !Array.isArray(d.accounts)) throw new Error('계정 목록이 없는 저장 파일: ' + path.basename(p));
  return d;
}
function load() {
  let d = null;
  for (const p of [file(), backupFile()]) {
    try { d = readStore(p); if (p !== file()) logErr('data.json 을 읽지 못해 백업에서 계정을 복구했어요'); break; }
    catch (e) {
      if (e.code === 'ENOENT') continue;
      logErr(e);
      // 깨진 파일은 빈 목록으로 덮어쓰기 전에 따로 남겨 둔다
      try { fs.copyFileSync(p, p + '.corrupt-' + Date.now()); } catch (e2) { logErr(e2); }
    }
  }
  if (!d) return;
  store = { accounts: d.accounts, settings: { ...DEFAULT_SETTINGS, ...d.settings } };
  if (store.settings.intervalMin === 3) store.settings.intervalMin = 10;
  store.accounts.forEach(a => { a.loading = false; if (/^https:\/\/chatgpt\.com\/codex\/(?:cloud\/)?settings\/usage\/?$/.test(a.url)) a.url = SERVICES.codex.url; });
}
// 임시 파일에 쓰고 디스크까지 내린 뒤(fsync) 이름을 바꾼다. 쓰는 도중 전원이 꺼져도 이전 파일이 온전히 남는다.
function writeSafe(p, text) {
  const tmp = p + '.tmp', fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, p);
}
function save() {
  const text = JSON.stringify(store, (k, v) => k === 'loading' ? undefined : v, 1);
  if (text === lastSaved) return;
  try { writeSafe(file(), text); writeSafe(backupFile(), text); lastSaved = text; } catch (e) { logErr(e); }
}
function publish() {
  const payload = { accounts: store.accounts, settings: store.settings, services: SERVICES, update, version: app.getVersion() };
  for (const w of [widget, settingsWin]) if (w && !w.isDestroyed()) w.webContents.send('state', payload);
  save();
}

// ---------- 사용량 읽기 ----------
function parseUsage(text) {
  const lines = text.split(/\n+/).map(s => s.trim()).filter(Boolean);
  const session = /current session|5[\s-]?hours?(?:\s+(?:usage|limit))?|5\s*시간(?:\s*(?:단위|사용))?\s*한도|현재 세션|^5\s*시간$/i;
  const weekly = /이번 주|weekly(?:\s+(?:usage|limits?))?|this week|per week|주간(?:\s*사용)?\s*한도|^주간$/i;
  const boundary = /credits?|크레딧|사용 한도 초기화|rate.limit resets?|code review|코드 리뷰|daily limit|일일 한도/i;
  const find = re => {
    const index = lines.findIndex(l => re.test(l)); if (index < 0) return null;
    const block = [lines[index]];
    for (let i = index + 1; i < lines.length && block.join('\n').length < 500; i++) {
      if (session.test(lines[i]) || weekly.test(lines[i]) || boundary.test(lines[i])) break;
      block.push(lines[i]);
    }
    const seg = block.join('\n');
    const p = /(\d+(?:\.\d+)?)\s*%/.exec(seg);
    if (!p) return null;
    let pct = parseFloat(p[1]);
    const pctLine = block.find(l => /\d\s*%/.test(l)) || '';
    const rem = /remaining|left|남음|남았|남은|잔여/i.test(pctLine);
    if (rem) pct = 100 - pct;
    const reset = block.find(l => /resets?|재설정|초기화/i.test(l)) || '';
    return { pct: clampPct(pct), reset: reset.replace(/^(재설정|resets?)\s*[:：]?\s*/i, '') };
  };
  const h5 = find(session), wk = find(weekly);
  return h5 || wk ? { h5: h5 || { pct: 0, reset: '', na: true }, wk: wk || { pct: 0, reset: '', na: true } } : null;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// 자동 조회는 전용 숨김 데스크톱에서만 실행한다. 실행기가 없으면 창을 띄우지 않고 중단한다.
const HL = path.join(__dirname, 'bin', 'hidelaunch.exe').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
const hasHL = fs.existsSync(HL);
const HIDDEN_REQUIRED = '숨김 실행기가 없어 자동 조회를 중단했어요. 앱을 다시 설치해 주세요.';
// 읽기용 Chrome 이 쌓는 캐시·임시 데이터를 지워 로그인 폴더가 커지지 않게 한다 (쿠키·로그인은 유지)
const JUNK_TOP = ['DeferredBrowserMetrics', 'WasmTtsEngine', 'ActorSafetyLists', 'GrShaderCache', 'ShaderCache', 'GraphiteDawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'component_crx_cache', 'optimization_guide_model_store', 'OptGuideOnDeviceModel', 'Crashpad', 'BrowserMetrics', 'Safe Browsing', 'segmentation_platform', 'extensions_crx_cache', 'Subresource Filter', 'OnDeviceHeadSuggestModel', 'screen_ai', 'AutofillStates', 'FileTypePolicies', 'MEIPreload', 'PrivacySandboxAttestationsPreloaded', 'TrustTokenKeyCommitments', 'WidevineCdm', 'Certificate Revocation Lists'];
const JUNK_DEFAULT = ['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'Service Worker', 'File System', 'Extensions', 'blob_storage', 'shared_proto_db', 'optimization_guide_prediction_model_downloads'];
function cleanProfile(dir) {
  const rm = (p) => fs.rm(p, { recursive: true, force: true }, () => {});
  for (const n of JUNK_TOP) rm(path.join(dir, n));
  for (const n of JUNK_DEFAULT) rm(path.join(dir, 'Default', n));
}
function cleanAllProfiles() { try { for (const d of fs.readdirSync(path.join(app.getPath('userData'), 'profiles'))) cleanProfile(profileDir(d)); } catch {} }const AGY = process.env.LOCALAPPDATA + '\\agy\\bin\\agy.exe';
const fmtReset = (iso) => { const ms = Date.parse(iso) - Date.now(); if (!(ms > 0)) return ''; const m = Math.round(ms / 60000), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60); return (d ? d + '일 ' : '') + (h ? h + '시간 ' : '') + (d ? '' : (m % 60) + '분 ') + '후 초기화'; };
const uid = () => Math.random().toString(36).slice(2, 9);
const AGY_NAMES = { 'gemini models': 'Gemini 모델', 'claude and gpt models': 'Claude·GPT 모델' };
const agyName = (g) => AGY_NAMES[g.toLowerCase()] || g;
const clampPct = (n) => Math.max(0, Math.min(100, Math.round(n)));
function parseAgy(out) {
  const groups = {};
  out = out.replace(/\x1b\[[0-9;]*m/g, '').trim();
  if (out.startsWith('{')) {
    const data = JSON.parse(out);
    if (data.status && data.status !== 'SUCCESS') throw new Error('Antigravity 사용량 조회에 실패했어요. agy 로그인 상태를 확인해 주세요.');
    const source = data.command?.data?.groups;
    if (Array.isArray(source)) {
      for (const g of source) {
        if (!g.name || !Array.isArray(g.buckets)) continue;
        const parsed = { models: String(g.description || '').replace(/^Models within this group:\s*/i, '') };
        for (const b of g.buckets) {
          const kind = b.window === '5h' ? 'h5' : b.window === 'weekly' ? 'wk' : null;
          if (!kind || typeof b.remaining_fraction !== 'number' || !Number.isFinite(b.remaining_fraction) || b.remaining_fraction < 0 || b.remaining_fraction > 1) continue;
          parsed[kind] = { pct: clampPct(100 * (1 - b.remaining_fraction)), reset: fmtReset(b.reset_time) };
        }
        if (parsed.h5 || parsed.wk) groups[g.name] = parsed;
      }
      return groups;
    }
    return typeof data.response === 'string' ? parseAgy(data.response) : groups;
  }
  for (const l of out.split(/\r?\n/)) {
    const c = l.split('\t'); if (c.length < 3) continue;
    const kind = /five hour/i.test(c[1]) ? 'h5' : /weekly/i.test(c[1]) ? 'wk' : null; if (!kind) continue;
    const pct = parseFloat(c[2]); if (!c[0].trim() || !Number.isFinite(pct) || pct < 0 || pct > 100) continue;
    (groups[c[0].trim()] ||= {})[kind] = { pct: clampPct(100 - pct), reset: fmtReset(c[3]) };
  }
  return groups;
}
const applyAgy = (acc, g) => Object.assign(acc, { h5: g.h5 || { pct: 0, reset: '', na: true }, wk: g.wk || { pct: 0, reset: '', na: true }, models: g.models || '', status: 'ok', msg: '', updated: Date.now() });
function syncAgyAccounts(acc, groups) {
  const keys = Object.keys(groups);
  if (!keys.length) throw new Error('Antigravity 사용량 형식을 읽지 못했어요. agy 업데이트·로그인을 확인해 주세요.');
  const keyOf = g => keys.find(k => k.toLowerCase() === String(g || 'Gemini Models').toLowerCase());
  // 성공한 전체 응답에서만 사라진 그룹을 정리한다. 로그인 실패 시 기존 카드는 보존한다.
  store.accounts = store.accounts.filter(a => a.service !== 'antigravity' || a.mode !== 'cli' || keyOf(a.group));
  for (const a of store.accounts.filter(a => a.service === 'antigravity' && a.mode === 'cli')) {
    const key = keyOf(a.group); a.group = key; applyAgy(a, groups[key]);
  }
  const have = new Set(store.accounts.filter(a => a.service === 'antigravity' && a.mode === 'cli').map(a => a.group.toLowerCase()));
  const ignored = (store.settings.ignoredGroups || []).map(x => x.toLowerCase());
  const prefix = (acc.label || '').split(' · ')[0];
  for (const g of Object.keys(groups)) {
    if (have.has(g.toLowerCase()) || ignored.includes(g.toLowerCase())) continue;
    have.add(g.toLowerCase());
    store.accounts.push(applyAgy({ id: uid(), service: 'antigravity', group: g, label: [prefix, agyName(g)].filter(Boolean).join(' · '), url: '', mode: 'cli' }, groups[g]));
  }
}
let agyPending = null;
let agyWorker = null;
function stopAgyWorker() {
  const worker = agyWorker; agyWorker = null;
  if (worker) { worker.fail(new Error('Antigravity 백그라운드 조회가 종료됐어요. 다시 읽어 주세요.')); worker.process.kill(); }
}
function runAgyCommand(command) {
  if (!hasHL) return Promise.reject(new Error(HIDDEN_REQUIRED));
  if (!agyWorker) {
    // 조회가 CLI 자체의 15분 주기 업데이트 프로세스를 실행하지 않도록 한다.
    const p = spawn(HL, ['--usage-server', fs.existsSync(AGY) ? AGY : 'agy'], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
    });
    const worker = { process: p, pending: null, buffer: '', fail(error) {
      if (this.pending) { clearTimeout(this.pending.timer); this.pending.reject(error); this.pending = null; }
    } };
    agyWorker = worker;
    p.stdout.on('data', data => {
      worker.buffer += data.toString('utf8');
      let end;
      while ((end = worker.buffer.indexOf('\n')) >= 0) {
        const line = worker.buffer.slice(0, end).replace(/\r$/, ''); worker.buffer = worker.buffer.slice(end + 1);
        const pending = worker.pending; if (!pending) continue;
        worker.pending = null; clearTimeout(pending.timer);
        const fields = line.split('\t');
        const output = Buffer.from(fields[1] || '', 'base64').toString('utf8');
        const error = Buffer.from(fields[2] || '', 'base64').toString('utf8');
        if (fields[0] === '0') pending.resolve(output);
        else { const e = new Error('agy CLI 조회 실패'); e.unsupported = /unknown (?:command|flag)|unrecognized|not defined|flag provided but not defined/i.test(error || output); pending.reject(e); }
      }
    });
    const failed = () => { worker.fail(new Error('Antigravity 백그라운드 조회를 실행하지 못했어요.')); if (agyWorker === worker) agyWorker = null; };
    p.on('error', failed); p.on('exit', failed); p.stdin.on('error', failed);
    p.stderr.on('data', () => {});
    // 종료 시 파이프 EOF 로 작업자도 종료된다. 단발 검증 스크립트의 종료도 막지 않는다.
    p.unref(); for (const pipe of [p.stdin, p.stdout, p.stderr]) if (pipe.unref) pipe.unref();
  }
  const worker = agyWorker;
  if (worker.pending) return Promise.reject(new Error('Antigravity 사용량을 읽는 중이에요.'));
  return new Promise((resolve, reject) => {
    worker.pending = { resolve, reject, timer: setTimeout(() => { stopAgyWorker(); }, 55000) };
    try { worker.process.stdin.write(command + '\n'); } catch (e) { worker.fail(e); stopAgyWorker(); }
  });
}
app.on('before-quit', stopAgyWorker);
async function readAgy(acc) {
  if (!hasHL) throw new Error(HIDDEN_REQUIRED);
  if (!agyPending) {
    agyPending = (async () => {
      let out;
      try { out = await runAgyCommand('usage'); }
      catch (e) {
        if (!e.unsupported) throw new Error('agy CLI 사용량 조회에 실패했어요 (설치·로그인 또는 연결 확인)');
        out = await runAgyCommand('legacy');
      }
      const groups = parseAgy(out);
      if (!Object.keys(groups).length) throw new Error('Antigravity 사용량 형식을 읽지 못했어요. agy 업데이트·로그인을 확인해 주세요.');
      return groups;
    })().finally(() => { agyPending = null; });
  }
  syncAgyAccounts(acc, await agyPending);
}
const loginSessions = new Map();
function recoverProfileBrowser(id) {
  if (!hasHL) return Promise.resolve(false);
  // 구버전에서 남은 브라우저는 새 포트로 열리지 않는다. 이 앱의 해당 프로필만 복구한다.
  const script = "$pattern = '--user-data-dir=\"?' + [regex]::Escape($env:AIUD_PROFILE) + '\"?(?=\\s|$)'; $count = 0; Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(chrome|msedge)\\.exe$' -and $_.CommandLine -notmatch '--type=' -and $_.CommandLine -match $pattern } | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; $count++ }; Write-Output $count";
  const args = ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
  return new Promise(resolve => execFile(HL, ['--consoleless', 'powershell.exe', ...args],
    { timeout: 15000, windowsHide: true, env: { ...process.env, AIUD_PROFILE: profileDir(id) } },
    (error, out) => resolve(!error && Number(out.trim()) > 0)));
}
async function readAccount(acc, recovered = false) {
  if (loginSessions.has(acc.id)) return;
  if (acc.mode === 'cli') return readAgy(acc);
  if (acc.mode === 'manual') { acc.status = 'manual'; acc.updated = Date.now(); return; }
  if (!hasHL) { acc.status = 'error'; acc.msg = HIDDEN_REQUIRED; return; }
  if (!acc.url) { acc.status = 'error'; acc.msg = 'URL 이 비어 있어요'; return; }
  const exe = browserExe();
  if (!exe) { acc.status = 'error'; acc.msg = 'Chrome 또는 Edge 가 필요해요'; return; }
  // 실제 Chrome 창을 화면 밖에 잠깐 띄워 읽고 닫는다 (헤드리스는 봇 검사에 막힘)
  const port = await freePort();
  const cargs = ['--user-data-dir=' + profileDir(acc.id), '--remote-debugging-port=' + port, '--remote-allow-origins=*', '--no-first-run', '--no-default-browser-check', '--disk-cache-size=1', '--media-cache-size=1', '--disable-component-update', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--window-size=900,700', acc.url];
  const p = spawn(HL, [exe, '--disable-gpu', ...cargs], { stdio: 'ignore', windowsHide: true });
  let launchError = false, exited = false;
  p.on('error', () => { launchError = true; });
  p.on('exit', () => { exited = true; });
  let usage = null, text = '', seen = false;
  try {
  for (let i = 0; i < 30 && !usage && !launchError && !exited; i++) {
    await sleep(1500);
    const tabs = await httpJson(port, '/json');
    const list = (tabs || []).filter(x => x.type === 'page' && x.webSocketDebuggerUrl);
    if (!list.length) continue; seen = true;
    const host = (() => { try { return new URL(acc.url).hostname; } catch { return ''; } })();
    const targets = list.filter(t => { try { return new URL(t.url).hostname === host; } catch { return false; } });
    for (const tab of targets) {
      const r = await cdp(tab.webSocketDebuggerUrl, 'Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true });
      const tx = (r && r.result && r.result.value) || ''; if (tx) text = tx;
      usage = parseUsage(tx); if (usage) break;
    }
  }
  } finally {
  const v = await httpJson(port, '/json/version');
  try { if (v && v.webSocketDebuggerUrl) await cdp(v.webSocketDebuggerUrl, 'Browser.close', {}); }
  finally { p.kill(); } // CDP 종료가 실패해도 숨김 실행기의 Job 에 속한 Chrome 을 반드시 정리
  setTimeout(() => cleanProfile(profileDir(acc.id)), 3000);
  }
  if (!seen && !recovered && await recoverProfileBrowser(acc.id)) {
    await sleep(1000); return readAccount(acc, true);
  }
  if (usage) Object.assign(acc, usage, { status: 'ok', msg: '', updated: Date.now() });
  else if (!seen) { acc.status = 'error'; acc.msg = 'Chrome 을 열지 못했어요 (로그인 창이 열려 있으면 닫아 주세요)'; }
  else if (/보안 확인|security check|verify you are human|Just a moment/i.test(text)) { acc.status = 'login'; acc.msg = '보안 확인이 필요해요 → [로그인]에서 한 번 통과해 주세요'; }
  else if (/log ?in|sign ?in|continue with|로그인|accounts\.google/i.test(text)) { acc.status = 'login'; acc.msg = '로그인이 필요해요'; }
  else { acc.status = 'error'; acc.msg = '사용량을 찾지 못했어요 (주소 확인 또는 수동 입력)'; }
}
let busy = new Set();
// 사용자가 삭제한 계정의 로그인 폴더를 지운다. 지우기 전에 앱이 꺼지면 다음 실행에서 이어서 지우도록 목록에 남긴다.
// 목록에 없는 폴더는 절대 지우지 않는다 (계정 파일이 손상됐을 때 로그인 정보를 되살릴 수 있어야 한다).
async function removeProfile(id) {
  const drop = () => { store.settings.deletedProfiles = (store.settings.deletedProfiles || []).filter(x => x !== id); save(); };
  if (!/^[a-z0-9]+$/i.test(id) || store.accounts.some(a => a.id === id)) return drop();
  while (busy.has(id)) await sleep(250);
  try {
    if (loginSessions.has(id)) await recoverProfileBrowser(id); // 열려 있는 로그인 창을 닫는다
    await fs.promises.rm(profileDir(id), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    drop();
  } catch (e) { logErr(e); }
}
async function refresh(id) {
  const list = store.accounts.filter(a => !id || a.id === id);
  await Promise.all(list.map(async a => {
    if (busy.has(a.id)) return; busy.add(a.id); a.loading = true; publish();
    try { await readAccount(a); }
    catch (e) { a.status = 'error'; a.msg = a.mode === 'cli' ? e.message : '사용량 조회 중 오류가 발생했어요. 다시 읽기를 눌러 주세요.'; logErr(e); }
    finally { a.loading = false; busy.delete(a.id); publish(); }
  }));
}
async function openLogin(id) {
  const acc = store.accounts.find(a => a.id === id); if (!acc || !acc.url) return;
  if (loginSessions.has(id)) return;
  const exe = browserExe(); if (!exe) return;
  loginSessions.set(id, true);
  while (busy.has(id)) await sleep(250);
  if (!store.accounts.includes(acc)) { loginSessions.delete(id); return; }
  let port, p;
  try {
  port = await freePort();
  p = spawn(exe, ['--user-data-dir=' + profileDir(id), '--remote-debugging-port=' + port, '--remote-allow-origins=*', '--no-first-run', '--no-default-browser-check', '--new-window', acc.url], { detached: true, stdio: 'ignore' });
  } catch (e) { loginSessions.delete(id); logErr(e); return; }
  let done = false, polling = false;
  const finish = () => { clearInterval(poll); loginSessions.delete(id); setTimeout(() => cleanProfile(profileDir(id)), 3000); };
  p.on('exit', () => { finish(); if (!done) refresh(acc.id); });
  p.on('error', () => { done = true; finish(); acc.status = 'error'; acc.msg = '로그인 브라우저를 열지 못했어요'; publish(); });
  // 로그인해서 사용량이 보이면 자동으로 읽고 Chrome 창을 닫는다
  const poll = setInterval(async () => {
    if (done || polling) return;
    polling = true;
    try {
    const tabs = await httpJson(port, '/json');
    for (const t of (tabs || []).filter(x => x.type === 'page' && x.webSocketDebuggerUrl)) {
      try { if (new URL(t.url).hostname !== new URL(acc.url).hostname) continue; } catch { continue; }
      const r = await cdp(t.webSocketDebuggerUrl, 'Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true });
      const usage = parseUsage((r && r.result && r.result.value) || '');
      if (usage) {
        done = true; finish();
        Object.assign(acc, usage, { status: 'ok', msg: '', updated: Date.now() }); publish();
        const v = await httpJson(port, '/json/version');
        if (v && v.webSocketDebuggerUrl) await cdp(v.webSocketDebuggerUrl, 'Browser.close', {}); else p.kill();
        return;
      }
    }
    } catch (e) { logErr(e); }
    finally { polling = false; }
  }, 3000);
}
// ---- 최소 CDP(WebSocket) 클라이언트: 로그인 창 내용을 읽기 위함 ----
const http = require('http'), net = require('net');
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer(); server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(() => resolve(port)); });
  });
}
const httpJson = (port, p) => new Promise(res => {
  const req = http.get({ host: '127.0.0.1', port, path: p }, r => { let d = ''; r.on('error', () => res(null)); r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch { res(null); } }); });
  req.setTimeout(3000, () => { req.destroy(); res(null); }); req.on('error', () => res(null));
});
const WebSocket = app.isPackaged ? require(path.join(process.resourcesPath, 'ws')) : require('ws');
function cdp(wsUrl, method, params) {
  return new Promise(resolve => {
    const socket = new WebSocket(wsUrl, { handshakeTimeout: 8000, maxPayload: 4 * 1024 * 1024 });
    let done = false;
    const finish = value => { if (done) return; done = true; clearTimeout(timer); socket.terminate(); resolve(value); };
    const timer = setTimeout(() => finish(null), 8000);
    socket.on('open', () => socket.send(JSON.stringify({ id: 1, method, params })));
    socket.on('error', () => finish(null)); socket.on('close', () => finish(null));
    socket.on('message', data => {
      try { const message = JSON.parse(data.toString('utf8')); if (message.id === 1) finish(message.result || {}); } catch {}
    });
  });
}

// ---------- 창 ----------
function createWidget() {
  widget = new BrowserWindow({
    width: WIDTH, height: widgetH, x: -5000, y: -5000, frame: false, transparent: true, resizable: false, skipTaskbar: true,
    alwaysOnTop: true, focusable: false, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  widget.setAlwaysOnTop(true, 'screen-saver');
  widget.loadFile(path.join(__dirname, 'widget.html'));
  widget.once('ready-to-show', () => { widget.showInactive(); place(false); });
}
function place(show) {
  const h = widgetH;
  let b;
  if (!show) {
    // 숨길 때는 항상 주 모니터 위쪽 화면 밖에 둔다 (모니터마다 배율이 달라 크기가 틀어지는 것을 방지)
    const pb = screen.getPrimaryDisplay().bounds;
    b = { x: pb.x, y: pb.y - h - 300, width: WIDTH, height: h };
  } else {
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const db = d.bounds, wa = d.workArea;
    b = mode === 'clock'
      ? { x: db.x + db.width - WIDTH - 6, y: wa.y + wa.height - h + 6, width: WIDTH, height: h }
      : { x: Math.round(db.x + (db.width - WIDTH) / 2), y: db.y, width: WIDTH, height: h };
  }
  // 다른 배율의 모니터로 옮길 때 첫 호출은 위치만 반영되고 크기가 틀어지므로 두 번 적용한다
  widget.setBounds(b); widget.setBounds(b);
}function showWidget(m) {
  if (visible && m === mode) return;
  mode = m || mode; visible = true; place(true);
  widget.webContents.send('visibility', { show: true, mode });
  const stale = store.accounts.some(a => !a.updated || Date.now() - a.updated > Math.max(3, store.settings.intervalMin) * 60000);
  if (stale) refresh();
}
function hideWidget() {
  if (!visible || pinned) return; visible = false;
  widget.webContents.send('visibility', { show: false, mode });
  setTimeout(() => { if (!visible) place(false); }, 260);
}
function tick() {
  if (!widget || widget.isDestroyed()) return;
  const p = screen.getCursorScreenPoint();
  const d = screen.getDisplayNearestPoint(p);
  const b = d.bounds, wa = d.workArea, s = store.settings;
  const inTop = s.topTrigger && p.y <= b.y + 1 && Math.abs(p.x - (b.x + b.width / 2)) < s.topWidth / 2;
  const inClock = s.clockTrigger && p.y >= wa.y + wa.height && p.y <= b.y + b.height && p.x >= b.x + b.width - 230;
  const wb = widget.getBounds();
  if (process.env.AIUD_DEBUG && Date.now() % 1000 < 100) { try { fs.appendFileSync(path.join(app.getPath('userData'), 'debug.log'), JSON.stringify({ p, b, sf: d.scaleFactor, inTop, inClock, visible, pinned, mode, wb }) + '\n'); } catch {} }
  const inWin = visible && p.x >= wb.x - 6 && p.x <= wb.x + wb.width + 6 && p.y >= wb.y - 6 && p.y <= wb.y + wb.height + 6;
  if (inTop || inClock) {
    dwell += 100;
    if (dwell >= (inClock ? 350 : 150)) showWidget(inClock ? 'clock' : 'top');
    hideTimer = 0;
  } else {
    dwell = 0;
    if (visible && !inWin && !pinned) { hideTimer += 100; if (hideTimer >= 600) { hideTimer = 0; hideWidget(); } }
    else hideTimer = 0;
  }
}
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({ width: 920, height: 720, minWidth: 720, title: 'AI 사용량 — 설정', icon: path.join(__dirname, 'icon.png'), backgroundColor: '#0f1320', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  settingsWin.loadFile(path.join(__dirname, 'settings.html'));
}

// ---------- 트레이 아이콘 (PNG 직접 생성) ----------
function makeIcon() {
  const N = 32, raw = Buffer.alloc((N * 4 + 1) * N);
  for (let y = 0; y < N; y++) {
    raw[y * (N * 4 + 1)] = 0;
    for (let x = 0; x < N; x++) {
      const dx = x - 15.5, dy = y - 15.5, r = Math.hypot(dx, dy);
      const o = y * (N * 4 + 1) + 1 + x * 4;
      let c = null;
      if (r <= 15 && r >= 10.5) { const a = (Math.atan2(dy, dx) + Math.PI * 2.5) % (Math.PI * 2); c = a < Math.PI * 1.35 ? [96, 165, 250] : [75, 85, 120]; }
      else if (r < 6.5) c = [250, 250, 255];
      if (c) { raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; raw[o + 3] = 255; }
    }
  }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcT[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([l, td, cr]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
  return nativeImage.createFromBuffer(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

function logErr(e) { try { fs.appendFileSync(path.join(app.getPath('userData'), 'error.log'), new Date().toISOString() + ' ' + (e && e.stack || e) + '\n'); } catch {} }
let timer;
function schedule() { clearInterval(timer); timer = setInterval(() => refresh(), Math.max(1, store.settings.intervalMin) * 60000); }

app.whenReady().then(() => {
  load(); createWidget(); for (const id of [...(store.settings.deletedProfiles || [])]) removeProfile(id); setTimeout(cleanAllProfiles, 20000);
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 32, height: 32 })); tray.setToolTip('AI 사용량');
  const menu = () => Menu.buildFromTemplate([
    { label: '지금 보기 (Ctrl+Alt+U)', click: () => togglePin() },
    { label: '새로고침', click: () => refresh() },
    { label: '설정 · 계정 관리', click: openSettings },
    { type: 'separator' }, { label: '종료', click: () => app.exit() }]);
  tray.setContextMenu(menu()); tray.on('click', togglePin); tray.on('double-click', openSettings);
  globalShortcut.register('Control+Alt+U', togglePin);
  setInterval(() => { try { tick(); } catch (e) { logErr(e); } }, 100); schedule();
  // 오래 켜 두거나 절전·모니터 변경 뒤에도 독이 멈추지 않도록 주기적으로 상태를 바로잡는다
  const heal = () => { try { if (!widget || widget.isDestroyed()) { createWidget(); return; } widget.setAlwaysOnTop(true, 'screen-saver'); if (!widget.isVisible()) widget.showInactive(); place(visible); } catch (e) { logErr(e); } };
  setInterval(heal, 5000);
  setTimeout(checkUpdate, 10000); setInterval(checkUpdate, 12 * 3600 * 1000);
  screen.on('display-metrics-changed', heal); screen.on('display-added', heal); screen.on('display-removed', heal);
  powerMonitor.on('resume', () => setTimeout(heal, 1500)); powerMonitor.on('unlock-screen', () => setTimeout(heal, 1500));
  if (!store.accounts.length) setTimeout(openSettings, 600); else refresh();
});
function togglePin() { if (visible) { pinned = false; hideWidget(); } else { pinned = true; showWidget('top'); setTimeout(() => { pinned = false; }, 6000); } }
app.on('window-all-closed', (e) => e.preventDefault());
app.on('second-instance', openSettings);

// ---------- 업데이트 확인 (알림만: 새 버전이 있으면 릴리즈 페이지로 안내) ----------
let update = null;
const newer = (a, b) => { const x = String(a).replace(/^v/, '').split('.').map(Number), y = String(b).replace(/^v/, '').split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
function checkUpdate() {
  return new Promise(res => {
    const req = require('https').get({ host: 'api.github.com', path: '/repos/cybereun/ai-usage-dock/releases/latest', headers: { 'User-Agent': 'ai-usage-dock', Accept: 'application/vnd.github+json' }, timeout: 15000 }, r => {
      let d = ''; r.on('data', c => d += c);
      r.on('end', () => { try { const j = JSON.parse(d); update = j.tag_name && newer(j.tag_name, process.env.AIUD_FAKE_VERSION || app.getVersion()) ? { version: String(j.tag_name).replace(/^v/, ''), url: j.html_url } : null; } catch {} publish(); res(update); });
    });
    req.on('error', () => res(null)); req.on('timeout', () => { req.destroy(); res(null); });
  });
}
ipcMain.on('checkUpdate', () => checkUpdate());
ipcMain.on('openUpdate', () => { if (update && /^https:\/\/github\.com\//.test(update.url)) shell.openExternal(update.url); });
// ---------- IPC ----------
ipcMain.handle('state', () => ({ accounts: store.accounts, settings: store.settings, services: SERVICES, update, version: app.getVersion() }));
ipcMain.on('refresh', (_, id) => refresh(id));
ipcMain.on('login', (_, id) => openLogin(id));
ipcMain.on('openSettings', openSettings);
ipcMain.on('size', (_, h) => { h = Math.ceil(h); if (h !== widgetH) { widgetH = h; if (visible) place(true); else place(false); } });
ipcMain.on('hold', (_, v) => { pinned = !!v; });
ipcMain.on('add', (_, { service, label }) => {
  const s = SERVICES[service] || SERVICES.custom;
  if (service === 'antigravity') {
    for (const [g, nm] of [['Gemini Models', 'Gemini 모델'], ['Claude and GPT models', 'Claude·GPT 모델']]) store.accounts.push({ id: uid(), service, group: g, label: [label, nm].filter(Boolean).join(' · '), url: '', mode: 'cli', h5: { pct: 0, reset: '' }, wk: { pct: 0, reset: '' }, status: 'idle', updated: 0 });
    publish(); refresh(); return;
  }
  store.accounts.push({ id: uid(), service, label: label || '', url: s.url, mode: s.mode, h5: { pct: 0, reset: '' }, wk: { pct: 0, reset: '' }, status: 'idle', updated: 0 });
  publish(); if (s.mode === 'auto') refresh(store.accounts[store.accounts.length - 1].id);
});
ipcMain.on('update', (_, { id, patch }) => { const a = store.accounts.find(x => x.id === id); if (a) { Object.assign(a, patch); if (a.mode === 'manual') { a.status = 'manual'; a.updated = Date.now(); } publish(); if (a.mode === 'cli' && (patch.mode || patch.group)) refresh(a.id); } });
ipcMain.on('remove', (_, id) => { const a = store.accounts.find(x => x.id === id); if (a && a.service === 'antigravity' && a.mode === 'cli') (store.settings.ignoredGroups ||= []).push(a.group || 'Gemini Models'); if (a && a.mode !== 'cli') (store.settings.deletedProfiles ||= []).push(id); store.accounts = store.accounts.filter(a => a.id !== id); publish(); if (a && a.mode !== 'cli') removeProfile(id); });
ipcMain.on('move', (_, { id, dir }) => { const i = store.accounts.findIndex(a => a.id === id), j = i + dir; if (i < 0 || j < 0 || j >= store.accounts.length) return; [store.accounts[i], store.accounts[j]] = [store.accounts[j], store.accounts[i]]; publish(); });
ipcMain.on('settings', (_, patch) => {
  Object.assign(store.settings, patch);
  app.setLoginItemSettings({ openAtLogin: !!store.settings.autoStart });
  schedule(); publish();
});
