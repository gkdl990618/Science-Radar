'use strict';
// 요약 미리보기 창 그리기 (메인 프로세스가 보낸 항목을 받아 표시하고, 내용 높이를 알려줌)
(() => {
  const { el, koPlain, tidyKo, applyTheme, relTime } = window.SRU;
  const box = document.getElementById('box');

  function render(d) {
    const it = d.item;
    const plain = s => (d.plainKo ? koPlain(s) : s);
    const en = it.lang === 'en';
    const trT = d.translate && en && d.tr && d.tr.t ? plain(d.tr.t) : null;

    const meta = [el('span', { class: it.kind === 'news' ? 'badge ' + it.lang : 'badge', text: it.source || '' })];
    const when = relTime(it.date, it.kind);
    if (when) meta.push(el('span', { class: 'sep', text: '·' }), el('span', { text: when }));
    if (it.kind === 'paper' && it.cites > 0) meta.push(el('span', { class: 'sep', text: '·' }), el('span', { text: `인용 ${it.cites}` }));

    let sumText = '';
    let muted = false;
    let label = '요약';
    let wait = null;
    if (en && d.translate) {
      if (d.detailKo) sumText = plain(tidyKo(d.detailKo));
      else if (d.pending) { sumText = it.detail || it.summary; muted = true; wait = '번역 중…'; }
      else if (d.tr && d.tr.s && !it.detail) sumText = plain(tidyKo(d.tr.s));
      else sumText = it.detail || it.summary;
    } else {
      sumText = it.detail || it.summary;
    }
    if (it.kind === 'paper') label = it.detail && it.detail.length > (it.summary || '').length + 40 ? '초록 핵심 요약' : '핵심 문장';
    if (!sumText && d.loading) { sumText = 'PubMed·원문 페이지에서 초록을 찾고 있음'; muted = true; label = '초록'; wait = '불러오는 중…'; }
    if (!sumText) { sumText = it.kind === 'news' ? '기사 요약 정보 없음' : '초록 정보 없음'; muted = true; }

    const kids = [el('div', { class: 'meta' }, meta), el('h2', { class: 'pk-title', text: trT || it.title })];
    if (trT && d.showOriginal) kids.push(el('div', { class: 'pk-orig', text: it.title }));
    kids.push(
      el('div', { class: 'pk-label' }, el('span', { class: 'dot' }), el('span', { text: label }), wait ? el('span', { class: 'wait', text: wait }) : null),
      el('p', { class: 'pk-sum' + (muted ? ' muted' : ''), text: sumText }),
      el('div', { class: 'pk-foot' },
        el('span', { text: it.doi ? `DOI ${it.doi}` : (it.url || '').replace(/^https?:\/\/(www\.)?/, '').split('/')[0] })),
    );
    box.replaceChildren(...kids);
  }

  window.peek.on('data', d => {
    applyTheme(d.appearance, { minAlpha: 0.9 });
    render(d);
    // 숨겨진 창에서는 requestAnimationFrame이 멈추므로 바로 측정 (getBoundingClientRect가 레이아웃을 계산함)
    const h = Math.ceil(box.getBoundingClientRect().height) + 20;
    window.peek.size(d.token, h);
  });
})();
