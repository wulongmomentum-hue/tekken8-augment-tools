// 철권8 증강 능력 대전 · 시청자 참여 — 치지직 방송 중 시청자와 가볍게 하는 증강 게임 (의존성 없음, Node 22+)
// 대회 프로그램(tekken_AR) · 파티 모드(tekken_AR_party)와 따로 돌아가는 별개의 프로그램입니다.
// 실행: start.bat (이 PC에서만) / start-lan.bat (같은 공유기의 송출 PC OBS에서도 오버레이를 열 수 있게)
// 시청자가 몰래 카드를 고르는 "링크 선택"은 조작 화면에서 온라인 주소(cloudflared 터널)를 켜면 쓸 수 있습니다.
// 조작 화면  http://localhost:3400/
// 오버레이   http://localhost:3400/overlay.html  (OBS 브라우저 소스 1920x1080 — 투표 · 대기열 · VS 연출 한 번에)
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const dnsp = require('dns').promises;
const { createAuth } = require('./auth');
const { createStream } = require('./stream');
const { createChzzk } = require('./chzzk');
const { createTour } = require('./tour');
const { createDuel } = require('./duel');
const createSkins = require('./skins');   // 게임 중 점수판 스킨 (세 프로그램 공통)
const crypto = require('crypto');

const ROOT = __dirname;
loadEnv(path.join(ROOT, '.env'));   // .env → process.env (고정 터널 토큰 등 비밀 정보). 파일이 없으면 그냥 넘어감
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
const PORT = Number(process.env.PORT) || 3400;
const LAN = process.env.AR_LAN === '1';
const PUBLIC = path.join(ROOT, 'public');
const skins = createSkins(ROOT);
const deck = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'augments.json'), 'utf8'));
const chars = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'characters.json'), 'utf8'));
const CONFIG_FILE = path.join(ROOT, 'stream-config.json');
let cfg = { channel: '', channelB: '', active: 'match', online: false };   // active: 방송에 쓰는 모드 (match = 1:1 시청자 참여, tour = 미니 토너먼트, duel = 스트리머 대전)
try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) }; } catch {}

// ---------------- 변경 알림 (롱폴링) ----------------
let rev = 1;
const waiters = new Set();
function touch() { rev++; for (const w of [...waiters]) w(); }
function waitFor(req, since, respond) {
  if (rev !== since) return respond();
  let done = false;
  const fire = () => { if (done) return; done = true; waiters.delete(fire); clearTimeout(t); respond(); };
  const t = setTimeout(fire, 25000); waiters.add(fire);
  req.on('close', () => { done = true; waiters.delete(fire); clearTimeout(t); });
}

const stream = createStream({ deck, chars, file: path.join(ROOT, 'stream.json'), onChange: touch });
const tour = createTour({ deck, chars, file: path.join(ROOT, 'tour.json'), onChange: touch, streamerName: () => stream.raw().streamer,
  getSettings: () => ({ bareDigits: stream.raw().settings.bareDigits, probs: stream.raw().eng.settings.probs, linkSec: stream.raw().settings.linkSec }) });
const duel = createDuel({ deck, chars, file: path.join(ROOT, 'duel.json'), onChange: touch });
setInterval(() => { stream.voteTimer(); tour.voteTimer(); duel.voteTimer(); }, 250).unref();
const saveCfg = () => fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
const auth = createAuth({ file: path.join(ROOT, 'sessions.json'), onChange: touch });
// 채팅 기록은 항상 1:1 쪽에 쌓고(조작 화면 공용), 명령어는 방송에 쓰는 모드로만 보냄. "!인증 1234"는 링크 인증.
function onChat(c) {
  const am = String(c.msg || '').trim().match(/^!인증\s*(\d{4})$/);
  if (am) { auth.bind(am[1], c.hash, c.name); stream.chat({ ...c, keepOnly: true }); return; }
  if (cfg.active === 'duel') { stream.chat({ ...c, keepOnly: true }); duel.chat('a', c); return; }
  if (cfg.active === 'tour') { stream.chat({ ...c, keepOnly: true }); tour.chat(c); } else stream.chat(c);
}
const chzzk = createChzzk({ onChat, onStatus: s => { if (s && s.channelName) duel.autoName('a', s.channelName); touch(); } });
// 스트리머 대전: 상대 스트리머 방송 채팅 (b 쪽)
const chzzkB = createChzzk({ onChat: c => { if (cfg.active === 'duel') duel.chat('b', c); }, onStatus: s => { if (s && s.channelName) duel.autoName('b', s.channelName); touch(); } });
const tokenOk = k => { const t = duel.token(); return typeof k === 'string' && k.length === t.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(t)); };
const guestLinks = () => tunnel.url ? { control: `${tunnel.url}/duel.html?k=${duel.token()}`, overlay: `${tunnel.url}/duel-overlay.html?k=${duel.token()}`, vs: `${tunnel.url}/overlay-vs.html?k=${duel.token()}` } : null;
// 스트리머 대전 조작 (role: a = 주최 스트리머, b = 상대 스트리머)
function duelOp(role, type, p) {
  const A = role === 'a';
  const need = () => { if (!A) throw new Error('주최 스트리머만 할 수 있어요.'); };
  const OPS = {
    setup: () => duel.setup(p, role),
    settings: () => { need(); duel.setSettings(p); },
    overlay: () => { need(); duel.setOverlay(p); },
    reset: () => { need(); duel.reset(); },
    next: () => duel.next(),
    winner: () => duel.winner(p.side, A ? duel.raw().sides.a.name : duel.raw().sides.b.name),
    arrowFinish: () => duel.arrowFinish(A ? duel.raw().sides.a.name : duel.raw().sides.b.name),
    cancel: () => { need(); duel.cancelMatch(); },
    choose: () => duel.choose(role, p.key, p.k),
    random: () => duel.randomPick(role, p.key),
    voteClose: () => duel.voteClose(role, p.k),
    voteExtend: () => duel.voteExtend(role, p.sec),
    reroll: () => duel.useReroll(role),
    standPick: () => duel.standPick(role, p.name, { random: !!p.random }),
    ask: () => duel.answerAsk(role, p.id, p.value),
    gameStart: () => duel.gameStart(p.on !== false, A ? duel.raw().sides.a.name : duel.raw().sides.b.name),
    sideSwap: () => duel.sideSwap(role),   // 각자 자기 방송 화면만 바뀜
    gm: () => { need(); duel.gm(p.action, p.side, p.arg); },
    channel: () => {
      if (A && p.side !== 'b') { const id = chzzk.start(p.channel); cfg.channel = id; duel.setChannel('a', id); }
      else { const id = chzzkB.start(p.channel); cfg.channelB = id; duel.setChannel('b', id); }
      saveCfg();
    },
    channelStop: () => { if (A && p.side !== 'b') { chzzk.stop(); cfg.channel = ''; duel.setChannel('a', ''); } else { chzzkB.stop(); cfg.channelB = ''; duel.setChannel('b', ''); } saveCfg(); },
    newToken: () => { need(); duel.newToken(); },
    cheerAdjust: () => { need(); duel.cheerAdjust(p.side, p.pts); },
    fakeChat: () => { need(); const name = String(p.name || '테스트').trim() || '테스트'; duel.chat(p.side === 'b' ? 'b' : 'a', { hash: 'test:' + name, name, msg: p.msg, donation: !!p.donation, amount: p.amount }); },
    useHere: () => { need(); if (stream.raw().vote) throw new Error('1:1 쪽 투표를 먼저 마감하세요.'); cfg.active = 'duel'; saveCfg(); },
    online: () => { need(); if (p.on) { cfg.online = true; saveCfg(); startTunnel(); } else { cfg.online = false; saveCfg(); stopTunnel(); } },
  };
  if (!OPS[type]) throw new Error('알 수 없는 동작: ' + type);
  OPS[type]();
}
const active = () => cfg.active === 'tour' ? tour : stream;

// ---------------- 온라인 주소 (링크 선택용 cloudflared 터널) ----------------
// 대회 프로그램(tekken_AR)과 같은 방식 (ADR 0018 · 0019):
// - 기본은 무료 임시 터널(켤 때마다 주소가 바뀜). 끊기면 알아서 다시 열고, 새 주소가 인터넷에 퍼진 뒤에 보여 준다.
// - .env 에 CF_TUNNEL_TOKEN + AR_PUBLIC_URL 이 있으면 내 도메인의 고정 주소로 연다.
//   토큰은 비밀번호와 같다 — 명령줄이 아니라 환경 변수(TUNNEL_TOKEN)로만 넘기고, 화면 · 로그에 찍지 않는다.
// - 연결 방식은 기본 http2(TCP). QUIC(UDP)은 일부 Windows PC에서 "buffer space" 오류로 끊긴다. AR_TUNNEL_PROTOCOL=quic 으로 되돌릴 수 있음.
const FIXED_TOKEN = (process.env.CF_TUNNEL_TOKEN || '').trim();
const FIXED_URL = (() => { const u = (process.env.AR_PUBLIC_URL || '').trim().replace(/\/+$/, ''); if (!u) return ''; try { const x = new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u); return x.protocol === 'https:' && !x.pathname.replace(/\/$/, '') ? x.origin : 'bad'; } catch { return 'bad'; } })();
const FIXED = !!FIXED_TOKEN;
const tunnel = { status: 'off', url: null, message: '', restarts: 0, fixed: FIXED };
let tunnelProc = null, tunnelUpAt = 0, tunnelFails = 0, retryTimer = null;
const RETRY = [3, 10, 30, 60];   // 다시 열기 전 기다리는 초
function startTunnel() {
  if (tunnelProc || !cfg.online) return;
  clearTimeout(retryTimer); retryTimer = null;
  const cands = [path.join(ROOT, 'cloudflared.exe'), path.join(ROOT, 'cloudflared'), path.join(ROOT, '..', 'tekken_AR', 'cloudflared.exe'), path.join(ROOT, '..', 'tekken_AR_party', 'cloudflared.exe'),
    path.join(ROOT, '..', 'Tekken_banpick', 'tekken8-banpick', 'cloudflared.exe'), path.join(ROOT, '..', 'Tekken_banpick', 'tekken8-banpick-rooms', 'cloudflared.exe'), 'cloudflared'];
  if (FIXED && (!FIXED_URL || FIXED_URL === 'bad')) { tunnel.status = 'error'; tunnel.message = '.env의 AR_PUBLIC_URL에 고정 주소를 넣어 주세요 (예: https://stream.내도메인.com).'; console.log('  ✖ ' + tunnel.message); touch(); return; }
  tunnel.status = 'starting'; tunnel.message = FIXED ? '고정 주소에 연결하는 중...' : '온라인 주소를 만드는 중... (보통 20~40초)'; touch();
  const next = i => {
    const b = cands[i];
    if (!b) { tunnel.status = 'error'; tunnel.message = 'cloudflared 프로그램을 찾을 수 없어요. tekken_AR 폴더의 cloudflared.exe를 이 폴더에 복사해 주세요.'; touch(); return; }
    if (b.includes(path.sep) && !fs.existsSync(b)) return next(i + 1);
    const proto = /^(quic|http2|auto)$/i.test(process.env.AR_TUNNEL_PROTOCOL || '') ? process.env.AR_TUNNEL_PROTOCOL.toLowerCase() : 'http2';
    const pr = FIXED
      ? spawn(b, ['tunnel', '--no-autoupdate', '--protocol', proto, 'run'], { windowsHide: true, env: { ...process.env, TUNNEL_TOKEN: FIXED_TOKEN } })
      : spawn(b, ['tunnel', '--no-autoupdate', '--protocol', proto, '--url', `http://127.0.0.1:${PORT}`], { windowsHide: true });
    let started = false, registered = false, seen = null, errs = [];
    // 1분이 지나도 주소를 못 받으면 다시 시도 (Cloudflare 무료 터널 서비스가 잠깐 안 될 때가 있음)
    const giveUp = setTimeout(() => { if (tunnelProc === pr && !seen && !registered) { console.log('  ⚠ 1분 동안 온라인 주소를 받지 못해 cloudflared를 다시 켭니다.'); try { pr.kill(); } catch {} } }, 60000);
    pr.on('exit', () => clearTimeout(giveUp));
    pr.on('error', e => { if (!started && e.code === 'ENOENT') { if (tunnelProc === pr) tunnelProc = null; next(i + 1); } else { tunnel.status = 'error'; tunnel.message = e.message; touch(); } });
    const onData = d => {
      started = true; const t = String(d);
      // 주소를 못 받는 이유를 조작 화면 · 검은 창에 보여 줌 (ERR 줄만, 토큰이 들어갈 수 있는 줄은 숨김)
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
      if (tunnelProc !== pr) return;   // 끄기 버튼으로 멈춘 것
      tunnelProc = null; tunnel.url = null;
      if (!cfg.online) { tunnel.status = 'off'; tunnel.message = ''; touch(); return; }
      if (!started) { tunnel.status = 'error'; tunnel.message = `cloudflared가 바로 종료되었습니다 (코드 ${code}).`; touch(); return; }
      if (tunnelUpAt && Date.now() - tunnelUpAt > 120000) tunnel.restarts = 0;   // 한동안 잘 버텼으면 대기 시간 처음부터
      const wait = RETRY[Math.min(tunnel.restarts, RETRY.length - 1)]; tunnel.restarts++;
      tunnel.status = 'restarting';
      tunnel.message = FIXED && !registered
        ? `고정 터널에 연결하지 못했어요. .env의 CF_TUNNEL_TOKEN과 인터넷을 확인하세요 — ${wait}초 뒤 다시 시도합니다.`
        : `온라인 주소가 끊겨서 ${wait}초 뒤 다시 엽니다 (${tunnel.restarts}번째).${FIXED ? '' : ' 주소가 바뀌니 오버레이 · 채팅 공지를 확인하세요.'}`;
      console.log('  ⚠ ' + tunnel.message); touch();
      retryTimer = setTimeout(() => { retryTimer = null; if (cfg.online) startTunnel(); }, wait * 1000);
    });
    tunnelProc = pr;
  };
  next(0);
}
// 공용 DNS(1.1.1.1 · 8.8.8.8)로 주소가 인터넷에 퍼졌는지 확인. 'yes' 퍼짐 · 'no' 없는 주소 · 'unknown' 물어볼 수 없음
const pubDNS = new dnsp.Resolver({ timeout: 4000, tries: 2 }); pubDNS.setServers(['1.1.1.1', '8.8.8.8']);
async function publicDNS(host) {
  const ask = async h => { try { const a = await pubDNS.resolve4(h); return a.length ? 'yes' : 'no'; } catch (e) { return e.code === 'ENOTFOUND' || e.code === 'ENODATA' ? 'no' : 'unknown'; } };
  const r = await ask(host);
  if (r !== 'no') return r;
  return (await ask('cloudflare.com')) === 'yes' ? 'no' : 'unknown';   // 공용 DNS를 막는 네트워크면 판단 보류
}
// 임시 터널의 새 주소는 몇십 초 뒤에야 인터넷에 퍼진다. 그 전에 시청자가 열면 "없는 주소"로 한동안 기억돼 안 열리므로
// (DNS_PROBE_FINISHED_NXDOMAIN) 퍼진 걸 확인한 뒤에 주소를 보여 준다 (최대 90초).
async function tunnelFound(url, pr) {
  tunnel.status = 'starting'; tunnel.message = '새 주소가 인터넷에 퍼지기를 기다리는 중… (보통 10~40초)'; touch();
  const host = new URL(url).hostname, until = Date.now() + 90000;
  while (Date.now() < until) {
    if (tunnelProc !== pr) return;
    const r = await publicDNS(host);
    if (r !== 'no') break;
    await new Promise(res => setTimeout(res, 3000));
  }
  if (tunnelProc === pr) tunnelUp(url);
}
function tunnelUp(url) {
  tunnel.url = url; tunnel.status = 'up'; tunnel.message = FIXED ? '고정 주소 연결됨' : '온라인 주소 준비됨'; tunnelUpAt = Date.now(); tunnelFails = 0;
  console.log(FIXED ? `  ✔ 고정 주소 연결: ${url}` : `  ✔ 링크 선택 주소: ${url}`); touch();
}
// 프로세스는 살아 있는데 주소가 안 열리는 경우: 1분마다 자기 주소로 확인, 3번 연속 실패하면 터널을 다시 연다
setInterval(async () => {
  if (!cfg.online || !tunnel.url || !tunnelProc || Date.now() - tunnelUpAt < 60000) return;
  let ok = null;
  if (!FIXED && await publicDNS(new URL(tunnel.url).hostname) === 'no') ok = false;
  else {
    try { const r = await fetch(tunnel.url + '/favicon.ico', { signal: AbortSignal.timeout(15000), cache: 'no-store' }); ok = r.status < 500; }   // 530 등 = 터널 죽음
    catch (e) { const c = e && e.cause && e.cause.code; if (c !== 'ENOTFOUND' && c !== 'EAI_AGAIN') ok = false; }   // 이 PC의 DNS 문제면 판단 보류
  }
  if (ok === null) return;
  tunnelFails = ok ? 0 : tunnelFails + 1;
  if (tunnelFails >= 3) { console.log('  ⚠ 온라인 주소가 3분째 열리지 않아 터널을 다시 엽니다.'); tunnelFails = 0; try { tunnelProc.kill(); } catch {} }
}, 60000).unref();
function stopTunnel() { clearTimeout(retryTimer); retryTimer = null; const pr = tunnelProc; tunnelProc = null; try { pr && pr.kill(); } catch {} tunnel.status = 'off'; tunnel.url = null; tunnel.message = ''; tunnel.restarts = 0; touch(); }
const killTunnel = () => { const pr = tunnelProc; tunnelProc = null; try { pr && pr.kill(); } catch {} };
process.on('exit', killTunnel);
['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(sg => process.on(sg, () => { killTunnel(); process.exit(0); }));

const ops = {
  boardSkin: p => skins.select(p.id),   // 게임 중 점수판 스킨 고르기
  boardAnim: p => skins.setAnim(p.anim),   // 점수판 등장 애니메이션
  boardReplay: () => skins.replay(),   // [▶ 미리보기]
  setup: p => stream.setup(p),
  settings: p => stream.setSettings(p),
  overlay: p => stream.setOverlay(p),
  reset: p => stream.reset(p),
  next: p => stream.next(p),
  winner: p => stream.winner(p.side),
  cancel: () => stream.cancelMatch(),
  choose: p => stream.choose(p.key, p.k),
  voteClose: p => stream.voteClose(p.k), teamClose: p => stream.teamClose(p.key),
  voteExtend: p => stream.voteExtend(p.sec),
  queueAdd: p => { const n = String(p.name || '').trim(); if (!n) throw new Error('이름을 넣어 주세요.'); stream.queueJoin('host:' + n, n, { by: 'host' }); },
  queueRemove: p => stream.queueLeave(p.hash),
  queueClear: () => stream.queueClear(),
  gm: p => stream.gm(p.action, p.side, p.arg),
  standPick: p => stream.standPick(p.name, { random: !!p.random }),
  ask: p => stream.answerAsk(p.id, p.value), tourAsk: p => tour.answerAsk(p.id, p.value),
  gameStart: p => stream.gameStart(p.on !== false), tourGameStart: p => tour.gameStart(p.on !== false),
  sideSwap: () => stream.sideSwap(), tourSideSwap: () => tour.sideSwap(), tourUndoGame: () => tour.undoGame(),
  banSet: p => stream.banSet(p.side, p.ids), banRandom: p => stream.banRandom(p.side), banRemove: p => stream.banRemove(p.side, p.id),
  fateSubmit: p => stream.fateSubmit(p.side, p.ids), fatePick: p => stream.fatePick(p.side, p.id), fateRandom: p => stream.fateRandom(p.side),
  tourFateSubmit: p => tour.fateSubmit(p.side, p.ids), tourFatePick: p => tour.fatePick(p.side, p.id), tourFateRandom: p => tour.fateRandom(p.side),
  arrowPick: p => stream.arrowPick(p.side, p.call), arrowRandom: p => stream.arrowRandom(p.side), arrowFinish: () => stream.arrowFinish(),
  tourArrowPick: p => tour.arrowPick(p.side, p.call), tourArrowRandom: p => tour.arrowRandom(p.side), tourArrowFinish: () => tour.arrowFinish(),
  tourBanSet: p => tour.banSet(p.side, p.ids), tourBanRandom: p => tour.banRandom(p.side), tourBanRemove: p => tour.banRemove(p.side, p.id),
  chzzkConnect: p => { const id = chzzk.start(p.channel); cfg.channel = id; saveCfg(); },
  chzzkStop: () => { chzzk.stop(); cfg.channel = ''; saveCfg(); },
  fakeChat: p => { const name = String(p.name || '테스트').trim() || '테스트'; onChat({ hash: 'test:' + name, name, msg: p.msg }); },
  onlineStart: () => { cfg.online = true; saveCfg(); startTunnel(); },
  onlineStop: () => { cfg.online = false; saveCfg(); stopTunnel(); },
  setActive: p => { if (!['match', 'tour', 'duel'].includes(p.mode)) throw new Error('모드 오류'); if (cfg.active !== p.mode && stream.raw().vote) throw new Error('1:1 쪽 투표를 먼저 마감하세요.'); cfg.active = p.mode; saveCfg(); },
  // 미니 토너먼트
  tourSetup: p => tour.setup(p), tourSignup: () => { if (stream.raw().vote) throw new Error('1:1 쪽 투표를 먼저 마감하세요.'); tour.openSignup(); cfg.active = 'tour'; saveCfg(); }, tourAdd: p => tour.addEntry(p.name), tourRemove: p => tour.removeEntry(p.hash),
  tourStart: () => tour.start(), tourCancel: () => tour.cancel(), tourChoose: p => tour.choose(p.key, p.k), tourVoteClose: p => tour.voteClose(p.k), tourVoteExtend: p => tour.voteExtend(p.sec),
  tourForce: () => tour.forceAll(), tourWinner: p => tour.winner(p.side), tourGm: p => tour.gm(p.action, p.side, p.arg),
};

// ---------------- 보안 ----------------
// 조작 화면과 조작 API는 이 PC에서만. LAN 모드에서는 오버레이(보기 전용)만 같은 공유기에서 열 수 있음.
const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const PROXY_HEADERS = ['x-forwarded-for', 'x-forwarded-host', 'forwarded', 'x-real-ip', 'cf-connecting-ip', 'cf-ray', 'cdn-loop', 'true-client-ip'];
const viaProxy = req => PROXY_HEADERS.some(h => req.headers[h] !== undefined);
const isLocal = req => LOOPBACK.includes(req.socket.remoteAddress) && !viaProxy(req);
const isPrivate = a => /^(::ffff:)?(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a || '');
const OVERLAY_FILES = ['/overlay.html', '/overlay-vs.html', '/duel-overlay.html', '/sfx.js', '/vs-fx.js', '/coin-fx.js', '/champ-fx.js', '/common.js', '/style.css', '/scoreboard.js'];   // + 점수판 스킨 그림(skins.isSkinFile). host-common.js · tour.html 은 이 PC 전용
// 터널(인터넷)로 들어온 시청자에게 열어 주는 것: 증강 선택 페이지와 그 API뿐
const REMOTE_FILES = ['/', '/pick.html', '/team.html', '/common.js', '/asks-ui.js'];   // team.html: 1:1 시청자 팀 페이지
// 상대 스트리머(스트리머 대전)에게 터널로 열어 주는 것: 조작 화면 · 오버레이 · VS 화면 (API는 토큰 확인)
const DUEL_REMOTE_FILES = ['/duel.html', '/duel-overlay.html', '/overlay-vs.html', '/common.js', '/sfx.js', '/vs-fx.js', '/coin-fx.js', '/champ-fx.js', '/asks-ui.js', '/style.css', '/host.css', '/scoreboard.js'];
const sameOrigin = req => { if (req.headers['x-ar'] !== '1') return false; const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === req.headers.host; } catch { return false; } };

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon' };
const json = (res, code, obj) => { if (res.writableEnded) return; res.writeHead(code, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const readBody = req => new Promise((ok, no) => { let b = ''; req.on('data', c => { b += c; if (b.length > 1e6) req.destroy(); }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { no(new Error('잘못된 요청')); } }); });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), Pn = url.pathname;
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
  const local = isLocal(req);
  const overlayOk = local || (LAN && isPrivate(req.socket.remoteAddress) && !viaProxy(req));
  const isOverlayReq = Pn === '/api/overlay' || Pn === '/api/vs' || Pn === '/api/duel/overlay' || Pn === '/api/duel/vs' || OVERLAY_FILES.includes(Pn) || skins.isSkinFile(Pn);   // 송출 PC(같은 공유기) OBS에서 열 수 있는 것
  const viaTunnel = !local && LOOPBACK.includes(req.socket.remoteAddress) && viaProxy(req) && !!tunnel.url;   // cloudflared가 이 PC 안에서 넘겨 준 요청
  const isPickReq = REMOTE_FILES.includes(Pn) || Pn.startsWith('/api/me/');
  const isDuelGuest = DUEL_REMOTE_FILES.includes(Pn) || skins.isSkinFile(Pn) || Pn.startsWith('/api/duel/g/') || Pn === '/api/duel/vs' || Pn === '/api/duel/overlay';
  if (!local && !(isOverlayReq && overlayOk) && !(viaTunnel && (isPickReq || isDuelGuest))) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('이 PC에서만 열 수 있습니다.'); }
  try {
    // ----- 시청자 증강 선택 (링크) -----
    if (Pn.startsWith('/api/me/')) {
      if (req.headers['x-ar'] !== '1') return json(res, 403, { ok: false, error: '잘못된 요청' });
      if (Pn === '/api/me/hello' && req.method === 'POST') { const { sid } = await readBody(req); const se = auth.hello(sid); return json(res, 200, { ok: true, sid: se.sid }); }
      if (Pn === '/api/me/reset' && req.method === 'POST') { const { sid } = await readBody(req); if (!auth.reset(sid)) throw new Error('다시 열어 주세요.'); touch(); return json(res, 200, { ok: true }); }
      if (Pn === '/api/me/poll') {
        const sid = url.searchParams.get('sid');
        return waitFor(req, Number(url.searchParams.get('rev')), () => {
          const se = auth.get(sid); if (!se) return json(res, 401, { ok: false, error: '세션이 끝났어요. 페이지를 새로 고쳐 주세요.' });
          se.lastSeen = Date.now();
          if (!se.hash) return json(res, 200, { rev, bound: false, code: se.code });
          return json(res, 200, { rev, bound: true, name: se.name, view: active().personal(se.hash), team: url.searchParams.get('team') && cfg.active === 'stream' ? stream.teamPersonal(se.hash) : null });
        });
      }
      if (Pn === '/api/me/action' && req.method === 'POST') {
        const { sid, key, k, ban, coin, fateIds, fateId, ask, team } = await readBody(req);
        const se = auth.get(sid); if (!se || !se.hash) throw new Error('먼저 채팅으로 인증해 주세요.');
        if (team) { if (cfg.active !== 'stream') throw new Error('지금은 시청자 팀 페이지를 쓰지 않아요.'); stream.teamAct(se.hash, se.name, team); return json(res, 200, { ok: true }); }
        if (ask) active().linkAsk(se.hash, ask); else if (fateIds || fateId) active().linkFate(se.hash, fateIds ? { ids: fateIds } : { id: fateId }); else if (coin) active().linkArrow(se.hash, coin); else if (ban) active().linkBan(se.hash, ban); else active().linkPick(se.hash, key, k);
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { ok: false });
    }
    // ----- 스트리머 대전: 상대 스트리머(토큰) · 오버레이 -----
    if (Pn.startsWith('/api/duel/g/') || Pn === '/api/duel/vs' || Pn === '/api/duel/overlay') {
      if (req.headers['x-ar'] !== '1' && req.method === 'POST') return json(res, 403, { ok: false, error: '잘못된 요청' });
      const k = url.searchParams.get('k');
      const side = Pn === '/api/duel/overlay' ? (url.searchParams.get('side') === 'b' || k ? 'b' : 'a') : 'b';
      const okK = tokenOk(k);
      if (Pn === '/api/duel/vs') { if (!local && !overlayOk && !okK) return json(res, 403, { ok: false, error: '링크가 바뀌었어요. 주최 스트리머에게 새 링크를 받아 주세요.' }); return waitFor(req, Number(url.searchParams.get('rev')), () => json(res, 200, { ...duel.vsView(k ? 'b' : 'a'), rev, ...skins.view() })); }
      if (Pn === '/api/duel/overlay') { if (!(side === 'a' ? (local || overlayOk) : (okK || (local && !k)))) return json(res, 403, { ok: false, error: '링크가 바뀌었어요. 주최 스트리머에게 새 링크를 받아 주세요.' }); return waitFor(req, Number(url.searchParams.get('rev')), () => json(res, 200, { ...duel.overlayView(side), rev, active: cfg.active })); }
      if (Pn === '/api/duel/g/poll') { if (!okK) return json(res, 403, { ok: false, error: '링크가 바뀌었어요. 주최 스트리머에게 새 링크를 받아 주세요.' }); return waitFor(req, Number(url.searchParams.get('rev')), () => json(res, 200, { ...duel.view('b'), rev, chzzk: chzzkB.status(), active: cfg.active })); }
      if (Pn === '/api/duel/g/action' && req.method === 'POST') { const { k: bk, type, ...p } = await readBody(req); if (!tokenOk(bk)) throw new Error('링크가 바뀌었어요. 주최 스트리머에게 새 링크를 받아 주세요.'); duelOp('b', type, p); touch(); return json(res, 200, { ok: true }); }
      return json(res, 404, { ok: false });
    }
    if (Pn === '/api/overlay') return waitFor(req, Number(url.searchParams.get('rev')), () => json(res, 200, { ...stream.overlayView(), rev, chat: chzzk.status().status, active: cfg.active, tour: cfg.active === 'tour' ? tour.overlayView(stream.raw().settings.showCounts) : null, teamUrl: tunnel.url ? tunnel.url + '/team.html' : null, pickUrl: tunnel.url }));
    if (Pn === '/api/vs') return waitFor(req, Number(url.searchParams.get('rev')), () => json(res, 200, { ...(cfg.active === 'duel' ? duel.vsView('a') : cfg.active === 'tour' ? tour.vsView(stream.raw().overlay) : stream.vsView()), rev, ...skins.view() }));
    if (Pn.startsWith('/api/')) {
      if (!sameOrigin(req)) return json(res, 403, { ok: false, error: '조작 화면에서만 가능합니다.' });
      if (Pn === '/api/poll') return waitFor(req, Number(url.searchParams.get('rev')), () => json(res, 200, { ...stream.view(), rev, chzzk: chzzk.status(), lan: LAN ? lanUrls() : null, port: PORT, active: cfg.active, tourStatus: tour.raw().status, tunnel, authed: auth.count().bound }));
      if (Pn === '/api/tour/poll') return waitFor(req, Number(url.searchParams.get('rev')), () => { const sv = stream.view(); json(res, 200, { ...tour.view(), rev, chzzk: chzzk.status(), active: cfg.active, chat: sv.chat, overlay: sv.overlay, streamer: sv.streamer, bareDigits: sv.settings.bareDigits, linkSec: sv.settings.linkSec, lan: LAN ? lanUrls() : null, matchPhase: sv.phase, tunnel, authed: auth.count().bound }); });
      if (Pn === '/api/duel/poll') return waitFor(req, Number(url.searchParams.get('rev')), () => json(res, 200, { ...duel.view('a'), rev, chzzk: chzzk.status(), chzzkB: chzzkB.status(), active: cfg.active, tunnel, guest: guestLinks(), port: PORT }));
      if (Pn === '/api/skins') return json(res, 200, { ok: true, current: skins.current(), anim: skins.anim(), list: skins.list() });   // 게임 중 점수판 스킨 목록
      if (Pn === '/api/duel/action' && req.method === 'POST') { const { type, ...p } = await readBody(req); duelOp('a', type, p); touch(); return json(res, 200, { ok: true }); }
      if (Pn === '/api/action' && req.method === 'POST') {
        const { type, ...p } = await readBody(req);
        if (!ops[type]) throw new Error('알 수 없는 동작: ' + type);
        ops[type](p); touch();
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { ok: false });
    }
  } catch (e) { return json(res, 400, { ok: false, error: e.message }); }
  let p = decodeURIComponent(Pn); if (p === '/') p = viaTunnel ? '/pick.html' : '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});
function lanUrls() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal && isPrivate(a.address)) out.push(`http://${a.address}:${PORT}/overlay.html`);
  return out;
}

server.listen(PORT, LAN ? '0.0.0.0' : '127.0.0.1', () => {
  console.log('\n  철권8 증강 능력 대전 · 시청자 참여 실행 중' + (LAN ? '  [같은 공유기 오버레이 허용]' : '  [이 PC 전용]'));
  console.log(`  ▸ 조작 화면  http://localhost:${PORT}/`);
  console.log(`  ▸ 오버레이   http://localhost:${PORT}/overlay.html  (OBS 브라우저 소스 1920x1080)`);
  if (LAN) for (const u of lanUrls()) console.log(`  ▸ 송출 PC용  ${u}`);
  console.log('');
  if (cfg.channel) { try { chzzk.start(cfg.channel); } catch {} }
  if (cfg.channelB) { try { chzzkB.start(cfg.channelB); } catch {} }
  if (FIXED) console.log(`  ▸ 고정 주소 설정됨 (.env): ${FIXED_URL && FIXED_URL !== 'bad' ? FIXED_URL : '⚠ AR_PUBLIC_URL을 확인하세요'} — 조작 화면에서 온라인 주소를 켜면 연결돼요`);
  if (cfg.online) startTunnel();
});
server.on('error', e => { console.log(e.code === 'EADDRINUSE' ? `  ✖ ${PORT}번 포트를 이미 쓰고 있습니다. 프로그램이 이미 켜져 있는지 확인하세요.` : '  ✖ ' + e.message); process.exit(1); });
