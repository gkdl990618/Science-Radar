'use strict';
// 원문 페이지에서 초록 읽기: 보이지 않는 창에서 DOI 주소를 열어 초록 영역(또는 메타 태그)을 찾음
// PubMed·Europe PMC에 없는 논문에만, 미리보기를 띄울 때 한 번에 한 편씩 사용

const { app, BrowserWindow, session } = require('electron');
const { log } = require('./store');

const EXTRACT_JS = `(() => {
  const bad = el => /highlight|graphical|keyword|author-notes|related|recommend/i.test((el.className || '') + ' ' + (el.id || ''));
  const text = el => {
    const c = el.cloneNode(true);
    c.querySelectorAll('h1, h2, h3, h4, button, svg, img, figure, script, style, .u-visually-hidden, .sr-only').forEach(x => x.remove());
    c.querySelectorAll('sup').forEach(x => { if (x.querySelector('a')) x.remove(); }); // 참고문헌 번호
    c.querySelectorAll('p, div, li, br').forEach(x => x.append(' '));
    return (c.textContent || '').replace(/\\s+/g, ' ').trim();
  };
  const sels = ['section[role="doc-abstract"]', '#abstracts .abstract.author', 'div.abstract.author', '#Abs1-content', '#abstract', '#Abs1',
    '.hlFld-Abstract', '.article-section__abstract', 'section.abstract', 'div.abstract', '.abstractSection', '#author-abstract', '[id^="abs" i]'];
  for (const s of sels) {
    for (const el of document.querySelectorAll(s)) {
      if (bad(el)) continue;
      const t = text(el);
      if (t.length > 150 && t.length < 8000) return t;
    }
  }
  for (const n of ['citation_abstract', 'dc.description', 'dcterms.abstract', 'og:description', 'description', 'twitter:description']) {
    const m = document.querySelector('meta[name="' + n + '" i], meta[property="' + n + '" i]');
    const t = m && (m.getAttribute('content') || '').replace(/\\s+/g, ' ').trim();
    if (t && t.length > 200) return t;
  }
  return document.readyState === 'complete' ? '' : null;
})()`;

let ses = null;
let chain = Promise.resolve();
const sleep = ms => new Promise(r => setTimeout(r, ms));

function getSession() {
  if (ses) return ses;
  ses = session.fromPartition('persist:sr-abstract');
  if (app.userAgentFallback) ses.setUserAgent(app.userAgentFallback);
  const block = new Set(['image', 'media', 'font', 'object', 'ping', 'cspReport']);
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: block.has(d.resourceType) }));
  ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
  ses.on('will-download', e => e.preventDefault());
  return ses;
}

// 반환: 찾은 글 / '' (페이지를 확인했지만 초록 없음) / undefined (중단·건너뜀)
async function readAbstract(url, wanted, timeout) {
  if (!/^https?:\/\//i.test(url) || !wanted()) return undefined;
  const w = new BrowserWindow({
    show: false, width: 1280, height: 900, skipTaskbar: true,
    webPreferences: { session: getSession(), sandbox: true, contextIsolation: true, nodeIntegration: false, images: false, backgroundThrottling: false, spellcheck: false },
  });
  w.webContents.setAudioMuted(true);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const t0 = Date.now();
  let loaded = false;
  w.webContents.on('did-finish-load', () => { loaded = true; });
  try {
    w.loadURL(url).catch(() => {});
    let completeSince = 0;
    while (Date.now() - t0 < timeout) {
      await sleep(700);
      if (w.isDestroyed()) return undefined;
      if (!wanted()) return undefined;
      let r = null;
      try { r = await w.webContents.executeJavaScript(EXTRACT_JS, true); } catch (_) { r = null; }
      if (r) return r;
      if (r === '' && loaded) {
        // 초록을 스크립트로 늦게 그리는 사이트를 위해 완료 후 4초 더 기다림 (봇 확인 페이지면 그 사이 넘어가기도 함)
        if (!completeSince) completeSince = Date.now();
        if (Date.now() - completeSince > 4000) return '';
      }
    }
    return loaded ? '' : undefined;
  } finally {
    if (!w.isDestroyed()) w.destroy();
    log(`원문 페이지 초록 확인 ${Date.now() - t0}ms: ${url}`);
  }
}

function pageAbstract(url, { wanted = () => true, timeout = 18000 } = {}) {
  const run = chain.then(() => readAbstract(url, wanted, timeout));
  chain = run.catch(() => {});
  return run;
}

module.exports = { pageAbstract, EXTRACT_JS };
