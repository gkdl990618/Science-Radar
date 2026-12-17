'use strict';
// JSON 파일 저장소: 원자적 저장(임시 파일 → 이름 바꾸기), 저장 지연(debounce)

const fs = require('fs');
const path = require('path');

class JsonStore {
  constructor(file, defaults = {}) {
    this.file = file;
    this.timer = null;
    this.data = this._load(defaults);
  }

  _load(defaults) {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : structuredClone(defaults);
    } catch (_) {
      return structuredClone(defaults);
    }
  }

  save(delay = 800) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), delay);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    } catch (e) {
      log('저장 실패 ' + path.basename(this.file) + ': ' + e.message);
    }
  }
}

let logFile = null;
function setLogFile(f) { logFile = f; }
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  if (process.env.SR_DEBUG) process.stdout.write(line);
  if (!logFile) return;
  try {
    const st = fs.existsSync(logFile) ? fs.statSync(logFile) : null;
    if (st && st.size > 512 * 1024) fs.renameSync(logFile, logFile + '.old');
    fs.appendFileSync(logFile, line);
  } catch (_) { /* 무시 */ }
}

module.exports = { JsonStore, log, setLogFile };
