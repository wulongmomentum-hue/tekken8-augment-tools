// 철권8 증강 능력 대전 · 파티 모드 — 디스코드에서 단체로 한 판 하고 끝내는 게임 (의존성 없음, Node 22+)
// 대회 프로그램(tekken_AR)과 따로 돌아가는 별개의 프로그램입니다. 두 프로그램을 동시에 켜도 됩니다.
// 실행: start.bat
// 방장 화면   http://localhost:3300/
// VS 화면     http://localhost:3300/overlay-vs.html  (화면 공유 창 / OBS 브라우저 소스 1920x1080)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
loadEnv(path.join(ROOT, '.env'));   // .env → process.env (봇 토큰 등 비밀 정보)

const { createBot } = require('./discord-bot');
const { createParty } = require('./party');
const { createPartyDiscord } = require('./party-discord');

const PORT = Number(process.env.PORT) || 3300;          // 대회 프로그램(3200), 밴픽(3000/3100)과 동시에 실행 가능
const PUBLIC = path.join(ROOT, 'public');
const skins = require('./skins')(ROOT);   // 게임 중 점수판 스킨 (세 프로그램 공통)
const deck = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'augments.json'), 'utf8'));
const chars = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'characters.json'), 'utf8'));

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

// ---------------- 변경 알림 (롱폴링) ----------------
const waiters = new Set();
function waitFor(req, ready, respond) {
  if (ready()) return respond();
  let done = false;
  const fire = () => { if (done) return; done = true; waiters.delete(fire); clearTimeout(t); respond(); };
  const t = setTimeout(fire, 25000); waiters.add(fire);
  req.on('close', () => { done = true; waiters.delete(fire); clearTimeout(t); });
}

// ---------------- 파티 ----------------
let partyRev = 1;
function partyTouch() { partyRev++; for (const w of [...waiters]) w(); try { bot.kick(); } catch {} }
const party = createParty({ deck, chars, file: path.join(ROOT, 'party.json'), onChange: partyTouch });
const PD = createPartyDiscord({ party });
function partyView(peek) {
  const cfg = bot.publicConfig();
  return { rev: partyRev, party: party.view({ peek }), discord: { ...bot.status(), guildId: cfg.guildId || '', guildSet: !!cfg.guildId, tokenSet: cfg.tokenSet, partyChannelId: cfg.partyChannelId || '' } };
}
const partyOps = {
  boardSkin({ id }) { skins.select(id); },   // 게임 중 점수판 스킨 고르기
  boardAnim({ anim }) { skins.setAnim(anim); },   // 점수판 등장 애니메이션
  boardReplay() { skins.replay(); },   // [▶ 미리보기]
  async open(p) {
    const ch = String(p.channelId || '').trim();
    if (!/^\d{15,21}$/.test(ch)) throw new Error('파티를 올릴 디스코드 채널 ID를 넣어 주세요.');
    // 채널이 설정한 서버에 있는지 확인 (다른 서버 채널이면 게시판은 올라가도 버튼이 안 먹힘)
    const g = await bot.channelGuild(ch);
    if (g.error) throw new Error(g.error);
    if (g.guildId && g.guildId !== bot.publicConfig().guildId) throw new Error(`이 채널은 설정한 서버(${bot.publicConfig().guildId || '미설정'})가 아니라 다른 서버(${g.guildId})에 있어요. 아래 "디스코드 연결"의 서버 ID를 ${g.guildId} 로 바꾸고 저장한 뒤 다시 열어 주세요.`);
    bot.setConfig({ partyChannelId: ch });
    party.open({ title: p.title, channelId: ch, maxPlayers: p.maxPlayers, initialChoices: p.initialChoices, bestOf: p.bestOf !== undefined ? p.bestOf : 3, finalBestOf: p.finalBestOf !== undefined ? p.finalBestOf : 5, loserPick: p.loserPick !== false, thirdPlace: !!p.thirdPlace });
  },
  end() { closingBoards.push(party.end()); },
  kick({ uid }) { party.kick(uid); },
  setMax({ max }) { party.setMax(max); },
  start() { party.start(); },
  winner({ side, whole }) { party.winner(side, { whole: !!whole }); },
  undoGame() { party.undoGame(); },
  loserAuto() { party.loserAuto(); },
  setLoserPick({ on }) { party.setLoserPick(on); },
  setThirdPlace({ on }) { party.setThirdPlace(on); },
  setBestOf({ n }) { party.setBestOf(n); }, setFinalBestOf({ n }) { party.setFinalBestOf(n); },
  undo() { party.undo(); },
  reveal({ force }) { party.reveal({ force }); },
  gm({ action, side, arg }) { party.gm(action, side, arg); },
  ask({ id, value }) { party.answerAsk(id, value); },
  skipAsks() { party.skipAsks(); },
  gameStart({ on }) { party.gameStart(on !== false); }, sideSwap() { party.sideSwap(); }, boardScore({ side, d }) { party.boardScore(side, d); }, boardReset() { party.boardReset(); },
  setOverlay(p) { party.setOverlay(p); },
  repost() { const P = party.raw(); if (!P) throw new Error('열려 있는 파티가 없습니다.'); if (P.board.messageId) closingBoards.push({ channelId: P.channelId, messageId: P.board.messageId, delete: true }); P.board = { messageId: null, hash: null }; party.changed(); },
};
// 디스코드 게시판 동기화 (봇의 동기화 순서 안에서 실행)
const closingBoards = [];
async function partySync({ api, post }) {
  while (closingBoards.length) {
    const c = closingBoards[0];
    if (c.channelId && c.messageId) {
      const req = c.delete ? api('DELETE', `/channels/${c.channelId}/messages/${c.messageId}`) : api('PATCH', `/channels/${c.channelId}/messages/${c.messageId}`, PD.renderClosed(c));
      await req.catch(e => { if (![10003, 10008].includes(e.code)) throw e; });
    }
    closingBoards.shift();
  }
  const P = party.raw(); if (!P || !/^\d{15,21}$/.test(P.channelId)) return;
  let posted = false;
  for (const f of P.feed.filter(x => !x.sent)) {
    const body = PD.renderFeed(f);
    if (body) { await post(P.channelId, body); posted = true; }
    f.sent = true;
  }
  const body = PD.renderBoard(); if (!body) return;
  const h = crypto.createHash('sha1').update(JSON.stringify(body)).digest('hex');
  // 새 알림이 올라가면 게시판을 지우고 맨 아래에 다시 올려 버튼이 늘 보이게 함
  if (posted && P.board.messageId) { await api('DELETE', `/channels/${P.channelId}/messages/${P.board.messageId}`).catch(() => {}); P.board.messageId = null; }
  if (!P.board.messageId) {
    const m = await post(P.channelId, body);
    if (party.raw() !== P) closingBoards.push({ channelId: P.channelId, messageId: m.id, title: P.title, champion: null });   // 올리는 사이 파티가 끝난 경우
    else { P.board.messageId = m.id; P.board.hash = h; }
  } else if (P.board.hash !== h) {
    try { await api('PATCH', `/channels/${P.channelId}/messages/${P.board.messageId}`, body); P.board.hash = h; }
    catch (e) { if (e.code === 10008) P.board.messageId = null; else throw e; }
  }
  party.save();
}

// ---------------- 보안: 이 PC에서만 열림 ----------------
const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];
const PROXY_HEADERS = ['x-forwarded-for', 'x-forwarded-host', 'forwarded', 'x-real-ip', 'cf-connecting-ip', 'cf-ray', 'cdn-loop', 'true-client-ip'];
const viaProxy = req => PROXY_HEADERS.some(h => req.headers[h] !== undefined);
const hostName = req => String(req.headers.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
const isLocal = req => LOOPBACK.includes(req.socket.remoteAddress) && !viaProxy(req) && LOCAL_HOSTS.includes(hostName(req));
const sameOrigin = req => { if (req.headers['x-ar'] !== '1') return false; const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === req.headers.host; } catch { return false; } };

// ---------------- HTTP ----------------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const json = (res, code, obj) => { if (res.writableEnded) return; res.writeHead(code, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const readBody = req => new Promise((ok, no) => { let b = ''; req.on('data', c => { b += c; if (b.length > 2e6) req.destroy(); }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { no(new Error('잘못된 요청')); } }); });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), Pn = url.pathname;
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
  if (!isLocal(req)) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('이 PC에서만 열 수 있습니다.'); }
  try {
    if (Pn === '/api/party/overlay') { const rev = Number(url.searchParams.get('rev')); return waitFor(req, () => partyRev !== rev, () => json(res, 200, { ...party.overlayView(), rev: partyRev, ...skins.view() })); }
    if (Pn.startsWith('/api/')) {
      if (!sameOrigin(req)) return json(res, 403, { ok: false, error: '이 PC의 방장 화면에서만 가능합니다.' });
      if (Pn === '/api/skins') return json(res, 200, { ok: true, current: skins.current(), anim: skins.anim(), list: skins.list() });   // 게임 중 점수판 스킨 목록
      if (Pn === '/api/party/poll') { const rev = Number(url.searchParams.get('rev')), peek = url.searchParams.get('peek') === '1'; return waitFor(req, () => partyRev !== rev, () => json(res, 200, partyView(peek))); }
      if (Pn === '/api/party/action' && req.method === 'POST') {
        const { type, ...p } = await readBody(req);
        if (!partyOps[type]) throw new Error('알 수 없는 동작: ' + type);
        await partyOps[type](p); partyTouch();
        return json(res, 200, { ok: true });
      }
      if (Pn === '/api/discord/config' && req.method === 'POST') { const { guildId } = await readBody(req); bot.setConfig({ guildId }); partyTouch(); return json(res, 200, { ok: true }); }
      if (Pn === '/api/discord/recheck' && req.method === 'POST') { const problems = await bot.recheck(); partyTouch(); return json(res, 200, { ok: true, problems }); }
      return json(res, 404, { ok: false });
    }
  } catch (e) { return json(res, 400, { ok: false, error: e.message }); }
  // ----- 정적 파일 -----
  let p = decodeURIComponent(Pn); if (p === '/') p = '/party.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});

const bot = createBot({ root: ROOT, changed: partyTouch, onParty: (id, user, x) => PD.onButton(id, user, x), partySync });

server.listen(PORT, '127.0.0.1', () => {
  console.log('\n  철권8 증강 능력 대전 · 파티 모드 실행 중');
  console.log(`  ▸ 방장 화면   http://localhost:${PORT}/`);
  console.log(`  ▸ VS 화면     http://localhost:${PORT}/overlay-vs.html  (화면 공유 창 / OBS 브라우저 소스 1920x1080)\n`);
  bot.start();
});
server.on('error', e => { console.log(e.code === 'EADDRINUSE' ? `  ✖ ${PORT}번 포트를 이미 쓰고 있습니다. 파티 모드가 이미 켜져 있는지 확인하세요.` : '  ✖ ' + e.message); process.exit(1); });
