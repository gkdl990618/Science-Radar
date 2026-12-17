'use strict';
// Windows 바탕화면 고정: 위젯 창의 소유자를 바탕화면(Progman)으로 지정
// → Win+D(바탕 화면 보기)에도 남고, 다른 창을 누르면 바탕화면 바로 위로 내려감
// 실패하면 일반 창으로 동작 (main.js에서 처리)

let api = null;
let loadError = null;

function load() {
  if (api) return true;
  if (loadError) return false;
  if (process.platform !== 'win32') { loadError = 'Windows 전용 기능'; return false; }
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    api = {
      FindWindowW: user32.func('intptr_t __stdcall FindWindowW(const char16_t *lpClassName, const char16_t *lpWindowName)'),
      SetWindowLongPtrW: user32.func('intptr_t __stdcall SetWindowLongPtrW(intptr_t hWnd, int nIndex, intptr_t dwNewLong)'),
      SetWindowPos: user32.func('int __stdcall SetWindowPos(intptr_t hWnd, intptr_t hWndInsertAfter, int X, int Y, int cx, int cy, uint32_t uFlags)'),
      IsWindow: user32.func('int __stdcall IsWindow(intptr_t hWnd)'),
    };
    return true;
  } catch (e) {
    loadError = String((e && e.message) || e);
    return false;
  }
}

function hwndOf(win) {
  const b = win.getNativeWindowHandle();
  return b.length >= 8 ? Number(b.readBigUInt64LE(0)) : b.readUInt32LE(0);
}

const GWLP_HWNDPARENT = -8;
const HWND_BOTTOM = 1;
const SWP_FLAGS = 0x0001 | 0x0002 | 0x0010; // NOSIZE | NOMOVE | NOACTIVATE

function pin(win) {
  if (!win || win.isDestroyed() || !load()) return false;
  try {
    const progman = api.FindWindowW('Progman', null);
    if (!progman || !api.IsWindow(progman)) { loadError = '바탕화면 창을 찾지 못함'; return false; }
    api.SetWindowLongPtrW(hwndOf(win), GWLP_HWNDPARENT, progman);
    toBottom(win);
    return true;
  } catch (e) {
    loadError = String((e && e.message) || e);
    return false;
  }
}

function unpin(win) {
  if (!api || !win || win.isDestroyed()) return;
  try { api.SetWindowLongPtrW(hwndOf(win), GWLP_HWNDPARENT, 0); } catch (_) { /* 무시 */ }
}

function toBottom(win) {
  if (!api || !win || win.isDestroyed()) return;
  try { api.SetWindowPos(hwndOf(win), HWND_BOTTOM, 0, 0, 0, 0, SWP_FLAGS); } catch (_) { /* 무시 */ }
}

module.exports = { pin, unpin, toBottom, error: () => loadError };
