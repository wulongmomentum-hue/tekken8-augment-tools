# 철권8 증강 능력 대전 도구 모음 (tekken8-augment-tools)

철권8에 **증강(오그먼트) 카드** 규칙을 얹어 즐기는 "증강 능력 대전"용 프로그램 3개입니다.
선수(또는 시청자)가 랜덤 증강 카드를 고르고, 대진이 정해지면 서로의 카드를 공개해 OBS 화면에 VS 연출로 띄웁니다.

> 📘 **[증강 철권 매뉴얼](증강-철권-매뉴얼.md)** — 규칙 · 세 프로그램 사용법을 사진과 함께 한 문서로
>
> 🃏 **[증강 카드 목록](증강-목록.md)** — 카드 56장 전체 (엑셀용 [증강-목록.csv](증강-목록.csv))
>
> 🔰 **처음이라면 [처음 시작하기](처음-시작하기.md)부터** — Node.js 설치, 받기, 디스코드 봇 만들기 · 초대, 토큰 넣기, OBS까지 순서대로 있어요.

| 폴더 | 무엇 | 상태 | 매뉴얼 |
|---|---|---|---|
| [`tekken_AR_stream`](tekken_AR_stream) | **치지직 방송 시청자 참여** — 채팅 투표 · 도전자 줄서기 · 미니 토너먼트 · 스트리머 대전 | ✅ 방송에서 검증함 | [조작 매뉴얼](tekken_AR_stream/docs/manual/MANUAL.md) |
| [`tekken_AR`](tekken_AR) | **대회 운영** — Tonamel 대진 + 디스코드 개인 채널 + OBS 오버레이 + 휴식 · 기프티콘 화면 | ✅ 디스코드에서 시험 운영함 | [조작 매뉴얼](tekken_AR/docs/manual/MANUAL.md) |
| [`tekken_AR_party`](tekken_AR_party) | **디스코드 파티 모드** — 채널에서 버튼으로 참가하는 즉석 토너먼트 (3판 2선승 · 3·4위전) | ✅ 디스코드에서 시험 운영함 | [조작 매뉴얼](tekken_AR_party/docs/manual/MANUAL.md) |

![시청자 참여 — VS 공개 화면](tekken_AR_stream/docs/manual/img/04-reveal-overlay.jpg)

## 공통
- 필요한 것: **[Node.js](https://nodejs.org) 22 이상**. 외부 패키지는 쓰지 않아요(`npm install` 필요 없음).
- 실행: 각 폴더의 `start.bat` (Windows). 다른 OS에서는 그 폴더에서 `node server.js`.
- 세 프로그램은 서로 별개라 따로 켜고 끕니다. 포트가 달라 동시에 켜도 돼요(대회 3200 · 파티 3300 · 시청자 참여 3400).
- 카드 데이터는 각 폴더의 `data/augments.json`, 규칙 엔진은 `engine.js`(세 폴더 공통 파일).
- 설계 결정은 각 폴더의 `docs/adr/`에 기록되어 있어요.

## 비밀 정보
- 디스코드 봇 토큰은 각 폴더의 `.env`에만 넣습니다(`.env.example`을 복사해서 사용). `.env`는 `.gitignore`로 저장소에 올라가지 않아요.
- 시청자 참여(`tekken_AR_stream`)는 토큰이 필요 없습니다.

## 저장소에 들어 있지 않은 것
- **직접 넣은 점수판 스킨 그림**: 게임 중 점수판은 그림 없이 그리는 기본 디자인("사선 패널")이 들어 있고, 내 PNG 스킨을 `public/skins/폴더이름/`에 넣어 바꿀 수 있어요(각 폴더의 `public/skins/README.md`). YMSB(© YM) 같은 다른 사람의 스킨 그림은 저장소에 넣지 않아요.
- **`cloudflared.exe`**: 온라인 주소(휴대폰 카드 선택 · 개인 화면 링크)에 필요해요. [Cloudflare](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)에서 받아 해당 폴더에 넣으세요.
- 실행 중 생기는 진행 기록 파일(`*.json` 상태 파일)과 안 쓰는 파일 보관 폴더(`unused/`).

## 참고
- 치지직 채팅 읽기는 치지직 웹 화면이 쓰는 방식을 따른 비공식 방법이라, 치지직이 방식을 바꾸면 동작하지 않을 수 있어요.
- 철권 및 관련 상표는 각 권리자의 것입니다. 이 프로젝트는 팬이 만든 비공식 도구입니다.
