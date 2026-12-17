'use strict';
// 화면 점검용: SR_SHOT_DIR 환경변수가 있을 때만 불러옴 (배포 앱에서는 사용 안 함)
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

module.exports = function testHooks({ getWin, getPeek, engine }) {
  const dir = process.env.SR_SHOT_DIR;
  fs.mkdirSync(dir, { recursive: true });
  const scenarios = JSON.parse(process.env.SR_SHOTS || '[]');
  let started = false;
  const visible = new Set();

  function copyUserData() {
    const to = process.env.SR_COPY_DIR;
    if (!to) return;
    fs.mkdirSync(to, { recursive: true });
    for (const f of ['cache.json', 'settings.json']) {
      const src = path.join(app.getPath('userData'), f);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(to, f));
    }
  }

  async function shoot() {
    engine.store.flush();
    copyUserData();
    const win = getWin();
    const wc = win.webContents;
    await new Promise(r => setTimeout(r, Number(process.env.SR_SHOT_SETTLE || 2500)));
    for (const sc of scenarios) {
      if (sc.size) win.setBounds({ ...win.getBounds(), width: sc.size[0], height: sc.size[1] });
      if (sc.js) await wc.executeJavaScript(sc.js);
      if (sc.drag) { // [x1,y1,x2,y2] 실제 마우스 입력으로 끌기
        const [x1, y1, x2, y2] = sc.drag;
        wc.sendInputEvent({ type: 'mouseMove', x: x1, y: y1 });
        wc.sendInputEvent({ type: 'mouseDown', x: x1, y: y1, button: 'left', clickCount: 1 });
        for (let k = 1; k <= 12; k++) {
          await new Promise(r => setTimeout(r, 40));
          wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x1 + (x2 - x1) * k / 12), y: Math.round(y1 + (y2 - y1) * k / 12), button: 'left', modifiers: ['leftButtonDown'] });
        }
        if (sc.dragShot) { await new Promise(r => setTimeout(r, 300)); fs.writeFileSync(path.join(dir, sc.dragShot + '.png'), (await wc.capturePage()).toPNG()); }
        wc.sendInputEvent({ type: 'mouseUp', x: x2, y: y2, button: 'left', clickCount: 1 });
      }
      await new Promise(r => setTimeout(r, sc.wait || 1200));
      const ids = await wc.executeJavaScript("[...document.querySelectorAll('#list .card')].map(c => c.dataset.id)");
      ids.forEach(id => visible.add(id));
      if (sc.dump) {
        const out = await wc.executeJavaScript(sc.dump);
        fs.writeFileSync(path.join(dir, (sc.dumpName || 'dump') + '.json'), JSON.stringify(out, null, 1));
      }
      if (sc.name) {
        const img = await wc.capturePage();
        fs.writeFileSync(path.join(dir, sc.name + '.png'), img.toPNG());
      }
      if (sc.peekName) {
        const pk = getPeek();
        const info = { visible: pk.isVisible(), bounds: pk.getBounds(), win: win.getBounds() };
        if (info.visible) {
          const img = await Promise.race([pk.webContents.capturePage(), new Promise(r => setTimeout(() => r(null), 4000))]);
          if (img) fs.writeFileSync(path.join(dir, sc.peekName + '.png'), img.toPNG());
          info.captured = !!img;
        }
        info.peekText = await pk.webContents.executeJavaScript("document.getElementById('box').innerText");
        fs.writeFileSync(path.join(dir, sc.peekName + '.json'), JSON.stringify(info, null, 1));
      }
    }
    const items = engine.store.data.items;
    const texts = [...visible].map(id => items[id]).filter(it => it && it.lang === 'en').map(it => {
      const t = String(it.title || '').replace(/\n/g, ' ');
      const s = String(it.summary || '').replace(/\n/g, ' ');
      return s ? `${t}\n${s}` : t;
    });
    fs.writeFileSync(path.join(dir, 'visible-texts.json'), JSON.stringify(texts, null, 1));
    fs.writeFileSync(path.join(dir, 'status.json'), JSON.stringify(engine.status(), null, 1));
    app.quit();
  }

  const go = () => { if (!started) { started = true; shoot().catch(e => { console.error(e); app.quit(); }); } };
  engine.on('status', st => { if (!st.running && st.lastRefresh) go(); });
  if (process.env.SR_SHOT_NOW) setTimeout(go, 4000);
  setTimeout(go, Number(process.env.SR_SHOT_TIMEOUT || 540000));
};
