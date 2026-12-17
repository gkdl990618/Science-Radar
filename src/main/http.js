'use strict';
// 네트워크 요청: 호스트별 순차 처리 + 간격 유지 + 재시도
// Electron 안에서는 Chromium 네트워크(net.fetch)를 사용해 Windows 프록시·인증서 설정을 그대로 따름

let netFetch = null;
try {
  const electron = require('electron');
  if (electron && electron.net && typeof electron.net.fetch === 'function') netFetch = electron.net.fetch.bind(electron.net);
} catch (_) { /* 일반 Node 환경(테스트) */ }

let fetchImpl = null; // 테스트용 교체 함수

const GAP_MS = {
  'api.crossref.org': 260,          // 공개 풀: 초당 5회, 동시 1건
  'www.ebi.ac.uk': 150,
  'eutils.ncbi.nlm.nih.gov': 360,  // API 키 없이 초당 3회
  'translate.googleapis.com': 160,
  'news.google.com': 450,
};
const DEFAULT_GAP = 150;
const chains = new Map();

class HttpError extends Error {
  constructor(status, url) {
    super(`HTTP ${status}`);
    this.status = status;
    this.url = url;
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function setFetchImpl(fn) { fetchImpl = fn; }

function doFetch(url, opts) {
  if (fetchImpl) return fetchImpl(url, opts);
  if (netFetch) return netFetch(url, opts);
  return globalThis.fetch(url, opts);
}

function throttled(host, fn) {
  const prev = chains.get(host) || Promise.resolve();
  const run = prev.then(async () => {
    try { return await fn(); }
    finally { await sleep(GAP_MS[host] ?? DEFAULT_GAP); }
  });
  chains.set(host, run.catch(() => {}));
  return run;
}

function retryable(e) {
  if (e instanceof HttpError) return e.status === 429 || e.status >= 500;
  return true; // 네트워크 오류·시간 초과
}

async function get(url, { type = 'text', timeout = 25000, retries = 2, headers = {} } = {}) {
  const host = new URL(url).host;
  return throttled(host, async () => {
    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeout);
      try {
        const res = await doFetch(url, {
          headers: {
            Accept: type === 'json' ? 'application/json' : 'application/rss+xml, application/rdf+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
            ...headers,
          },
          signal: ctl.signal,
          redirect: 'follow',
        });
        if (!res.ok) {
          const err = new HttpError(res.status, url);
          if (res.status === 429 || res.status >= 500) {
            const ra = Number(res.headers.get('retry-after')) || 0;
            lastErr = err;
            if (attempt < retries) { await sleep(Math.min(20000, ra ? ra * 1000 : 1500 * (attempt + 1) ** 2)); continue; }
          }
          throw err;
        }
        if (type === 'json') return await res.json();
        return await res.text();
      } catch (e) {
        lastErr = e.name === 'AbortError' ? new Error('시간 초과') : e;
        if (!retryable(e) || attempt >= retries) throw lastErr;
        await sleep(1200 * (attempt + 1));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr || new Error('요청 실패');
  });
}

module.exports = { get, HttpError, setFetchImpl, sleep };
