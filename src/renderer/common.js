'use strict';
// 위젯 창과 요약 미리보기 창이 함께 쓰는 도우미
window.SRU = (() => {
  // 번역문 어미를 개조식(~함)으로
  function koPlain(s) {
    if (!s) return s;
    return String(s)
      .replace(/습니다(?=[.!?…\s"”'’)\]]|$)/g, '음')
      .replace(/([\uAC00-\uD7A3])니다(?=[.!?…\s"”'’)\]]|$)/g, (m, syl) => {
        const code = syl.charCodeAt(0) - 0xAC00;
        return code % 28 === 17 ? String.fromCharCode(syl.charCodeAt(0) - 1) : m;
      });
  }

  // 기계 번역 요약의 어색한 첫머리("여기에서 우리는 …") 정리
  function tidyKo(s) {
    return String(s || '')
      .replace(/^(?:여기에서|여기서)(?:는)?\s*(?:우리는\s*)?/, '')
      .replace(/^우리는\s+/, '')
      .replace(/^본 연구에서 우리는\s*/, '본 연구에서는 ')
      .replace(/([.?!]\s+)(?:여기에서|여기서)(?:는)?\s+(?:우리는\s+)?/g, '$1')
      .trim();
  }

  const hexToRgb = h => { const n = parseInt(String(h).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  function luminance(hex) {
    const [r, g, b] = hexToRgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function applyTheme(a, { minAlpha = 0 } = {}) {
    const [r, g, b] = hexToRgb(a.bg);
    const alpha = Math.max(minAlpha, a.opacity / 100);
    const st = document.documentElement.style;
    st.setProperty('--bg-rgb', `${r}, ${g}, ${b}`);
    st.setProperty('--bg-a', String(alpha));
    st.setProperty('--accent', a.accent);
    st.setProperty('--on-accent', luminance(a.accent) > 0.4 ? '#0b1020' : '#ffffff');
    st.setProperty('--fs', { s: '12px', m: '13px', l: '14.5px' }[a.fontSize] || '13px');
    let darkText;
    if (a.textMode === 'light') darkText = false;
    else if (a.textMode === 'dark') darkText = true;
    else darkText = alpha >= 0.35 && luminance(a.bg) > 0.45;
    document.body.classList.toggle('dark-text', darkText);
    document.body.classList.toggle('see-through', alpha < 0.35 && !darkText);
    if (darkText) st.setProperty('--panel', 'rgb(247, 248, 250)');
    else {
      const mix = (v, base) => Math.round(v * 0.55 + base * 0.45);
      st.setProperty('--panel', `rgb(${mix(r, 20)}, ${mix(g, 23)}, ${mix(b, 31)})`);
    }
    return { darkText, alpha };
  }

  function relTime(iso, kind) {
    if (!iso) return '';
    const t = Date.parse(iso);
    if (isNaN(t)) return '';
    const sec = (Date.now() - t) / 1000;
    const days = Math.floor(sec / 86400);
    if (kind === 'paper') {
      if (sec < 86400) return '오늘';
    } else {
      if (sec < 0) return '방금';
      if (sec < 3600) return `${Math.max(1, Math.floor(sec / 60))}분 전`;
      if (sec < 86400) return `${Math.floor(sec / 3600)}시간 전`;
    }
    if (days < 7) return `${days}일 전`;
    if (days < 35) return `${Math.floor(days / 7)}주 전`;
    if (days < 365) return `${Math.floor(days / 30.4)}개월 전`;
    const d = new Date(t);
    return `${d.getFullYear()}.${d.getMonth() + 1}`;
  }

  // 외부 텍스트는 항상 textContent로 넣는 DOM 도우미
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'svg') e.innerHTML = v; // 고정 아이콘 전용
      else if (k === 'style') e.style.cssText = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k in e && typeof v !== 'string') e[k] = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(3)) {
      if (kid == null || kid === false) continue;
      e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return e;
  }

  return { koPlain, tidyKo, hexToRgb, luminance, applyTheme, relTime, el };
})();
