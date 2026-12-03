// 파티 모드 엔진 — 디스코드 사람들이 모여 한 판(즉석 토너먼트) 하고 끝내는 게임
// 증강 규칙은 대회용 규칙 엔진(engine.js)을 파티마다 새로 하나 만들어 그대로 씁니다.
// 화면(디스코드 버튼 / 나중의 디스코드 액티비티)은 아래 네 가지로만 엔진을 다룹니다.
//   join(uid, name) · leave(uid) · me(uid) · act(uid, op, arg)
// 대회 진행 기록(state.json)과는 따로 party.json 에 저장하고, 파티를 끝내면 지웁니다.
const fs = require('fs');
const crypto = require('crypto');
const { createEngine, defaultState, normName } = require('./engine');

const MIN = 2, MAX = 16;
const rid = () => crypto.randomBytes(4).toString('hex');
const roundName = (r, total) => { const left = 2 ** (total - r); return left === 2 ? '결승' : left === 4 ? '4강' : `${left}강`; };

// 파티 모드에서만 바뀌는 카드 (docs/adr/0007) — 주최자 대신 참가자 중 한 명이 플레이
const PARTY_CARD_OVERRIDES = {
  'stand-user': {
    effect: '이번 대진에서 나 대신 내가 지목한 파티 참가자 한 명이 플레이함',
    memo: '파티 모드 전용 효과. 공개될 때 이번 경기 두 사람을 뺀 참가자 중에서 지목. 지목된 사람이 자기 계정으로 대전하고 캐릭터도 직접 고름. 다른 증강 효과는 그대로 적용. 두 명뿐인 파티면 효과 없음. 파티에 단 1장, 모방으로 복사 불가',
  },
};
const partyDeck = deck => ({ ...deck, cards: deck.cards.map(c => PARTY_CARD_OVERRIDES[c.id] ? { ...c, ...PARTY_CARD_OVERRIDES[c.id] } : c) });

function createParty({ deck: baseDeck, chars, file, onChange, rng }) {
  const deck = partyDeck(baseDeck);
  const R = rng || { int: n => crypto.randomInt(n) };
  let P = null, E = null, saveT = null;
  try { P = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  if (P) E = mkEngine();

  function mkEngine() { return createEngine({ deck, chars, state: P.eng, rng: R }); }
  function save() {
    clearTimeout(saveT);
    saveT = setTimeout(() => { if (P) fs.writeFile(file, JSON.stringify(P), () => {}); else fs.unlink(file, () => {}); }, 200);
  }
  function changed() { if (P) P.rev++; save(); onChange && onChange(); }
  const need = () => { if (!P) throw new Error('열려 있는 파티가 없습니다.'); };
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = R.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const member = uid => P && P.members.find(m => m.uid === String(uid)) || null;
  const pidOf = uid => { const m = member(uid); return m ? m.pid : null; };
  const nameOf = uid => { const m = member(uid); return m ? m.name : '?'; };
  const feed = (type, data = {}) => { P.feed.push({ id: rid(), type, data, t: Date.now(), sent: false }); if (P.feed.length > 200) P.feed.splice(0, P.feed.length - 200); };

  // ---------------- 파티 열기 / 닫기 (방장) ----------------
  function open({ title, channelId, maxPlayers, initialChoices } = {}) {
    if (P && P.status !== 'done') throw new Error('이미 진행 중인 파티가 있습니다. 먼저 종료하세요.');
    const eng = defaultState();
    eng.tournament = String(title || '').trim().slice(0, 60) || '증강 능력 대전 파티';
    eng.settings.initialChoices = Math.max(1, Math.min(5, Math.round(Number(initialChoices) || 3)));
    P = {
      id: rid(), title: eng.tournament, status: 'lobby', channelId: String(channelId || '').trim(),
      maxPlayers: Math.max(MIN, Math.min(MAX, Math.round(Number(maxPlayers) || 8))),
      members: [], bracket: null, champion: null, eng, feed: [], board: { messageId: null, hash: null },
      overlay: { mode: 'match', showEffect: true, sound: true, volume: 0.7, anim: 'clash', replayAt: 0 },
      createdAt: Date.now(), startedAt: null, endedAt: null, rev: 1,
    };
    E = mkEngine();
    E.log(`파티 열림: ${P.title}`);
    changed(); return P;
  }
  // 종료: 게시판 메시지 정리를 위해 마지막 정보를 돌려줌
  function end() {
    need();
    const last = { channelId: P.channelId, messageId: P.board.messageId, title: P.title, champion: P.champion ? nameOf(P.champion) : null };
    P = null; E = null; save(); onChange && onChange();
    return last;
  }

  // ---------------- 참가 ----------------
  function join(uid, name) {
    need(); uid = String(uid);
    if (P.status !== 'lobby') throw new Error('이미 게임이 시작되어 참가할 수 없어요. 다음 판에 함께해요!');
    if (member(uid)) return { already: true };
    if (P.members.length >= P.maxPlayers) throw new Error(`정원(${P.maxPlayers}명)이 다 찼어요.`);
    let n = String(name || '').trim().slice(0, 24) || '참가자';
    const base = n; let i = 2; while (P.members.some(m => normName(m.name) === normName(n))) n = `${base} (${i++})`;
    P.members.push({ uid, name: n, pid: null, joinedAt: Date.now() });
    E.log(`참가: ${n}`); changed(); return { name: n };
  }
  function leave(uid) {
    need(); const m = member(uid); if (!m) throw new Error('참가하지 않았어요.');
    if (P.status !== 'lobby') throw new Error('게임 중에는 나갈 수 없어요. 방장에게 기권 처리를 부탁하세요.');
    P.members = P.members.filter(x => x.uid !== m.uid); E.log(`나감: ${m.name}`); changed();
  }
  function kick(uid) { need(); if (P.status !== 'lobby') throw new Error('게임 중에는 내보낼 수 없습니다. 경기에서 상대 승으로 처리하세요.'); leave(uid); }
  function setMax(n) { need(); const v = Math.max(MIN, Math.min(MAX, Math.round(Number(n) || 8))); if (v < P.members.length) throw new Error('지금 참가자보다 적게 줄일 수 없습니다.'); P.maxPlayers = v; changed(); }

  // ---------------- 시작과 대진 ----------------
  function buildBracket(uids) {
    let size = 2; while (size < uids.length) size *= 2;
    const seeds = shuffle(uids.slice()); while (seeds.length < size) seeds.push(null);
    const pairs = []; for (let i = 0; i < size / 2; i++) pairs.push([seeds[i], seeds[size - 1 - i]]);   // 부전승이 한쪽에 몰리지 않게
    const rounds = [shuffle(pairs).map(([a, b]) => ({ a, b, w: null, mid: null, bye: false }))];
    for (let n = size / 4; n >= 1; n /= 2) rounds.push(Array.from({ length: n }, () => ({ a: null, b: null, w: null, mid: null, bye: false })));
    return { rounds, total: rounds.length };
  }
  function advance() {
    const T = P.bracket; let moved = true;
    while (moved) {
      moved = false;
      T.rounds.forEach((rd, r) => rd.forEach((s, i) => {
        if (!s.w && r === 0 && (s.a === null) !== (s.b === null)) { s.w = s.a || s.b; s.bye = true; moved = true; }
        if (s.w && r + 1 < T.total) { const nx = T.rounds[r + 1][Math.floor(i / 2)], key = i % 2 ? 'b' : 'a'; if (nx[key] !== s.w) { nx[key] = s.w; moved = true; } }
      }));
    }
  }
  function start() {
    need();
    if (P.status !== 'lobby') throw new Error('이미 시작했습니다.');
    if (P.members.length < MIN) throw new Error(`${MIN}명 이상 모여야 시작할 수 있어요.`);
    for (const m of P.members) m.pid = E.ensurePlayer(m.name).id;
    P.bracket = buildBracket(P.members.map(m => m.uid)); advance();
    E.assignAll();   // 모두에게 첫 증강 후보 3장
    P.status = 'playing'; P.startedAt = Date.now();
    feed('start', { count: P.members.length });
    tick(); changed();
  }
  // 대진표 순서대로 나열 (라운드 → 칸)
  const slots = () => P.bracket ? P.bracket.rounds.flatMap((rd, r) => rd.map((s, i) => ({ s, r, i }))) : [];
  function current() { return slots().find(x => x.s.mid && !x.s.w) || null; }
  // 양쪽이 정해진 칸은 경기를 만들고, 지금 경기는 선택이 끝나면 바로 공개
  function tick() {
    if (!P || P.status !== 'playing') return;
    for (const { s, r } of slots()) {
      if (s.a && s.b && !s.w && !s.mid) {
        const m = E.createMatch({ round: roundName(r, P.bracket.total), p1: nameOf(s.a), p2: nameOf(s.b) });
        s.mid = m.id;
      }
    }
    const cur = current();
    E.S.featured = cur ? cur.s.mid : null;
    if (cur) { const m = E.S.matches[cur.s.mid]; if (m && E.canReveal(m)) E.reveal(m.id); if (m) standUser(m); }
    // 엔진 알림 중 공개·결과는 채널에 올림
    for (const a of E.S.announce.filter(x => !x.sent)) { a.sent = true; if (a.type === 'reveal' || a.type === 'update') feed(a.type, a.data); }
    const fin = P.bracket.rounds[P.bracket.total - 1][0];
    if (fin.w) { P.status = 'done'; P.champion = fin.w; P.endedAt = Date.now(); E.log(`우승: ${nameOf(fin.w)}`); feed('champion', { uid: fin.w }); }
  }
  // 스탠드 술사(파티판): 공개되면 카드 주인이 대신 플레이할 사람을 지목 (금태양으로 넘어가면 넘겨받은 쪽이 지목)
  function standUser(m) {
    if (m.status !== 'revealed' || !m.eff) return;
    for (const side of ['p1', 'p2']) {
      const key = `stand_${side}`;
      if (m.eff[side] !== 'stand-user' || m.extras[key]) continue;
      const pool = P.members.filter(x => x.pid && x.pid !== m.p1 && x.pid !== m.p2);
      const holder = E.S.players[m[side]].name;
      if (!pool.length) { m.extras[key] = { name: null, t: Date.now() }; m.notes.push(`스탠드 술사: 대신 플레이할 사람이 없어 효과 없음 (${holder})`); continue; }
      m.extras[key] = { pending: true, options: pool.map(x => x.uid), t: Date.now() };
      m.notes.push(`스탠드 술사: ${holder}이(가) 대신할 사람을 지목하는 중`);
    }
  }
  const standPending = m => m && m.extras ? ['p1', 'p2'].filter(s => m.extras[`stand_${s}`] && m.extras[`stand_${s}`].pending) : [];
  function setStand(m, side, uid, how) {
    const x = m.extras[`stand_${side}`];
    if (!x || !x.pending) throw new Error('지목할 것이 없어요.');
    if (!x.options.includes(String(uid))) throw new Error('지목할 수 없는 사람이에요.');
    const holder = E.S.players[m[side]].name, name = nameOf(uid);
    m.extras[`stand_${side}`] = { name, uid: String(uid), t: Date.now() };
    m.notes.push(`스탠드 술사: ${holder} 대신 ${name}이(가) 플레이${how ? ` (${how})` : ''}`);
    E.log(`[${m.round}] 스탠드 술사 → ${holder} 대신 ${name}${how ? ` (${how})` : ''}`);
    feed('stand', { matchId: m.id, side });
  }
  // 방장: 주인이 오래 고르지 못할 때 랜덤으로 지목
  function standRandom() {
    const { m } = curMatch(); const sides = standPending(m);
    if (!sides.length) throw new Error('지목을 기다리는 스탠드 술사가 없습니다.');
    for (const s of sides) { const o = m.extras[`stand_${s}`].options; setStand(m, s, o[R.int(o.length)], '방장이 랜덤 지목'); }
    tick(); changed();
  }
  function curMatch() { need(); const c = current(); if (!c) throw new Error('진행 중인 경기가 없습니다.'); return { c, m: E.S.matches[c.s.mid] }; }

  // ---------------- 경기 진행 (방장) ----------------
  function winner(side) {
    need(); if (P.status !== 'playing') throw new Error('게임 중이 아닙니다.');
    const { c, m } = curMatch();
    if (standPending(m).length) throw new Error('스탠드 술사 주인이 아직 대신할 사람을 지목하지 않았어요. 기다리거나 "랜덤 지목"을 누르세요.');
    E.setWinner(m.id, side, { eliminate: true });
    c.s.w = side === 'p1' ? c.s.a : c.s.b;
    feed('result', { matchId: m.id, final: c.r === P.bracket.total - 1 });
    advance(); tick(); changed();
  }
  // 마지막으로 끝난 경기의 결과 취소 (승자가 아직 고르지 않았고, 다음 경기가 공개 전일 때)
  function undo() {
    need(); if (!P.bracket) throw new Error('되돌릴 경기가 없습니다.');
    const done = slots().filter(x => x.s.mid && x.s.w).sort((a, b) => E.S.matches[b.s.mid].doneAt - E.S.matches[a.s.mid].doneAt)[0];
    if (!done) throw new Error('되돌릴 경기가 없습니다.');
    const { s, r, i } = done;
    const m = E.S.matches[s.mid], W = E.S.players[m[m.winner]];
    if (!W.pending || W.pending.matchId !== m.id) throw new Error(`${W.name} 님이 이미 승리 후 선택을 마쳐 되돌릴 수 없습니다.`);
    if (r + 1 < P.bracket.total) {
      const nx = P.bracket.rounds[r + 1][Math.floor(i / 2)], key = i % 2 ? 'b' : 'a';
      if (nx.mid) {
        const m2 = E.S.matches[nx.mid];
        if (m2 && m2.status !== 'waiting') throw new Error('다음 경기가 이미 공개되어 되돌릴 수 없습니다.');
        delete E.S.matches[nx.mid]; E.S.matchOrder = E.S.matchOrder.filter(x => x !== nx.mid); nx.mid = null;
      }
      nx[key] = null;
    }
    E.undoWinner(s.mid);
    s.w = null;
    if (P.status === 'done') { P.status = 'playing'; P.champion = null; P.endedAt = null; }
    tick(); changed();
  }
  function reveal({ force } = {}) { const { m } = curMatch(); E.reveal(m.id, { force: !!force }); tick(); changed(); }
  // 공개 후 입력 (봉인술 기술명 · 거울 캐릭터 · 금태양 · 스핑크스 · 해제) — 주최자가 참가자 말을 듣고 대신 입력
  function answerAsk(id, value) { const { m } = curMatch(); const a = E.pendingAsks(m.id).find(x => x.id === id); if (!a) throw new Error('이미 정해졌어요.'); E.answerAsk(m.id, id, value, a.who); tick(); changed(); }
  // 게임 시작(경기 중 화면) · 좌우 바꾸기 · 점수판 점수 — 화면 공유/OBS의 VS 화면(overlay-vs.html)용
  const ingameNow = () => { const c = P && current(), m = c && E.S.matches[c.s.mid]; return !!(m && P.ingame === m.id && m.status === 'revealed'); };
  function gameStart(on) { const { m } = curMatch(); if (on && m.status !== 'revealed') throw new Error('증강이 공개된 뒤에 시작할 수 있어요.'); if (on && E.pendingAsks(m.id).length) throw new Error('공개 후 입력을 먼저 마쳐 주세요.'); P.ingame = on ? m.id : null; changed(); }
  function sideSwap() { need(); P.sideSwap = !P.sideSwap; changed(); }
  function boardScore(side, d) { const { m } = curMatch(); if (!['p1', 'p2'].includes(side)) throw new Error('잘못된 요청'); if (!P.score || P.score.mid !== m.id) P.score = { mid: m.id, p1: 0, p2: 0 }; P.score[side] = Math.max(0, Math.min(99, P.score[side] + (Number(d) < 0 ? -1 : 1))); if (Number(d) > 0) E.rerollRandomChar(m.id, `점수 ${P.score.p1}:${P.score.p2}`); changed(); }   // 점수가 오르면 운명의 장난 다시 뽑기
  function boardReset() { const { m } = curMatch(); P.score = { mid: m.id, p1: 0, p2: 0 }; changed(); }
  const scoreOf = m => P && P.score && m && P.score.mid === m.id ? P.score : { p1: 0, p2: 0 };
  function skipAsks() { const { m } = curMatch(); E.skipAsks(m.id, '주최자: 공개 후 입력을 건너뜀'); tick(); changed(); }
  function gm(action, side, arg) { const { m } = curMatch(); E.gmAction(m.id, action, side || null, arg); tick(); changed(); }
  function setOverlay(p = {}) {
    need(); const o = { ...P.overlay };
    if (p.mode) { if (!['match', 'hidden'].includes(p.mode)) throw new Error('표시 모드 오류'); o.mode = p.mode; }
    if (p.showEffect !== undefined) o.showEffect = !!p.showEffect;
    if (p.sound !== undefined) o.sound = !!p.sound;
    if (p.volume !== undefined) o.volume = Math.max(0, Math.min(1, Number(p.volume) || 0));
    if (p.anim) { if (!['gacha', 'clash', 'flip'].includes(p.anim)) throw new Error('연출 종류 오류'); o.anim = p.anim; }
    if (p.replay) o.replayAt = Date.now();
    P.overlay = o; changed();
  }
  function setChannel(id) { need(); P.channelId = String(id || '').trim(); P.board = { messageId: null, hash: null }; changed(); }

  // ---------------- 참가자 동작 ----------------
  const OPS = {
    pick: (pid, arg) => { const p = E.S.players[pid]; if (!p.pending || p.pending.type !== 'initialPick') throw new Error('이미 첫 증강을 골랐어요.'); E.resolvePending(pid, arg); },
    win: (pid, arg) => { const p = E.S.players[pid]; if (!p.pending || p.pending.type !== 'afterWin') throw new Error('이미 선택을 마쳤어요.'); if (!['keep', 'loot', 'new'].includes(arg)) throw new Error('알 수 없는 선택'); E.resolvePending(pid, arg); },
    adopt: (pid, arg) => { const p = E.S.players[pid]; if (!p.pending || p.pending.type !== 'adopt') throw new Error('이미 선택을 마쳤어요.'); E.resolvePending(pid, arg); },
    dice: pid => {
      const m = E.activeMatchOf(pid); if (!m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.');
      const side = m.p1 === pid ? 'p1' : 'p2';
      if (m.eff[side] !== 'throw-immune') throw new Error('잡기 면역 카드가 있을 때만 굴릴 수 있어요.');
      E.gmAction(m.id, 'dice', side, 5);
    },
    stand: (pid, arg) => {
      const m = E.activeMatchOf(pid); if (!m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.');
      const side = m.p1 === pid ? 'p1' : 'p2';
      if (!standPending(m).includes(side)) throw new Error('이미 지목했거나 지목할 것이 없어요.');
      setStand(m, side, arg);
    },
  };
  function act(uid, op, arg) {
    need(); const pid = pidOf(uid);
    if (!pid) throw new Error(member(uid) ? '게임이 아직 시작되지 않았어요.' : '이 파티에 참가하지 않았어요.');
    if (P.status === 'done' && op !== 'dice') throw new Error('게임이 끝났어요.');
    if (!OPS[op]) throw new Error('알 수 없는 동작');
    OPS[op](pid, arg); tick(); changed();
    return me(uid);
  }

  // ---------------- 보기 ----------------
  function pendingView(p) {
    const pd = p.pending; if (!pd) return null;
    if (pd.type === 'initialPick') return { type: 'initialPick', options: pd.options.map(E.cardView) };
    if (pd.type === 'adopt') return { type: 'adopt', options: pd.options.map(E.cardView) };
    if (pd.type === 'afterWin') return { type: 'afterWin', options: pd.options, current: E.cardView(p.card), loot: E.cardView(pd.loot), newCard: E.cardView(pd.newCard), from: (E.S.players[pd.from] || {}).name || '' };
    return null;
  }
  // 한 사람의 개인 화면 데이터 (디스코드 "나만 보기" / 액티비티 공용)
  function me(uid) {
    if (!P) return { phase: 'none' };
    const mem = member(uid);
    const base = { phase: P.status, title: P.title, joined: !!mem, name: mem ? mem.name : null, count: P.members.length, max: P.maxPlayers };
    if (!mem || !mem.pid) return base;
    const p = E.S.players[mem.pid];
    const m = E.activeMatchOf(p.id);
    let match = null;
    if (m) {
      const v = E.matchView(m, p.id), mine = m.p1 === p.id ? 'p1' : 'p2', op = mine === 'p1' ? 'p2' : 'p1';
      const isCur = E.S.featured === m.id;
      match = { id: m.id, round: m.round, status: m.status, current: isCur, side: mine, opponent: v[op].name, mine: v[mine].card, theirs: v[op].card, extras: m.extras || {}, notes: v.notes,
        canDice: m.status === 'revealed' && m.eff && m.eff[mine] === 'throw-immune' };
    }
    // 경기가 없으면 다음 상대가 정해지길 기다리는 중 (부전승 포함)
    let waitingFor = null;
    if (!m && p.status === 'active' && P.status === 'playing') {
      const at = slots().filter(x => x.s.a === uid || x.s.b === uid).pop();
      waitingFor = at ? `${roundName(at.r, P.bracket.total)} 상대를 기다리는 중` : null;
    }
    let pending = P.status === 'done' ? null : pendingView(p);
    if (!pending && m && match && standPending(m).includes(match.side)) pending = { type: 'stand', options: m.extras[`stand_${match.side}`].options.map(u => ({ uid: u, name: nameOf(u) })) };
    return { ...base, status: p.status, card: E.cardView(p.card), pending, match, waitingFor,
      champion: P.champion ? nameOf(P.champion) : null, isChampion: P.champion === mem.uid };
  }
  // 방장 화면 / 디스코드 게시판용 전체 보기 (peek=false 면 공개 전 카드는 숨김)
  function view({ peek } = {}) {
    if (!P) return { open: false };
    const cur = current(), curM = cur ? E.S.matches[cur.s.mid] : null;
    const pl = mem => mem.pid ? E.S.players[mem.pid] : null;
    return {
      open: true, id: P.id, title: P.title, status: P.status, channelId: P.channelId, maxPlayers: P.maxPlayers, rev: P.rev,
      members: P.members.map(mem => { const p = pl(mem); return { uid: mem.uid, name: mem.name, status: p ? p.status : 'lobby', pending: p && p.pending ? p.pending.type : null,
        card: p && peek ? E.cardView(p.card) : null, hasCard: !!(p && p.card) }; }),
      bracket: P.bracket ? P.bracket.rounds.map((rd, r) => ({ name: roundName(r, P.bracket.total), slots: rd.map(s => ({ a: s.a ? nameOf(s.a) : null, b: s.b ? nameOf(s.b) : null, w: s.w ? nameOf(s.w) : null, bye: s.bye, mid: s.mid, now: !!(cur && cur.s === s) })) })) : null,
      current: curM ? { ...E.matchView(curM), ingame: ingameNow(), sideSwap: !!P.sideSwap, score: scoreOf(curM), standPending: standPending(curM).length > 0, askList: curM.status === 'revealed' ? E.pendingAsks(curM.id) : [],
        blockers: [...[curM.p1, curM.p2].map(id => E.S.players[id]).filter(p => p.pending).map(p => p.name), ...standPending(curM).map(s => `${E.S.players[curM[s]].name}(스탠드 술사 지목)`)] } : null,
      champion: P.champion ? { name: nameOf(P.champion), card: E.cardView((E.S.players[pidOf(P.champion)] || {}).card) } : null,
      overlay: P.overlay, discard: E.S.discard.length,
      log: E.S.log.slice(-40).reverse().map(l => ({ t: l.t, text: l.text })),
    };
  }
  function overlayView() {
    if (!P) return { rev: 0, tournament: '', overlay: { mode: 'hidden' }, match: null };
    const cur = current();
    let m = cur ? E.S.matches[cur.s.mid] : null;
    if (!m && P.status === 'done') { const fin = P.bracket.rounds[P.bracket.total - 1][0]; m = E.S.matches[fin.mid] || null; }
    return { rev: P.rev, tournament: P.title, overlay: P.overlay, match: m ? E.matchView(m) : null, ingame: ingameNow(), sideSwap: !!P.sideSwap, board: m ? { title: P.title, ...(({ p1, p2 }) => ({ p1, p2 }))(scoreOf(m)) } : null };
  }

  return {
    answerAsk, skipAsks, gameStart, sideSwap, boardScore, boardReset,
    raw: () => P, engine: () => E, save, changed,
    open, end, join, leave, kick, setMax, start, winner, undo, reveal, gm, standRandom, setOverlay, setChannel,
    act, me, view, overlayView, nameOf, roundName,
  };
}

module.exports = { createParty, roundName };
