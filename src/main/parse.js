'use strict';
// 피드·API 응답 정리: RSS 2.0 / RSS 1.0(RDF) / Atom 파싱, 논문·뉴스 항목 표준화, 핵심 문장 추출

const crypto = require('crypto');
const { XMLParser } = require('fast-xml-parser');

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  textNodeName: '#text',
  trimValues: true,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
  htmlEntities: true,
  isArray: (name) => name === 'item' || name === 'entry',
});

const asArray = v => (v == null ? [] : Array.isArray(v) ? v : [v]);

function txt(v) {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.length ? txt(v[0]) : '';
  if (typeof v === 'object') return v['#text'] != null ? String(v['#text']) : '';
  return '';
}

const hash = s => crypto.createHash('sha1').update(String(s)).digest('base64url').slice(0, 14);

const ENT = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·', times: '×', deg: '°', micro: 'µ',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', kappa: 'κ', lambda: 'λ', mu: 'μ', pi: 'π', sigma: 'σ', omega: 'ω',
  plusmn: '±', le: '≤', ge: '≥', minus: '−', prime: '′', rarr: '→', larr: '←', shy: '',
};

function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : m;
    }
    const r = ENT[e.toLowerCase()];
    return r != null ? r : m;
  });
}

function stripHtml(s) {
  if (!s) return '';
  return decodeEntities(String(s)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|h\d|sec|jats:p|jats:sec)>/gi, ' ')
    .replace(/<[^>]+>/g, ''))
    .replace(/[​­]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanTitle(s) {
  let t = String(s || '').replace(/<br\s*\/?>/gi, ' · ');
  t = stripHtml(t).replace(/\s+([,.;:!?])/g, '$1').trim();
  t = t.replace(/\.$/, '');
  return t;
}

function cleanAbstract(a) {
  if (!a) return '';
  const s = String(a)
    .replace(/<jats:title>[\s\S]*?<\/jats:title>/gi, ' ')
    .replace(/<title>[\s\S]*?<\/title>/gi, ' ');
  return stripHtml(s).replace(/^(graphical abstract|abstract|summary)\s*[:.]?\s*/i, '').trim();
}

// ---------- 날짜 ----------
function parseDate(s, tz) {
  if (!s) return null;
  const str = String(s).replace(/\s*[\r\n]+\s*/g, '').trim(); // Science RSS: "2026-12-16\nT09:00:00\nZ"
  let m = str.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (m) {
    const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || '00'}${tz || 'Z'}`);
    return isNaN(d) ? null : d.toISOString();
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const d = new Date(`${str}T00:00:00${tz || 'Z'}`);
    return isNaN(d) ? null : d.toISOString();
  }
  const d = new Date(str);
  return isNaN(d) ? null : d.toISOString();
}

function dateFromParts(p) {
  const a = p && p['date-parts'] && p['date-parts'][0];
  if (!a || !a[0]) return null;
  const y = a[0], mo = a[1] || 1, d = a[2] || 1;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return isNaN(dt) ? null : dt.toISOString();
}

// ---------- 피드 파싱 ----------
function parseFeed(text) {
  if (!text || typeof text !== 'string') return { items: [] };
  const doc = xml.parse(text.replace(/^﻿/, ''));
  let raw = [];
  if (doc.rss) raw = asArray((doc.rss.channel || {}).item);
  else if (doc.RDF) raw = asArray(doc.RDF.item);
  else if (doc.feed) raw = asArray(doc.feed.entry);
  return { items: raw.map(normFeedItem).filter(x => x.title && x.link) };
}

function normFeedItem(it) {
  let link = '';
  if (it.link != null && typeof it.link === 'object') {
    const links = asArray(it.link);
    const alt = links.find(l => l && typeof l === 'object' && l['@_href'] && (!l['@_rel'] || l['@_rel'] === 'alternate'))
      || links.find(l => l && typeof l === 'object' && l['@_href']);
    link = alt ? alt['@_href'] : txt(links[0]);
  } else {
    link = txt(it.link);
  }
  if (!link && it['@_about']) link = it['@_about'];
  const desc = txt(it.description) || txt(it.summary) || txt(it.encoded) || txt(it.content) || '';
  const date = txt(it.pubDate) || txt(it.date) || txt(it.published) || txt(it.updated) || txt(it.issued) || '';
  let doi = txt(it.doi);
  const ident = txt(it.identifier);
  if (!doi && /^doi:/i.test(ident)) doi = ident.slice(4);
  let source = null;
  if (it.source != null) {
    source = { name: txt(it.source).trim(), url: (typeof it.source === 'object' && it.source['@_url']) || '' };
  }
  return {
    title: txt(it.title),
    link: String(link || '').trim(),
    desc,
    date,
    doi: doi || '',
    source,
    guid: txt(it.guid) || txt(it.id) || '',
  };
}

// ---------- 문장 분리·핵심 문장 ----------
const ABBR = ['e.g.', 'i.e.', 'et al.', 'Fig.', 'Figs.', 'vs.', 'approx.', 'ca.', 'Dr.', 'No.', 'U.S.', 'Ref.', 'Eq.', 'cf.', 'Inc.', 'Ltd.', 'Co.', 'resp.', 'Prof.'];
const DOT = '⁣';

function splitSentences(text) {
  if (!text) return [];
  let t = ' ' + String(text).replace(/\s+/g, ' ').trim() + ' ';
  for (const a of ABBR) t = t.split(a).join(a.replace(/\./g, DOT));
  t = t.replace(/(\d)\.(\d)/g, `$1${DOT}$2`);
  const parts = t.split(/(?<=[.!?])\s+(?=[A-Z0-9(\[“"‘'])/);
  return parts.map(p => p.split(DOT).join('.').trim()).filter(p => p.length > 1);
}

const CUE = /\b(here,? we|herein|in this (study|work|paper|article|review|perspective)|we (report|show|demonstrate|develop|developed|present|describe|introduce|propose|identify|identified|design|designed|engineer|engineered|establish|reveal|found|find|discover|uncover|synthesi[sz]e|fabricate|construct|leverage|harness|summari[sz]e|review|discuss|highlight|investigate|investigated|explore)|this (study|work|review|article) (reports?|shows?|demonstrates?|presents?|reveals?|summari[sz]es?|highlights?|discusses?|provides?)|our (results|findings|study|work|data)|these (results|findings|data) (show|demonstrate|reveal|suggest|indicate|establish))\b/i;

function clip(s, max) {
  if (!s || s.length <= max) return s || '';
  return s.slice(0, max).replace(/\s+\S*$/, '') + '…';
}

function keySummary(abs, max = 260) {
  const sents = splitSentences(abs);
  if (!sents.length) return '';
  let i = sents.findIndex(s => CUE.test(s));
  let out;
  if (i >= 0) {
    out = sents[i];
    if (out.length < 110 && sents[i + 1]) out += ' ' + sents[i + 1];
  } else if (sents.length >= 3) {
    out = sents[sents.length - 1];
  } else {
    out = sents[0];
  }
  return clip(out, max);
}

// 요약 미리보기용 긴 요약: 핵심 문장(Here we…)과 그 뒤 2문장, 결론, 배경 첫 문장을 우선순위대로 담고 원문 순서로 배열
function detailSummary(abs, max = 760) {
  const text = String(abs || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (text.length <= max) return text;
  const sents = splitSentences(text);
  if (sents.length <= 1) return clip(text, max);
  const i = sents.findIndex(s => CUE.test(s));
  const last = sents.length - 1;
  const order = i >= 0 ? [i, i + 1, last, i + 2, 0, i + 3] : [0, last, 1, last - 1, 2];
  const pick = [];
  let len = 0;
  for (const k of order) {
    if (k < 0 || k > last || pick.includes(k)) continue;
    const add = sents[k].length + 1;
    if (len + add > max) continue;
    pick.push(k);
    len += add;
  }
  if (!pick.length) return clip(sents[i >= 0 ? i : 0], max);
  return pick.sort((a, b) => a - b).map(k => sents[k]).join(' ');
}

function newsSummary(desc, max = 230) {
  const sents = splitSentences(desc);
  if (!sents.length) return '';
  let out = sents[0];
  if (out.length < 90 && sents[1]) out += ' ' + sents[1];
  return clip(out, max);
}

function trimKo(desc, max = 150) {
  const s = String(desc || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const end = Math.max(cut.lastIndexOf('다. '), cut.lastIndexOf('. '));
  return end > max * 0.5 ? cut.slice(0, end + 2).trim() : cut.replace(/\s+\S*$/, '') + '…';
}

// ---------- 번역문 어미를 개조식(~함)으로 ----------
function koPlain(s) {
  if (!s) return s;
  return String(s)
    .replace(/습니다(?=[.!?…\s"”'’)\]]|$)/g, '음')
    .replace(/([가-힣])니다(?=[.!?…\s"”'’)\]]|$)/g, (m, syl) => {
      const code = syl.charCodeAt(0) - 0xAC00;
      if (code % 28 !== 17) return m; // 받침 ㅂ이 아니면 그대로
      return String.fromCharCode(syl.charCodeAt(0) - 1); // ㅂ → ㅁ (합→함, 됩→됨, 입→임)
    });
}

// ---------- 논문 필터 ----------
const NON_RESEARCH = new RegExp('^(' + [
  'author correction', 'publisher correction', 'correction', 'corrigendum', 'erratum', 'errata', 'retraction', 'retracted',
  'expression of concern', 'editorial', "editors?'? ?(note|choice)", 'in this issue', 'this week', 'this month', 'news',
  'news (&|and) views', 'research highlights?', 'highlights?', 'books? in brief', 'books? (&|and) arts', 'correspondence',
  'reply to', 'response to', 'matters arising', 'outlook', 'careers?', 'daily briefing', '(inside )?(front|back) cover',
  'cover (picture|image|feature|story|art)', 'frontispiece', 'masthead', 'issue information', 'table of contents', 'contents',
  'graphical abstract', 'addendum', 'obituary', 'in memoriam', 'announcement', 'call for papers', 'reviewers?',
  'thank you', 'podcast', 'nature index', 'science adviser',
].join('|') + ')\\b', 'i');

function isResearch(it, journal) {
  const title = it.title || '';
  if (title.split(/\s+/).length < 4) return false;
  if (NON_RESEARCH.test(title)) return false;
  if (/\([A-Z][A-Za-z.\s]*\d+\/\d{4}\)\s*$/.test(title)) return false; // Wiley 표지 항목 "(Adv. Mater. 47/2026)"
  const doi = String(it.doi || '').toLowerCase();
  if (/^10\.1038\/d\d{5}-/.test(doi)) return false; // Nature 뉴스·오피니언
  if (/^10\.1126\/science\.z/.test(doi)) return false; // Science 뉴스
  if (journal && journal.needAbstract && !it.hasAbstract) return false;
  return true;
}

function popScore(it, now = Date.now()) {
  const c = Number(it.cites) || 0;
  const t = it.date ? Date.parse(it.date) : now;
  const months = Math.max(0, (now - t) / (30.44 * 86400e3));
  return (c + 1) / Math.pow(months + 1, 0.8);
}

// ---------- 표준 항목 만들기 ----------
function fromCrossref(w, j) {
  if (!w || !w.DOI) return null;
  if (j.ct) {
    const re = new RegExp(j.ct, 'i');
    if (!(w['container-title'] || []).some(c => re.test(c))) return null;
  }
  const doi = String(w.DOI).trim();
  const title = cleanTitle((w.title || [])[0] || '');
  if (!title) return null;
  const abs = cleanAbstract(w.abstract || '');
  return {
    id: 'doi:' + doi.toLowerCase(),
    kind: 'paper',
    lang: 'en',
    doi,
    url: 'https://doi.org/' + doi,
    title,
    summary: keySummary(abs),
    detail: detailSummary(abs),
    hasAbstract: !!abs,
    date: dateFromParts(w.published) || dateFromParts(w.issued),
    cites: Number(w['is-referenced-by-count']) || 0,
    source: j.short,
    jid: j.id,
  };
}

function fromEpmc(r, issnMap) {
  if (!r) return null;
  const doi = String(r.doi || '').trim();
  const ji = (r.journalInfo && r.journalInfo.journal) || {};
  const j = (ji.issn && issnMap.get(ji.issn)) || (ji.essn && issnMap.get(ji.essn)) || null;
  const title = cleanTitle(r.title || '');
  if (!title) return null;
  const abs = stripHtml(r.abstractText || '');
  return {
    id: doi ? 'doi:' + doi.toLowerCase() : `epmc:${r.source}:${r.id}`,
    kind: 'paper',
    lang: 'en',
    doi: doi || null,
    url: doi ? 'https://doi.org/' + doi : `https://europepmc.org/article/${r.source}/${r.id}`,
    title,
    summary: keySummary(abs),
    detail: detailSummary(abs),
    hasAbstract: !!abs,
    date: parseDate(r.firstPublicationDate) || null,
    cites: Number(r.citedByCount) || 0,
    source: j ? j.short : (ji.isoabbreviation || ji.title || r.journalTitle || ''),
    jid: j ? j.id : null,
  };
}

// PubMed efetch XML → [{ doi, abstract }] (참고문헌 목록의 DOI는 제외)
function parsePubmedXml(xml) {
  const out = [];
  for (const block of String(xml || '').split(/<PubmedArticle[\s>]/).slice(1)) {
    const b = block.split('<ReferenceList')[0];
    const m = b.match(/<ELocationID EIdType="doi"[^>]*>([^<]+)<\/ELocationID>/) || b.match(/<ArticleId IdType="doi">([^<]+)<\/ArticleId>/);
    if (!m) continue;
    const doi = decodeEntities(m[1]).trim();
    const am = b.match(/<Abstract>([\s\S]*?)<\/Abstract>/);
    let abs = '';
    if (am) {
      const parts = [];
      am[1].replace(/<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/g, (_, t) => { parts.push(t); return ''; });
      abs = stripHtml(parts.join(' '));
    }
    out.push({ doi, abstract: abs });
  }
  return out;
}

// 원문 페이지에서 가져온 초록 글 정리 (머리말·저작권 문구 제거)
function cleanPageAbstract(t) {
  let s = String(t || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(graphical abstract|abstract|summary|significance)\s*[:.]?\s*/i, '');
  s = s.replace(/\s*(©|Copyright ©).*$/i, '').trim();
  return s;
}

function isNatureNews(it) {
  return /\/articles\/d41586-/.test(it.link) && !/^(daily briefing|correction|author correction|publisher correction|retraction|nature'?s? 10)/i.test(it.title || '');
}

function fromNews(it, src) {
  let title = cleanTitle(it.title);
  let source = src.short;
  if (src.gnews) {
    const name = it.source && it.source.name;
    if (name) {
      source = name;
      const suffix = ' - ' + name;
      if (title.endsWith(suffix)) title = title.slice(0, -suffix.length).trim();
    } else {
      const m = title.match(/^(.*) - ([^-]{1,30})$/);
      if (m) { title = m[1].trim(); source = m[2].trim(); }
    }
  }
  let desc = src.gnews ? '' : stripHtml(it.desc);
  if (/^nature,? published online/i.test(desc)) desc = '';
  const squash = s => String(s).toLowerCase().replace(/[^0-9a-z가-힣]+/g, '');
  if (desc && squash(desc) === squash(title)) desc = '';
  const summary = src.lang === 'ko' ? trimKo(desc, 150) : newsSummary(desc, 230);
  const detail = src.lang === 'ko' ? trimKo(desc, 420) : clip(desc.replace(/\s+/g, ' ').trim(), 620);
  return {
    id: 'url:' + hash(src.gnews ? (it.guid || it.link) : it.link),
    kind: 'news',
    lang: src.lang,
    title,
    summary,
    detail: detail && detail !== summary ? detail : '',
    url: it.link,
    date: parseDate(it.date, src.tz),
    source,
    srcId: src.id,
  };
}

function normTitleKey(t) {
  return String(t || '').toLowerCase().replace(/[^0-9a-z가-힣]+/g, '').slice(0, 40);
}

module.exports = {
  parseFeed, txt, stripHtml, cleanTitle, cleanAbstract, decodeEntities, parseDate, dateFromParts,
  splitSentences, keySummary, detailSummary, newsSummary, trimKo, koPlain, isResearch, popScore,
  fromCrossref, fromEpmc, fromNews, parsePubmedXml, cleanPageAbstract, isNatureNews, normTitleKey, hash,
};
