'use strict';
// 영어 → 한국어 번역 (Google 번역 무료 엔드포인트), 결과는 파일에 캐시
// 화면에 보이는 항목부터 순서대로 번역하고, 실패·차단 시 영어 원문을 그대로 보여줌

const crypto = require('crypto');
const { get, HttpError } = require('./http');
const { log } = require('./store');

const MAX_ENTRIES = 6000;

function splitResult(out) {
  const lines = String(out || '').split('\n');
  const t = (lines.shift() || '').trim().replace(/[.。]\s*$/, '');
  const s = lines.join(' ').replace(/\s+/g, ' ').trim();
  return { t, s };
}

class Translator {
  constructor(store) {
    this.store = store;
    if (!store.data.e || typeof store.data.e !== 'object') store.data.e = {};
    this.queue = [];
    this.busy = false;
    this.cooldownUntil = 0;
    this.onResult = null;
    this.lastError = null;
  }

  key(text) { return crypto.createHash('sha1').update(text).digest('base64url').slice(0, 16); }

  textOf(item) {
    const title = String(item.title || '').replace(/\n/g, ' ');
    const sum = String(item.summary || '').replace(/\n/g, ' ');
    return sum ? `${title}\n${sum}` : title;
  }

  cached(item) {
    const e = this.store.data.e[this.key(this.textOf(item))];
    return e ? splitResult(e[0]) : null;
  }

  request(items, { front = false } = {}) {
    const fresh = [];
    for (const item of items) {
      if (!item || item.lang !== 'en' || !item.title) continue;
      const text = this.textOf(item);
      const key = this.key(text);
      if (this.store.data.e[key]) continue;
      const existing = this.queue.findIndex(j => j.key === key);
      if (existing >= 0) {
        const job = this.queue[existing];
        if (!job.ids.includes(item.id)) job.ids.push(item.id);
        if (front) { this.queue.splice(existing, 1); fresh.push(job); }
        continue;
      }
      fresh.push({ key, text, ids: [item.id] });
    }
    if (front) this.queue.unshift(...fresh);
    else this.queue.push(...fresh);
    if (this.queue.length > 400) this.queue.length = 400;
    this.kick();
  }

  available() { return Date.now() >= this.cooldownUntil; }

  async kick() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length) {
        if (!this.available()) { this.queue.length = 0; break; }
        const job = this.queue.shift();
        const hit = this.store.data.e[job.key];
        if (hit) { this.emit(job.ids, hit[0]); continue; }
        try {
          const out = await this.gtx(job.text);
          if (out) {
            this.store.data.e[job.key] = [out, Date.now()];
            this.store.save(4000);
            this.emit(job.ids, out);
          }
          this.lastError = null;
        } catch (e) {
          this.lastError = e.message;
          if (e instanceof HttpError && (e.status === 429 || e.status === 403)) {
            this.cooldownUntil = Date.now() + 20 * 60e3;
            log(`번역 일시 중단(20분): ${e.message}`);
          } else {
            log('번역 실패: ' + e.message);
          }
        }
      }
    } finally {
      this.busy = false;
      this.prune();
    }
  }

  // 요약 미리보기 창용: 긴 문단을 그대로 번역 (캐시 키 앞에 R)
  cachedRaw(text) {
    const hit = this.store.data.e['R' + this.key(text)];
    return hit ? hit[0] : null;
  }

  async raw(text) {
    if (!text) return null;
    const key = 'R' + this.key(text);
    const hit = this.store.data.e[key];
    if (hit) return hit[0];
    if (!this.available()) return null;
    try {
      const out = await this.gtx(text);
      if (out) {
        this.store.data.e[key] = [out, Date.now()];
        this.store.save(4000);
      }
      return out || null;
    } catch (e) {
      if (e instanceof HttpError && (e.status === 429 || e.status === 403)) this.cooldownUntil = Date.now() + 20 * 60e3;
      log('요약 번역 실패: ' + e.message);
      return null;
    }
  }

  async gtx(text) {
    const params = new URLSearchParams({ client: 'gtx', sl: 'en', tl: 'ko', dt: 't', q: text });
    const data = await get(`https://translate.googleapis.com/translate_a/single?${params}`, { type: 'json', timeout: 15000, retries: 1 });
    if (!Array.isArray(data) || !Array.isArray(data[0])) return '';
    return data[0].map(seg => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('');
  }

  emit(ids, out) {
    if (!this.onResult) return;
    const r = splitResult(out);
    for (const id of ids) this.onResult(id, r);
  }

  prune() {
    const e = this.store.data.e;
    const keys = Object.keys(e);
    if (keys.length <= MAX_ENTRIES) return;
    keys.sort((a, b) => (e[a][1] || 0) - (e[b][1] || 0));
    for (const k of keys.slice(0, keys.length - MAX_ENTRIES + 500)) delete e[k];
    this.store.save(4000);
  }
}

module.exports = { Translator, splitResult };
