'use strict';
// 새로고침 엔진: 설정에 맞는 수집 작업 실행 → 항목 저장 → 화면에 단계별 전달

const { EventEmitter } = require('events');
const S = require('./sources');
const { JOURNALS, NEWS_SOURCES } = require('./catalog');
const { log } = require('./store');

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

  async enrichAbstracts() {
    const d = this.store.data;
    const now = Date.now();
    const need = [];
    for (const [key, ids] of Object.entries(d.raw)) {
      if (!(key.startsWith('j:') || (key.startsWith('k:') && !key.endsWith(':news')))) continue;
      for (const id of ids.slice(0, 30)) {
        const it = d.items[id];
        if (!it || !it.doi || (it.summary && it.detail)) continue;
        if (it.hasAbstract) continue; // Crossref 초록으로 이미 만든 요약
        const c = d.abs[it.doi.toLowerCase()];
        if (c && c.d !== undefined) {
          if (c.s) { it.summary = c.s; it.detail = c.d; continue; }
          if (now - c.t < 3 * 86400e3) continue;
        }
        need.push(it.doi);
      }
    }
    const uniq = [...new Set(need)].slice(0, 450);
    if (!uniq.length) return;
    const found = await S.abstractsByDoi(uniq);
    for (const doi of uniq) {
      const f = found.get(doi.toLowerCase());
      d.abs[doi.toLowerCase()] = { s: f ? f.summary : '', d: f ? f.detail : '', t: now };
    }
    for (const it of Object.values(d.items)) {
      if ((!it.summary || !it.detail) && it.doi) {
        const c = d.abs[it.doi.toLowerCase()];
        if (c && c.s) { if (!it.summary) it.summary = c.s; if (!it.detail) it.detail = c.d || ''; }
      }
    }
    this.emitDataSoon();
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
