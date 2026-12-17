'use strict';
(() => {
  const sr = window.sr;
  const { el, koPlain, tidyKo, applyTheme, relTime } = window.SRU;
  const $ = (s, root = document) => root.querySelector(s);

  const ICON_BACK = '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_DEL = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const ICON_GRIP = '<svg viewBox="0 0 24 24" width="14" height="14"><g fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></g></svg>';
  const ICON_LEFT = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M14.5 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_RIGHT = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M9.5 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const BM_PATH = 'M7 3.8h10a1.2 1.2 0 0 1 1.2 1.2v15.4L12 16.5l-6.2 3.9V5A1.2 1.2 0 0 1 7 3.8z';
  const ICON_BM = `<svg viewBox="0 0 24 24"><path d="${BM_PATH}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>`;
  const ICON_BM_ON = `<svg viewBox="0 0 24 24"><path d="${BM_PATH}" fill="currentColor" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>`;
  const ICON_FOLDER = '<svg viewBox="0 0 24 24"><path d="M3.5 7.2A1.7 1.7 0 0 1 5.2 5.5h4l2 2.2h7.6a1.7 1.7 0 0 1 1.7 1.7v8.4a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 11v5M9.5 13.5h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

  // ---------- 상태 ----------
  const S = {
    settings: null, catalog: null, env: {}, status: {},
    raw: {}, items: {}, meta: {}, firstSeen: {}, seen: {}, tr: {},
    tab: 'home', kw: null, kwMode: 'papers', jr: null, jMode: 'popular', newsMode: 'all',
    pages: {}, newFlags: {}, homeKw: 0,
    bm: { folders: [], items: [] }, bmFolder: 'all', bmManage: false, pop: null,
    settingsOpen: false, awaitSince: 0, wasRunning: false, hover: false, lastRotate: Date.now(),
  };

  const pad = n => String(n).padStart(2, '0');
  function fmtClock(ts) {
    if (!ts) return '';
    const d = new Date(ts), now = new Date();
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = Math.round((day - today) / 86400e3);
    if (diff === 0) return hm;
    if (diff === 1) return `내일 ${hm}`;
    if (diff === -1) return `어제 ${hm}`;
    return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
  }
  function todayLabel() {
    const d = new Date();
    return `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]})`;
  }

  // ---------- 목록(풀) 구성 ----------
  const raw = key => S.raw[key] || [];
  function uniq(ids) {
    const seen = new Set();
    return ids.filter(id => id && S.items[id] && !seen.has(id) && seen.add(id));
  }
  function interleave(...lists) {
    const out = [];
    const max = Math.max(0, ...lists.map(l => l.length));
    for (let i = 0; i < max; i++) for (const l of lists) if (i < l.length) out.push(l[i]);
    return uniq(out);
  }
  function dedupeTitles(ids) {
    const seen = new Set();
    return ids.filter(id => {
      const k = String(S.items[id].title || '').toLowerCase().replace(/[^0-9a-z\uac00-\ud7a3]+/g, '').slice(0, 30);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
  const byDate = ids => ids.slice().sort((a, b) => String(S.items[b].date || '').localeCompare(String(S.items[a].date || '')));
  const journalsOn = () => S.catalog.journals.filter(j => S.settings.journals.includes(j.id));
  const newsOn = lang => S.catalog.news.filter(n => S.settings.news.includes(n.id) && (!lang || n.lang === lang));
  const keywords = () => S.settings.keywords || [];

  function newsPool(mode) {
    if (mode === 'ko') return dedupeTitles(byDate(uniq(newsOn('ko').flatMap(n => raw('n:' + n.id)))));
    if (mode === 'en') return dedupeTitles(interleave(...newsOn('en').map(n => raw('n:' + n.id))));
    return interleave(newsPool('ko'), newsPool('en'));
  }

  function poolFor(view) {
    const [a, b, c] = view.split(':');
    if (a === 'home') {
      if (b === 'papers') return interleave(...journalsOn().map(j => raw(`j:${j.id}:popular`)));
      if (b === 'kw') return interleave(raw(`k:${c}:popular`), raw(`k:${c}:latest`));
      return newsPool('all');
    }
    if (a === 'kw') return c === 'news' ? uniq(raw(`k:${b}:news`)) : interleave(raw(`k:${b}:popular`), raw(`k:${b}:latest`));
    if (a === 'jr') return uniq(raw(`j:${b}:${c}`));
    if (a === 'news') return newsPool(b);
    return [];
  }

  function currentHomeKw() {
    const ks = keywords();
    if (!ks.length) return null;
    for (let i = 0; i < ks.length; i++) {
      const k = ks[(S.homeKw + i) % ks.length];
      if (poolFor(`home:kw:${k.id}`).length) { S.homeKw = (S.homeKw + i) % ks.length; return k; }
    }
    return ks[S.homeKw % ks.length];
  }

  const homeSize = () => Math.max(1, Math.round(S.settings.display.pageSize / 3));
  function visibleViews() {
    if (S.tab === 'home') {
      const k = currentHomeKw();
      return ['home:papers', k ? `home:kw:${k.id}` : null, 'home:news'].filter(Boolean);
    }
    if (S.tab === 'keyword') return S.kw ? [`kw:${S.kw}:${S.kwMode}`] : [];
    if (S.tab === 'journal') return S.jr ? [`jr:${S.jr}:${S.jMode}`] : [];
    if (S.tab === 'news') return [`news:${S.newsMode}`];
    return [];
  }
  const sizeFor = view => (view.startsWith('home:') ? homeSize() : S.settings.display.pageSize);

  // ---------- 페이지: 안 본 항목 먼저, 다 보면 오래전에 본 것부터 다시 ----------
  function pickNext(view, k) {
    const pool = poolFor(view);
    const cur = new Set(S.pages[view] || []);
    const unseen = pool.filter(id => !S.seen[id] && !cur.has(id));
    const unseenSet = new Set(unseen);
    const rest = pool.filter(id => !unseenSet.has(id) && !cur.has(id)).sort((x, y) => (S.seen[x] || 0) - (S.seen[y] || 0));
    let next = unseen.slice(0, k);
    if (next.length < k) next = next.concat(rest.slice(0, k - next.length));
    if (next.length < k) next = next.concat([...cur].filter(id => S.items[id] && !next.includes(id)).slice(0, k - next.length));
    return next;
  }

  let seenBuf = [];
  let seenTimer = null;
  function markSeen(ids) {
    const now = Date.now();
    const prev = S.meta.prevRefresh || 0;
    for (const id of ids) {
      if (!S.seen[id] && prev && (S.firstSeen[id] || 0) >= prev) S.newFlags[id] = true;
      S.seen[id] = now;
    }
    seenBuf.push(...ids);
    if (!seenTimer) seenTimer = setTimeout(() => { sr.markSeen(seenBuf); seenBuf = []; seenTimer = null; }, 1500);
  }

  function turn(view) {
    const next = pickNext(view, sizeFor(view));
    S.pages[view] = next;
    markSeen(next);
    return next;
  }

  function page(view) {
    const cur = S.pages[view];
    const k = sizeFor(view);
    if (cur && cur.length && cur.length >= Math.min(k, poolFor(view).length) && cur.every(id => S.items[id])) return cur.slice(0, k);
    return turn(view);
  }

  function rotate() {
    if (S.tab === 'home') S.homeKw++;
    for (const v of visibleViews()) turn(v);
    S.lastRotate = Date.now();
  }

  // ---------- 북마크 ----------
  const bmItem = id => S.bm.items.find(x => x.id === id);
  const itemOf = id => S.items[id] || bmItem(id) || null;
  let bmTimer = null;
  function bmSaveSoon() {
    clearTimeout(bmTimer);
    bmTimer = setTimeout(() => sr.bmSave(S.bm), 250);
  }
  function snapshot(it) {
    return {
      id: it.id, kind: it.kind, lang: it.lang, title: it.title, summary: it.summary || '', detail: it.detail || '',
      url: it.url, date: it.date || null, source: it.source || '', cites: it.cites || 0, doi: it.doi || null,
      tr: S.tr[it.id] || it.tr || null,
    };
  }
  function bmToggle(it, folderId, on) {
    let b = bmItem(it.id);
    if (on) {
      if (!b) { b = { ...snapshot(it), folders: [], savedAt: Date.now() }; S.bm.items.unshift(b); }
      if (!b.folders.includes(folderId)) b.folders.push(folderId);
    } else if (b) {
      b.folders = b.folders.filter(f => f !== folderId);
      if (!b.folders.length) S.bm.items = S.bm.items.filter(x => x !== b);
    }
    bmSaveSoon();
  }
  function bmNewFolder(name) {
    const n = String(name || '').trim().slice(0, 24);
    if (!n) return null;
    const exist = S.bm.folders.find(f => f.name === n);
    if (exist) return exist;
    const f = { id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: n, at: Date.now() };
    S.bm.folders.push(f);
    bmSaveSoon();
    return f;
  }
  function bmRename(id, name) {
    const f = S.bm.folders.find(x => x.id === id);
    const n = String(name || '').trim().slice(0, 24);
    if (f && n) { f.name = n; bmSaveSoon(); }
  }
  function bmDeleteFolder(id) {
    S.bm.folders = S.bm.folders.filter(f => f.id !== id);
    for (const b of S.bm.items) b.folders = b.folders.filter(f => f !== id);
    S.bm.items = S.bm.items.filter(b => b.folders.length);
    if (S.bmFolder === id) S.bmFolder = 'all';
    bmSaveSoon();
  }
  function bmCounts() {
    const c = { all: S.bm.items.length };
    for (const b of S.bm.items) for (const f of b.folders) c[f] = (c[f] || 0) + 1;
    return c;
  }

  function refreshCard(id) {
    const node = document.querySelector(`#list .card[data-id="${CSS.escape(id)}"]`);
    const it = itemOf(id);
    if (node && it) node.replaceWith(card(it, { folders: node.dataset.folders === '1' }));
  }

  function closePop() {
    if (!S.pop) return;
    S.pop.remove();
    S.pop = null;
    document.removeEventListener('mousedown', outsidePop, true);
    if (S.tab === 'bookmark') render();
  }
  function outsidePop(e) {
    if (S.pop && !S.pop.contains(e.target) && !(e.target.closest && e.target.closest('.bm-btn'))) closePop();
  }

  function openFolderPop(it, anchor) {
    const reopen = S.pop && S.pop.dataset.id === it.id;
    closePop();
    if (reopen) return;
    peekCancel();
    const w = $('#widget');
    const pop = el('div', { class: 'pop', 'data-id': it.id, onclick: e => e.stopPropagation() });
    const draw = () => {
      pop.textContent = '';
      const b = bmItem(it.id);
      const c = bmCounts();
      pop.append(el('div', { class: 'pop-h', text: '북마크 폴더' }));
      if (!S.bm.folders.length) pop.append(el('div', { class: 'pop-empty', text: '폴더 없음 · 아래에서 만들기' }));
      const rows = el('div', { class: 'pop-rows' });
      for (const f of S.bm.folders) {
        rows.append(el('label', { class: 'pop-row' },
          el('input', {
            type: 'checkbox', checked: !!(b && b.folders.includes(f.id)),
            onchange: e => { bmToggle(it, f.id, e.target.checked); draw(); refreshCard(it.id); },
          }),
          el('span', { text: f.name }),
          el('em', { text: String(c[f.id] || 0) })));
      }
      pop.append(rows);
      const inp = el('input', { type: 'text', placeholder: '새 폴더 이름', maxlength: '24' });
      const add = () => {
        const f = bmNewFolder(inp.value);
        if (f) { bmToggle(it, f.id, true); draw(); refreshCard(it.id); }
      };
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') add(); if (e.key === 'Escape') closePop(); });
      pop.append(el('div', { class: 'pop-new' }, inp, el('button', { class: 'btn', text: '추가', onclick: add })));
    };
    draw();
    w.append(pop);
    const wr = w.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    const pw = pop.offsetWidth;
    const ph = pop.offsetHeight;
    let left = Math.max(8, Math.min(ar.right - wr.left - pw, wr.width - pw - 8));
    let top = ar.bottom - wr.top + 4;
    if (top + ph > wr.height - 8) top = Math.max(8, ar.top - wr.top - ph - 4);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    S.pop = pop;
    setTimeout(() => document.addEventListener('mousedown', outsidePop, true), 0);
  }

  // ---------- 모양 ----------
  function applyAppearance() {
    applyTheme(S.settings.appearance);
    $('#hdr').classList.toggle('locked', !!S.settings.window.locked);
    $('#grip').classList.toggle('hidden', !!S.settings.window.locked);
  }

  // ---------- 그리기 ----------
  function render(opts = {}) {
    if (!S.settings) return;
    $('#today').textContent = todayLabel();
    for (const b of document.querySelectorAll('.tab')) b.classList.toggle('active', b.dataset.tab === S.tab);
    renderSubbar();
    renderList(opts);
    renderFooter();
  }

  function seg(options, value, onPick) {
    return el('div', { class: 'seg' }, options.map(([v, label]) =>
      el('button', { class: v === value ? 'active' : '', text: label, onclick: () => onPick(v) })));
  }

  function chips(list, active, onPick) {
    const box = el('div', { class: 'chips' }, list.map(([id, label, title]) =>
      el('button', { class: 'chip' + (id === active ? ' active' : ''), text: label, title: title || label, 'data-id': id, onclick: () => onPick(id) })));
    const step = dir => box.scrollBy({ left: dir * Math.max(80, box.clientWidth * 0.7), behavior: 'smooth' });
    const left = el('button', { class: 'chip-arrow', title: '왼쪽으로', svg: ICON_LEFT, onclick: () => step(-1) });
    const right = el('button', { class: 'chip-arrow', title: '오른쪽으로', svg: ICON_RIGHT, onclick: () => step(1) });
    const wrap = el('div', { class: 'chipwrap' }, left, box, right);
    const sync = () => {
      const max = box.scrollWidth - box.clientWidth;
      left.disabled = box.scrollLeft <= 1;
      right.disabled = box.scrollLeft >= max - 1;
      wrap.classList.toggle('fits', max <= 1);
      wrap.classList.toggle('at-start', box.scrollLeft <= 1);
      wrap.classList.toggle('at-end', box.scrollLeft >= max - 1);
    };
    box.addEventListener('scroll', sync, { passive: true });
    box.addEventListener('wheel', e => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { box.scrollLeft += e.deltaY; e.preventDefault(); }
    }, { passive: false });
    requestAnimationFrame(() => {
      const a = box.querySelector('.chip.active');
      if (a) box.scrollLeft = Math.max(0, a.offsetLeft - box.clientWidth / 2 + a.offsetWidth / 2);
      sync();
    });
    return wrap;
  }

  function renderSubbar() {
    const bar = $('#subbar');
    bar.textContent = '';
    if (S.tab === 'keyword') {
      const ks = keywords();
      if (!ks.find(k => k.id === S.kw)) S.kw = ks[0] ? ks[0].id : null;
      bar.append(
        chips(ks.map(k => [k.id, k.name]), S.kw, id => { S.kw = id; render({ resetScroll: true }); }),
        seg([['papers', '논문'], ['news', '뉴스']], S.kwMode, v => { S.kwMode = v; render({ resetScroll: true }); }),
      );
    } else if (S.tab === 'journal') {
      const js = journalsOn();
      if (!js.find(j => j.id === S.jr)) S.jr = js[0] ? js[0].id : null;
      bar.append(
        chips(js.map(j => [j.id, j.short, j.name]), S.jr, id => { S.jr = id; render({ resetScroll: true }); }),
        seg([['popular', '인기'], ['latest', '최신']], S.jMode, v => { S.jMode = v; render({ resetScroll: true }); }),
      );
    } else if (S.tab === 'news') {
      bar.append(seg([['all', '전체'], ['ko', '국내'], ['en', '해외']], S.newsMode, v => { S.newsMode = v; render({ resetScroll: true }); }));
    } else if (S.tab === 'bookmark') {
      if (S.bmFolder !== 'all' && !S.bm.folders.find(f => f.id === S.bmFolder)) S.bmFolder = 'all';
      const c = bmCounts();
      bar.append(
        chips([['all', `전체 ${c.all}`], ...S.bm.folders.map(f => [f.id, `${f.name} ${c[f.id] || 0}`])], S.bmFolder,
          id => { S.bmFolder = id; render({ resetScroll: true }); }),
        el('button', {
          class: 'ibtn sm' + (S.bmManage ? ' active' : ''), title: '폴더 만들기·이름 바꾸기·삭제', svg: ICON_FOLDER,
          onclick: () => { S.bmManage = !S.bmManage; render({ resetScroll: true }); },
        }),
      );
    }
  }

  function trOf(it) {
    if (!S.settings.display.translate || it.lang !== 'en') return null;
    const t = S.tr[it.id] || it.tr;
    return t && t.t ? t : null;
  }

  function card(it, opts = {}) {
    const tr = trOf(it);
    const plain = s => (S.settings.display.plainKo ? koPlain(s) : s);
    const title = tr ? plain(tr.t) : it.title;
    const summary = tr && tr.s ? plain(tidyKo(tr.s)) : it.summary;
    const badgeCls = it.kind === 'news' ? 'badge ' + it.lang : 'badge';
    const meta = [el('span', { class: badgeCls, text: it.source || '' })];
    const when = relTime(it.date, it.kind);
    if (when) meta.push(el('span', { class: 'sep', text: '·' }), el('span', { text: when }));
    if (it.kind === 'paper' && it.cites > 0) meta.push(el('span', { class: 'sep', text: '·' }), el('span', { text: `인용 ${it.cites}` }));
    if (S.newFlags[it.id]) meta.push(el('span', { class: 'new', text: 'NEW' }));
    const saved = bmItem(it.id);
    if (opts.folders && saved) {
      const names = saved.folders.map(fid => (S.bm.folders.find(f => f.id === fid) || {}).name).filter(Boolean);
      if (names.length) meta.push(el('span', { class: 'ftag', text: names.join(', ') }));
    }
    const kids = [el('div', { class: 'meta' }, meta), el('h3', { class: 't', text: title })];
    if (tr && S.settings.display.showOriginal) kids.push(el('div', { class: 't2', text: it.title }));
    if (summary) kids.push(el('p', { class: 's', text: summary }));
    kids.push(el('button', {
      class: 'bm-btn' + (saved ? ' on' : ''), title: saved ? '북마크 폴더 바꾸기' : '북마크에 저장', svg: saved ? ICON_BM_ON : ICON_BM,
      onclick: e => { e.stopPropagation(); openFolderPop(it, e.currentTarget); },
    }));
    return el('article', {
      class: 'card', 'data-id': it.id, 'data-folders': opts.folders ? '1' : '0', title: it.url,
      onclick: () => { peekCancel(); sr.open(it.url); },
    }, kids);
  }

  function section(label, sub, view) {
    const ids = page(view);
    return el('div', { class: 'sec' },
      el('div', { class: 'sec-h' }, el('span', { class: 'dot' }), el('span', { text: label }), el('span', { class: 'sub', text: sub })),
      ids.length ? ids.map(id => card(S.items[id])) : emptyBox(view, true));
  }

  function skeleton(n) {
    return Array.from({ length: n }, () => el('div', { class: 'skel' }, el('i'), el('i'), el('i')));
  }

  function emptyBox(view, compact) {
    const st = S.status;
    if (!st.lastRefresh && !st.lastFail) return compact ? skeleton(1) : [el('div', { class: 'empty' }, el('b', { text: '처음 불러오는 중' }), '저널·키워드·뉴스를 모으는 중 (2–4분)'), ...skeleton(3)];
    let msg = '표시할 항목 없음';
    let sub = '↻ 버튼으로 다시 시도';
    if (view.startsWith('jr:') && !S.jr) { msg = '선택한 저널 없음'; sub = '설정 › 저널에서 선택'; }
    else if (view.startsWith('kw:') && !S.kw) { msg = '키워드 없음'; sub = '설정 › 키워드에서 추가'; }
    else if (view.startsWith('kw:') || view.startsWith('home:kw')) sub = '최근 6개월 고IF 저널 논문·2주 뉴스 기준 · 검색어 확인';
    else if (!st.lastRefresh && st.lastFail) { msg = '연결 실패'; sub = '인터넷 연결 확인 · 15분 뒤 자동 재시도'; }
    if (compact) return el('div', { class: 'empty', style: 'padding:10px 12px;text-align:left' }, msg);
    return el('div', { class: 'empty' }, el('b', { text: msg }), sub);
  }

  function folderManager() {
    const c = bmCounts();
    const box = el('div', { class: 'bm-manage' }, el('div', { class: 'bm-manage-h', text: '폴더 관리' }));
    for (const f of S.bm.folders) {
      const only = S.bm.items.filter(b => b.folders.length === 1 && b.folders[0] === f.id).length;
      let armed = false;
      const del = el('button', {
        class: 'btn danger sm', text: '삭제',
        onclick: e => {
          if (!armed && only > 0) { armed = true; e.currentTarget.textContent = `북마크 ${only}개도 삭제`; return; }
          bmDeleteFolder(f.id);
          render();
        },
      });
      box.append(el('div', { class: 'bm-row' },
        el('input', { type: 'text', value: f.name, maxlength: '24', onchange: e => { bmRename(f.id, e.target.value); render(); } }),
        el('em', { text: `${c[f.id] || 0}개` }),
        del));
    }
    const inp = el('input', { type: 'text', placeholder: '새 폴더 이름', maxlength: '24' });
    const add = () => { if (bmNewFolder(inp.value)) render(); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
    box.append(
      el('div', { class: 'bm-row' }, inp, el('button', { class: 'btn sm', text: '추가', onclick: add })),
      el('div', { class: 'btns', style: 'justify-content:flex-end' },
        el('button', { class: 'btn primary sm', text: '완료', onclick: () => { S.bmManage = false; render(); } })),
    );
    return box;
  }

  function renderList(opts = {}) {
    if (opts.resetScroll) peekCancel();
    const list = $('#list');
    const top = list.scrollTop;
    list.textContent = '';
    if (S.tab === 'home') {
      const k = currentHomeKw();
      list.append(section('주목 논문', '구독 저널 · 최근 6개월 인용 흐름', 'home:papers'));
      if (k) list.append(section(`키워드 · ${k.name}`, '고IF 저널 논문', `home:kw:${k.id}`));
      list.append(section('과학 뉴스', '국내 · 해외', 'home:news'));
    } else if (S.tab === 'bookmark') {
      if (S.bmManage) list.append(folderManager());
      const items = S.bm.items
        .filter(b => S.bmFolder === 'all' || b.folders.includes(S.bmFolder))
        .sort((a, b) => b.savedAt - a.savedAt);
      for (const b of items) list.append(card(b, { folders: S.bmFolder === 'all' }));
      if (!items.length && !S.bmManage) {
        list.append(el('div', { class: 'empty' },
          el('b', { text: S.bm.items.length ? '이 폴더에 저장한 항목 없음' : '저장한 항목 없음' }),
          '카드 오른쪽 위 북마크 아이콘으로 저장 · 폴더는 위쪽 폴더 아이콘에서 관리'));
      }
    } else {
      const v = visibleViews()[0];
      const ids = v ? page(v) : [];
      if (ids.length) for (const id of ids) list.append(card(S.items[id]));
      else list.append(...[].concat(emptyBox(v || '')));
    }
    list.scrollTop = opts.resetScroll ? 0 : top;
    requestTranslations();
  }

  function renderFooter() {
    const st = S.status;
    let left = '';
    if (st.running) left = `불러오는 중 ${st.done}/${st.total}`;
    else if (st.lastRefresh) {
      const next = st.lastRefresh + S.settings.display.intervalHours * 3600e3;
      left = `${fmtClock(st.lastRefresh)} 업데이트 · 다음 ${fmtClock(Math.max(next, Date.now() + 60e3))}`;
    } else if (st.lastFail) left = '연결 실패 · 15분 뒤 재시도';
    $('#ftrLeft').textContent = left;
    let right = '';
    if (S.tab === 'bookmark') {
      right = `북마크 ${S.bm.items.length}개`;
    } else if (S.tab !== 'home') {
      const v = visibleViews()[0];
      if (v) {
        const n = poolFor(v).length;
        if (n) right = `총 ${n}${v.startsWith('news') || v.endsWith(':news') ? '건' : '편'}`;
      }
    }
    $('#ftrRight').textContent = right;
    const pr = $('#progress');
    pr.classList.toggle('on', !!st.running);
    pr.firstElementChild.style.width = st.total ? `${Math.round((st.done / st.total) * 100)}%` : '0';
    $('#btnRefresh').classList.toggle('spin', !!st.running);
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 2400);
  }

  // ---------- 번역 ----------
  function visibleIds() {
    return [...document.querySelectorAll('#list .card')].map(c => c.dataset.id);
  }
  function needsTr(id) {
    const it = itemOf(id);
    return it && it.lang === 'en' && !S.tr[id] && !(it.tr && it.tr.t);
  }
  function requestTranslations() {
    if (!S.settings.display.translate) return;
    const now = visibleIds().filter(needsTr);
    if (now.length) sr.translate(now).then(mergeTr).catch(() => {});
    const pre = [];
    for (const v of visibleViews()) pre.push(...pickNext(v, sizeFor(v)));
    const later = [...new Set(pre)].filter(needsTr).filter(id => !now.includes(id));
    if (later.length) sr.translate(later, { prefetch: true }).then(mergeTr).catch(() => {});
  }
  function mergeTr(map) {
    const ids = Object.keys(map || {});
    if (!ids.length) return;
    let bmChanged = false;
    for (const id of ids) {
      S.tr[id] = map[id];
      const b = bmItem(id);
      if (b && !(b.tr && b.tr.t)) { b.tr = map[id]; bmChanged = true; }
    }
    if (bmChanged) bmSaveSoon();
    for (const id of ids) {
      const node = document.querySelector(`#list .card[data-id="${CSS.escape(id)}"]`);
      const it = itemOf(id);
      if (node && it) {
        const fresh = card(it, { folders: node.dataset.folders === '1' });
        fresh.classList.add('fresh');
        node.replaceWith(fresh);
      }
    }
  }

  // ---------- 요약 미리보기 (마우스를 올려 두면 위젯 옆에 창 표시) ----------
  const hv = { id: null, t1: 0, t2: 0, shown: false, token: 0 };
  function peekCancel() {
    clearTimeout(hv.t1);
    clearTimeout(hv.t2);
    if (hv.shown) sr.peekHide();
    hv.id = null;
    hv.shown = false;
  }
  function peekItem(it) {
    return {
      id: it.id, kind: it.kind, lang: it.lang, title: it.title, summary: it.summary || '', detail: it.detail || '',
      url: it.url, date: it.date || null, source: it.source || '', cites: it.cites || 0, doi: it.doi || null,
    };
  }
  function peekShow() {
    const it = itemOf(hv.id);
    const node = it && document.querySelector(`#list .card[data-id="${CSS.escape(hv.id)}"]`);
    if (!node || S.pop || S.settingsOpen) return;
    const r = node.getBoundingClientRect();
    hv.token += 1;
    hv.shown = true;
    sr.peekShow({ token: hv.token, rect: { top: r.top, bottom: r.bottom }, item: peekItem(it), tr: trOf(it) });
  }
  function setupPeek() {
    const list = $('#list');
    list.addEventListener('mouseover', e => {
      const c = e.target.closest && e.target.closest('.card');
      if (!c) return;
      const id = c.dataset.id;
      if (hv.id === id) return;
      peekCancel();
      const delay = Number(S.settings.display.peekDelay) || 0;
      if (!delay || S.pop || S.settingsOpen) return;
      hv.id = id;
      hv.t1 = setTimeout(() => { const it = itemOf(id); if (it) sr.peekPrefetch(peekItem(it)); }, Math.min(700, delay / 2));
      hv.t2 = setTimeout(peekShow, delay);
    });
    list.addEventListener('mouseout', e => {
      const from = e.target.closest && e.target.closest('.card');
      const to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('.card') : null;
      if (from && !to) peekCancel();
    });
    list.addEventListener('mouseleave', peekCancel);
    list.addEventListener('scroll', peekCancel, { passive: true });
    list.addEventListener('mousedown', peekCancel);
  }

  // ---------- 새로고침 ----------
  async function onRefresh(e) {
    rotate();
    render({ resetScroll: S.tab !== 'bookmark' });
    try {
      const r = await sr.refresh({ minAgeMin: 15, force: !!(e && e.shiftKey) });
      if (r && r.started) { S.awaitSince = Date.now(); toast('새 항목 확인 중'); }
    } catch (_) { /* 무시 */ }
  }

  function freshUnseenCount(since) {
    let n = 0;
    for (const v of visibleViews()) {
      for (const id of poolFor(v)) if (!S.seen[id] && (S.firstSeen[id] || 0) >= since) n++;
    }
    return n;
  }

  function onRefreshDone() {
    const since = S.awaitSince || S.runStartedAt || Date.now();
    const n = freshUnseenCount(since - 1000);
    if (n > 0) { for (const v of visibleViews()) turn(v); render({ resetScroll: true }); }
    if (S.awaitSince) toast(n > 0 ? `새 항목 ${n}개` : '새 항목 없음 · 다른 주제 표시');
    S.awaitSince = 0;
  }

  // ---------- 설정 패널 ----------
  let saveTimer = null;
  function save(patch, { rebuild = false, delay = 0 } = {}) {
    const run = () => sr.setSettings(patch).then(s => {
      S.settings = s;
      applyAppearance();
      render();
      if (rebuild) buildSettings();
    });
    clearTimeout(saveTimer);
    if (delay) saveTimer = setTimeout(run, delay);
    else run();
  }

  function row(label, control, extra) {
    return el('label', { class: 'row' }, el('span', { text: label }), control, extra || null);
  }
  function select(options, value, onChange) {
    return el('select', { onchange: e => onChange(e.target.value) },
      options.map(([v, l]) => el('option', { value: String(v), text: l, selected: String(v) === String(value) })));
  }
  function check(value, onChange) {
    return el('input', { type: 'checkbox', checked: !!value, onchange: e => onChange(e.target.checked) });
  }

  let kwDraft = null;

  function buildSettings() {
    const st = S.settings;
    const a = st.appearance, d = st.display, w = st.window;
    const root = $('#settings');
    const prevScroll = root.querySelector('.set-body') ? root.querySelector('.set-body').scrollTop : 0;
    root.textContent = '';
    root.append(el('div', { class: 'set-hdr' },
      el('button', { class: 'ibtn', title: '닫기', svg: ICON_BACK, onclick: closeSettings }),
      el('b', { text: '설정' })));
    const body = el('div', { class: 'set-body' });
    root.append(body);

    // 모양
    const presets = el('div', { class: 'presets' }, Object.entries(S.catalog.presets).map(([id, p]) =>
      el('button', {
        class: 'preset' + (a.preset === id ? ' active' : ''),
        onclick: () => save({ appearance: { preset: id, bg: p.bg, opacity: p.opacity, accent: p.accent, textMode: 'auto' } }, { rebuild: true }),
      }, el('span', { class: 'sw', style: `background:${p.bg};--sw-accent:${p.accent}` }), p.label)));
    const out = el('output', { text: `${a.opacity}%` });
    const range = el('input', {
      type: 'range', min: '0', max: '100', step: '1', value: String(a.opacity),
      oninput: e => {
        const v = Number(e.target.value);
        out.textContent = `${v}%`;
        S.settings.appearance.opacity = v;
        applyAppearance();
        save({ appearance: { opacity: v, preset: 'custom' } }, { delay: 350 });
      },
    });
    const color = (value, key) => el('input', {
      type: 'color', value,
      oninput: e => { S.settings.appearance[key] = e.target.value; applyAppearance(); save({ appearance: { [key]: e.target.value, preset: 'custom' } }, { delay: 300 }); },
    });
    body.append(el('div', { class: 'set-sec' },
      el('h4', { text: '모양' }),
      presets,
      row('배경색', color(a.bg, 'bg')),
      row('불투명도', range, out),
      row('강조색', color(a.accent, 'accent')),
      row('글자색', select([['auto', '자동'], ['light', '밝게'], ['dark', '어둡게']], a.textMode, v => save({ appearance: { textMode: v } }))),
      row('글자 크기', select([['s', '작게'], ['m', '보통'], ['l', '크게']], a.fontSize, v => save({ appearance: { fontSize: v } }))),
    ));

    // 창
    const pinHint = el('div', { class: 'hint' });
    if (S.env.platform === 'win32' && w.layer === 'desktop' && !S.env.desktopPin) {
      pinHint.className = 'hint bad';
      pinHint.textContent = '바탕화면 고정을 쓸 수 없어 일반 창으로 표시 중';
    } else if (w.layer === 'desktop') {
      pinHint.textContent = '다른 창을 누르면 바탕화면 쪽으로 내려감 · Win+D에도 유지';
    }
    body.append(el('div', { class: 'set-sec' },
      el('h4', { text: '창' }),
      row('위치', select([['desktop', '바탕화면에 두기'], ['top', '항상 위에 두기']], w.layer, v => save({ window: { layer: v } }, { rebuild: true }))),
      pinHint,
      row('위치 잠금 (드래그 이동 막기)', check(w.locked, v => save({ window: { locked: v } }))),
      row('Windows 시작 시 자동 실행', check(w.autostart, v => save({ window: { autostart: v } }))),
      el('div', { class: 'hint', text: '크기 조절: 오른쪽 아래 모서리 끌기 · 숨긴 위젯은 트레이 아이콘으로 다시 열기' }),
    ));

    // 표시
    body.append(el('div', { class: 'set-sec' },
      el('h4', { text: '표시' }),
      row('한 화면 항목 수', select([3, 4, 5, 6, 7, 8].map(n => [n, `${n}개`]), d.pageSize, v => save({ display: { pageSize: Number(v) } }))),
      row('자동 새로고침', select([[1, '1시간마다'], [3, '3시간마다'], [6, '6시간마다'], [12, '12시간마다'], [24, '하루마다']], d.intervalHours, v => save({ display: { intervalHours: Number(v) } }))),
      row('다른 주제로 자동 전환', select([[0, '끔'], [15, '15분마다'], [30, '30분마다'], [60, '1시간마다']], d.rotateMin, v => save({ display: { rotateMin: Number(v) } }))),
      row('요약 미리보기 (마우스 올려 두기)', select([[0, '끔'], [1000, '1초'], [1500, '1.5초'], [2000, '2초'], [3000, '3초']], d.peekDelay, v => save({ display: { peekDelay: Number(v) } }))),
      row('한국어 번역', check(d.translate, v => save({ display: { translate: v } }))),
      row('영어 원제목 함께 보기', check(d.showOriginal, v => save({ display: { showOriginal: v } }))),
      row('번역문을 개조식(~함)으로', check(d.plainKo, v => save({ display: { plainKo: v } }))),
      el('div', { class: 'hint', text: '번역: Google 번역 무료 기능 사용 · 연결이 막히면 영어 원문 표시' }),
    ));

    // 키워드
    if (!kwDraft) kwDraft = st.keywords.map(k => ({ ...k }));
    const kwBox = el('div');
    // 키워드 카드: 빈 곳이나 손잡이를 마우스로 끌어 순서 변경 (순서는 바로 저장, 내용 변경은 '적용'으로 저장)
    const saveKwOrder = () => {
      const pos = new Map(kwDraft.map((k, i) => [k.id, i]));
      const cur = S.settings.keywords;
      const sorted = cur.slice().sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e3 + cur.indexOf(a)) - (pos.has(b.id) ? pos.get(b.id) : 1e3 + cur.indexOf(b)));
      if (sorted.some((k, i) => k.id !== cur[i].id)) save({ keywords: sorted });
    };
    const startKwDrag = (e, card) => {
      if (e.button !== 0) return;
      if (e.target.closest('input, .kw-del')) return;
      e.preventDefault();
      const scroller = body;
      const r0 = card.getBoundingClientRect();
      const offY = e.clientY - r0.top;
      let moved = false;
      let lastY = e.clientY;
      let raf = 0;
      try { card.setPointerCapture(e.pointerId); } catch (_) { /* 캡처 실패 시 카드 위에서만 추적 */ }
      const place = () => {
        const y = lastY;
        card.style.transform = '';
        const others = [...kwBox.children].filter(c => c !== card);
        let before = null;
        for (const c of others) {
          const r = c.getBoundingClientRect();
          if (y < r.top + r.height / 2) { before = c; break; }
        }
        if (before) { if (card.nextSibling !== before) kwBox.insertBefore(card, before); }
        else if (kwBox.lastChild !== card) kwBox.append(card);
        const sr = scroller.getBoundingClientRect();
        if (y < sr.top + 36) scroller.scrollTop -= 10;
        else if (y > sr.bottom - 36) scroller.scrollTop += 10;
        const r = card.getBoundingClientRect();
        card.style.transform = `translateY(${y - offY - r.top}px)`;
      };
      const onMove = ev => {
        lastY = ev.clientY;
        if (!moved && Math.abs(lastY - e.clientY) < 4) return;
        if (!moved) { moved = true; card.classList.add('dragging'); kwBox.classList.add('sorting'); }
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; place(); });
      };
      const onUp = () => {
        card.removeEventListener('pointermove', onMove);
        card.removeEventListener('pointerup', onUp);
        card.removeEventListener('pointercancel', onUp);
        cancelAnimationFrame(raf);
        if (!moved) return;
        const order = [...kwBox.children].map(c => Number(c.dataset.idx));
        kwDraft = order.map(i => kwDraft[i]);
        drawKw();
        saveKwOrder();
      };
      card.addEventListener('pointermove', onMove);
      card.addEventListener('pointerup', onUp);
      card.addEventListener('pointercancel', onUp);
    };
    const drawKw = () => {
      kwBox.textContent = '';
      kwBox.classList.remove('sorting');
      kwDraft.forEach((k, i) => {
        const inp = (field, ph, cls) => el('input', {
          type: 'text', class: cls || '', value: k[field] || '', placeholder: ph,
          oninput: e => { kwDraft[i][field] = e.target.value; },
        });
        const card = el('div', { class: 'kw-card', 'data-idx': String(i) },
          el('div', { class: 'kw-top' },
            el('span', { class: 'kw-grip', title: '끌어서 순서 바꾸기', svg: ICON_GRIP }),
            inp('name', '키워드 이름', 'kw-name'),
            el('button', { class: 'kw-del', title: '삭제', svg: ICON_DEL, onclick: () => { kwDraft.splice(i, 1); drawKw(); } })),
          el('label', { text: '논문 검색어 (영어, 쉼표로 구분)' }),
          inp('en', 'extracellular vesicle, exosome'),
          el('label', { text: '국내 뉴스 검색어 (OR · "구문" 사용 가능)' }),
          inp('ko', '엑소좀 OR 세포외소포체'),
        );
        card.addEventListener('pointerdown', e => startKwDrag(e, card));
        kwBox.append(card);
      });
    };
    drawKw();
    body.append(el('div', { class: 'set-sec' },
      el('h4', { text: '키워드' }),
      kwBox,
      el('div', { class: 'btns' },
        el('button', { class: 'btn', text: '+ 추가', onclick: () => { if (kwDraft.length < 12) { kwDraft.push({ id: '', name: '', en: '', ko: '' }); drawKw(); } } }),
        el('button', { class: 'btn', text: '기본값', onclick: () => { kwDraft = S.catalog.defaultKeywords.map(k => ({ ...k })); drawKw(); } }),
        el('button', {
          class: 'btn primary', text: '적용',
          onclick: () => {
            const ks = kwDraft.filter(k => (k.name || '').trim() && ((k.en || '').trim() || (k.ko || '').trim()));
            kwDraft = null;
            save({ keywords: ks }, { rebuild: true });
            toast('키워드 적용 · 새로 불러오는 중');
          },
        })),
      el('div', { class: 'hint', text: '카드를 마우스로 끌어 순서 변경 (바로 저장) · 논문은 아래 저널 목록 전체(고IF 50종)에서 제목·초록으로 검색함' }),
    ));

    // 저널
    const jOn = new Set(st.journals);
    const jSec = el('div', { class: 'set-sec' }, el('h4', { text: `저널 (저널 탭에 표시 · ${jOn.size}종 선택)` }));
    for (const g of S.catalog.groups) {
      const js = S.catalog.journals.filter(j => j.group === g);
      jSec.append(el('div', { class: 'jgroup' },
        el('div', { class: 'jgroup-h', text: g }),
        el('div', { class: 'jgrid' }, js.map(j => el('label', { title: j.name },
          el('input', {
            type: 'checkbox', checked: jOn.has(j.id),
            onchange: e => {
              if (e.target.checked) jOn.add(j.id); else jOn.delete(j.id);
              jSec.querySelector('h4').textContent = `저널 (저널 탭에 표시 · ${jOn.size}종 선택)`;
              save({ journals: S.catalog.journals.filter(x => jOn.has(x.id)).map(x => x.id) }, { delay: 700 });
            },
          }),
          el('span', { text: j.short })))),
      ));
    }
    body.append(jSec);

    // 뉴스 출처
    const nOn = new Set(st.news);
    body.append(el('div', { class: 'set-sec' },
      el('h4', { text: '뉴스 출처' }),
      el('div', { class: 'jgrid' }, S.catalog.news.map(n => el('label', { title: n.name },
        el('input', {
          type: 'checkbox', checked: nOn.has(n.id),
          onchange: e => {
            if (e.target.checked) nOn.add(n.id); else nOn.delete(n.id);
            save({ news: S.catalog.news.filter(x => nOn.has(x.id)).map(x => x.id) }, { delay: 700 });
          },
        }),
        el('span', { text: `${n.name}${n.lang === 'en' ? ' (번역)' : ''}` })))),
    ));

    // 상태
    body.append(el('div', { class: 'set-sec', id: 'setStatus' }));
    drawStatus();

    body.append(el('div', { class: 'set-sec' },
      el('div', { class: 'btns' },
        el('button', { class: 'btn', text: '데이터 폴더 열기', onclick: () => sr.openDataFolder() }),
        el('button', { class: 'btn danger', text: '위젯 종료', onclick: () => sr.quit() })),
      el('div', { class: 'about', style: 'margin-top:10px' },
        `Science Radar v${S.env.version || ''} · © 2026 Yoo Donghyeon`, el('br'),
        '논문: Crossref · Europe PMC  |  뉴스: Google 뉴스 · 각 언론사 RSS  |  번역: Google 번역'),
    ));
    body.scrollTop = prevScroll;
  }

  function drawStatus() {
    const box = document.getElementById('setStatus');
    if (!box) return;
    const st = S.status;
    box.textContent = '';
    const srcs = Object.entries(st.sources || {});
    const bad = srcs.filter(([, v]) => !v.ok);
    const lines = srcs.sort((x, y) => Number(x[1].ok) - Number(y[1].ok)).map(([, v]) =>
      el('div', { class: v.ok ? 'ok' : 'err' }, `${v.label} `, v.ok ? `${v.n}건` : el('em', { text: v.err })));
    box.append(
      el('h4', { text: '상태' }),
      el('div', { class: 'hint', text: st.running
        ? `불러오는 중 ${st.done}/${st.total}`
        : (st.lastRefresh ? `마지막 업데이트 ${fmtClock(st.lastRefresh)} · 출처 ${srcs.length}개 중 실패 ${bad.length}개` : '아직 업데이트 기록 없음') }),
      el('div', { class: 'btns' },
        el('button', { class: 'btn', text: '지금 전체 새로고침', onclick: () => { sr.refresh({ force: true }).then(r => { if (r && r.started) { S.awaitSince = Date.now(); toast('전체 새로고침 시작'); } }); } })),
      srcs.length ? el('div', { class: 'src-list' }, lines) : null,
    );
  }

  function openSettings() {
    peekCancel();
    closePop();
    kwDraft = null;
    buildSettings();
    $('#settings').classList.add('open');
    $('#settings').setAttribute('aria-hidden', 'false');
    S.settingsOpen = true;
  }
  function closeSettings() {
    $('#settings').classList.remove('open');
    $('#settings').setAttribute('aria-hidden', 'true');
    S.settingsOpen = false;
    kwDraft = null;
  }

  // ---------- 크기 조절 ----------
  function setupGrip() {
    const grip = $('#grip');
    grip.addEventListener('pointerdown', async e => {
      if (S.settings.window.locked) return;
      e.preventDefault();
      peekCancel();
      grip.setPointerCapture(e.pointerId);
      const b = await sr.getBounds();
      if (!b) return;
      const sx = e.screenX, sy = e.screenY;
      let raf = 0, last = null;
      const move = ev => {
        last = [b.width + ev.screenX - sx, b.height + ev.screenY - sy];
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; sr.setSize(last[0], last[1]); });
      };
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
  }

  // ---------- 자동 전환 ----------
  function autoRotateTick() {
    const m = S.settings && S.settings.display.rotateMin;
    if (!m || S.settingsOpen || S.hover || S.pop || document.hidden || S.tab === 'bookmark') return;
    if (Date.now() - S.lastRotate >= m * 60e3) { rotate(); render({ resetScroll: true }); }
  }

  // ---------- 시작 ----------
  async function init() {
    const r = await sr.init();
    S.settings = r.settings;
    S.catalog = r.catalog;
    S.env = r.env || {};
    S.status = r.status || {};
    S.seen = r.seen || {};
    S.bm = r.bookmarks && Array.isArray(r.bookmarks.folders) ? r.bookmarks : { folders: [], items: [] };
    Object.assign(S, { raw: r.snapshot.raw || {}, items: r.snapshot.items || {}, meta: r.snapshot.meta || {}, firstSeen: r.snapshot.firstSeen || {} });
    S.homeKw = Math.floor(Math.random() * Math.max(1, keywords().length));
    S.wasRunning = !!S.status.running;
    applyAppearance();

    for (const b of document.querySelectorAll('.tab')) {
      b.addEventListener('click', () => { closePop(); S.tab = b.dataset.tab; render({ resetScroll: true }); });
    }
    $('#btnRefresh').addEventListener('click', onRefresh);
    $('#btnSettings').addEventListener('click', () => (S.settingsOpen ? closeSettings() : openSettings()));
    $('#btnHide').addEventListener('click', () => { peekCancel(); sr.hide(); });
    $('#widget').addEventListener('mouseenter', () => { S.hover = true; });
    $('#widget').addEventListener('mouseleave', () => { S.hover = false; peekCancel(); });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (S.pop) closePop();
      else if (S.settingsOpen) closeSettings();
    });
    window.addEventListener('blur', peekCancel);
    setupGrip();
    setupPeek();

    sr.on('data', snap => {
      S.raw = snap.raw || {};
      S.items = snap.items || {};
      S.meta = snap.meta || {};
      S.firstSeen = snap.firstSeen || {};
      render();
    });
    sr.on('status', st => {
      const was = S.wasRunning;
      S.status = st;
      if (st.running && !was) S.runStartedAt = Date.now();
      S.wasRunning = !!st.running;
      renderFooter();
      if (S.settingsOpen) drawStatus();
      if (was && !st.running) onRefreshDone();
    });
    sr.on('translations', mergeTr);
    sr.on('settings', s => { S.settings = s; applyAppearance(); render(); });
    sr.on('env', env => { S.env = env; if (S.settingsOpen) buildSettings(); });
    sr.on('open-settings', openSettings);
    sr.on('bm-abstract', (doi, sum, det) => {
      const key = String(doi || '').toLowerCase();
      let hit = false;
      for (const b of S.bm.items) if (b.doi && b.doi.toLowerCase() === key && !b.summary) { b.summary = sum; b.detail = det; hit = true; }
      if (hit && S.tab === 'bookmark') render({ resetScroll: false });
    });

    render({ resetScroll: true });
    setInterval(() => { renderFooter(); autoRotateTick(); $('#today').textContent = todayLabel(); }, 60e3);
  }

  // 화면 점검용 (테스트 실행 시 메인 프로세스에서 호출)
  window.__srTest = {
    show(tab, opts = {}) { closeSettings(); closePop(); S.tab = tab; Object.assign(S, opts); render({ resetScroll: true }); },
    rotate() { rotate(); render({ resetScroll: true }); },
    openSettings, closeSettings,
    scrollSettings(y) { const b = document.querySelector('.set-body'); if (b) b.scrollTop = y; },
    saveVisible(folderName, n, from = 0) {
      const f = bmNewFolder(folderName);
      for (const id of visibleIds().slice(from, from + n)) { const it = itemOf(id); if (it) bmToggle(it, f.id, true); }
      render();
    },
    openPop(i) { const btn = document.querySelectorAll('#list .card .bm-btn')[i]; if (btn) btn.click(); },
    hover(i) { const c = document.querySelectorAll('#list .card')[i]; if (c) c.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); },
    state: () => ({ tab: S.tab, bm: S.bm.items.length, folders: S.bm.folders.map(f => f.name), trCount: Object.keys(S.tr).length }),
  };

  init().catch(e => {
    document.getElementById('list').textContent = '초기화 오류: ' + (e && e.message);
  });
})();
