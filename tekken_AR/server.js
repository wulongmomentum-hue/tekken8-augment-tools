// 철권8 증강 능력 대전 — 증강 배정·전달·방송 오버레이 서버 (의존성 없음, Node 22+)
// 실행: start.bat (이 PC 전용) / start-online.bat (선수 개인 화면을 인터넷에 공개)
// 운영자 대시보드  http://localhost:3200/admin.html
// OBS 오버레이     http://localhost:3200/overlay.html  (브라우저 소스, 1920x1080)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const dnsp = require('dns').promises;

const ROOT = __dirname;
loadEnv(path.join(ROOT, '.env'));   // .env → process.env (봇 토큰 등 비밀 정보)

const { fetchTonamel } = require('./tonamel');
const { createBot } = require('./discord-bot');
const { createEngine, defaultState, normName } = require('./engine');
const { createPicks } = require('./picks');
const createSkins = require('./skins');   // 게임 중 점수판 스킨 (세 프로그램 공통)

const PORT = Number(process.env.PORT) || 3200;          // 밴픽(3000/3100)과 동시에 실행 가능
const ONLINE = process.env.AR_ONLINE === '1';
const PUBLIC = path.join(ROOT, 'public');
const skins = createSkins(ROOT);
const STATE_FILE = path.join(ROOT, 'state.json');
const DECK_FILE = path.join(ROOT, 'data', 'augments.json');
const CHAR_FILE = path.join(ROOT, 'config', 'characters.json');

function loadEnv(file) {
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m || line.trim().startsWith('#')) continue;
      const v = m[2].replace(/^(['"])(.*)\1$/, '$2');
      if (process.env[m[1]] === undefined) process.env[m[1]] = v;
    }
  } catch {}
}

// ---------------- 상태 ----------------
const deck = JSON.parse(fs.readFileSync(DECK_FILE, 'utf8'));
const chars = () => JSON.parse(fs.readFileSync(CHAR_FILE, 'utf8'));
let S;
try { S = Object.assign(defaultState(), JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))); } catch { S = defaultState(); }
S.settings = { ...defaultState().settings, loserPick: true, bestOf: 3, finalBestOf: 5, ...S.settings };   // loserPick · bestOf: 판 사이 카드 규칙 (ADR 0020)
// 📺 방송 대진은 운영자가 고른 것만 (ADR 0021). 공용 엔진은 처음 공개된 대진을 자동으로 방송 대진으로 정하므로 되돌린다.
if (S.featPick === undefined) S.featPick = S.featured || null;
function pinFeatured() { const want = (S.featPick && S.matches[S.featPick]) ? S.featPick : null; if (S.featPick !== want) S.featPick = want; if (S.featured !== want) S.featured = want; }
if (!S.discordTrash) S.discordTrash = [];
if (S.overlay && !S.overlay.animV) { S.overlay.animV = 1; if (S.overlay.anim === 'gacha') S.overlay.anim = 'clash'; }   // 공개 연출 기본값을 충돌로 (예전 기본값 가챠를 한 번만 바꿈 · ADR 0027)
const E = createEngine({ deck, chars, state: S, hostBans: true, hostOpen: m => picks.list(m) });
const picks = createPicks({ E: () => E, chars, players: () => S.players, onToss: m => { if (S.featured === m.id) igOff(); },
  standOptions: (m, s) => ['주최자', ...S.order.map(P).filter(p => p && p.id !== m.p1 && p.id !== m.p2).map(p => p.name)] });   // 캐릭터 밴 · 운명 지정 · 스탠드 술사 (ADR 0024) · 운명의 화살 (ADR 0026). 동전은 VS 화면에서만 보이므로 던질 때 VS 화면으로
let saveT;
function save() { clearTimeout(saveT); saveT = setTimeout(() => fs.writeFile(STATE_FILE, JSON.stringify(S, null, 2), () => {}), 200); }

// ---------------- 변경 알림 (롱폴링) ----------------
const waiters = { admin: new Set(), overlay: new Set(), player: new Set() };
function touch() {
  autoReveal(); pinFeatured();
  for (const id of S.matchOrder) if (S.matches[id]) picks.check(S.matches[id]);
  S.rev++; for (const set of Object.values(waiters)) for (const w of [...set]) w();
  save(); if (bot) bot.kick();
}
function touchAdmin() { S.rev++; for (const w of [...waiters.admin]) w(); }
function waitFor(set, req, ready, respond) {
  if (ready()) return respond();
  let done = false;
  const fire = () => { if (done) return; done = true; set.delete(fire); clearTimeout(t); respond(); };
  const t = setTimeout(fire, 25000); set.add(fire);
  req.on('close', () => { done = true; set.delete(fire); clearTimeout(t); });
}
// ---------------- 3위 결정전 (ADR 0017) ----------------
// 싱글 토너먼트에서 준결승 패자는 '탈락'이 되므로, 3위 결정전 대진을 만들 때 다시 출전시킨다.
// 준결승 승자가 약탈로 카드를 가져가 카드가 없으면 새 카드를 준다 (공개 전에 다시 확인).
const is3rd = round => /3\s*위|3\s*[·,]\s*4\s*위/.test(String(round || ''));
function prep3rd(names) {
  for (const n of names) {
    const p = E.playerByName(n); if (!p) continue;
    if (p.status !== 'active') { p.status = 'active'; E.log(`${p.name}: 3위 결정전 출전 (준결승 패자)`, p.id); }
  }
}
function cards3rd() {
  for (const id of S.matchOrder) {
    const m = S.matches[id]; if (!m || m.status !== 'waiting' || !is3rd(m.round)) continue;
    for (const pid of [m.p1, m.p2]) { const p = P(pid); if (p && !p.card && !p.pending) { try { E.redraw(p.id, { discardOld: false, how: '3위 결정전 새 카드 (카드가 없어서)' }); } catch (e) { console.log('  ✖ 3위 결정전 카드 지급 실패:', e.message); } } }
  }
}
// 선택이 끝난 대진은 자동 공개 (설정)
function autoReveal() {
  cards3rd();
  if (!S.settings.autoReveal) return;
  for (const id of S.matchOrder) { const m = S.matches[id]; if (m && E.canReveal(m)) { try { E.reveal(m.id); } catch (e) { console.log('  ✖ 자동 공개 실패:', e.message); } } }
}

// ---------------- 보기 ----------------
const P = id => S.players[id];
// 운영 화면 대진 목록: 진행 중인 대진은 경기 순서대로 위에, 끝난 대진은 그 아래 최근 것부터 (ADR 0021)
const liveFirst = list => [...list.filter(m => m.status !== 'done'), ...list.filter(m => m.status === 'done').reverse()];
// 판에서 져서 '유지 / 새 카드' 선택을 기다리는 선수 (ADR 0020)
// 대진마다 몇 판: 기본 설정, 결승(그랜드 파이널 포함)은 따로 고를 수 있음 (ADR 0020)
const isFinalRound = round => /^(결승|그랜드\s*파이널)/.test(String(round || '').trim());
const bestOfFor = m => (S.settings.finalBestOf && isFinalRound(m.round)) ? S.settings.finalBestOf : (S.settings.bestOf || 3);
const needWins = m => Math.ceil(bestOfFor(m) / 2);
// 점수판이 승리 조건에 닿은 쪽 (없으면 null) — 결과 보내기 버튼 (ADR 0025)
const boardWinner = m => (m && S.board && S.board.mid === m.id ? ['p1', 'p2'].find(s => S.board[s] >= needWins(m)) : null) || null;
// 운명의 화살 동전으로 정해진 승자 (없으면 null)
const coinWinner = m => picks.winnerOf(m);
function closeLoserPick(m, why) { const p = loserOf(m); if (p) { p.pending = null; E.log(`${p.name}: 패배 후 선택 닫음 (${why}) — 지금 카드 유지`, p.id); } }
const loserOf = m => [m.p1, m.p2].map(P).find(p => p && p.pending && p.pending.type === 'loserPick' && p.pending.matchId === m.id) || null;
function pendingView(p) {
  if (!p.pending) return null;
  const pd = p.pending;
  if (pd.type === 'afterWin') return { type: 'afterWin', options: pd.options, loot: E.cardView(pd.loot), current: E.cardView(p.card), newCard: E.cardView(pd.newCard), from: P(pd.from) ? P(pd.from).name : '' };
  if (pd.type === 'initialPick') return { type: 'initialPick', options: pd.options.map(E.cardView) };
  if (pd.type === 'adopt') return { type: 'adopt', options: pd.options.map(E.cardView) };
  if (pd.type === 'loserPick') return { type: 'loserPick', keep: pd.keep, options: pd.options.map(E.cardView) };
  return null;
}
function playerRow(p) {
  const m = E.activeMatchOf(p.id);
  return { id: p.id, name: p.name, status: p.status, card: E.cardView(p.card), pending: p.pending ? p.pending.type : null,
    match: m ? { id: m.id, round: m.round, status: m.status, vs: P(m.p1 === p.id ? m.p2 : m.p1).name } : null,
    discord: discordState(p), link: publicBase() ? `${publicBase()}/player.html?p=${p.id}&key=${p.key}` : null, localLink: `/player.html?p=${p.id}&key=${p.key}`,
    cardLog: p.cardLog.slice(-8).map(x => ({ t: x.t, card: E.cardName(x.card), how: x.how })) };
}
function discordState(p) {
  const id = idOf(p.name), d = p.discord || {};
  if (!id) return { state: 'none', text: '명단 미연결' };
  if (d.error) return { state: 'error', text: d.error };
  if (d.channelId) { const n = p.outbox.filter(x => !x.sent).length; return { state: 'ok', text: n ? `전송 대기 ${n}` : '채널 연결됨' }; }
  return { state: 'wait', text: '채널 생성 대기' };
}
function adminView() {
  const counts = {}; deck.cards.forEach(c => { counts[c.tier] = (counts[c.tier] || 0) + 1; });
  return {
    rev: S.rev, tournament: S.tournament, tonamelUrl: S.tonamelUrl, autoSync: S.autoSync, settings: S.settings, lastSync, board: S.board || null,
    tiers: deck.tiers, tierCounts: counts, cards: deck.cards.map(c => ({ id: c.id, name: c.name, tier: c.tier, limited: !!c.limited })),
    players: S.order.map(P).filter(Boolean).map(playerRow),
    matches: liveFirst(S.matchOrder.map(id => S.matches[id]).filter(Boolean).map(m => ({ ...E.matchView(m), side: m.side, blockers: [m.p1, m.p2].map(P).filter(p => p.pending).map(p => p.name), askList: m.status === 'revealed' ? picks.merge(m) : [], loserPending: loserOf(m) ? loserOf(m).name : null, needWins: needWins(m), boardWinner: m.status === 'revealed' ? boardWinner(m) : null, coinWinner: m.status === 'revealed' ? coinWinner(m) : null }))),
    discard: S.discard.map(E.cardView), removed: S.removed.map(E.cardView), featured: S.featured, overlay: S.overlay, breakInfo: breakView(),
    log: S.log.slice(-60).reverse().map(l => ({ t: l.t, text: l.text })),
    discord: { ...bot.status(), config: bot.publicConfig(), roster: S.roster, unmatched: S.order.map(P).filter(p => p && !idOf(p.name)).map(p => p.name) },
    mode: ONLINE ? 'online' : 'local', tunnel, base: publicBase(),
  };
}
// ---------------- 휴식 화면 · 기프티콘 이벤트 (ADR 0015) ----------------
const CLAIM_STEPS = '① 주소로 접속하거나 QR 찍기   ② 로그인   ③ 기프티콘 받기', CLAIM_NOTE = '당첨된 분만 받을 수 있어요';
// mode: 'rest' = 휴식 화면(전체 화면, 지급 안내) · 'gift' = 선물 뽑기 화면(가운데 투명 → OBS 아래의 PlaySquad 화면이 보임, 위에 제목+타이머만)
const BREAK0 = () => ({ on: false, mode: 'rest', until: 0, title: '휴식 시간', msg: '', next: true, event: { on: false, title: '🎁 기프티콘 이벤트', prize: '', how: '', claimOn: false, claimUrl: '', claimSteps: CLAIM_STEPS, claimNote: CLAIM_NOTE } });
if (!S.breakInfo) S.breakInfo = BREAK0();
{ const e0 = BREAK0().event, e = S.breakInfo.event || {}; S.breakInfo = { ...BREAK0(), ...S.breakInfo, event: Object.fromEntries(Object.keys(e0).map(k => [k, e[k] !== undefined ? e[k] : e0[k]])) }; }   // 예전 저장 파일의 추첨 명단 등은 버림
// 휴식 화면에 띄울 다음 경기: 📺 대진이 아직 안 끝났으면 그것, 아니면 결과가 안 난 첫 대진
function nextMatchView() {
  const ok = m => m && m.status !== 'done';
  const m = ok(S.featured && S.matches[S.featured]) ? S.matches[S.featured] : S.matchOrder.map(id => S.matches[id]).find(ok);
  return m ? { round: m.round || '', p1: (P(m.p1) || {}).name || '?', p2: (P(m.p2) || {}).name || '?' } : null;
}
function breakView() {
  const b = S.breakInfo, e = b.event;
  return { on: b.on, mode: b.mode === 'gift' ? 'gift' : 'rest', until: b.until, title: b.title, msg: b.msg, next: b.next ? nextMatchView() : null,
    event: { on: e.on, title: e.title, prize: e.prize, how: e.how, claimOn: e.claimOn && !!e.claimUrl, claimUrl: e.claimUrl, claimSteps: e.claimSteps, claimNote: e.claimNote } };
}
function overlayView() {
  const m = S.featured && S.matches[S.featured];
  const b = S.board && m && S.board.mid === m.id ? S.board : { p1: 0, p2: 0 };   // 경기 중 점수판: 운영자가 +/-로 맞추는 이번 대진 점수 (토나멜과 별개)
  return { rev: S.rev, tournament: S.tournament, overlay: S.overlay, match: m ? E.matchView(m) : null, ingame: !!(S.overlay && S.overlay.ingame), sideSwap: !!(S.overlay && S.overlay.sideSwap), board: m ? { title: S.tournament, p1: b.p1, p2: b.p2 } : null, ...skins.view(), breakInfo: breakView(), champion: championView(m) };
}
// 우승 화면: 📺 대진이 결승이고 결과가 났을 때 (결과를 4초 보여 준 뒤 · ADR 0027). 3위는 3위 결정전 결과가 있으면
function championView(m) {
  if (!m || m.status !== 'done' || !m.winner || !isFinalRound(m.round) || S.overlay.champ === false || S.overlay.mode === 'hidden') return null;
  const lose = m.winner === 'p1' ? 'p2' : 'p1', t = S.matchOrder.map(id => S.matches[id]).find(x => x && x.status === 'done' && x.winner && is3rd(x.round));
  return { name: P(m[m.winner]).name, card: E.cardView(m.eff && m.eff[m.winner]), runnerUp: P(m[lose]).name, third: t ? P(t[t.winner]).name : null, title: S.tournament, at: m.doneAt || 0, used: E.usedCards(m[m.winner], m.eff && m.eff[m.winner]) };
}
function playerView(p) {
  const m = E.activeMatchOf(p.id) || S.matchOrder.map(id => S.matches[id]).filter(x => x && (x.p1 === p.id || x.p2 === p.id)).pop();
  return { rev: S.rev, tournament: S.tournament, me: { id: p.id, name: p.name, status: p.status, card: E.cardView(p.card) },
    pending: pendingView(p), match: m ? { ...E.matchView(m, p.id), mySide: m.p1 === p.id ? 'p1' : 'p2', myAsks: m.status === 'revealed' ? picks.merge(m).filter(a => a.side === (m.p1 === p.id ? 'p1' : 'p2')) : [] } : null,
    foresight: p.card === 'foresight' ? foresightFor(p) : null,
    history: p.cardLog.slice(-10).reverse().map(x => ({ t: x.t, card: E.cardName(x.card), how: x.how })) };
}
function foresightFor(p) {
  const m = E.activeMatchOf(p.id); if (!m || m.status !== 'waiting') return null;
  const op = P(m.p1 === p.id ? m.p2 : m.p1); return { opponent: op.name, card: E.cardView(op.card) };
}

// ---------------- 운영자 동작 ----------------
let ingameTimer = null;
// 게임 중 화면 끄기 (VS 화면으로) — 방송 대진이 바뀌거나 결과가 났을 때
function igOff() { if (S.overlay) { S.overlay.ingame = false; S.overlay.ingameUntil = 0; } clearTimeout(ingameTimer); }
if (S.overlay && S.overlay.ingameUntil) {   // 서버를 다시 켰을 때 남은 자동 숨김 시간 복구
  const left = S.overlay.ingameUntil - Date.now();
  if (left <= 0) { S.overlay.ingame = false; S.overlay.ingameUntil = 0; }
  else ingameTimer = setTimeout(() => { S.overlay.ingame = false; S.overlay.ingameUntil = 0; touch(); }, left);
}
const adminOps = {
  // 휴식: 시간은 주최가 정함 (분). 끝나도 저절로 꺼지지 않고 "곧 시작" 안내만 — 끄는 건 주최
  breakStart({ minutes, title, msg, next }) {
    const min = Math.max(0, Math.min(180, Number(minutes) || 0)), b = S.breakInfo;
    b.on = true; b.mode = 'rest'; b.until = min ? Date.now() + min * 60000 : 0;
    if (title !== undefined) b.title = String(title).slice(0, 40) || '휴식 시간';
    if (msg !== undefined) b.msg = String(msg).slice(0, 120);
    if (next !== undefined) b.next = !!next;
    E.log(`휴식 시작${min ? ` (${min}분)` : ''}`);
  },
  breakAdd({ minutes }) { const b = S.breakInfo; if (!b.on) throw new Error('휴식 중이 아닙니다.'); b.until = Math.max(Date.now(), b.until || Date.now()) + (Number(minutes) || 0) * 60000; if (b.until <= Date.now()) b.until = Date.now() + 1000; },
  breakEnd() { S.breakInfo.on = false; S.breakInfo.mode = 'rest'; S.breakInfo.until = 0; S.breakInfo.event.claimOn = false; E.log('휴식 끝'); },   // 받는 법 띠는 다음 이벤트를 위해 내림 (주소는 남겨 둠)
  // 휴식 화면 ↔ 선물 뽑기 화면 (타이머는 그대로 이어짐)
  breakMode({ mode }) { const b = S.breakInfo; if (!b.on) throw new Error('휴식 중일 때만 바꿀 수 있습니다. 먼저 휴식을 시작하세요.'); b.mode = mode === 'gift' ? 'gift' : 'rest'; },
  breakText({ title, msg, next }) { const b = S.breakInfo; if (title !== undefined) b.title = String(title).slice(0, 40) || '휴식 시간'; if (msg !== undefined) b.msg = String(msg).slice(0, 120); if (next !== undefined) b.next = !!next; },
  // 기프티콘 이벤트: 지급 · 추첨은 PlaySquad 역조공으로 하고, 휴식 화면에는 안내만 띄움 (ADR 0015)
  eventSet({ on, title, prize, how, claimOn, claimUrl, claimSteps, claimNote }) {
    const e = S.breakInfo.event;
    if (claimUrl !== undefined) {   // PlaySquad가 추첨 뒤 만들어 주는 받기 주소 (예: https://pls.gg/g/555). 이벤트 하나에 주소 하나
      let u = String(claimUrl).trim();
      if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
      if (u) { let ok = false; try { const x = new URL(u); ok = /^https?:$/.test(x.protocol) && x.hostname.includes('.'); } catch {} if (!ok || u.length > 200) throw new Error('주소 형식이 아닙니다. 예) https://pls.gg/g/555'); }
      e.claimUrl = u; if (!u) e.claimOn = false;
    }
    if (claimOn !== undefined) { if (claimOn && !e.claimUrl) throw new Error('먼저 받기 주소를 넣어 주세요.'); e.claimOn = !!claimOn; }
    if (claimSteps !== undefined) e.claimSteps = String(claimSteps).slice(0, 120) || CLAIM_STEPS;
    if (claimNote !== undefined) e.claimNote = String(claimNote).slice(0, 80);
    if (on !== undefined) e.on = !!on;
    if (title !== undefined) e.title = String(title).slice(0, 40);
    if (prize !== undefined) e.prize = String(prize).slice(0, 80);
    if (how !== undefined) e.how = String(how).slice(0, 300);
  },
  boardSkin({ id }) { skins.select(id); },   // 게임 중 점수판 스킨 고르기
  boardAnim({ anim }) { skins.setAnim(anim); },   // 점수판 등장 애니메이션
  boardReplay() { skins.replay(); },   // [▶ 미리보기]
  setTournament({ name }) { S.tournament = String(name || '').slice(0, 80) || S.tournament; },
  setSettings(p) {
    const s = { ...S.settings };
    if (p.probs) { const pr = {}; for (const t of Object.keys(deck.tiers)) pr[t] = Math.max(0, Number(p.probs[t]) || 0); if (!Object.values(pr).some(v => v > 0)) throw new Error('확률이 모두 0입니다.'); s.probs = pr; }
    for (const k of ['eliminatedToDiscard', 'autoReveal', 'doubleElim']) if (p[k] !== undefined) s[k] = !!p[k];
    if (p.initialChoices !== undefined) s.initialChoices = Math.max(1, Math.min(5, Math.round(Number(p.initialChoices) || 3)));
    if (p.loserPick !== undefined) s.loserPick = !!p.loserPick;
    if (p.bestOf !== undefined) { const b = Math.round(Number(p.bestOf)); if (![1, 3, 5].includes(b)) throw new Error('몇 판 승부는 1 · 3 · 5 중에서 골라 주세요.'); s.bestOf = b; }
    if (p.finalBestOf !== undefined) { const b = Math.round(Number(p.finalBestOf)); if (![0, 1, 3, 5].includes(b)) throw new Error('결승 몇 판 승부는 1 · 3 · 5 중에서 골라 주세요.'); s.finalBestOf = b; }   // 0 = 기본과 같음
    S.settings = s;
  },
  addPlayers({ text }) {
    const names = String(text || '').split(/\r?\n|,/).map(x => x.trim()).filter(Boolean);
    names.forEach(n => E.ensurePlayer(n)); return names.length;
  },
  removePlayer({ pid }) { E.removePlayer(pid); },
  renamePlayer({ pid, name }) { const p = P(pid); if (!p) throw new Error('선수 없음'); const n = String(name || '').trim(); if (!n) throw new Error('이름을 입력하세요.'); if (E.playerByName(n) && E.playerByName(n).id !== pid) throw new Error('같은 이름의 선수가 있습니다.'); E.log(`이름 변경: ${p.name} → ${n}`, pid); p.name = n; },
  setStatus({ pid, status }) { const p = P(pid); if (!p) throw new Error('선수 없음'); if (!['active', 'eliminated'].includes(status)) throw new Error('상태 오류'); p.status = status; E.log(`${p.name}: ${status === 'active' ? '복귀' : '탈락 처리'}`, pid); },
  assignAll() { const n = E.assignAll(); if (!n) throw new Error('새로 후보를 보낼 선수가 없습니다 (모두 카드가 있거나 고르는 중).'); return n; },
  redraw({ pid, discardOld }) { E.redraw(pid, { discardOld: discardOld !== false, how: '운영자 새로 뽑기' }); },
  assign({ pid, card, discardOld }) { E.assign(pid, card || null, { discardOld: !!discardOld }); },
  rotateKey({ pid }) { const p = P(pid); if (!p) throw new Error('선수 없음'); p.key = E.rkey(); E.log(`${p.name}: 개인 링크 재발급`, pid); E.notify(pid, 'link', {}); },
  resolve({ pid, choice }) { E.resolvePending(pid, choice); },
  // 공개 후 입력 (봉인술 기술명 · 거울 캐릭터 · 금태양 · 스핑크스 · 해제) — 선수가 못 하면 운영자가 대신
  ask({ mid, id, value }) { const m = S.matches[mid]; if (picks.owns(id)) picks.answer(m, id, value, value === '__random' ? '랜덤' : '운영자 입력'); else E.answerAsk(mid, id, value, '운영자 입력'); },
  skipAsks({ mid }) { picks.skip(S.matches[mid]); E.skipAsks(mid, '운영자: 공개 후 입력을 건너뜀'); },
  pasteMatches({ text }) {
    let n = 0; const errs = [];
    for (const line of String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
      const m = line.match(/^(?:(.+?)[:|]\s*)?(.+?)\s+(?:vs\.?|VS|대)\s+(.+)$/);
      if (!m) { errs.push(line); continue; }
      try { if (is3rd(m[1])) prep3rd([m[2].trim(), m[3].trim()]); E.createMatch({ round: (m[1] || '').trim(), p1: m[2].trim(), p2: m[3].trim() }); n++; } catch (e) { errs.push(`${line} (${e.message})`); }
    }
    if (errs.length && !n) throw new Error('읽지 못한 줄: ' + errs.join(' / '));
    return { added: n, errors: errs };
  },
  deleteMatch({ mid }) { const m = S.matches[mid]; if (!m) return; if (m.status === 'done') throw new Error('결과가 입력된 대진은 삭제하지 않습니다 (기록 보존).'); delete S.matches[mid]; S.matchOrder = S.matchOrder.filter(x => x !== mid); if (S.featured === mid) S.featured = null; if (S.featPick === mid) S.featPick = null; E.log(`대진 삭제: ${m.round}`); },
  reveal({ mid, force }) { E.reveal(mid, { force: !!force }); },
  winner({ mid, side }) { const m = S.matches[mid]; if (m) closeLoserPick(m, '대진 결과 입력'); if (m && S.board && S.board.mid === mid && S.board.p1 + S.board.p2 > 0) m.resultScore = { p1: S.board.p1, p2: S.board.p2 }; E.setWinner(mid, side); if (S.featured === mid) igOff(); },   // 결과가 나면 VS 화면(결과)으로
  undoWinner({ mid }) { E.undoWinner(mid); if (S.matches[mid]) delete S.matches[mid].resultScore; },
  standSet({ mid, side, name }) { picks.setStand(S.matches[mid], side, name, '운영자가 정함'); },   // 스탠드 술사: 대신할 사람 바꾸기
  gm({ mid, action, side, arg }) { E.gmAction(mid, action, side || null, arg); if (action === 'coin' && S.featured === mid) igOff(); },
  // 경기 중 점수판 점수 (+1/-1). 대진이 바뀌면 0:0부터
  boardScore({ side, d }) {
    const m = S.featured && S.matches[S.featured]; if (!m) throw new Error('📺 방송 중인 대진이 없어요.'); if (!['p1', 'p2'].includes(side)) throw new Error('잘못된 요청');
    if (!S.board || S.board.mid !== m.id) S.board = { mid: m.id, p1: 0, p2: 0 };
    const up = Number(d) > 0, ls = side === 'p1' ? 'p2' : 'p1';
    if (up && boardWinner(m)) throw new Error(`이미 ${needWins(m)}승으로 끝난 대진이에요. "결과 보내기"를 누르거나, 잘못 눌렀으면 −로 고쳐 주세요.`);
    if (up) { const lp = loserOf(m); if (lp) throw new Error(`${lp.name} 님의 패배 후 선택(유지 / 새 카드)을 먼저 마쳐 주세요. 안 되면 "자동 유지".`); }
    const pts = up && m.status === 'revealed' && m.eff && m.eff[side] === 'gambler' ? 2 : 1;   // 도박사: 이기면 한 게임을 2승으로 침 (승리 조건은 넘지 않음)
    S.board[side] = up ? Math.min(Math.max(needWins(m), S.board[side]), S.board[side] + pts) : Math.max(0, S.board[side] - 1);
    if (pts > 1) E.log(`🎲 도박사: ${P(m[side]).name} 승리를 2승으로 침`);
    if (up) {
      if (!boardWinner(m)) E.rerollRandomChar(m.id, `점수 ${S.board.p1}:${S.board.p2}`);   // 점수가 오르면(새 게임) 운명의 장난 다시 뽑기
      // 판에서 진 쪽: 다음 판 전에 지금 카드 유지 / 새 카드 2장 중 하나 (대진이 끝나는 판이면 묻지 않음) — ADR 0020
      if (S.settings.loserPick !== false && !boardWinner(m) && m.status === 'revealed') { try { E.offerLoserPick(m.id, ls); } catch (e) { E.log(`패배 후 선택을 열지 못함: ${e.message}`); } }
    } else closeLoserPick(m, '점수 되돌림');   // 점수를 내리면 그 판 때문에 열린 선택은 닫음 (지금 카드 유지)
  },
  boardFinish({ mid }) { const m = S.matches[mid], w = coinWinner(m) || boardWinner(m); if (!w) throw new Error('점수판이 아직 승리 조건에 닿지 않았어요.'); adminOps.winner({ mid, side: w }); },   // 점수판 점수 그대로 결과 확정
  loserAuto() { const m = S.featured && S.matches[S.featured]; const p = m && loserOf(m); if (!p) throw new Error('패배 후 선택을 기다리는 선수가 없어요.'); E.resolvePending(p.id, 'auto'); },   // 지금 카드 유지로 처리
  boardReset() { const m = S.featured && S.matches[S.featured]; S.board = m ? { mid: m.id, p1: 0, p2: 0 } : null; },
  sideSwap() { S.overlay = { ...S.overlay, sideSwap: !(S.overlay && S.overlay.sideSwap) }; },   // 경기 중 표시 좌우 바꾸기 (철권에서 왼쪽 선수가 2P일 때)
  feature({ mid }) {
    if (mid && !S.matches[mid]) throw new Error('대진 없음');
    const changed = (mid || null) !== S.featured; if (changed) igOff();
    // 이미 공개된 대진을 방송에 올리면 공개 직후 연출(모방 · 강제 리롤 · 주사위 · 룰렛)을 처음부터 (연출은 '공개 25초 안'에만 나오므로 다시 재생으로 틀어 줌) — ADR 0021
    if (changed && mid && S.matches[mid].status === 'revealed') S.overlay = { ...S.overlay, replayAt: Date.now() };
    S.featured = S.featPick = mid || null;
  },   // 방송 대진을 바꾸면 VS 화면부터
  setOverlay(p) {
    const o = { ...S.overlay };
    if (p.mode) { if (!['match', 'hidden'].includes(p.mode)) throw new Error('표시 모드 오류'); o.mode = p.mode; }
    if (p.showEffect !== undefined) o.showEffect = !!p.showEffect;
    if (p.champ !== undefined) o.champ = !!p.champ;   // 우승 화면 쓰기
    if (p.sound !== undefined) o.sound = !!p.sound;
    if (p.volume !== undefined) o.volume = Math.max(0, Math.min(1, Number(p.volume) || 0));
    if (p.ingameAuto !== undefined) o.ingameAuto = Math.max(0, Math.min(600, Math.round(Number(p.ingameAuto) || 0)));
    if (p.ingame !== undefined) {
      o.ingame = !!p.ingame; clearTimeout(ingameTimer); o.ingameUntil = 0;
      // 자동 숨김: 보이기를 누른 뒤 N초가 지나면 숨김 (0초 = 계속 표시)
      const sec = p.ingame && p.seconds !== undefined ? Number(p.seconds) || 0 : 0;   // 자동 숨김은 쓰지 않음 (게임 중 화면이 VS 화면과 한 소스라, 숨기면 VS로 돌아가 버림)
      if (sec > 0) { o.ingameUntil = Date.now() + sec * 1000; ingameTimer = setTimeout(() => { S.overlay.ingame = false; S.overlay.ingameUntil = 0; touch(); }, sec * 1000); }
    }
    if (p.anim) { if (!['gacha', 'clash', 'flip'].includes(p.anim)) throw new Error('연출 종류 오류'); o.anim = p.anim; }
    if (p.replay) o.replayAt = Date.now();
    S.overlay = o;
  },
  takeFromDiscard({ index }) { const i = Number(index); if (!(i >= 0 && i < S.discard.length)) throw new Error('카드 없음'); E.log(`버림 더미에서 제거: ${E.cardName(S.discard[i])}`); S.discard.splice(i, 1); },
  setAutoSync({ on }) { S.autoSync = !!on; scheduleSync(); },
  resetAll({ confirm }) {
    if (confirm !== '초기화') throw new Error('확인 문구가 맞지 않습니다.');
    for (const p of Object.values(S.players)) if (p.discord && p.discord.channelId) S.discordTrash.push(p.discord.channelId);
    const keep = { tournament: S.tournament, tonamelUrl: S.tonamelUrl, settings: S.settings, roster: S.roster, discordTrash: S.discordTrash, breakInfo: S.breakInfo || BREAK0() };
    for (const k of Object.keys(S)) delete S[k];
    Object.assign(S, defaultState(), keep); E.log('대회 초기화');
  },
};

// ---------------- Tonamel 동기화 ----------------
let lastSync = null, syncTimer = null, syncing = false;
async function syncTonamel(url) {
  if (syncing) throw new Error('이미 가져오는 중입니다.');
  syncing = true;
  try {
    const u = String(url || S.tonamelUrl || '').trim(); if (!u) throw new Error('Tonamel 대회 주소를 입력하세요.');
    let t;
    try { t = await fetchTonamel(u); }
    catch (e) { throw new Error(/fetch failed|ENOTFOUND|ECONN|ETIMEDOUT/i.test(String((e.cause && e.cause.code) || e.message)) ? 'Tonamel에 연결할 수 없습니다. 인터넷 연결을 확인하세요.' : e.message); }
    S.tonamelUrl = u; S.settings.doubleElim = t.style === 'DOUBLE_ELIMINATION';
    const res = { title: t.title, style: t.style, newPlayers: 0, newMatches: 0, results: 0, skipped: [] };
    // 참가자: 대진표에 이름이 나온 모든 선수
    for (const m of t.matches) for (const n of [m.p1, m.p2]) if (n && !E.playerByName(n)) { E.ensurePlayer(n); res.newPlayers++; }
    const byTid = id => Object.values(S.matches).find(x => x.tonamelId === id);
    // 결과 먼저 반영 (끝난 경기의 승자 → 승리 후 선택)
    for (const m of t.matches.filter(x => x.winner)) {
      const mine = byTid(m.id); if (!mine || mine.status === 'done') continue;
      const side = normName(P(mine.p1).name) === normName(m[m.winner]) ? 'p1' : normName(P(mine.p2).name) === normName(m[m.winner]) ? 'p2' : null;
      if (!side) continue;
      if (S.board && S.board.mid === mine.id && S.board.p1 + S.board.p2 > 0) mine.resultScore = { p1: S.board.p1, p2: S.board.p2 };   // 점수는 프로그램 ③ 점수판에서만 (토나멜 입력용 글이라 토나멜 점수는 안 씀)
      try { closeLoserPick(mine, 'Tonamel 결과'); E.setWinner(mine.id, side); if (S.featured === mine.id) igOff(); res.results++;
        for (const x of S.announce) if (x.type === 'result' && x.data && x.data.matchId === mine.id) x.sent = true;   // 이미 토나멜에 있는 결과라 #경기결과에 다시 안 올림 (ADR 0016)
      } catch (e) { res.skipped.push(`${m.roundName} 결과: ${e.message}`); }
    }
    // 새로 확정된 대진
    // 경기 순서대로 (Tonamel은 1-4 → 1-1처럼 거꾸로 줄 때가 있음): 승자조 → 패자조, 회전, 경기 번호 — ADR 0021
    const num = c => String(c || '').match(/\d+/g) ? String(c).match(/\d+/g).map(Number) : [];
    const cmp = (a, b) => (a.side === 'LOSERS') - (b.side === 'LOSERS') || (a.round || 0) - (b.round || 0) || (() => { const x = num(a.code), y = num(b.code); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; })();
    for (const m of [...t.playable].sort(cmp)) {
      if (byTid(m.id)) continue;
      try { if (is3rd(m.roundName)) prep3rd([m.p1, m.p2]); E.createMatch({ round: `${m.roundName} #${m.code}`, p1: m.p1, p2: m.p2, tonamelId: m.id, side: m.side }); res.newMatches++; }
      catch (e) { res.skipped.push(`${m.roundName} ${m.p1} vs ${m.p2}: ${e.message}`); }
    }
    lastSync = { at: Date.now(), ...res, error: null };
    if (res.newPlayers || res.newMatches || res.results) E.log(`Tonamel 동기화: 선수 +${res.newPlayers}, 대진 +${res.newMatches}, 결과 ${res.results}`);
    touch();
    return res;
  } catch (e) { lastSync = { at: Date.now(), error: e.message }; touchAdmin(); throw e; }
  finally { syncing = false; }
}
function scheduleSync() {
  clearInterval(syncTimer); syncTimer = null;
  if (S.autoSync) syncTimer = setInterval(() => { if (S.tonamelUrl) syncTonamel().catch(e => console.log('  ✖ Tonamel 자동 동기화 실패:', e.message)); }, 60000);
}

// ---------------- 선수 개인 화면 동작 ----------------
const playerOps = {
  choose(p, { choice }) { E.resolvePending(p.id, choice); },
  ask(p, { id, value }) { const m = E.activeMatchOf(p.id); if (!m) throw new Error('진행 중인 대진이 없습니다.'); const side = m.p1 === p.id ? 'p1' : 'p2'; const a = picks.merge(m).find(x => x.id === id); if (!a || a.side !== side || value === '__random') throw new Error('지금 입력할 차례가 아닙니다.'); if (picks.owns(id)) picks.answer(m, id, value, '본인 입력'); else E.answerAsk(m.id, id, value, '본인 입력'); },
  dice(p) { const m = E.activeMatchOf(p.id); if (!m) throw new Error('진행 중인 대진이 없습니다.'); const side = m.p1 === p.id ? 'p1' : 'p2'; if (m.eff && m.eff[side] !== 'throw-immune') throw new Error('잡기 면역 카드가 있을 때만 굴릴 수 있습니다.'); E.gmAction(m.id, 'dice', side, 5); },
};

// ---------------- 보안 (밴픽 프로그램과 같은 방식) ----------------
const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];
const PROXY_HEADERS = ['x-forwarded-for', 'x-forwarded-host', 'forwarded', 'x-real-ip', 'cf-connecting-ip', 'cf-ray', 'cdn-loop', 'true-client-ip'];
const viaProxy = req => PROXY_HEADERS.some(h => req.headers[h] !== undefined);
const hostName = req => String(req.headers.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
const isAdmin = req => LOOPBACK.includes(req.socket.remoteAddress) && !viaProxy(req) && LOCAL_HOSTS.includes(hostName(req));
const sameOrigin = req => { if (req.headers['x-ar'] !== '1') return false; const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === req.headers.host; } catch { return false; } };
const keyEq = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
function authPlayer(pid, key) { const p = S.players[String(pid || '')]; return p && keyEq(String(key || ''), p.key) ? p : null; }
const clientIP = req => String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const bad = new Map();
const limited = req => { const b = bad.get(clientIP(req)); return b && b.until > Date.now() && b.n >= 30; };
function fail(req) { const ip = clientIP(req), now = Date.now(); const b = bad.get(ip) && bad.get(ip).until > now ? bad.get(ip) : { n: 0, until: now + 600000 }; b.n++; bad.set(ip, b); }

// ---------------- Cloudflare 터널 (ADR 0018) ----------------
// 무료 임시 터널은 가동 보장이 없어 대회 중에 끊길 수 있다. 끊기면 알아서 다시 열고(새 주소),
// 선수 채널에 "새 주소 받기" 안내를 보낸다. 디스코드 버튼 진행은 터널과 상관없이 계속된다.
// 고정 터널 (ADR 0019): .env 에 CF_TUNNEL_TOKEN + AR_PUBLIC_URL 이 있으면 내 도메인 주소로, 없으면 무료 임시 터널로.
// 토큰은 비밀번호와 같다 — 명령줄이 아니라 환경 변수(TUNNEL_TOKEN)로만 넘기고, 화면 · 로그에 찍지 않는다.
const FIXED_TOKEN = (process.env.CF_TUNNEL_TOKEN || '').trim();
const FIXED_URL = (() => { const u = (process.env.AR_PUBLIC_URL || '').trim().replace(/\/+$/, ''); if (!u) return ''; try { const x = new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u); return x.protocol === 'https:' && !x.pathname.replace(/\/$/, '') ? x.origin : 'bad'; } catch { return 'bad'; } })();
const FIXED = !!FIXED_TOKEN;
const tunnel = { status: ONLINE ? 'starting' : 'off', url: null, message: '', restarts: 0, fixed: FIXED };
let tunnelProc = null, tunnelStopping = false, tunnelUpAt = 0, tunnelFails = 0, lastUrl = null, noticedUrl = null, noticeTimer = null;
const RETRY = [3, 10, 30, 60];   // 다시 열기 전 기다리는 초
function startTunnel() {
  const cands = [path.join(ROOT, 'cloudflared.exe'), path.join(ROOT, 'cloudflared'),
    path.join(ROOT, '..', 'Tekken_banpick', 'tekken8-banpick', 'cloudflared.exe'), path.join(ROOT, '..', 'Tekken_banpick', 'tekken8-banpick-rooms', 'cloudflared.exe'), 'cloudflared'];
  if (FIXED && (!FIXED_URL || FIXED_URL === 'bad')) { tunnel.status = 'error'; tunnel.message = '.env의 AR_PUBLIC_URL에 고정 주소를 넣어 주세요 (예: https://ar.내도메인.com).'; console.log('  ✖ ' + tunnel.message); touch(); return; }
  const next = i => {
    const b = cands[i];
    if (!b) { tunnel.status = 'error'; tunnel.message = 'cloudflared 프로그램을 찾을 수 없습니다. README의 "온라인" 항목을 참고하세요.'; console.log('  ✖ ' + tunnel.message); touch(); return; }
    if (b.includes(path.sep) && !fs.existsSync(b)) return next(i + 1);
    // 연결 방식: 기본 http2(TCP). cloudflared 기본값인 QUIC(UDP)은 일부 Windows PC · 네트워크에서
    // "wsasendto: … lacked sufficient buffer space" 오류로 끊긴다 (ADR 0018). .env 의 AR_TUNNEL_PROTOCOL=quic 으로 되돌릴 수 있음.
    const proto = /^(quic|http2|auto)$/i.test(process.env.AR_TUNNEL_PROTOCOL || '') ? process.env.AR_TUNNEL_PROTOCOL.toLowerCase() : 'http2';
    const pr = FIXED
      ? spawn(b, ['tunnel', '--no-autoupdate', '--protocol', proto, 'run'], { windowsHide: true, env: { ...process.env, TUNNEL_TOKEN: FIXED_TOKEN } })
      : spawn(b, ['tunnel', '--no-autoupdate', '--protocol', proto, '--url', `http://127.0.0.1:${PORT}`], { windowsHide: true });
    let started = false, registered = false, seen = null, errs = [];
    // 1분이 지나도 주소를 못 받으면 다시 시도 (Cloudflare 무료 터널 서비스가 잠깐 안 될 때가 있음)
    const giveUp = setTimeout(() => { if (tunnelProc === pr && !seen && !registered) { console.log('  ⚠ 1분 동안 온라인 주소를 받지 못해 cloudflared를 다시 켭니다.'); try { pr.kill(); } catch {} } }, 60000);
    pr.on('exit', () => clearTimeout(giveUp));
    pr.on('error', e => { if (!started && e.code === 'ENOENT') next(i + 1); else { tunnel.status = 'error'; tunnel.message = e.message; touch(); } });
    const onData = d => {
      started = true; const t = String(d);
      // cloudflared가 주소를 못 받는 이유를 운영 화면 · 검은 창에 보여 줌 (ERR 줄만, 토큰이 들어갈 수 있는 줄은 숨김)
      for (const line of t.split(/\r?\n/)) {
        if (!/\bERR\b|failed|error/i.test(line) || /token/i.test(line) || /context canceled|ended abruptly/i.test(line)) continue;   // 브라우저가 요청 도중 닫힌 것 — 정상
        const msg = line.replace(/^\S+\s+(ERR|WRN|INF)\s+/, '').trim().slice(0, 200);
        if (msg && !errs.includes(msg)) { errs.push(msg); errs = errs.slice(-2); console.log('  ⚠ cloudflared: ' + msg); if (!tunnel.url) { tunnel.message = 'cloudflared: ' + errs.join(' / '); touch(); } }
      }
      if (FIXED) { if (/Registered tunnel connection/i.test(t)) { registered = true; if (tunnel.url !== FIXED_URL) tunnelUp(FIXED_URL); } return; }
      const m = t.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/); if (m && tunnel.url !== m[0] && seen !== m[0]) { seen = m[0]; tunnelFound(m[0], pr); }
    };
    pr.stdout.on('data', onData); pr.stderr.on('data', onData);
    pr.on('exit', code => {
      if (tunnelProc !== pr) return;
      tunnelProc = null; tunnel.url = null;
      if (tunnelStopping || !started) { if (!started && !tunnelStopping) { tunnel.status = 'error'; tunnel.message = `cloudflared가 바로 종료되었습니다 (코드 ${code}).`; touch(); } return; }
      if (tunnelUpAt && Date.now() - tunnelUpAt > 120000) tunnel.restarts = 0;   // 한동안 잘 버텼으면 대기 시간 처음부터
      const wait = RETRY[Math.min(tunnel.restarts, RETRY.length - 1)]; tunnel.restarts++;
      tunnel.status = 'restarting';
      tunnel.message = FIXED && !registered
        ? `고정 터널에 연결하지 못했어요. .env의 CF_TUNNEL_TOKEN과 인터넷을 확인하세요 — ${wait}초 뒤 다시 시도합니다.`
        : `터널이 끊겨서 ${wait}초 뒤 다시 엽니다 (${tunnel.restarts}번째). 디스코드 버튼 진행은 그대로 됩니다.`;
      console.log('  ⚠ ' + tunnel.message); touch();
      setTimeout(() => { if (!tunnelStopping) { tunnel.status = 'starting'; touch(); startTunnel(); } }, wait * 1000);
    });
    tunnelProc = pr;
  };
  next(0);
}
// 공용 DNS(1.1.1.1 · 8.8.8.8)로 주소가 인터넷에 퍼졌는지 확인 (ADR 0018).
// 'yes' 퍼짐 · 'no' 없는 주소(NXDOMAIN) · 'unknown' 공용 DNS에 못 물어봄(막힌 네트워크 등) — 이 PC의 DNS 기억(캐시)과 상관없이 판단한다.
const pubDNS = new dnsp.Resolver({ timeout: 4000, tries: 2 }); pubDNS.setServers(['1.1.1.1', '8.8.8.8']);
async function publicDNS(host) {
  const ask = async h => { try { const a = await pubDNS.resolve4(h); return a.length ? 'yes' : 'no'; } catch (e) { return e.code === 'ENOTFOUND' || e.code === 'ENODATA' ? 'no' : 'unknown'; } };
  const r = await ask(host);
  if (r !== 'no') return r;
  // 공용 DNS를 막거나 가로채는 네트워크에서는 멀쩡한 주소도 "없음"이 나온다 → 잘 알려진 주소로 한 번 확인
  return (await ask('cloudflare.com')) === 'yes' ? 'no' : 'unknown';
}
// 임시 터널의 새 주소는 몇십 초 뒤에야 인터넷에 퍼진다. 그 전에 링크를 열면 선수 PC · 통신사에 "없는 주소"로 한동안 기억돼
// 안 열리므로(DNS_PROBE_FINISHED_NXDOMAIN), 퍼진 걸 확인한 뒤에 링크를 나눠 준다 (최대 90초 기다림).
async function tunnelFound(url, pr) {
  if (FIXED) return tunnelUp(url);
  tunnel.status = 'starting'; tunnel.message = '새 주소가 인터넷에 퍼지기를 기다리는 중… (보통 10~40초)'; touch();
  const host = new URL(url).hostname, until = Date.now() + 90000;
  while (Date.now() < until) {
    if (tunnelProc !== pr) return;   // 그사이 터널이 다시 열림
    const r = await publicDNS(host);
    if (r !== 'no') break;           // 퍼졌거나, 확인할 수 없으면 그냥 진행
    await new Promise(res => setTimeout(res, 3000));
  }
  if (tunnelProc === pr) tunnelUp(url);
}
function tunnelUp(url) {
  tunnel.url = url; tunnel.status = 'up'; tunnel.message = ''; tunnelUpAt = Date.now(); tunnelFails = 0;
  console.log(FIXED ? `  ✔ 고정 주소 연결: ${url}` : `  ✔ 온라인 주소 발급: ${url}`);
  if (lastUrl && lastUrl !== url) {   // 주소가 바뀜 → 20초 버틴 주소만 남아 있는 선수에게 안내 (연달아 끊기면 마지막 주소 하나만)
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      if (tunnel.url !== url || noticedUrl === url) return;
      noticedUrl = url;
      S.order.map(P).filter(p => p && p.status !== 'eliminated').forEach(p => E.notify(p.id, 'newLink', {}));
      E.log('온라인 주소가 바뀌어 선수 채널에 새 주소 안내를 보냄'); touch();
    }, 20000);
  }
  lastUrl = url; touch();
}
// 프로세스는 살아 있는데 주소가 안 열리는 경우: 1분마다 자기 주소로 확인, 3번 연속 실패하면 터널을 다시 연다
setInterval(async () => {
  if (!ONLINE || !tunnel.url || !tunnelProc || Date.now() - tunnelUpAt < 60000) return;
  // 판단은 공용 DNS 기준: 이 PC의 DNS가 "없는 주소"를 기억하고 있어도 멀쩡한 터널을 다시 열지 않는다
  let ok = null;
  if (!FIXED && await publicDNS(new URL(tunnel.url).hostname) === 'no') ok = false;   // 인터넷에서 주소가 사라짐
  else {
    try { const r = await fetch(tunnel.url + '/favicon.ico', { signal: AbortSignal.timeout(15000), cache: 'no-store' }); ok = r.status < 500; }   // 530 등 = 터널 죽음
    catch (e) { const c = e && e.cause && e.cause.code; if (c !== 'ENOTFOUND' && c !== 'EAI_AGAIN') ok = false; }   // 이 PC의 DNS 문제면 판단 보류
  }
  if (ok === null) return;
  tunnelFails = ok ? 0 : tunnelFails + 1;
  if (tunnelFails >= 3) { console.log('  ⚠ 온라인 주소가 3분째 열리지 않아 터널을 다시 엽니다.'); tunnelFails = 0; try { tunnelProc.kill(); } catch {} }
}, 60000).unref();
const stopTunnel = () => { tunnelStopping = true; try { tunnelProc && tunnelProc.kill(); } catch {} };
process.on('exit', stopTunnel);
['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(s => process.on(s, () => { stopTunnel(); process.exit(0); }));
const publicBase = () => tunnel.url || null;

// ---------------- HTTP ----------------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const json = (res, code, obj) => { if (res.writableEnded) return; res.writeHead(code, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const readBody = req => new Promise((ok, no) => { let b = ''; req.on('data', c => { b += c; if (b.length > 2e6) req.destroy(); }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { no(new Error('잘못된 요청')); } }); });
const REMOTE_FILES = new Set(['/player.html', '/common.js', '/asks-ui.js', '/style.css', '/favicon.ico']);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), Pn = url.pathname;
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
  const admin = isAdmin(req);
  if (!admin) {
    if (!(ONLINE && viaProxy(req))) { res.writeHead(403); return res.end('Forbidden'); }
    if (!REMOTE_FILES.has(Pn) && !Pn.startsWith('/api/me/')) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('운영자 화면과 오버레이는 운영 PC에서만 열 수 있습니다.'); }
  }
  try {
    // ----- 선수 개인 화면 -----
    if (Pn === '/api/me/poll') {
      if (limited(req)) return json(res, 429, { ok: false, error: '잠시 후 다시 시도하세요.' });
      const p = authPlayer(url.searchParams.get('p'), url.searchParams.get('key'));
      if (!p) { fail(req); return json(res, 403, { ok: false, error: '유효하지 않은 링크입니다. 디스코드 채널의 버튼으로 링크를 다시 받으세요.' }); }
      const rev = Number(url.searchParams.get('rev'));
      return waitFor(waiters.player, req, () => S.rev !== rev || !S.players[p.id], () => S.players[p.id] ? json(res, 200, playerView(p)) : json(res, 403, { ok: false, error: '선수 정보가 삭제되었습니다.' }));
    }
    if (Pn === '/api/me/action' && req.method === 'POST') {
      if (limited(req)) return json(res, 429, { ok: false, error: '잠시 후 다시 시도하세요.' });
      const { p: pid, key, op, ...arg } = await readBody(req);
      const p = authPlayer(pid, key); if (!p) { fail(req); return json(res, 403, { ok: false, error: '유효하지 않은 링크입니다.' }); }
      if (!playerOps[op]) return json(res, 400, { ok: false, error: '알 수 없는 동작' });
      playerOps[op](p, arg); touch();
      return json(res, 200, { ok: true });
    }
    // ----- OBS 오버레이 (운영 PC) -----
    if (Pn === '/api/overlay/poll') { const rev = Number(url.searchParams.get('rev')); return waitFor(waiters.overlay, req, () => S.rev !== rev, () => json(res, 200, overlayView())); }
    if (Pn === '/api/skins') { if (!sameOrigin(req)) return json(res, 403, { ok: false, error: '운영 PC에서만 가능합니다.' }); return json(res, 200, { ok: true, current: skins.current(), anim: skins.anim(), list: skins.list() }); }   // 게임 중 점수판 스킨 목록
    // ----- 운영자 -----
    if (Pn.startsWith('/api/admin')) {
      if (!sameOrigin(req)) return json(res, 403, { ok: false, error: '운영 PC에서만 가능합니다.' });
      if (Pn === '/api/admin/poll') { const rev = Number(url.searchParams.get('rev')); return waitFor(waiters.admin, req, () => S.rev !== rev, () => json(res, 200, adminView())); }
      if (Pn === '/api/admin/tonamel' && req.method === 'POST') { const { url: u } = await readBody(req); const r = await syncTonamel(u); return json(res, 200, { ok: true, ...r }); }
      if (Pn === '/api/admin/discord/config' && req.method === 'POST') { bot.setConfig(await readBody(req)); touchAdmin(); return json(res, 200, { ok: true }); }
      if (Pn === '/api/admin/discord/recheck' && req.method === 'POST') { const problems = await bot.recheck(); Object.values(S.players).forEach(p => { if (p.discord) p.discord.error = null; }); touch(); return json(res, 200, { ok: true, problems }); }
      if (Pn === '/api/admin/discord/roster' && req.method === 'POST') {
        const { text, replace } = await readBody(req);
        const rows = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => { const i = l.includes('\t') ? l.lastIndexOf('\t') : l.lastIndexOf(','); return i < 0 ? null : { name: l.slice(0, i).trim().replace(/^"|"$/g, ''), value: l.slice(i + 1).trim().replace(/^"|"$/g, '') }; }).filter(x => x && x.name && !/^(엔트리|entry|이름|name)/i.test(x.name));
        if (!rows.length) throw new Error('"엔트리 네임, 디스코드" 형식의 줄을 찾지 못했습니다.');
        const list = replace ? [] : S.roster.slice(); let good = 0;
        for (const row of rows) { const r = await bot.resolve(row.value); if (r.id) good++; const ent = { name: row.name, value: row.value, id: r.id, label: r.label || '', note: r.note || '' }; const at = list.findIndex(x => normName(x.name) === normName(row.name)); if (at >= 0) list[at] = ent; else list.push(ent); }
        S.roster = list; touch(); return json(res, 200, { ok: true, total: rows.length, linked: good });
      }
      if (Pn === '/api/admin/action' && req.method === 'POST') {
        const { type, ...p } = await readBody(req);
        if (!adminOps[type]) throw new Error('알 수 없는 동작: ' + type);
        const result = adminOps[type](p); touch();
        return json(res, 200, { ok: true, result });
      }
      return json(res, 404, { ok: false });
    }
  } catch (e) { return json(res, 400, { ok: false, error: e.message }); }

  // ----- 정적 파일 -----
  let p = decodeURIComponent(Pn); if (p === '/') p = '/admin.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});

// ---------------- 디스코드 메시지 ----------------
const idOf = name => { const k = normName(name); const e = S.roster.find(x => normName(x.name) === k && x.id); return e ? e.id : null; };
const hex = c => parseInt(String(c || '#888888').replace('#', ''), 16);
function cardEmbed(id, title) {
  const c = E.cardView(id);
  if (!c) return { title: title || '증강 없음', description: '현재 가진 증강이 없습니다.', color: 0x555555 };
  return { title: `${title ? title + ' · ' : ''}[${c.tierName}] ${c.name}`, color: hex(c.color), description: `**효과** ${c.effect}\n**시점** ${c.timing}\n\n${c.memo ? '📝 ' + c.memo : ''}` };
}
const btn = (label, id, style = 1) => ({ type: 2, style, label, custom_id: id });
function linkRow(p) { return { type: 1, components: [btn('🔗 내 증강 화면 열기', `ar:link:${p.id}`, 2)] }; }
function renderWelcome(p, uid) {
  return { content: `<@${uid}> ${S.tournament} 개인 증강 채널입니다. 이 채널은 **본인과 운영진만** 볼 수 있어요.\n증강은 대진 상대가 정해지는 순간 서로 공개되니, 그 전까지는 다른 사람에게 알려주지 마세요.`, allowed_mentions: { users: [uid] }, components: [linkRow(p)] };
}
function renderEvent(p, ev) {
  const d = ev.data || {};
  if (ev.type === 'card') return { embeds: [cardEmbed(d.card, d.how === '랜덤 배정' ? '🎴 증강 배정' : `🔄 ${d.how}`)] };
  if (ev.type === 'foresight') return { embeds: [{ ...cardEmbed(d.card, `👁 간파 — 다음 상대 ${d.opponent}의 증강`), footer: { text: '상대보다 먼저 보고 있습니다. 상대에게 알리지 마세요.' } }] };
  if (ev.type === 'reveal' || ev.type === 'matchUpdate') {
    const m = S.matches[d.matchId]; if (!m) return null;
    const v = E.matchView(m), me = m.p1 === p.id ? 'p1' : 'p2', op = me === 'p1' ? 'p2' : 'p1';
    const head = ev.type === 'reveal' ? `⚔️ **대진 확정! 증강이 공개되었습니다** — ${m.round}\n**${v[me].name}** vs **${v[op].name}**` : `📣 ${d.note || '대진 정보가 바뀌었습니다'}`;
    const extras = extrasText(m);
    const comps = (m.eff && m.eff[me] === 'throw-immune') ? [{ type: 1, components: [btn('🎲 잡기 면역 라운드 굴리기 (1~5)', `ar:dice:${p.id}`)] }] : undefined;
    return { content: head + (extras ? '\n' + extras : ''), embeds: ev.type === 'reveal' ? [cardEmbed(m.eff[me], '내 증강'), cardEmbed(m.eff[op], `상대 ${v[op].name}의 증강`)] : undefined, components: comps };
  }
  if (ev.type === 'initialPick') {
    return { content: `🎴 **첫 증강을 골라 주세요!** 아래 ${d.options.length}장 중 하나를 고르면 그 카드가 대회 동안 내 증강이 됩니다. (한 번 고르면 되돌릴 수 없어요)`,
      embeds: d.options.map((id, i) => cardEmbed(id, `후보 ${i + 1}`)), components: [{ type: 1, components: d.options.map((id, i) => btn(`${i + 1}. ${E.cardName(id)}`.slice(0, 78), `ar:pick:${p.id}:${id}`)) }] };
  }
  if (ev.type === 'afterWin') {
    const comps = [];
    if (d.options.includes('keep')) comps.push(btn('✋ 내 카드 유지', `ar:win:${p.id}:keep`, 3));
    if (d.options.includes('loot')) comps.push(btn('🏴‍☠️ 상대 카드 약탈', `ar:win:${p.id}:loot`, 1));
    comps.push(btn('🎁 새 카드 받기', `ar:win:${p.id}:new`, 2));
    return { content: '🏆 **승리를 축하합니다!** 다음 대진이 공개되기 전에 하나를 골라 주세요. (한 번 고르면 되돌릴 수 없어요)',
      embeds: [cardEmbed(p.card, '✋ 지금 내 카드'), ...(d.loot ? [cardEmbed(d.loot, '🏴‍☠️ 약탈할 수 있는 카드')] : []), ...(d.newCard ? [cardEmbed(d.newCard, '🎁 새로 받을 수 있는 카드')] : [])], components: [{ type: 1, components: comps }] };
  }
  if (ev.type === 'loserPick') return { content: '😤 **이번 판은 졌어요.** 다음 판 전에 카드를 정해 주세요 — 지금 카드를 **유지**하거나 **새 카드**로 바꿀 수 있어요. 바꾸면 대진이 다시 공개돼요.',
    embeds: d.options.map(id => cardEmbed(id, id === (p.pending && p.pending.keep) ? '✋ 지금 카드' : '🎁 새 카드')),
    components: [{ type: 1, components: d.options.map(id => btn((id === (p.pending && p.pending.keep) ? `✋ 유지 — ${E.cardName(id)}` : `🎁 ${E.cardName(id)}`).slice(0, 78), `ar:lose:${p.id}:${id}`, id === (p.pending && p.pending.keep) ? 3 : 1)) }] };
  if (ev.type === 'adopt') return { content: '🐶 **너 입양** — 버림 더미에서 나온 카드 중 하나를 골라 주세요. 고르면 그 증강이 됩니다.', embeds: d.options.map(id => cardEmbed(id)), components: [{ type: 1, components: d.options.map(id => btn(E.cardName(id).slice(0, 70), `ar:adopt:${p.id}:${id}`)) }] };
  if (ev.type === 'ask' && d.kind === 'arrow') return { content: '🪙 **운명의 화살 — 동전 면을 골라 주세요!**\n고르는 즉시 동전을 던져요. 고른 면이 나오면 이 대진을 이기고, 아니면 져요. (되돌릴 수 없어요)',
    components: [{ type: 1, components: [btn('🪙 앞', `ar:coin:${p.id}:앞`), btn('🪙 뒤', `ar:coin:${p.id}:뒤`)] }] };
  if (ev.type === 'ask') return publicBase()
    ? { content: `✍ **공개 후 입력할 차례예요 — ${d.title}**\n아래 버튼으로 개인 화면을 열어 입력해 주세요. 화면이 안 열리면 **운영진에게 입력할 내용을 알려 주세요** (운영진이 대신 넣어요). 입력이 끝나야 경기 결과를 넣을 수 있어요.`, components: [linkRow(p)] }
    : { content: `✍ **공개 후 입력할 차례예요 — ${d.title}**\n**운영진에게 입력할 내용을 알려 주세요.** 운영진이 대신 넣어요. 입력이 끝나야 경기 결과를 넣을 수 있어요.` };
  if (ev.type === 'newLink') return { content: '🔗 개인 화면 주소가 바뀌었어요. 화면이 멈췄다면 아래 버튼으로 새 주소를 받으세요. (카드 선택 버튼은 이 채널에서 그대로 쓸 수 있어요)', components: [linkRow(p)] };
  if (ev.type === 'adoptEmpty') return { content: '📭 **너 입양** — 버림 더미가 비어서 가져올 수 있는 증강이 없습니다. 이번 대진은 증강 없이 진행해요.' };
  if (ev.type === 'eliminated') return { content: '수고하셨습니다! 이번 대회에서 탈락했습니다. 응원해 주셔서 감사합니다 🙏' };
  if (ev.type === 'link') return { content: '🔑 개인 화면 링크가 재발급되었습니다. 아래 버튼으로 새 링크를 받으세요.', components: [linkRow(p)] };
  return null;
}
function extrasText(m) {
  const x = m.extras || {}, out = [];
  for (const s of ['p1', 'p2']) if (x[`dice_${s}`]) out.push(`🎲 ${P(m[s]).name}의 ${E.cardName(x[`dice_${s}`].card)} → ${P(m[s === 'p1' ? 'p2' : 'p1']).name} **${x[`dice_${s}`].label}** 버튼 봉인`);
  if (x.mirrorChar) out.push(`🪞 랜덤 미러전 캐릭터: **${x.mirrorChar.name}**`);
  if (x.coin) out.push(`🪙 동전 결과: **${x.coin.result}**${x.coin.winner ? ` → ${P(m[x.coin.winner]).name} 대진 승리` : ''}`);
  if (x.randomChar) out.push(`🎰 랜덤 캐릭터: **${x.randomChar.name}**`);
  if (x.lastDice) out.push(`🎲 주사위(1~${x.lastDice.sides}): **${x.lastDice.value}**`);
  return out.join('\n');
}
function renderAnnounce(a) {
  const m = a.data && a.data.matchId && S.matches[a.data.matchId];
  if (a.type === 'reveal' && m) { const v = E.matchView(m); return { content: `⚔️ **${m.round}** ${v.p1.name} vs ${v.p2.name} — 증강 공개!`, embeds: [cardEmbed(m.eff.p1, v.p1.name), cardEmbed(m.eff.p2, v.p2.name)] }; }
  if (a.type === 'result' && m) {   // 예) 🏁 16강 #3 · [샹크스!! 팔이!!!] 레우기 vs [원등룰] 철권고수 · 2 : 1 · 🏆 레우기 승리!  (ADR 0016)
    const v = E.matchView(m), who = side => `${m.eff && m.eff[side] ? `[${E.cardName(m.eff[side])}] ` : ''}**${v[side].name}**`;
    const sc = m.resultScore && [m.resultScore.p1, m.resultScore.p2].every(Number.isFinite) ? ` · **${m.resultScore.p1} : ${m.resultScore.p2}**` : '';
    return { content: `🏁 **${m.round}** · ${who('p1')} vs ${who('p2')}${sc} · 🏆 **${v[m.winner].name}** 승리!` };
  }
  return null;
}
function onButton(id, uid, isStaff) {
  const [, action, pid, arg] = id.split(':');
  const p = S.players[pid]; if (!p) return { content: '이 선수 정보는 더 이상 없습니다.' };
  const mine = idOf(p.name) === uid;
  if (!mine && !isStaff) return { content: '본인만 누를 수 있는 버튼입니다.' };
  if (action === 'link') {
    const base = publicBase();
    if (!base) return { content: ONLINE
      ? '⏳ 개인 화면 주소를 다시 여는 중이에요. 30초쯤 뒤에 다시 눌러 주세요. 카드 선택은 이 채널 버튼으로 계속할 수 있고, 입력할 것이 있으면 운영진에게 알려 주세요.'
      : '⚠ 지금은 개인 화면을 쓰지 않는 모드예요. 이 채널의 버튼으로 진행하고, 입력할 것이 있으면 운영진에게 알려 주세요.' };
    return { content: `${mine ? '' : `(운영진) ${p.name} 님의 화면\n`}🔗 ${base}/player.html?p=${p.id}&key=${p.key}\n이 링크는 **본인 전용**입니다. 다른 사람에게 공유하지 마세요.` };
  }
  if (action === 'win') {
    if (!mine) return { content: '선택은 선수 본인만 할 수 있습니다. 운영진은 대시보드에서 처리해 주세요.' };
    if (!p.pending || p.pending.type !== 'afterWin') return { content: '이미 선택을 마쳤거나 선택할 것이 없습니다.' };
    E.resolvePending(p.id, arg); touch();
    return { content: `선택 완료: **${{ keep: '내 카드 유지', loot: '상대 카드 약탈', new: '새 카드 받기' }[arg]}** → 지금 내 카드는 **${E.cardName(p.card)}** 입니다.` };
  }
  if (action === 'pick') {
    if (!mine) return { content: '선택은 선수 본인만 할 수 있습니다.' };
    if (!p.pending || p.pending.type !== 'initialPick') return { content: '이미 첫 증강을 골랐습니다.' };
    E.resolvePending(p.id, arg); touch();
    return { content: `선택 완료: **${E.cardName(p.card)}** — 대진 상대가 정해지면 서로 공개됩니다.` };
  }
  if (action === 'lose') {
    if (!mine) return { content: '선택은 선수 본인만 할 수 있습니다. 운영진은 대시보드에서 "자동 유지"로 처리해 주세요.' };
    if (!p.pending || p.pending.type !== 'loserPick') return { content: '이미 선택을 마쳤거나 선택할 것이 없습니다.' };
    const keep = arg === p.pending.keep;
    E.resolvePending(p.id, arg); touch();
    return { content: keep ? `선택 완료: **유지** — ${E.cardName(p.card)}` : `선택 완료: **${E.cardName(p.card)}** 로 바꿨어요. 대진이 다시 공개됩니다.` };
  }
  if (action === 'adopt') {
    if (!mine) return { content: '선택은 선수 본인만 할 수 있습니다.' };
    if (!p.pending || p.pending.type !== 'adopt') return { content: '이미 선택을 마쳤습니다.' };
    E.resolvePending(p.id, arg); touch();
    return { content: `선택 완료: **${E.cardName(p.card)}**` };
  }
  if (action === 'coin') {
    if (!mine) return { content: '선택은 선수 본인만 할 수 있습니다. 운영진은 대시보드 ③에서 대신 골라 주세요.' };
    const m = E.activeMatchOf(p.id), a = m && picks.list(m).find(x => x.kind === 'arrow' && m[x.side] === p.id);
    if (!a) return { content: '이미 동전을 던졌거나 고를 차례가 아닙니다.' };
    playerOps.ask(p, { id: a.id, value: arg }); touch();
    return { content: `🪙 **${arg}** 선택 완료! 동전을 던졌어요. 결과는 방송 화면에서 확인하세요.` };
  }
  if (action === 'dice') {
    if (!mine) return { content: '본인만 굴릴 수 있습니다.' };
    playerOps.dice(p); touch();
    const m = E.activeMatchOf(p.id); return { content: `🎲 잡기 면역 라운드: **${m.extras.lastDice.value}라운드**` };
  }
  return { content: '알 수 없는 버튼입니다.' };
}
const bot = createBot({ root: ROOT, state: () => S, players: () => S.order.map(P).filter(Boolean), save, changed: touchAdmin, idOf, renderWelcome, renderEvent, renderAnnounce, onButton });

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  철권8 증강 능력 대전 서버 실행 중  [${ONLINE ? '온라인 모드' : '이 PC 전용 모드'}]`);
  console.log(`  ▸ 운영자 대시보드  http://localhost:${PORT}/admin.html`);
  console.log(`  ▸ OBS 오버레이     http://localhost:${PORT}/overlay.html  (브라우저 소스 1920x1080)`);
  bot.start(); scheduleSync();
  if (ONLINE) { console.log(FIXED ? '  ▸ 고정 터널에 연결하는 중...' : '  ▸ 온라인 주소를 받는 중... (보통 20~40초)'); startTunnel(); }
  else console.log('  ▸ 선수 개인 화면 링크가 필요하면 start-online.bat 으로 실행하세요 (디스코드 버튼만 쓸 거면 필요 없음)\n');
});
