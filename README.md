# Science Radar

바탕화면에 띄워 두는 과학 동향·논문 위젯 (Windows)

고IF 저널의 인기·최신 논문, 연구 키워드별 논문·뉴스, 국내·해외 과학 뉴스를 한국어 요약과 함께 보여줌. 카드를 누르면 원문이 열림.

![Science Radar 화면](docs/preview.png)

## 내려받기

[Releases](https://github.com/gkdl990618/Science-Radar/releases/latest)에서 `ScienceRadar-Setup-x.x.x.exe`를 받아 실행

- 관리자 권한 없이 설치되고, 바탕화면 오른쪽 위에 위젯이 나타남
- "Windows의 PC 보호" 창이 뜨면 `추가 정보` → `실행`
- 기존 버전 위에 그대로 설치하면 업데이트됨 (설정·북마크 유지)

## 주요 기능

1. **홈**: 주목 논문·내 키워드·과학 뉴스를 한 화면에 표시, ↻를 누를 때마다 다른 주제
2. **키워드**: 연구 키워드별 고IF 저널 논문(인기·최신)과 국내 뉴스, 설정에서 끌어서 순서 변경
3. **저널**: Nature·Science·Cell 등 50종 중 고른 저널의 인기·최신 논문
4. **뉴스**: 국내(Google 뉴스 과학, 헬로디디)·해외(Nature News, Science News, Phys.org, ScienceDaily) 과학 뉴스
5. **북마크**: 폴더를 만들어 논문·기사 저장, 폴더별 보기
6. **요약 미리보기**: 카드에 마우스를 1초 올리면 위젯 옆에 초록 핵심 요약 창 표시 (초록이 없으면 PubMed·원문 페이지에서 바로 찾아옴)
7. **모양**: 테마 6종, 배경색·불투명도(0~100%)·강조색, 바탕화면에 두기·항상 위에 두기
8. **자동 새로고침**: 6시간마다 새 논문·뉴스 확인 (1~24시간 선택)

![북마크 폴더](docs/bookmarks.png)

## 데이터 출처

| 내용 | 출처 |
|---|---|
| 저널·키워드 논문, 피인용 수 | Crossref |
| 초록 보강 | PubMed (NCBI E-utilities), Europe PMC, 원문 페이지 |
| 국내 뉴스 | Google 뉴스 RSS, 헬로디디 RSS |
| 해외 뉴스 | Nature, Science, Phys.org, ScienceDaily RSS |
| 한국어 번역 | Google 번역 (무료 기능) |

- **인기** 기준: 최근 6개월 Crossref 피인용 수를 경과 기간으로 보정한 값
- **한국어 소개**: 초록의 핵심 문장("Here we…")을 뽑아 기계 번역하고 어미를 개조식(~함)으로 정리
- 키워드 논문은 고IF 저널 50종 안에서만 검색 (MDPI·Frontiers 제외)

## 개발

- Electron 기반: `src/main`(수집·번역·창·트레이), `src/renderer`(위젯·요약 창 화면)
- `main` 브랜치에 올리면 GitHub Actions가 Windows 설치 파일을 만들어 Releases에 등록 (업데이트 내용은 `RELEASE_NOTES.md`)
- 로컬 확인: `npm ci` → `node --test test/unit.test.js` → `npm start`
- 설정·캐시·북마크 위치: `%APPDATA%\Science Radar`

© 2026 Yoo Donghyeon
