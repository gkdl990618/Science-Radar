'use strict';
// 통합 테스트용 네트워크 대체: Crossref는 실제 호출, 컨테이너에서 막힌 출처는
// 사용자 PC에서 확인한 실제 항목(captured.json)과 Crossref 기반 Europe PMC 형식 응답으로 대체

const fs = require('fs');
const path = require('path');
const { net } = require('electron');

const FX = path.join(__dirname, 'fixtures');
const cap = JSON.parse(fs.readFileSync(path.join(FX, 'captured.json'), 'utf8'));
const trFile = path.join(FX, 'translations.json');
const TR = fs.existsSync(trFile) ? JSON.parse(fs.readFileSync(trFile, 'utf8')) : null;
const log = [];
process.on('exit', () => { try { fs.writeFileSync(path.join(FX, '..', 'fetch-log.txt'), log.join('\n')); } catch (_) {} });

const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const resp = (status, body, type = 'text/xml; charset=utf-8') => new Response(body, { status, headers: { 'content-type': type } });
const json = obj => resp(200, JSON.stringify(obj), 'application/json');

function rss(items) {
  return '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>t</title>' + items.map(i =>
    `<item><title>${esc(i.t)}</title><link>${esc(i.l)}</link><guid isPermaLink="false">${esc(i.l)}</guid><pubDate>${esc(i.d)}</pubDate>` +
    (i.x ? `<description>${esc(i.x)}</description>` : '') +
    (i.s ? `<source url="https://example.kr">${esc(i.s)}</source>` : '') + '</item>').join('') + '</channel></rss>';
}
function rdf(items) {
  return '<?xml version="1.0" encoding="UTF-8"?><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel rdf:about="x"><title>t</title></channel>' +
    items.map(i => `<item rdf:about="${esc(i.l)}"><title>${esc(i.t)}</title><link>${esc(i.l)}</link><description>${esc(i.x || '')}</description><dc:date>${esc(i.d)}</dc:date></item>`).join('') + '</rdf:RDF>';
}

let chain = Promise.resolve();
function xref(url) {
  const p = chain.then(async () => {
    for (let a = 0; a < 4; a++) {
      const r = await net.fetch(url, { headers: { 'User-Agent': 'ScienceRadarTest/0.1' } });
      if (r.status === 429) { await sleep(2000 * (a + 1)); continue; }
      if (!r.ok) throw new Error('crossref ' + r.status);
      const j = await r.json();
      await sleep(300);
      return j;
    }
    throw new Error('crossref 429');
  });
  chain = p.catch(() => {});
  return p;
}

async function epmc(url) {
  const u = new URL(url);
  const q = u.searchParams.get('query') || '';
  const sort = u.searchParams.get('sort') || '';
  if (/^DOI:"/.test(q)) {
    const dois = [...q.matchAll(/DOI:"([^"]+)"/g)].map(m => m[1]);
    const d = await xref(`https://api.crossref.org/works?${new URLSearchParams({ filter: dois.map(x => 'doi:' + x).join(','), rows: String(dois.length), select: 'DOI,abstract,is-referenced-by-count' })}`);
    const result = d.message.items.filter(w => w.abstract).map(w => ({ id: w.DOI, source: 'MED', doi: w.DOI, abstractText: w.abstract, citedByCount: w['is-referenced-by-count'] }));
    return json({ hitCount: result.length, resultList: { result } });
  }
  const terms = [...q.matchAll(/TITLE_ABS:(?:"([^"]+)"|([^\s)]+))/g)].map(m => m[1] || m[2]);
  const issns = [...new Set([...q.matchAll(/ISSN:"([^"]+)"/g)].map(m => m[1]))];
  const dr = q.match(/FIRST_PDATE:\[(\S+) TO (\S+)\]/);
  const params = new URLSearchParams({
    'query.bibliographic': terms.join(' '),
    filter: [`from-pub-date:${dr[1]}`, `until-pub-date:${dr[2]}`, 'type:journal-article', ...issns.map(i => `issn:${i}`)].join(','),
    rows: '40',
    select: 'DOI,title,abstract,container-title,ISSN,published,is-referenced-by-count',
  });
  const d = await xref(`https://api.crossref.org/works?${params}`);
  let items = d.message.items.map(w => ({
    id: w.DOI, source: 'MED', doi: w.DOI, title: (w.title || [''])[0],
    journalInfo: { journal: { title: (w['container-title'] || [''])[0], issn: (w.ISSN || [])[0], essn: (w.ISSN || [])[1] } },
    firstPublicationDate: (w.published && w.published['date-parts'][0] || []).map((v, i) => (i ? String(v).padStart(2, '0') : v)).join('-'),
    citedByCount: w['is-referenced-by-count'] || 0,
    abstractText: w.abstract || '',
  }));
  if (sort.startsWith('CITED')) items.sort((a, b) => b.citedByCount - a.citedByCount);
  else items.sort((a, b) => String(b.firstPublicationDate).localeCompare(String(a.firstPublicationDate)));
  return json({ hitCount: items.length, resultList: { result: items } });
}

function gtx(url) {
  const q = new URL(url).searchParams.get('q');
  if (TR && TR[q]) return json([[[TR[q], q, null, null, 3]], null, 'en']);
  return resp(TR ? 500 : 403, 'blocked in test');
}

module.exports = async function fixtureFetch(url, opts) {
  const u = new URL(url);
  log.push(u.host + u.pathname);
  if (u.host === 'api.crossref.org') {
    // 샌드박스 프록시가 긴 ISSN 필터를 막아서, 키워드 검색은 대표 저널 12종으로 줄여 실제 호출
    if (u.pathname === '/works' && u.searchParams.has('query.bibliographic')) {
      const SUB = ['2001-3078', '0142-9612', '0168-3659', '1936-0851', '0935-9648', '0028-0836', '0002-7863', '2041-1723', '1477-3155', '2192-2640', '0960-8524', '0024-9297'];
      const f = u.searchParams.get('filter').split(',').filter(x => !x.startsWith('issn:')).concat(SUB.map(i => 'issn:' + i));
      u.searchParams.set('filter', f.join(','));
      return net.fetch(u.toString(), opts);
    }
    return net.fetch(url, opts);
  }
  if (u.host === 'www.ebi.ac.uk') return epmc(url);
  if (u.host === 'eutils.ncbi.nlm.nih.gov') return net.fetch(url, opts); // PubMed 실제 호출
  if (u.host === 'translate.googleapis.com') return gtx(url);
  if (u.host === 'news.google.com') {
    if (u.pathname.includes('/topic')) return resp(200, rss(cap['gnews-sci']));
    const q = u.searchParams.get('q') || '';
    return resp(200, rss(q.includes('엑소좀') ? cap['gnews-ev'] : []));
  }
  if (u.host === 'www.hellodd.com') return resp(200, rss(cap.hellodd));
  if (u.host === 'www.science.org') return resp(200, rdf(cap['science-news']));
  if (u.host === 'www.nature.com') return resp(200, fs.readFileSync(path.join(FX, 'nature.rdf'), 'utf8'));
  if (u.host === 'phys.org' && u.pathname.includes('chemistry')) return resp(200, rss(cap['phys-chem']));
  return resp(503, 'unavailable in test');
};
