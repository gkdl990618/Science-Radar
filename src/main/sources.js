'use strict';
// 데이터 수집: Crossref(저널별·키워드별 최신·인기 논문), Europe PMC(초록 보강), Google 뉴스(국내 키워드 뉴스), RSS(과학 뉴스)

const { get } = require('./http');
const P = require('./parse');
const { JOURNALS } = require('./catalog');

const LIMITS = { journalDaysLatest: 45, journalDaysPopular: 183, keywordDaysLatest: 90, keywordDaysPopular: 183, keep: 30 };

const ISSN_MAP = new Map();
for (const j of JOURNALS) for (const i of j.issns) ISSN_MAP.set(i, j);
const ALL_ISSNS = [...new Set(JOURNALS.flatMap(j => j.issns))];

const dayStr = (daysAgo = 0) => new Date(Date.now() - daysAgo * 86400e3).toISOString().slice(0, 10);

// ----- Crossref: 저널별 최신·인기 논문 -----
async function journalPapers(j, mode) {
  const latest = mode === 'latest';
  const params = new URLSearchParams({
    filter: `from-pub-date:${dayStr(latest ? LIMITS.journalDaysLatest : LIMITS.journalDaysPopular)},until-pub-date:${dayStr(0)},type:journal-article`,
    sort: latest ? 'published' : 'is-referenced-by-count',
    order: 'desc',
    rows: latest ? '120' : '70',
    select: 'DOI,title,abstract,container-title,published,issued,is-referenced-by-count',
  });
  const d = await get(`https://api.crossref.org/journals/${encodeURIComponent(j.xref)}/works?${params}`, { type: 'json', timeout: 60000, retries: 4 });
  let items = ((d && d.message && d.message.items) || [])
    .map(w => P.fromCrossref(w, j))
    .filter(Boolean)
    .filter(it => P.isResearch(it, j));
  if (latest) items.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  else items.sort((a, b) => P.popScore(b) - P.popScore(a));
  return items.slice(0, LIMITS.keep);
}

// ----- 키워드 논문: Crossref 검색 + 고IF 저널 ISSN 필터 → 제목·초록에 검색어가 실제로 있는 논문만 -----
function termsOf(en) {
  return String(en || '').split(/[,;\n]/).map(s => s.replace(/[*"()]/g, ' ').replace(/\s+/g, ' ').trim()).filter(s => s.length >= 2).slice(0, 12);
}

const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "extracellular vesicle" → extracellular[\s-]+vesicl(e|es|s|…)? 처럼 복수형·형용사형까지 일치
function termRegex(terms) {
  const parts = terms.map(t => {
    const words = t.split(/[\s\-]+/).filter(Boolean);
    if (!words.length) return null;
    let last = words.pop();
    if (last.length > 4) last = last.replace(/(es|s)$/i, '');
    if (last.length > 5) last = last.replace(/e$/i, '');
    return [...words.map(reEsc), reEsc(last) + '(?:e|es|s|al|ic|ed|ing|l)?'].join('[\\s\\-]+');
  }).filter(Boolean);
  if (!parts.length) return null;
  return new RegExp('\\b(?:' + parts.join('|') + ')\\b', 'i');
}

function itemFromCrossrefAny(w) {
  const j = (w.ISSN || []).map(i => ISSN_MAP.get(i)).find(Boolean);
  if (!j) return null;
  return P.fromCrossref(w, j);
}

async function crossrefSearch(terms, { days, byCites = false, rows = 150 }) {
  const params = new URLSearchParams({
    'query.bibliographic': terms.join(' '),
    filter: [`from-pub-date:${dayStr(days)}`, `until-pub-date:${dayStr(0)}`, 'type:journal-article', ...ALL_ISSNS.map(i => `issn:${i}`)].join(','),
    rows: String(rows),
    select: 'DOI,title,abstract,container-title,ISSN,published,issued,is-referenced-by-count',
  });
  if (byCites) { params.set('sort', 'is-referenced-by-count'); params.set('order', 'desc'); }
  const d = await get(`https://api.crossref.org/works?${params}`, { type: 'json', timeout: 60000, retries: 4 });
  return (d && d.message && d.message.items) || [];
}

// 인기: 인용순 상위 + 관련도순 상위를 합쳐 검색어가 실제로 들어간 논문만 → 인용 흐름 점수로 정렬
// 최신: 최근 90일 관련도순 상위 → 검색어 확인 → 날짜순
async function keywordPapers(kw, mode) {
  const terms = termsOf(kw.en);
  const rx = termRegex(terms);
  if (!rx) return [];
  const latest = mode === 'latest';
  let works;
  if (latest) {
    works = await crossrefSearch(terms, { days: LIMITS.keywordDaysLatest, rows: 150 });
  } else {
    const byCites = await crossrefSearch(terms, { days: LIMITS.keywordDaysPopular, byCites: true, rows: 100 });
    const byRel = await crossrefSearch(terms, { days: LIMITS.keywordDaysPopular, rows: 150 });
    works = byCites.concat(byRel);
  }
  const seen = new Set();
  let items = works
    .filter(w => rx.test(((w.title || [])[0] || '') + ' ' + (w.abstract || '')))
    .map(itemFromCrossrefAny)
    .filter(Boolean)
    .filter(it => P.isResearch(it, null))
    .filter(it => !seen.has(it.id) && seen.add(it.id));
  if (latest) items.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  else items.sort((a, b) => P.popScore(b) - P.popScore(a));
  return items.slice(0, LIMITS.keep);
}

async function epmcSearch(query, { sort, pageSize = 40 } = {}) {
  const params = new URLSearchParams({ query, format: 'json', resultType: 'core', pageSize: String(pageSize) });
  if (sort) params.set('sort', sort);
  return get(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?${params}`, { type: 'json', timeout: 45000 });
}

const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';

function absEntry(abs, cites) {
  return { summary: P.keySummary(abs), detail: P.detailSummary(abs), cites: Number(cites) || 0 };
}

// PubMed: Elsevier·Cell·ACS·Nature 계열 대부분이 게재 직후 초록과 함께 등록됨
async function pubmedAbstracts(dois, out, checked) {
  for (let i = 0; i < dois.length; i += 20) {
    const chunk = dois.slice(i, i + 20);
    try {
      const term = chunk.map(d => `"${d.replace(/"/g, '')}"[doi]`).join(' OR ');
      const s = await get(`${EUTILS}/esearch.fcgi?${new URLSearchParams({ db: 'pubmed', retmode: 'json', retmax: '60', term, tool: 'ScienceRadar' })}`, { type: 'json', timeout: 30000, retries: 3 });
      const r = s && s.esearchresult;
      if (!r || r.ERROR || !Array.isArray(r.idlist)) throw new Error('PubMed 검색 실패');
      if (r.idlist.length) {
        const xml = await get(`${EUTILS}/efetch.fcgi?${new URLSearchParams({ db: 'pubmed', retmode: 'xml', id: r.idlist.join(','), tool: 'ScienceRadar' })}`, { timeout: 40000, retries: 3 });
        for (const a of P.parsePubmedXml(xml)) {
          const key = a.doi.toLowerCase();
          if (a.abstract && a.abstract.length > 80 && !out.has(key)) out.set(key, absEntry(a.abstract));
        }
      }
      for (const d of chunk) checked.add(d.toLowerCase());
    } catch (_) { /* 확인 못 한 DOI는 다음에 다시 시도 */ }
  }
}

async function epmcAbstracts(dois, out, checked) {
  for (let i = 0; i < dois.length; i += 15) {
    const chunk = dois.slice(i, i + 15);
    const query = chunk.map(d => `DOI:"${d.replace(/"/g, '')}"`).join(' OR ');
    try {
      const d = await epmcSearch(query, { pageSize: 30 });
      if (!d || !d.resultList) throw new Error('Europe PMC 응답 없음');
      for (const r of d.resultList.result || []) {
        if (!r.doi) continue;
        const abs = P.stripHtml(r.abstractText || '');
        const key = String(r.doi).toLowerCase();
        if (abs.length > 80 && !out.has(key)) out.set(key, absEntry(abs, r.citedByCount));
      }
      for (const x of chunk) checked.add(x.toLowerCase());
    } catch (_) { /* 다음 묶음 계속 */ }
  }
}

// DOI로 초록 보강 (Crossref에 초록이 없는 ACS·Elsevier·Cell·일부 Nature 계열)
// found: 찾은 초록, checked: 조회가 정상적으로 끝난 DOI (서버 장애로 못 본 DOI는 '초록 없음'으로 기록하지 않음)
async function abstractsByDoi(dois) {
  const found = new Map();
  const checked = new Set();
  await pubmedAbstracts(dois, found, checked);
  const rest = dois.filter(d => !found.has(d.toLowerCase()));
  if (rest.length) await epmcAbstracts(rest, found, checked);
  return { found, checked };
}

// ----- Google 뉴스: 국내 키워드 뉴스 -----
async function koreanNews(kw, days = 14) {
  const q = String(kw.ko || '').trim();
  if (!q) return [];
  const params = new URLSearchParams({ q: `${q} when:${days}d`, hl: 'ko', gl: 'KR', ceid: 'KR:ko' });
  const xmlText = await get(`https://news.google.com/rss/search?${params}`, { timeout: 25000 });
  return dedupe(P.parseFeed(xmlText).items.map(it => P.fromNews(it, { id: 'gnews-kw', short: 'Google 뉴스', lang: 'ko', gnews: true })))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, LIMITS.keep);
}

// ----- RSS 과학 뉴스 -----
async function rssNews(src) {
  const xmlText = await get(src.url, { timeout: 25000 });
  let raw = P.parseFeed(xmlText).items;
  if (src.filter === 'natureNews') raw = raw.filter(P.isNatureNews);
  return dedupe(raw.map(it => P.fromNews(it, src)))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 25);
}

function dedupe(items) {
  const seen = new Set();
  return items.filter(it => {
    const k = P.normTitleKey(it.title);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

module.exports = { journalPapers, keywordPapers, abstractsByDoi, koreanNews, rssNews, termsOf, termRegex, ALL_ISSNS, ISSN_MAP, LIMITS };
