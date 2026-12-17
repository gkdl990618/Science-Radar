'use strict';
// 저널 카탈로그
// xref  : Crossref /journals/{issn}/works 에서 실제로 동작을 확인한 ISSN
// issns : Europe PMC 키워드 검색용 (인쇄 + 온라인 ISSN)
// on    : 저널 탭 기본 표시 여부
// needAbstract : 초록이 없는 항목(뉴스·사설)을 거르기 위해 초록이 있는 항목만 사용 (AAAS 계열)
// ct    : Crossref 저널명(container-title) 확인용 정규식 (Crossref 저널 정보가 섞인 경우 대비)

const GROUPS = ['종합', 'Nature·Science·Cell 자매지', '화학', '재료·나노', '바이오소재·약물전달', '고분자', '생명공학'];

const JOURNALS = [
  { id: 'nature', name: 'Nature', short: 'Nature', group: '종합', xref: '0028-0836', issns: ['0028-0836', '1476-4687'], on: true },
  { id: 'science', name: 'Science', short: 'Science', group: '종합', xref: '0036-8075', issns: ['0036-8075', '1095-9203'], on: true, needAbstract: true },
  { id: 'cell', name: 'Cell', short: 'Cell', group: '종합', xref: '0092-8674', issns: ['0092-8674', '1097-4172'], on: true },
  { id: 'pnas', name: 'PNAS', short: 'PNAS', group: '종합', xref: '0027-8424', issns: ['0027-8424', '1091-6490'] },
  { id: 'ncomms', name: 'Nature Communications', short: 'Nat. Commun.', group: '종합', xref: '2041-1723', issns: ['2041-1723'] },
  { id: 'sciadv', name: 'Science Advances', short: 'Sci. Adv.', group: '종합', xref: '2375-2548', issns: ['2375-2548'], needAbstract: true },

  { id: 'natmater', name: 'Nature Materials', short: 'Nat. Mater.', group: 'Nature·Science·Cell 자매지', xref: '1476-1122', issns: ['1476-1122', '1476-4660'], on: true },
  { id: 'natnano', name: 'Nature Nanotechnology', short: 'Nat. Nanotechnol.', group: 'Nature·Science·Cell 자매지', xref: '1748-3387', issns: ['1748-3387', '1748-3395'], on: true },
  { id: 'natbme', name: 'Nature Biomedical Engineering', short: 'Nat. Biomed. Eng.', group: 'Nature·Science·Cell 자매지', xref: '2157-846X', issns: ['2157-846X'], on: true },
  { id: 'natbiotech', name: 'Nature Biotechnology', short: 'Nat. Biotechnol.', group: 'Nature·Science·Cell 자매지', xref: '1087-0156', issns: ['1087-0156', '1546-1696'], on: true },
  { id: 'natchem', name: 'Nature Chemistry', short: 'Nat. Chem.', group: 'Nature·Science·Cell 자매지', xref: '1755-4330', issns: ['1755-4330', '1755-4349'] },
  { id: 'natchembio', name: 'Nature Chemical Biology', short: 'Nat. Chem. Biol.', group: 'Nature·Science·Cell 자매지', xref: '1552-4450', issns: ['1552-4450', '1552-4469'], ct: 'chemical biology' },
  { id: 'natrevmats', name: 'Nature Reviews Materials', short: 'Nat. Rev. Mater.', group: 'Nature·Science·Cell 자매지', xref: '2058-8437', issns: ['2058-8437'] },
  { id: 'stm', name: 'Science Translational Medicine', short: 'Sci. Transl. Med.', group: 'Nature·Science·Cell 자매지', xref: '1946-6234', issns: ['1946-6234', '1946-6242'], needAbstract: true },
  { id: 'cellstem', name: 'Cell Stem Cell', short: 'Cell Stem Cell', group: 'Nature·Science·Cell 자매지', xref: '1934-5909', issns: ['1934-5909', '1875-9777'] },
  { id: 'chem', name: 'Chem', short: 'Chem', group: 'Nature·Science·Cell 자매지', xref: '2451-9294', issns: ['2451-9294', '2451-9308'] },
  { id: 'matter', name: 'Matter', short: 'Matter', group: 'Nature·Science·Cell 자매지', xref: '2590-2385', issns: ['2590-2385', '2590-2393'] },
  { id: 'tibtech', name: 'Trends in Biotechnology', short: 'Trends Biotechnol.', group: 'Nature·Science·Cell 자매지', xref: '0167-7799', issns: ['0167-7799', '1879-3096'] },

  { id: 'jacs', name: 'Journal of the American Chemical Society', short: 'JACS', group: '화학', xref: '0002-7863', issns: ['0002-7863', '1520-5126'], on: true },
  { id: 'angew', name: 'Angewandte Chemie International Edition', short: 'Angew. Chem.', group: '화학', xref: '1433-7851', issns: ['1433-7851', '1521-3773'], on: true },
  { id: 'chemrev', name: 'Chemical Reviews', short: 'Chem. Rev.', group: '화학', xref: '0009-2665', issns: ['0009-2665', '1520-6890'] },
  { id: 'csr', name: 'Chemical Society Reviews', short: 'Chem. Soc. Rev.', group: '화학', xref: '0306-0012', issns: ['0306-0012', '1460-4744'] },
  { id: 'chemsci', name: 'Chemical Science', short: 'Chem. Sci.', group: '화학', xref: '2041-6520', issns: ['2041-6520', '2041-6539'] },
  { id: 'acscentsci', name: 'ACS Central Science', short: 'ACS Cent. Sci.', group: '화학', xref: '2374-7943', issns: ['2374-7943', '2374-7951'] },
  { id: 'greenchem', name: 'Green Chemistry', short: 'Green Chem.', group: '화학', xref: '1463-9262', issns: ['1463-9262', '1463-9270'] },

  { id: 'advmater', name: 'Advanced Materials', short: 'Adv. Mater.', group: '재료·나노', xref: '0935-9648', issns: ['0935-9648', '1521-4095'], on: true },
  { id: 'afm', name: 'Advanced Functional Materials', short: 'Adv. Funct. Mater.', group: '재료·나노', xref: '1616-301X', issns: ['1616-301X', '1616-3028'] },
  { id: 'advsci', name: 'Advanced Science', short: 'Adv. Sci.', group: '재료·나노', xref: '2198-3844', issns: ['2198-3844'] },
  { id: 'small', name: 'Small', short: 'Small', group: '재료·나노', xref: '1613-6810', issns: ['1613-6810', '1613-6829'] },
  { id: 'acsnano', name: 'ACS Nano', short: 'ACS Nano', group: '재료·나노', xref: '1936-0851', issns: ['1936-0851', '1936-086X'], on: true },
  { id: 'nanolett', name: 'Nano Letters', short: 'Nano Lett.', group: '재료·나노', xref: '1530-6984', issns: ['1530-6984', '1530-6992'] },
  { id: 'nanotoday', name: 'Nano Today', short: 'Nano Today', group: '재료·나노', xref: '1748-0132', issns: ['1748-0132', '1878-044X'] },
  { id: 'mattoday', name: 'Materials Today', short: 'Mater. Today', group: '재료·나노', xref: '1369-7021', issns: ['1369-7021', '1873-4103'] },

  { id: 'biomaterials', name: 'Biomaterials', short: 'Biomaterials', group: '바이오소재·약물전달', xref: '0142-9612', issns: ['0142-9612', '1878-5905'], on: true },
  { id: 'jcr', name: 'Journal of Controlled Release', short: 'J. Control. Release', group: '바이오소재·약물전달', xref: '0168-3659', issns: ['0168-3659', '1873-4995'], on: true },
  { id: 'jev', name: 'Journal of Extracellular Vesicles', short: 'J. Extracell. Vesicles', group: '바이오소재·약물전달', xref: '2001-3078', issns: ['2001-3078'], on: true },
  { id: 'bioactmat', name: 'Bioactive Materials', short: 'Bioact. Mater.', group: '바이오소재·약물전달', xref: '2452-199X', issns: ['2452-199X', '2097-1192'] },
  { id: 'ahm', name: 'Advanced Healthcare Materials', short: 'Adv. Healthc. Mater.', group: '바이오소재·약물전달', xref: '2192-2640', issns: ['2192-2640', '2192-2659'] },
  { id: 'actabiomat', name: 'Acta Biomaterialia', short: 'Acta Biomater.', group: '바이오소재·약물전달', xref: '1742-7061', issns: ['1742-7061', '1878-7568'] },
  { id: 'theranostics', name: 'Theranostics', short: 'Theranostics', group: '바이오소재·약물전달', xref: '1838-7640', issns: ['1838-7640'] },
  { id: 'jnanobiotech', name: 'Journal of Nanobiotechnology', short: 'J. Nanobiotechnol.', group: '바이오소재·약물전달', xref: '1477-3155', issns: ['1477-3155'] },
  { id: 'addr', name: 'Advanced Drug Delivery Reviews', short: 'Adv. Drug Deliv. Rev.', group: '바이오소재·약물전달', xref: '0169-409X', issns: ['0169-409X', '1872-8294'] },
  { id: 'moltherapy', name: 'Molecular Therapy', short: 'Mol. Ther.', group: '바이오소재·약물전달', xref: '1525-0016', issns: ['1525-0016', '1525-0024'] },

  { id: 'macromol', name: 'Macromolecules', short: 'Macromolecules', group: '고분자', xref: '0024-9297', issns: ['0024-9297', '1520-5835'], on: true },
  { id: 'biomacromol', name: 'Biomacromolecules', short: 'Biomacromolecules', group: '고분자', xref: '1525-7797', issns: ['1525-7797', '1526-4602'] },
  { id: 'ppolysci', name: 'Progress in Polymer Science', short: 'Prog. Polym. Sci.', group: '고분자', xref: '0079-6700', issns: ['0079-6700', '1873-1619'] },
  { id: 'acsmacrolett', name: 'ACS Macro Letters', short: 'ACS Macro Lett.', group: '고분자', xref: '2161-1653', issns: ['2161-1653'] },
  { id: 'carbpol', name: 'Carbohydrate Polymers', short: 'Carbohydr. Polym.', group: '고분자', xref: '0144-8617', issns: ['0144-8617', '1879-1344'] },

  { id: 'nar', name: 'Nucleic Acids Research', short: 'Nucleic Acids Res.', group: '생명공학', xref: '0305-1048', issns: ['0305-1048', '1362-4962'] },
  { id: 'biotechadv', name: 'Biotechnology Advances', short: 'Biotechnol. Adv.', group: '생명공학', xref: '0734-9750', issns: ['0734-9750', '1873-1899'] },
  { id: 'biortech', name: 'Bioresource Technology', short: 'Bioresour. Technol.', group: '생명공학', xref: '0960-8524', issns: ['0960-8524', '1873-2976'] },
];

// 키워드 기본값 (설정에서 자유롭게 수정)
// en : 논문 검색어 (쉼표로 구분, 제목·초록에서 검색)
// ko : 국내 뉴스 검색어 (Google 뉴스 검색식, OR·큰따옴표 사용 가능)
const DEFAULT_KEYWORDS = [
  { id: 'ev', name: '세포외소포체', en: 'extracellular vesicle, exosome, nanovesicle, outer membrane vesicle', ko: '엑소좀 OR 세포외소포체' },
  { id: 'delivery', name: '약물전달', en: 'drug delivery, nanomedicine, nanocarrier, ultrasound-responsive, sonodynamic', ko: '약물전달 OR "약물 전달" OR 나노의약' },
  { id: 'polymer', name: '고분자·바이오소재', en: 'hydrogel, biopolymer, biomaterial, catechol, bioadhesive', ko: '고분자 OR 하이드로겔 OR 바이오소재' },
  { id: 'materials', name: '재료·나노', en: 'nanomaterial, nanoparticle, metal-organic framework, two-dimensional material', ko: '신소재 OR 나노소재' },
  { id: 'chem', name: '화학', en: 'click chemistry, bioorthogonal, bioconjugation, supramolecular', ko: '"화학 연구팀" OR "촉매 개발"' },
  { id: 'biochem', name: '생화학', en: 'targeted protein degradation, PROTAC, enzyme engineering, protein design', ko: '"단백질 분해" OR "단백질 구조" OR "효소 개발"' },
  { id: 'algae', name: '미세조류', en: 'microalgae, Chlamydomonas, Chlorella, cyanobacteria', ko: '미세조류' },
];

// 과학 뉴스 출처 (사용자 PC 네트워크에서 동작 확인)
const NEWS_SOURCES = [
  { id: 'gnews-sci', name: 'Google 뉴스 · 과학', short: '과학 뉴스', lang: 'ko', url: 'https://news.google.com/rss/headlines/section/topic/SCIENCE?hl=ko&gl=KR&ceid=KR:ko', gnews: true, on: true },
  { id: 'hellodd', name: '헬로디디 (대덕넷)', short: '헬로디디', lang: 'ko', url: 'https://www.hellodd.com/rss/allArticle.xml', tz: '+09:00', on: true },
  { id: 'nature-news', name: 'Nature News', short: 'Nature News', lang: 'en', url: 'https://www.nature.com/nature.rss', filter: 'natureNews', on: true },
  { id: 'science-news', name: 'Science News', short: 'Science News', lang: 'en', url: 'https://www.science.org/rss/news_current.xml', on: true },
  { id: 'phys-chem', name: 'Phys.org · 화학', short: 'Phys.org', lang: 'en', url: 'https://phys.org/rss-feed/chemistry-news/', on: true },
  { id: 'phys-nano', name: 'Phys.org · 나노', short: 'Phys.org', lang: 'en', url: 'https://phys.org/rss-feed/physics-news/nanotechnology/', on: true },
  { id: 'phys-biotech', name: 'Phys.org · 바이오텍', short: 'Phys.org', lang: 'en', url: 'https://phys.org/rss-feed/biology-news/biotechnology/', on: true },
  { id: 'sciencedaily', name: 'ScienceDaily', short: 'ScienceDaily', lang: 'en', url: 'https://www.sciencedaily.com/rss/top/science.xml', on: true },
];

const PRESETS = {
  dark:     { label: '다크 글래스', bg: '#12151c', opacity: 72, accent: '#7cc4ff' },
  navy:     { label: '미드나잇',   bg: '#0e1d38', opacity: 84, accent: '#5eead4' },
  lavender: { label: '라벤더',     bg: '#2a2342', opacity: 82, accent: '#c4b5fd' },
  light:    { label: '라이트',     bg: '#f6f7f9', opacity: 90, accent: '#2563eb' },
  clear:    { label: '투명',       bg: '#000000', opacity: 0,  accent: '#9fd3ff' },
  black:    { label: '블랙',       bg: '#000000', opacity: 92, accent: '#fbbf24' },
};

const DEFAULT_SETTINGS = {
  version: 1,
  appearance: { preset: 'dark', bg: PRESETS.dark.bg, opacity: PRESETS.dark.opacity, accent: PRESETS.dark.accent, textMode: 'auto', fontSize: 'm' },
  window: { layer: 'desktop', locked: false, autostart: true, bounds: null },
  display: { pageSize: 5, translate: true, showOriginal: true, plainKo: true, intervalHours: 6, rotateMin: 30, peekDelay: 2000 },
  journals: JOURNALS.filter(j => j.on).map(j => j.id),
  keywords: DEFAULT_KEYWORDS.map(k => ({ ...k })),
  news: NEWS_SOURCES.filter(s => s.on).map(s => s.id),
};

module.exports = { GROUPS, JOURNALS, DEFAULT_KEYWORDS, NEWS_SOURCES, PRESETS, DEFAULT_SETTINGS };
