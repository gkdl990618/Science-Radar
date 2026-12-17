'use strict';
// 새로고침 엔진: 설정에 맞는 수집 작업 실행 → 항목 저장 → 화면에 단계별 전달

const { EventEmitter } = require('events');
const S = require('./sources');
const { JOURNALS, NEWS_SOURCES } = require('./catalog');
const { log } = require('./store');
const P = require('./parse');

const ABS_V = 2;                    // 초록 캐시 형식 (v1의 '없음' 기록은 Europe PMC 장애 때 잘못 남은 것이 많아 다시 조회)
const ABS_NEG_TTL = 86400e3;        // '초록 없음' 기록 유지 시간
const ABS_RETRY = 6 * 3600e3;       // 미리보기에서 같은 DOI 재조회 간격

function errText(e) {
  if (!e) return '알 수 없는 오류';
  if (e.status) return `HTTP ${e.status}`;
  return String(e.message || e).slice(0, 120);
}

class Engine extends EventEmitter {
  constructor(store, getSettings) {
    super();
    this.store = store;
    const d = store.data;
    d.raw = d.raw || {};
    d.items = d.items || {};
    d.meta = d.meta || {};
    d.meta.sources = d.meta.sources || {};
    d.abs = d.abs || {};
    d.firstSeen = d.firstSeen || {};
    this.getSettings = getSettings;
    this.running = null;
    this.queued = null;
    this.progress = { done: 0, total: 0, running: false };
    this.emitTimer = null;
    this.absInflight = new Map();
  }

  snapshot() {
    const d = this.store.data;
    return { raw: d.raw, items: d.items, meta: d.meta, firstSeen: d.firstSeen };
  }

  status() {
    const m = this.store.data.meta;
    return {
      running: this.progress.running,
      done: this.progress.done,
      total: this.progress.total,
      lastRefresh: m.lastRefresh || 0,
      prevRefresh: m.prevRefresh || 0,
      lastFail: m.lastFail || 0,
      sources: m.sources,
    };
  }

  tasks(settings, onlyKeys) {
    // Crossref는 한 번에 한 건씩 처리되므로 홈 화면에 먼저 필요한 순서(저널 인기 → 키워드 인기 → 키워드 최신 → 저널 최신)로 배치
    const jset = new Set(settings.journals);
    const js = JOURNALS.filter(j => jset.has(j.id));
    const ks = settings.keywords;
    const list = [];
    for (const k of ks) list.push({ key: `k:${k.id}:news`, label: `${k.name} · 국내 뉴스`, run: () => S.koreanNews(k) });
    const nset = new Set(settings.news);
    for (const src of NEWS_SOURCES) {
      if (nset.has(src.id)) list.push({ key: `n:${src.id}`, label: src.name, run: () => S.rssNews(src) });
    }
    for (const j of js) list.push({ key: `j:${j.id}:popular`, label: `${j.short} · 인기`, run: () => S.journalPapers(j, 'popular') });
    for (const k of ks) list.push({ key: `k:${k.id}:popular`, label: `${k.name} · 인기 논문`, run: () => S.keywordPapers(k, 'popular') });
    for (const k of ks) list.push({ key: `k:${k.id}:latest`, label: `${k.name} · 최신 논문`, run: () => S.keywordPapers(k, 'latest') });
    for (const j of js) list.push({ key: `j:${j.id}:latest`, label: `${j.short} · 최신`, run: () => S.journalPapers(j, 'latest') });
    return onlyKeys ? list.filter(t => onlyKeys.includes(t.key)) : list;
  }

  refresh({ onlyKeys = null, reason = '' } = {}) {
    if (this.running) {
      if (onlyKeys) this.queued = [...new Set([...(this.queued || []), ...onlyKeys])];
      return this.running;
    }
    this.running = this._refresh(onlyKeys, reason)
      .catch(e => log('새로고침 오류: ' + errText(e)))
      .finally(() => {
        this.running = null;
        if (this.queued) {
          const q = this.queued;
          this.queued = null;
          this.refresh({ onlyKeys: q, reason: 'queued' });
        }
      });
    return this.running;
  }

  async _refresh(onlyKeys, reason) {
    const settings = this.getSettings();
    const d = this.store.data;
    const tasks = this.tasks(settings, onlyKeys);
    const full = !onlyKeys;
    const startedAt = Date.now();
    let ok = 0;
    this.progress = { done: 0, total: tasks.length + 1, running: true };
    this.emit('status', this.status());
    log(`새로고침 시작(${reason || '-'}) 작업 ${tasks.length}개`);

    await Promise.allSettled(tasks.map(async t => {
      try {
        const items = await t.run();
        this.absorb(t.key, items);
        d.meta.sources[t.key] = { ok: true, at: Date.now(), n: items.length, label: t.label };
        ok++;
      } catch (e) {
        d.meta.sources[t.key] = { ok: false, at: Date.now(), err: errText(e), label: t.label, n: (d.raw[t.key] || []).length };
        log(`실패 ${t.key}: ${errText(e)}`);
      } finally {
        this.progress.done++;
        this.emit('status', this.status());
        this.emitDataSoon();
      }
    }));

    try { await this.enrichAbstracts(); } catch (e) { log('초록 보강 실패: ' + errText(e)); }
    this.progress.done++;

    if (full) {
      if (ok > 0) {
        d.meta.prevRefresh = d.meta.lastRefresh || 0;
        d.meta.lastRefresh = startedAt;
        d.meta.lastFail = 0;
      } else {
        d.meta.lastFail = Date.now();
      }
    }
    this.prune(settings);
    this.progress.running = false;
    this.store.save(300);
    this.emitData();
    this.emit('status', this.status());
    log(`새로고침 완료: 성공 ${ok}/${tasks.length}`);
  }

  absorb(key, items) {
    const d = this.store.data;
    const now = Date.now();
    const ids = [];
    for (const it of items) {
      const prev = d.items[it.id];
      if (!it.summary) {
        if (prev && prev.summary) { it.summary = prev.summary; if (!it.detail && prev.detail) it.detail = prev.detail; }
        else if (it.doi) {
          const c = d.abs[it.doi.toLowerCase()];
          if (c && c.s) { it.summary = c.s; if (c.d) it.detail = c.d; }
        }
      }
      if (prev && Number(prev.cites) > Number(it.cites || 0) && prev.kind === 'paper') it.cites = prev.cites;
      if (prev && prev.jid && !it.jid) { it.jid = prev.jid; it.source = prev.source || it.source; }
      d.items[it.id] = { ...(prev || {}), ...it };
      if (!d.firstSeen[it.id]) d.firstSeen[it.id] = now;
      ids.push(it.id);
    }
    d.raw[key] = ids;
  }

  // 초록 캐시 항목이 아직 유효한 '없음' 기록인지 (v2: PubMed 조회 후 기록한 것만 인정)
  absNegFresh(c, now = Date.now()) {
    return !!c && !c.s && c.v === ABS_V && now - c.t < ABS_NEG_TTL;
  }

  applyAbs(doi, c) {
    const d = this.store.data;
    const key = doi.toLowerCase();
    for (const it of Object.values(d.items)) {
      if (it.doi && it.doi.toLowerCase() === key && c.s) {
        if (!it.summary) it.summary = c.s;
        if (!it.detail) it.detail = c.d || '';
      }
    }
  }

  async enrichAbstracts() {
    const d = this.store.data;
    const now = Date.now();
    const need = [];
    for (const [key, ids] of Object.entries(d.raw)) {
      if (!(key.startsWith('j:') || (key.startsWith('k:') && !key.endsWith(':news')))) continue;
      for (const id of ids.slice(0, 60)) {
        const it = d.items[id];
        if (!it || !it.doi || (it.summary && it.detail)) continue;
        if (it.hasAbstract) continue; // Crossref 초록으로 이미 만든 요약
        const c = d.abs[it.doi.toLowerCase()];
        if (c && c.s) { it.summary = it.summary || c.s; it.detail = it.detail || c.d || ''; continue; }
        if (this.absNegFresh(c, now)) continue;
        need.push(it.doi);
      }
    }
    const uniq = [...new Set(need)].slice(0, 600);
    if (!uniq.length) return;
    const { found, checked } = await S.abstractsByDoi(uniq);
    let hit = 0;
    for (const doi of uniq) {
      const key = doi.toLowerCase();
      const f = found.get(key);
      if (f) { d.abs[key] = { s: f.summary, d: f.detail, t: now, v: ABS_V }; hit++; }
      else if (checked.has(key)) d.abs[key] = { ...(d.abs[key] || {}), s: '', d: '', t: now, v: ABS_V };
    }
    for (const doi of uniq) { const c = d.abs[doi.toLowerCase()]; if (c && c.s) this.applyAbs(doi, c); }
    log(`초록 보강: ${uniq.length}편 중 ${hit}편 찾음 (확인 ${checked.size})`);
    this.emitDataSoon();
  }

  // 미리보기에서 초록이 없는 논문을 바로 조회 (PubMed·Europe PMC → 원문 페이지)
  fetchAbstract(doi, url, { scrape } = {}) {
    const key = String(doi || '').toLowerCase();
    if (!key) return Promise.resolve(null);
    const d = this.store.data;
    const c0 = d.abs[key];
    if (c0 && c0.s) return Promise.resolve(c0);
    const inflight = this.absInflight.get(key);
    if (inflight && (!scrape || inflight.scrape)) return inflight.p;
    const p = (async () => {
      if (inflight) await inflight.p.catch(() => {});
      let c = d.abs[key];
      if (c && c.s) return c;
      const now = Date.now();
      if (!(c && c.v === ABS_V && now - c.t < ABS_RETRY)) {
        const { found, checked } = await S.abstractsByDoi([doi]);
        const f = found.get(key);
        if (f) c = { s: f.summary, d: f.detail, t: Date.now(), v: ABS_V };
        else if (checked.has(key)) c = { ...(c || {}), s: '', d: '', t: Date.now(), v: ABS_V };
        if (c) d.abs[key] = c;
      }
      if ((!c || !c.s) && scrape && !(c && c.pg && Date.now() - c.pg < ABS_NEG_TTL)) {
        let text = '';
        try { text = await scrape(url || 'https://doi.org/' + doi); } catch (_) { text = null; }
        if (typeof text === 'string') { // 문자열이면 페이지를 끝까지 확인한 것 ('' = 초록 못 찾음), 중단되면 undefined
          const abs = P.cleanPageAbstract(text);
          c = d.abs[key] || { s: '', d: '', t: Date.now(), v: ABS_V };
          if (abs.length > 150) { c.s = P.keySummary(abs); c.d = P.detailSummary(abs); c.t = Date.now(); c.v = ABS_V; }
          else c.pg = Date.now();
          d.abs[key] = c;
        }
      }
      if (c && c.s) { this.applyAbs(doi, c); this.emitDataSoon(); }
      this.store.save(1500);
      return c || null;
    })();
    const entry = { p, scrape: !!scrape };
    this.absInflight.set(key, entry);
    p.finally(() => { if (this.absInflight.get(key) === entry) this.absInflight.delete(key); }).catch(() => {});
    return p;
  }

  // 설정에서 빠진 저널·키워드·출처 정리, 참조되지 않는 항목 삭제
  prune(settings) {
    const d = this.store.data;
    const valid = new Set(this.tasks(settings).map(t => t.key));
    for (const key of Object.keys(d.raw)) if (!valid.has(key)) delete d.raw[key];
    for (const key of Object.keys(d.meta.sources)) if (!valid.has(key)) delete d.meta.sources[key];
    const used = new Set(Object.values(d.raw).flat());
    for (const id of Object.keys(d.items)) if (!used.has(id)) delete d.items[id];
    const cutoff = Date.now() - 120 * 86400e3;
    for (const [id, t] of Object.entries(d.firstSeen)) if (t < cutoff && !used.has(id)) delete d.firstSeen[id];
    const absKeys = Object.keys(d.abs);
    if (absKeys.length > 5000) {
      absKeys.sort((a, b) => d.abs[a].t - d.abs[b].t);
      for (const k of absKeys.slice(0, absKeys.length - 4000)) delete d.abs[k];
    }
  }

  emitDataSoon() {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => { this.emitTimer = null; this.emitData(); }, 1200);
  }

  emitData() {
    clearTimeout(this.emitTimer);
    this.emitTimer = null;
    this.emit('data', this.snapshot());
  }
}

module.exports = { Engine, errText };
