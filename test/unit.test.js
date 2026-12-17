'use strict';
// node --test test/unit.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const P = require('../src/main/parse');
const S = require('../src/main/sources');
const { JOURNALS, NEWS_SOURCES, DEFAULT_KEYWORDS } = require('../src/main/catalog');
const { splitResult } = require('../src/main/translate');

const fx = f => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');
const src = id => NEWS_SOURCES.find(s => s.id === id);

test('Google 뉴스 RSS: 언론사 꼬리 제거, 설명 비움, 중복 제거 전 파싱', () => {
  const feed = P.parseFeed(fx('gnews.xml'));
  assert.equal(feed.items.length, 3);
  const it = P.fromNews(feed.items[0], src('gnews-sci'));
  assert.equal(it.title, '‘QR코드로 공식 유통 여부 확인’ 코벳, 엑소좀 반려동물 영양제 유통 본격화');
  assert.equal(it.source, '데일리벳');
  assert.equal(it.summary, '');
  assert.equal(it.lang, 'ko');
  assert.match(it.url, /^https:\/\/news\.google\.com\/rss\/articles\//);
  assert.equal(it.date, '2026-12-13T06:27:50.000Z');
});

test('헬로디디 RSS: <br> 부제, KST 날짜, CDATA 요약', () => {
  const feed = P.parseFeed(fx('hellodd.xml'));
  const it = P.fromNews(feed.items[0], src('hellodd'));
  assert.ok(it.title.includes(' · 기술자립'), it.title);
  assert.equal(it.date, '2026-12-16T09:00:00.000Z'); // 18:00 KST
  assert.ok(it.summary.length > 20 && it.summary.length <= 151, it.summary);
});

test('Nature RDF: 뉴스(d41586)만, Daily briefing·정정 제외, 설명 없는 경우 빈 요약', () => {
  const feed = P.parseFeed(fx('nature.rdf'));
  assert.equal(feed.items.length, 3);
  const news = feed.items.filter(P.isNatureNews);
  assert.equal(news.length, 1);
  const it = P.fromNews(news[0], src('nature-news'));
  assert.equal(it.summary, '');
  assert.equal(it.title, 'Power to the PhDs: early-career researchers must organize for greater research autonomy');
  assert.equal(it.date, '2026-12-15T00:00:00.000Z');
});

test('Phys.org RSS 2.0: 요약 1~2문장, EST 시간 처리', () => {
  const it = P.fromNews(P.parseFeed(fx('physorg.xml')).items[0], src('phys-chem'));
  assert.ok(it.summary.startsWith('The oxygen reduction reaction (ORR) is central'), it.summary);
  assert.ok(it.summary.length <= 231);
  assert.equal(it.date, '2026-12-16T15:00:09.000Z');
});

test('Atom: alternate 링크, HTML 제목 정리', () => {
  const feed = P.parseFeed(fx('atom.xml'));
  assert.equal(feed.items[0].link, 'https://example.org/a1');
  assert.equal(P.cleanTitle(feed.items[0].title), 'A new catalyst splits water at room temperature');
});

test('핵심 문장 추출: "Here we" 문장 우선, 약어에서 끊지 않음', () => {
  const abs = 'Extracellular vesicles (EVs) are promising carriers, e.g. for RNA. However, their loading is inefficient (ca. 5%). Here, we develop a catechol-conjugated EV that adheres to skin. The EVs improved retention by 3.2-fold in vivo. These results suggest broad utility.';
  assert.equal(P.keySummary(abs), 'Here, we develop a catechol-conjugated EV that adheres to skin. The EVs improved retention by 3.2-fold in vivo.');
  const noCue = 'Background sentence one. Background sentence two. Final conclusion about outcomes.';
  assert.equal(P.keySummary(noCue), 'Final conclusion about outcomes.');
  assert.equal(P.splitSentences('Smith et al. showed this. Next one.').length, 2);
});

test('요약 미리보기용 긴 요약: 핵심 문장 중심, 길이 제한, 원문 순서', () => {
  const sents = ['Background one about EVs is long enough to matter here.', 'Background two continues with more context sentences.', 'Here, we develop a catechol-conjugated EV that adheres to skin.', 'The EVs improved retention by 3.2-fold in vivo.', 'Moreover, collagen synthesis increased in aged skin.', 'Mechanistic studies show TGF-b signaling activation.', 'These results suggest broad utility for topical delivery.'];
  const abs = sents.join(' ');
  assert.equal(P.detailSummary(abs, 2000), abs);
  const d = P.detailSummary(abs, 200);
  assert.ok(d.length <= 200, d.length);
  assert.ok(d.includes('Here, we develop'));
  assert.ok(d.indexOf('Here, we') < d.indexOf('retention'));
  assert.ok(d.includes('These results suggest'));
  assert.equal(P.detailSummary(''), '');
});

test('Crossref JATS 초록 정리', () => {
  const a = '<jats:title>Abstract</jats:title><jats:p>Here we report a <jats:italic>new</jats:italic> hydrogel.</jats:p>';
  assert.equal(P.cleanAbstract(a), 'Here we report a new hydrogel.');
});

test('개조식 어미 변환', () => {
  assert.equal(P.koPlain('세포외소포체가 mRNA를 심장으로 전달합니다.'), '세포외소포체가 mRNA를 심장으로 전달함.');
  assert.equal(P.koPlain('안정성이 향상됩니다. 효과가 있습니다.'), '안정성이 향상됨. 효과가 있음.');
  assert.equal(P.koPlain('이것은 촉매입니다'), '이것은 촉매임');
  assert.equal(P.koPlain('보여줍니다'), '보여줌');
  assert.equal(P.koPlain('결과를 확인했습니다'), '결과를 확인했음');
  assert.equal(P.koPlain('니다로 끝나지 않는 문장'), '니다로 끝나지 않는 문장');
});

test('번역 결과 분리 (제목 \\n 요약)', () => {
  assert.deepEqual(splitResult('조작된 소포체는 전달합니다.\n여기에서는 보여줍니다.'), { t: '조작된 소포체는 전달합니다', s: '여기에서는 보여줍니다.' });
  assert.deepEqual(splitResult('제목만'), { t: '제목만', s: '' });
});

test('연구 논문 필터', () => {
  const ok = { title: 'Engineered vesicles deliver mRNA to the heart', doi: '10.1038/s41586-026-1' };
  assert.equal(P.isResearch(ok), true);
  assert.equal(P.isResearch({ title: 'Author Correction: Something long title here', doi: 'x' }), false);
  assert.equal(P.isResearch({ title: 'How the oil crisis is reshaping things', doi: '10.1038/d41586-026-04032-9' }), false);
  assert.equal(P.isResearch({ title: 'Inside Back Cover: Hydrogel adhesives for skin (Adv. Mater. 47/2026)', doi: '10.1002/x' }), false);
  assert.equal(P.isResearch({ title: 'A strong paper without abstract here', doi: '10.1126/science.adx1' }, { needAbstract: true }), false);
  assert.equal(P.isResearch({ title: 'Brief', doi: 'x' }), false);
});

test('인기 점수: 최근 고인용이 오래된 저인용보다 높음', () => {
  const now = Date.parse('2026-12-17T00:00:00Z');
  const recentHot = { cites: 30, date: '2026-10-17T00:00:00Z' };
  const oldLow = { cites: 30, date: '2026-06-17T00:00:00Z' };
  assert.ok(P.popScore(recentHot, now) > P.popScore(oldLow, now));
});

test('키워드 검색어 정규식', () => {
  const rx = S.termRegex(S.termsOf('extracellular vesicle, exosome, ultrasound-responsive, microalgae, catechol, PROTAC'));
  for (const ok of ['Extracellular Vesicles from MSCs', 'extracellular-vesicle loading', 'Exosomal miRNA', 'exosomes', 'Ultrasound‐responsive', 'ultrasound responsive hydrogel', 'microalgal lipids', 'Microalgae', 'catechols', 'PROTACs degrade']) {
    assert.ok(rx.test(ok.replace('‐', '-')), ok);
  }
  for (const no of ['extracellular matrix', 'vesicle', 'catecholamine release', 'protactinium']) assert.ok(!rx.test(no), no);
  assert.ok(S.ALL_ISSNS.length > 80);
  assert.equal(S.ISSN_MAP.get('1936-086X').id, 'acsnano');
});

test('Europe PMC 항목 표준화', () => {
  const r = {
    id: '42373536', source: 'MED', doi: '10.1002/jev2.70332',
    title: 'Regulatory Challenges and Opportunities for Cell-Derived Extracellular Vesicles.',
    journalInfo: { journal: { title: 'Journal of extracellular vesicles', isoabbreviation: 'J Extracell Vesicles', issn: '2001-3078', essn: '2001-3078' } },
    firstPublicationDate: '2026-07-01', citedByCount: 11,
    abstractText: 'Cell-derived EVs attract interest. In this review, we summarize regulatory pathways for EV products. We conclude.',
  };
  const it = P.fromEpmc(r, S.ISSN_MAP);
  assert.equal(it.id, 'doi:10.1002/jev2.70332');
  assert.equal(it.source, 'J. Extracell. Vesicles');
  assert.equal(it.title, 'Regulatory Challenges and Opportunities for Cell-Derived Extracellular Vesicles');
  assert.equal(it.summary, 'In this review, we summarize regulatory pathways for EV products. We conclude.');
  assert.equal(it.cites, 11);
});

test('PubMed XML: 본문 DOI·초록만 추출 (참고문헌 DOI 제외)', () => {
  const xml = fs.readFileSync(path.join(__dirname, 'fixtures', 'pubmed.xml'), 'utf8')
    .replace('</PubmedData>', '<ReferenceList><Reference><ArticleIdList><ArticleId IdType="doi">10.1000/ref</ArticleId></ArticleIdList></Reference></ReferenceList></PubmedData>');
  const r = P.parsePubmedXml(xml + '<PubmedArticle><MedlineCitation><Article><ELocationID EIdType="doi" ValidYN="Y">10.1/x</ELocationID><Abstract><AbstractText Label="BACKGROUND">A &lt;b&gt; <i>test</i>.</AbstractText><AbstractText Label="RESULTS">Done.</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle>');
  assert.equal(r.length, 2);
  assert.equal(r[0].doi, '10.1021/acsnano.6c06638');
  assert.match(r[0].abstract, /^Copper nanoclusters/);
  assert.match(r[0].abstract, /\*NO→\*NHO/);
  assert.doesNotMatch(r[0].abstract, /American Chemical Society/);
  assert.equal(r[1].abstract, 'A <b> test. Done.');
  assert.equal(P.cleanPageAbstract('Abstract  Lipid nanoparticles deliver mRNA. © 2026 Elsevier Ltd.'), 'Lipid nanoparticles deliver mRNA.');
});

test('PubMed 실제 호출: DOI로 초록 찾기, 없는 DOI는 확인됨으로 표시', { timeout: 60000, skip: !!process.env.SKIP_LIVE }, async () => {
  const { found, checked } = await S.abstractsByDoi(['10.1021/acsnano.6c06638', '10.1016/j.biomaterials.2026.124778', '10.9999/nonexistent.1']);
  assert.ok(found.get('10.1021/acsnano.6c06638').detail.length > 200);
  assert.ok(found.has('10.1016/j.biomaterials.2026.124778'));
  assert.ok(checked.has('10.9999/nonexistent.1'));
  assert.ok(!found.has('10.9999/nonexistent.1'));
});

test('카탈로그 무결성', () => {
  const ids = new Set();
  for (const j of JOURNALS) {
    assert.ok(!ids.has(j.id), 'dup ' + j.id); ids.add(j.id);
    assert.ok(j.issns.includes(j.xref), 'xref in issns ' + j.id);
    for (const i of j.issns) assert.match(i, /^\d{4}-\d{3}[\dX]$/);
  }
  assert.equal(DEFAULT_KEYWORDS.length, 7);
});

// ----- 실제 Crossref 호출 (컨테이너에서 접근 가능) -----
test('Crossref 실제 호출: 저널별 인기·최신', { timeout: 240000, skip: !!process.env.SKIP_LIVE }, async () => {
  for (const id of ['nature', 'jacs', 'biomaterials', 'jev']) {
    const j = JOURNALS.find(x => x.id === id);
    const pop = await S.journalPapers(j, 'popular');
    const lat = await S.journalPapers(j, 'latest');
    assert.ok(pop.length >= 10, `${id} popular ${pop.length}`);
    assert.ok(lat.length >= 5, `${id} latest ${lat.length}`);
    for (const it of pop.concat(lat)) {
      assert.ok(P.isResearch(it, j));
      assert.ok(it.url.startsWith('https://doi.org/'));
    }
    const s = pop.slice(0, 3).map(p => `${p.cites}회 | ${p.title.slice(0, 60)} | ${p.summary ? p.summary.slice(0, 60) : '(요약 없음)'}`);
    console.log(`\n[${j.short}] 인기 ${pop.length} · 최신 ${lat.length}\n  ` + s.join('\n  ') + `\n  최신 1위: ${lat[0].date.slice(0, 10)} ${lat[0].title.slice(0, 70)}`);
  }
});
