'use strict';
// Science Radar — 바탕화면 과학 동향·논문 위젯 (Electron 메인 프로세스)

const { app, BrowserWindow, Tray, Menu, ipcMain, shell, screen, nativeImage, powerMonitor } = require('electron');
const path = require('path');
const { JsonStore, log, setLogFile } = require('./store');
const catalog = require('./catalog');
const { Engine } = require('./engine');
const { Translator } = require('./translate');
const { pageAbstract } = require('./pagefetch');
const desktop = require('./desktop');
const http = require('./http');

app.userAgentFallback = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`;
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
if (process.platform === 'win32') app.setAppUserModelId('com.scienceradar.widget');
if (process.env.SR_USER_DATA) app.setPath('userData', process.env.SR_USER_DATA);
if (process.env.SR_TEST_FETCH) http.setFetchImpl(require(process.env.SR_TEST_FETCH));

let win = null;
let tray = null;
let settingsStore, cacheStore, trStore, seenStore, bmStore, engine, translator;
let peekWin = null;
let peekToken = -1;
let peekAnchor = null;
const PEEK_W = 400;
let quitting = false;
let desktopActive = false;
let boundsTimer = null;
let trTimer = null;
let trPending = {};

const ASSETS = path.join(__dirname, '..', 'assets');
const settings = () => settingsStore.data;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

function mergeSettings(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch || {})) {
    if (isObj(v) && isObj(out[k])) out[k] = mergeSettings(out[k], v);
    else out[k] = structuredClone(v);
  }
  return out;
}

function sanitize(s) {
  const D = catalog.DEFAULT_SETTINGS;
  const jIds = new Set(catalog.JOURNALS.map(j => j.id));
  const nIds = new Set(catalog.NEWS_SOURCES.map(n => n.id));
  s.journals = Array.isArray(s.journals) ? [...new Set(s.journals.filter(id => jIds.has(id)))] : D.journals.slice();
  s.news = Array.isArray(s.news) ? [...new Set(s.news.filter(id => nIds.has(id)))] : D.news.slice();
  const used = new Set();
  s.keywords = (Array.isArray(s.keywords) ? s.keywords : D.keywords).slice(0, 12).map(k => {
    let id = String(k.id || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 24);
    if (!id || used.has(id)) id = 'kw' + Math.random().toString(36).slice(2, 8);
    used.add(id);
    return {
      id,
      name: String(k.name || '키워드').trim().slice(0, 20) || '키워드',
      en: String(k.en || '').slice(0, 400),
      ko: String(k.ko || '').slice(0, 200),
    };
  });
  const a = s.appearance;
  if (!/^#[0-9a-f]{6}$/i.test(a.bg)) a.bg = D.appearance.bg;
  if (!/^#[0-9a-f]{6}$/i.test(a.accent)) a.accent = D.appearance.accent;
  a.opacity = clamp(Number(a.opacity) || 0, 0, 100);
  if (!['auto', 'light', 'dark'].includes(a.textMode)) a.textMode = 'auto';
  if (!['s', 'm', 'l'].includes(a.fontSize)) a.fontSize = 'm';
  const d = s.display;
  d.pageSize = clamp(Math.round(Number(d.pageSize) || 5), 3, 8);
  if (![1, 3, 6, 12, 24].includes(Number(d.intervalHours))) d.intervalHours = 6;
  d.intervalHours = Number(d.intervalHours);
  if (![0, 15, 30, 60].includes(Number(d.rotateMin))) d.rotateMin = 30;
  d.rotateMin = Number(d.rotateMin);
  for (const k of ['translate', 'showOriginal', 'plainKo']) d[k] = d[k] !== false;
  if (![0, 1000, 1500, 2000, 3000].includes(Number(d.peekDelay))) d.peekDelay = 1000;
  d.peekDelay = Number(d.peekDelay);
  if (!['desktop', 'top'].includes(s.window.layer)) s.window.layer = 'desktop';
  return s;
}

function iconImage() {
  const file = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  return nativeImage.createFromPath(path.join(ASSETS, file));
}

// ---------- 창 ----------
function defaultBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  const width = 400;
  const height = Math.min(660, wa.height - 48);
  return { x: wa.x + wa.width - width - 24, y: wa.y + 24, width, height };
}

function validBounds(b) {
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return null;
  const ok = screen.getAllDisplays().some(d => {
    const wa = d.workArea;
    return b.x < wa.x + wa.width - 60 && b.x + b.width > wa.x + 60 && b.y >= wa.y - 30 && b.y < wa.y + wa.height - 60;
  });
  return ok ? { x: b.x, y: b.y, width: clamp(b.width, 300, 1200), height: clamp(b.height, 360, 1600) } : null;
}

function createWindow() {
  const b = validBounds(settings().window.bounds) || defaultBounds();
  win = new BrowserWindow({
    ...b,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    show: false,
    title: 'Science Radar',
    icon: iconImage(),
    alwaysOnTop: settings().window.layer === 'top',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    win.showInactive();
    applyLayer();
    updateTrayMenu();
  });
  win.on('moved', saveBoundsSoon);
  win.on('blur', () => { if (desktopActive && win) desktop.toBottom(win); });
  win.on('show', updateTrayMenu);
  win.on('hide', () => { hidePeek(); updateTrayMenu(); });
  win.on('closed', () => {
    win = null;
    desktopActive = false;
    // 탐색기 재시작 등으로 창이 닫히면 다시 만듦
    if (!quitting) setTimeout(() => { if (!quitting && !win) createWindow(); }, 1500);
  });
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { e.preventDefault(); openExternal(url); });
}

function saveBoundsSoon() {
  clearTimeout(boundsTimer);
  boundsTimer = setTimeout(() => {
    if (!win || win.isDestroyed()) return;
    settings().window.bounds = win.getBounds();
    settingsStore.save(300);
  }, 500);
}

function applyLayer() {
  if (!win || win.isDestroyed()) return;
  if (settings().window.layer === 'top') {
    if (desktopActive) desktop.unpin(win);
    desktopActive = false;
    win.setAlwaysOnTop(true, 'floating');
  } else {
    win.setAlwaysOnTop(false);
    desktopActive = desktop.pin(win);
    if (!desktopActive && process.platform === 'win32') log('바탕화면 고정 실패: ' + desktop.error());
  }
  send('env', envInfo());
}

function showWidget(focus) {
  if (!win) { createWindow(); return; }
  if (focus) {
    win.show();
    win.moveTop();
    win.focus();
  } else {
    win.showInactive();
  }
  updateTrayMenu();
}

function resetPosition() {
  if (!win) return;
  const b = defaultBounds();
  win.setBounds(b);
  settings().window.bounds = b;
  settingsStore.save(300);
  showWidget(true);
}

function applyAutostart() {
  if (!app.isPackaged || process.platform !== 'win32') return;
  try {
    app.setLoginItemSettings({ openAtLogin: !!settings().window.autostart, path: process.execPath, args: ['--autostart'], name: 'Science Radar' });
  } catch (e) { log('자동 실행 설정 실패: ' + e.message); }
}

function openExternal(url) {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
}

function send(channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

function envInfo() {
  return {
    platform: process.platform,
    version: app.getVersion(),
    desktopPin: desktopActive,
    desktopError: desktopActive ? null : desktop.error(),
    translateOk: translator ? translator.available() : true,
  };
}

// ---------- 요약 미리보기 창 ----------
function createPeek() {
  peekWin = new BrowserWindow({
    width: PEEK_W,
    height: 240,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    show: false,
    alwaysOnTop: true,
    title: 'Science Radar 요약',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'peek-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  peekWin.setAlwaysOnTop(true, 'pop-up-menu');
  peekWin.setIgnoreMouseEvents(true);
  peekWin.setMenu(null);
  peekWin.loadFile(path.join(__dirname, '..', 'renderer', 'peek.html'));
  peekWin.webContents.on('will-navigate', e => e.preventDefault());
  peekWin.on('closed', () => { peekWin = null; if (!quitting) setTimeout(() => { if (!quitting && !peekWin) createPeek(); }, 1500); });
}

function hidePeek() {
  peekToken = -1;
  if (peekWin && !peekWin.isDestroyed() && peekWin.isVisible()) peekWin.hide();
}

// 위젯 왼쪽(공간이 없으면 오른쪽)에, 카드 높이에 맞춰 배치
function placePeek(h) {
  if (!win || !peekWin || !peekAnchor) return;
  const wb = win.getBounds();
  const wa = screen.getDisplayMatching(wb).workArea;
  const height = clamp(Math.round(h), 80, wa.height - 8);
  let x = wb.x - PEEK_W + 4;
  if (x < wa.x) x = wb.x + wb.width - 4;
  if (x + PEEK_W > wa.x + wa.width) x = Math.max(wa.x, wb.x - PEEK_W + 4);
  const y = clamp(Math.round(wb.y + peekAnchor.top - 14), wa.y + 4, wa.y + wa.height - height - 4);
  peekWin.setBounds({ x: Math.round(x), y, width: PEEK_W, height });
}

function peekPayload(p, detailKo, pending, loading) {
  const d = settings().display;
  return {
    token: p.token, item: p.item, tr: p.tr || null, detailKo: detailKo || null, pending: !!pending, loading: !!loading,
    appearance: settings().appearance, plainKo: d.plainKo, translate: d.translate, showOriginal: d.showOriginal,
  };
}

// 미리보기 내용 보내기 (영어 요약은 번역 후 한 번 더 보냄)
function sendPeek(req) {
  const item = req.item;
  const needTr = settings().display.translate && item.lang === 'en' && item.detail;
  const cached = needTr ? translator.cachedRaw(item.detail) : null;
  peekWin.webContents.send('peek:data', peekPayload(req, cached, needTr && !cached));
  if (needTr && !cached) {
    translator.raw(item.detail).then(out => {
      if (peekToken === req.token && peekWin && !peekWin.isDestroyed()) peekWin.webContents.send('peek:data', peekPayload(req, out, false));
    });
  }
}

// 새로 찾은 초록을 같은 DOI의 북마크에도 저장
function updateBookmarkAbstract(doi, c) {
  const items = (bmStore && bmStore.data && bmStore.data.items) || [];
  let changed = false;
  for (const b of items) {
    if (b.doi && b.doi.toLowerCase() === doi.toLowerCase() && !b.summary) { b.summary = c.s; b.detail = c.d || ''; changed = true; }
  }
  if (changed) { bmStore.save(400); send('bm-abstract', doi, c.s, c.d || ''); }
}

function cleanPeekItem(it) {
  if (!it || typeof it !== 'object') return null;
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  return {
    id: str(it.id, 200), kind: it.kind === 'news' ? 'news' : 'paper', lang: it.lang === 'ko' ? 'ko' : 'en',
    title: str(it.title, 600), summary: str(it.summary, 600), detail: str(it.detail, 1200),
    url: str(it.url, 1000), date: it.date ? str(it.date, 40) : null, source: str(it.source, 80),
    cites: Number(it.cites) || 0, doi: it.doi ? str(it.doi, 200) : null,
  };
}

// ---------- 트레이 ----------
function createTray() {
  tray = new Tray(iconImage());
  tray.setToolTip('Science Radar');
  tray.on('click', () => showWidget(true));
  updateTrayMenu();
}

function updateTrayMenu() {
  if (!tray) return;
  const s = settings();
  const visible = !!(win && win.isVisible());
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: visible ? '위젯 숨기기' : '위젯 보이기', click: () => (visible && win ? win.hide() : showWidget(true)) },
    { label: '지금 새로고침', click: () => engine.refresh({ reason: 'tray' }) },
    { label: '설정 열기', click: () => { showWidget(true); send('open-settings'); } },
    { type: 'separator' },
    { label: '바탕화면에 두기', type: 'radio', checked: s.window.layer !== 'top', click: () => patchSettings({ window: { layer: 'desktop' } }) },
    { label: '항상 위에 두기', type: 'radio', checked: s.window.layer === 'top', click: () => patchSettings({ window: { layer: 'top' } }) },
    { label: '위치 잠금', type: 'checkbox', checked: !!s.window.locked, click: mi => patchSettings({ window: { locked: mi.checked } }) },
    { label: '위치·크기 초기화', click: resetPosition },
    { type: 'separator' },
    { label: '종료', click: () => { quitting = true; app.quit(); } },
  ]));
}

// ---------- 설정 변경 ----------
function patchSettings(patch) {
  const before = structuredClone(settings());
  settingsStore.data = sanitize(mergeSettings(settings(), patch));
  settingsStore.save(300);
  const s = settings();

  if (patch.window) {
    if ('layer' in patch.window && s.window.layer !== before.window.layer) applyLayer();
    if ('autostart' in patch.window) applyAutostart();
  }
  const keys = [];
  if (patch.journals) {
    for (const id of s.journals) if (!before.journals.includes(id)) keys.push(`j:${id}:popular`, `j:${id}:latest`);
  }
  if (patch.keywords) {
    for (const k of s.keywords) {
      const old = before.keywords.find(o => o.id === k.id);
      if (!old || old.en !== k.en) keys.push(`k:${k.id}:popular`, `k:${k.id}:latest`);
      if (!old || old.ko !== k.ko) keys.push(`k:${k.id}:news`);
    }
  }
  if (patch.news) {
    for (const id of s.news) if (!before.news.includes(id)) keys.push(`n:${id}`);
  }
  if (patch.journals || patch.keywords || patch.news) { engine.prune(s); engine.emitData(); }
  if (keys.length) engine.refresh({ onlyKeys: keys, reason: 'settings' });
  if (patch.display && patch.display.intervalHours) setTimeout(tick, 1000);
  updateTrayMenu();
  send('settings', s);
  return s;
}

// ---------- 자동 새로고침 ----------
function tick() {
  if (!engine || engine.running) return;
  const st = engine.status();
  const now = Date.now();
  const interval = settings().display.intervalHours * 3600e3;
  const due = st.lastRefresh ? st.lastRefresh + interval : 0;
  const retryOk = !st.lastFail || now - st.lastFail >= 15 * 60e3;
  if (now >= due && retryOk) engine.refresh({ reason: 'auto' });
}

// ---------- IPC ----------
function setupIpc() {
  ipcMain.handle('init', () => ({
    settings: settings(),
    catalog: {
      groups: catalog.GROUPS,
      journals: catalog.JOURNALS.map(({ id, name, short, group }) => ({ id, name, short, group })),
      news: catalog.NEWS_SOURCES.map(({ id, name, short, lang }) => ({ id, name, short, lang })),
      presets: catalog.PRESETS,
      defaultKeywords: catalog.DEFAULT_KEYWORDS,
    },
    snapshot: engine.snapshot(),
    status: engine.status(),
    seen: seenStore.data.s,
    bookmarks: bmStore.data,
    env: envInfo(),
  }));

  ipcMain.on('bm:save', (_e, data) => {
    if (!data || !Array.isArray(data.folders) || !Array.isArray(data.items)) return;
    const str = (v, n) => String(v == null ? '' : v).slice(0, n);
    const folders = data.folders.slice(0, 100).map(f => ({ id: str(f.id, 40), name: str(f.name, 24) || '폴더', at: Number(f.at) || Date.now() }));
    const fids = new Set(folders.map(f => f.id));
    const items = data.items.slice(0, 3000).map(b => {
      const it = cleanPeekItem(b);
      if (!it) return null;
      const tr = b.tr && typeof b.tr === 'object' ? { t: str(b.tr.t, 600), s: str(b.tr.s, 800) } : null;
      return { ...it, tr, folders: (Array.isArray(b.folders) ? b.folders : []).map(x => str(x, 40)).filter(x => fids.has(x)), savedAt: Number(b.savedAt) || Date.now() };
    }).filter(b => b && b.folders.length && /^https?:\/\//i.test(b.url));
    bmStore.data = { folders, items };
    bmStore.save(400);
  });

  ipcMain.on('peek:show', (_e, p) => {
    if (!p || !peekWin || peekWin.isDestroyed() || !win) return;
    const item = cleanPeekItem(p.item);
    if (!item) return;
    const req = { token: Number(p.token) || 0, item, tr: p.tr && typeof p.tr === 'object' ? { t: String(p.tr.t || ''), s: String(p.tr.s || '') } : null };
    peekToken = req.token;
    peekAnchor = { top: Number(p.rect && p.rect.top) || 0 };
    const missing = item.kind === 'paper' && item.doi && !item.summary && !item.detail;
    if (missing) {
      const c = engine.store.data.abs[item.doi.toLowerCase()];
      if (c && c.s) { item.summary = c.s; item.detail = c.d || ''; }
    }
    if (missing && !item.summary) {
      peekWin.webContents.send('peek:data', peekPayload(req, null, false, true));
      const wanted = () => peekToken === req.token;
      engine.fetchAbstract(item.doi, item.url, { scrape: url => pageAbstract(url, { wanted }) })
        .catch(() => null)
        .then(c => {
          if (c && c.s) { item.summary = c.s; item.detail = c.d || ''; updateBookmarkAbstract(item.doi, c); }
          if (wanted() && peekWin && !peekWin.isDestroyed()) sendPeek(req);
        });
      return;
    }
    sendPeek(req);
  });

  ipcMain.on('peek:size', (_e, token, h) => {
    if (token !== peekToken || !peekWin || peekWin.isDestroyed()) return;
    placePeek(Number(h) || 200);
    if (!peekWin.isVisible()) peekWin.showInactive();
  });

  ipcMain.on('peek:hide', hidePeek);

  ipcMain.on('peek:prefetch', (_e, it) => {
    const item = cleanPeekItem(it);
    if (!item) return;
    if (item.kind === 'paper' && item.doi && !item.summary && !item.detail) {
      // 마우스를 올리자마자 PubMed부터 조회 (원문 페이지는 미리보기가 뜬 뒤에만)
      engine.fetchAbstract(item.doi, item.url).then(c => {
        if (c && c.s) { updateBookmarkAbstract(item.doi, c); if (settings().display.translate && item.lang === 'en' && c.d) translator.raw(c.d); }
      }).catch(() => {});
      return;
    }
    if (settings().display.translate && item.lang === 'en' && item.detail) translator.raw(item.detail);
  });

  ipcMain.handle('settings:set', (_e, patch) => patchSettings(patch));

  ipcMain.handle('refresh', (_e, opts = {}) => {
    if (engine.running) return { started: false, running: true };
    const st = engine.status();
    const minAge = (Number(opts.minAgeMin) || 0) * 60e3;
    if (!opts.force && st.lastRefresh && Date.now() - st.lastRefresh < minAge) return { started: false, fresh: true };
    engine.refresh({ reason: opts.force ? 'manual-force' : 'manual' });
    return { started: true };
  });

  ipcMain.handle('translate', (_e, ids, opts = {}) => {
    const bmItems = (bmStore.data && bmStore.data.items) || [];
    const lookup = id => engine.store.data.items[id] || bmItems.find(b => b.id === id);
    const items = (Array.isArray(ids) ? ids : []).map(lookup).filter(Boolean);
    const cached = {};
    const missing = [];
    for (const it of items) {
      if (it.lang !== 'en') continue;
      const c = translator.cached(it);
      if (c) cached[it.id] = c;
      else missing.push(it);
    }
    if (settings().display.translate && missing.length) translator.request(missing, { front: !opts.prefetch });
    return cached;
  });

  ipcMain.on('seen', (_e, ids) => {
    const now = Date.now();
    const s = seenStore.data.s;
    for (const id of Array.isArray(ids) ? ids : []) s[id] = now;
    const keys = Object.keys(s);
    if (keys.length > 8000) {
      keys.sort((a, b) => s[a] - s[b]);
      for (const k of keys.slice(0, keys.length - 6000)) delete s[k];
    }
    seenStore.save(3000);
  });

  ipcMain.on('open', (_e, url) => openExternal(url));
  ipcMain.on('open-data-folder', () => shell.openPath(app.getPath('userData')));
  ipcMain.on('win:hide', () => { hidePeek(); if (win) win.hide(); });
  ipcMain.on('win:size', (_e, w, h) => {
    if (!win) return;
    const b = win.getBounds();
    win.setBounds({ x: b.x, y: b.y, width: clamp(Math.round(w), 300, 1200), height: clamp(Math.round(h), 360, 1600) });
    saveBoundsSoon();
  });
  ipcMain.handle('win:bounds', () => (win ? win.getBounds() : null));
  ipcMain.on('quit', () => { quitting = true; app.quit(); });
}

function flushTranslations() {
  trTimer = null;
  const batch = trPending;
  trPending = {};
  if (Object.keys(batch).length) send('translations', batch);
}

// ---------- 시작 ----------
function start() {
  const dir = app.getPath('userData');
  setLogFile(path.join(dir, 'app.log'));
  settingsStore = new JsonStore(path.join(dir, 'settings.json'), catalog.DEFAULT_SETTINGS);
  const savedVersion = Number(settingsStore.data && settingsStore.data.version) || 0;
  settingsStore.data = sanitize(mergeSettings(structuredClone(catalog.DEFAULT_SETTINGS), settingsStore.data));
  if (savedVersion < 2) { settingsStore.data.display.peekDelay = 1000; settingsStore.data.version = 2; } // 요약 미리보기 기본값 1초로 변경
  settingsStore.save(100);
  cacheStore = new JsonStore(path.join(dir, 'cache.json'), {});
  trStore = new JsonStore(path.join(dir, 'translations.json'), { e: {} });
  seenStore = new JsonStore(path.join(dir, 'seen.json'), { s: {} });
  if (!seenStore.data.s) seenStore.data.s = {};
  bmStore = new JsonStore(path.join(dir, 'bookmarks.json'), { folders: [{ id: 'f_default', name: '기본', at: Date.now() }], items: [] });
  if (!Array.isArray(bmStore.data.folders) || !Array.isArray(bmStore.data.items)) bmStore.data = { folders: [{ id: 'f_default', name: '기본', at: Date.now() }], items: [] };

  engine = new Engine(cacheStore, settings);
  engine.on('data', snap => send('data', snap));
  engine.on('status', st => send('status', st));
  translator = new Translator(trStore);
  translator.onResult = (id, r) => {
    trPending[id] = r;
    if (!trTimer) trTimer = setTimeout(flushTranslations, 250);
  };

  setupIpc();
  createWindow();
  createPeek();
  createTray();
  applyAutostart();
  log(`시작 v${app.getVersion()} ${process.argv.includes('--autostart') ? '(자동 실행)' : ''}`);

  setTimeout(tick, 2500);
  setInterval(tick, 60e3);
  powerMonitor.on('resume', () => setTimeout(tick, 15000));
  if (process.env.SR_SHOT_DIR) require('./testhooks')({ getWin: () => win, getPeek: () => peekWin, engine, send });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWidget(true));
  app.whenReady().then(start);
  app.on('window-all-closed', () => { /* 트레이에서 계속 실행 */ });
  app.on('before-quit', () => {
    quitting = true;
    for (const st of [settingsStore, cacheStore, trStore, seenStore, bmStore]) if (st) st.flush();
  });
}
