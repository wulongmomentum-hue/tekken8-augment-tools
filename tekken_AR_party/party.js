// 파티 모드 엔진 — 디스코드 사람들이 모여 한 판(즉석 토너먼트) 하고 끝내는 게임
// 증강 규칙은 대회용 규칙 엔진(engine.js)을 파티마다 새로 하나 만들어 그대로 씁니다.
// 화면(디스코드 버튼 / 나중의 디스코드 액티비티)은 아래 네 가지로만 엔진을 다룹니다.
//   join(uid, name) · leave(uid) · me(uid) · act(uid, op, arg)
// 대회 진행 기록(state.json)과는 따로 party.json 에 저장하고, 파티를 끝내면 지웁니다.
const fs = require('fs');
const crypto = require('crypto');
const { createEngine, defaultState, normName } = require('./engine');
const { createPicks } = require('./picks');

const MIN = 2, MAX = 16;
const rid = () => crypto.randomBytes(4).toString('hex');
const roundName = (r, total) => { const left = 2 ** (total - r); return left === 2 ? '결승' : left === 4 ? '4강' : `${left}강`; };

function createParty({ deck, chars, file, onChange, rng }) {
  const R = rng || { int: n => crypto.randomInt(n) };
  let P = null, E = null, saveT = null;
  try { P = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  if (P) E = mkEngine();

  // 공개 후 입력: 캐릭터 밴 · 운명 지정 · 운명의 화살 · 스탠드 술사는 대회 프로그램과 같은 picks.js (docs/adr/0014)
  const HOST = '주최자';
  const picks = createPicks({ E: () => E, chars, players: () => E.S.players, onToss: () => { P.ingame = null; },   // 동전은 VS 화면에서 보임
    standOptions: m => [HOST, ...P.members.filter(x => x.pid && x.pid !== m.p1 && x.pid !== m.p2).map(x => x.name)] });
  const allAsks = m => (m && m.status === 'revealed' ? picks.merge(m) : []);
  // 새로 열린 입력은 그 사람을 채널에서 한 번 부름
  function askCheck(m) {
    if (m.status !== 'revealed') return;
    picks.check(m); P.askTold = P.askTold || {};
    for (const a of allAsks(m)) { const k = `${m.id}:${m.revealedAt}:${a.id}`; if (!P.askTold[k]) { P.askTold[k] = 1; feed('ask', { matchId: m.id, side: a.side, kind: a.kind, title: a.title }); } }
  }
  function putAsk(m, a, value, how) {
    if (picks.owns(a.id)) picks.answer(m, a.id, value, value === '__random' ? '랜덤' : how); else E.answerAsk(m.id, a.id, value, how);
    if (a.kind === 'stand') feed('stand', { matchId: m.id, side: a.holder });
  }

  function mkEngine() { return createEngine({ deck, chars, state: P.eng, rng: R, hostBans: true, hostOpen: m => picks.list(m) }); }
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
  function open({ title, channelId, maxPlayers, initialChoices, bestOf, finalBestOf, loserPick, thirdPlace } = {}) {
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
      bestOf: [1, 3, 5].includes(Number(bestOf)) ? Number(bestOf) : 1, finalBestOf: [1, 3, 5].includes(Number(finalBestOf)) ? Number(finalBestOf) : 0, series: {}, loserPick: loserPick !== false, thirdPlace: !!thirdPlace,   // thirdPlace: 3·4위전 (ADR 0011)   // loserPick: 판에서 진 쪽이 유지 / 새 카드 고르기   // 대진마다 몇 판 승부 (1 = 단판, 3 = 3판 2선승, 5 = 5판 3선승) · ADR 0009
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
  // 3·4위전: 준결승 두 경기의 진 사람끼리, 결승 전에 (준결승이 부전승이면 열지 않음)
  function fillThird() {
    const T = P.bracket; if (!T) return;
    if (!P.thirdPlace || T.total < 2) { if (T.third && !T.third.mid) delete T.third; return; }
    const semis = T.rounds[T.total - 2];
    if (semis.some(s => s.bye || (s.w && (!s.a || !s.b)))) { if (T.third && !T.third.mid) delete T.third; return; }
    T.third = T.third || { a: null, b: null, w: null, mid: null, bye: false, third: true };
    semis.forEach((s, i) => { const key = i % 2 ? 'b' : 'a'; if (!T.third.mid) T.third[key] = s.w ? (s.w === s.a ? s.b : s.a) : null; });
  }
  function setThirdPlace(on) {
    need(); on = !!on;
    const T = P.bracket;
    if (T && T.third && T.third.mid) throw new Error('3·4위전이 이미 만들어져서 바꿀 수 없어요.');
    if (T && T.total >= 2 && T.rounds[T.total - 2].some(s => s.w && !s.bye) && on) throw new Error('준결승 결과가 이미 나와서 3·4위전을 새로 켤 수 없어요.');
    P.thirdPlace = on; if (T) fillThird(); E.log(`3·4위전: ${on ? '함' : '안 함'}`); tick(); changed();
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
    fillThird();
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
  const slots = () => {
    if (!P.bracket) return [];
    const T = P.bracket, all = T.rounds.flatMap((rd, r) => rd.map((s, i) => ({ s, r, i })));
    if (!T.third) return all;
    const fi = all.findIndex(x => x.r === T.total - 1);
    return [...all.slice(0, fi), { s: T.third, r: 'third', i: 0 }, ...all.slice(fi)];
  };
  function current() { return slots().find(x => x.s.mid && !x.s.w) || null; }
  // 양쪽이 정해진 칸은 경기를 만들고, 지금 경기는 선택이 끝나면 바로 공개
  function tick() {
    if (!P || P.status !== 'playing') return;
    for (const { s, r } of slots()) {
      if (s.a && s.b && !s.w && !s.mid) {
        if (r === 'third') for (const u of [s.a, s.b]) { const p = E.S.players[pidOf(u)]; if (p && p.status !== 'active') { p.status = 'active'; E.log(`${p.name}: 3·4위전 출전`, p.id); } }
        const m = E.createMatch({ round: r === 'third' ? '3·4위전' : roundName(r, P.bracket.total), p1: nameOf(s.a), p2: nameOf(s.b) });
        s.mid = m.id;
      }
    }
    { const t = P.bracket.third, m = t && t.mid && E.S.matches[t.mid];   // 준결승 승자가 약탈해 가서 카드가 없으면 새 카드 (공개 전)
      if (m && m.status === 'waiting') for (const id of [m.p1, m.p2]) { const p = E.S.players[id]; if (p && !p.card && !p.pending) E.redraw(p.id, { discardOld: false, how: '3·4위전 새 카드 (카드가 없어서)' }); } }
    const cur = current();
    E.S.featured = cur ? cur.s.mid : null;
    if (cur) { const m = E.S.matches[cur.s.mid]; if (m && E.canReveal(m)) E.reveal(m.id); if (m) askCheck(m); }
    // 엔진 알림 중 공개·결과는 채널에 올림
    for (const a of E.S.announce.filter(x => !x.sent)) {
      a.sent = true;
      if (a.type === 'reveal') { P.called = P.called || {}; if (P.called[a.data.matchId]) continue; P.called[a.data.matchId] = 1; }   // 경기 시작 알림은 대진마다 한 번 (패배 후 새 카드로 다시 공개돼도 또 부르지 않음)
      if (a.type === 'reveal' || a.type === 'update') feed(a.type, a.data);
    }
    const fin = P.bracket.rounds[P.bracket.total - 1][0];
    if (fin.w) { P.status = 'done'; P.champion = fin.w; P.endedAt = Date.now(); E.log(`우승: ${nameOf(fin.w)}`); feed('champion', { uid: fin.w }); }
  }
  function curMatch() { need(); const c = current(); if (!c) throw new Error('진행 중인 경기가 없습니다.'); return { c, m: E.S.matches[c.s.mid] }; }

  // ---------------- 경기 진행 (방장) ----------------
  // N판 승부: 판마다 점수를 쌓고, 먼저 필요한 승수에 닿으면 대진 승리. 도박사는 이긴 판을 2승으로 침 (치지직 미니 토너먼트와 같은 규칙)
  const bestOf = m => (P && ((P.finalBestOf && m && m.round === '결승') ? P.finalBestOf : P.bestOf)) || 1, needWins = m => Math.ceil(bestOf(m) / 2);   // 결승만 다르게 할 수 있음 (finalBestOf 0 = 같음)
  const seriesOf = m => { P.series = P.series || {}; return P.series[m.id] || (P.series[m.id] = { p1: 0, p2: 0, games: [] }); };
  function seriesView(m) { if (!m || bestOf(m) === 1) return null; const s = (P.series || {})[m.id] || { p1: 0, p2: 0, games: [] }; return { p1: s.p1, p2: s.p2, game: s.games.length + 1, need: needWins(m), bestOf: bestOf(m) }; }
  function setBestOf(n) {
    need(); n = Number(n); if (![1, 3, 5].includes(n)) throw new Error('몇 판 승부는 1 · 3 · 5 중에서 골라 주세요.');
    const c = P.status === 'playing' && current(), m = c && E.S.matches[c.s.mid], s = m && !(P.finalBestOf && m.round === '결승') && (P.series || {})[m.id];
    if (s && (s.p1 >= Math.ceil(n / 2) || s.p2 >= Math.ceil(n / 2))) throw new Error('지금 경기 점수가 이미 그 승수에 닿아 있어요. 판 결과를 되돌린 뒤 바꿔 주세요.');
    P.bestOf = n; E.log(`대진 방식: ${n === 1 ? '단판' : `${n}판 ${Math.ceil(n / 2)}선승`}`); changed();
  }
  function setFinalBestOf(n) {
    need(); n = Number(n); if (![0, 1, 3, 5].includes(n)) throw new Error('결승 판 수는 1 · 3 · 5 중에서 골라 주세요.');
    const c = P.status === 'playing' && current(), m = c && E.S.matches[c.s.mid], s = m && m.round === '결승' && (P.series || {})[m.id], w = Math.ceil((n || P.bestOf) / 2);
    if (s && (s.p1 >= w || s.p2 >= w)) throw new Error('결승 점수가 이미 그 승수에 닿아 있어요. 판 결과를 되돌린 뒤 바꿔 주세요.');
    P.finalBestOf = n; E.log(`결승: ${n ? `${n}판 ${Math.ceil(n / 2)}선승` : '다른 대진과 같음'}`); changed();
  }
  function winner(side, opt = {}) {
    need(); if (P.status !== 'playing') throw new Error('게임 중이 아닙니다.');
    const { c, m } = curMatch();
    if (!['p1', 'p2'].includes(side)) throw new Error('승자를 고르세요.');
    { const a = allAsks(m)[0]; if (a) throw new Error(`공개 후 입력이 남아 있어요: ${a.who} — ${a.title}`); }
    { const lp = [m.p1, m.p2].map(id => E.S.players[id]).find(p => p.pending && p.pending.type === 'loserPick'); if (lp) throw new Error(`${lp.name} 님의 패배 후 선택을 먼저 마쳐 주세요 (안 되면 "자동 유지").`); }
    if (!opt.whole && needWins(m) > 1) {
      if (m.status !== 'revealed') throw new Error('아직 공개 전이에요.');
      const s = seriesOf(m), pts = m.eff && m.eff[side] === 'gambler' ? 2 : 1;
      s[side] += pts; s.games.push({ side, pts });
      E.log(`${s.games.length}판: ${E.S.players[m[side]].name} 승리${pts > 1 ? ' (🎲 도박사 2승)' : ''} — ${E.S.players[m.p1].name} ${s.p1} : ${s.p2} ${E.S.players[m.p2].name}`);
      s.closer = s[side] >= needWins(m);   // 이 판으로 대진이 끝남 (결과 취소 때 이 판도 되돌림)
      if (s[side] < needWins(m)) {
        P.ingame = null; E.rerollRandomChar(m.id, `${s.games.length + 1}판째`);   // 운명의 장난은 판마다 새 캐릭터
        if (P.loserPick !== false) { const ls = side === 'p1' ? 'p2' : 'p1'; try { if (E.offerLoserPick(m.id, ls)) feed('loserPick', { matchId: m.id, side: ls }); } catch (e) { E.log(`패배 후 선택을 열지 못함: ${e.message}`); } }
        changed(); return;
      }
    }
    E.setWinner(m.id, side, { eliminate: true });
    c.s.w = side === 'p1' ? c.s.a : c.s.b;
    if (c.r === 'third') { const W = E.S.players[m[side]]; if (W.pending && W.pending.type === 'afterWin') W.pending = null; }   // 3·4위전 승자는 다음 경기가 없어서 선택 없음
    const sc = scoreOf(m);   // 결과 글에 넣을 점수 (N판 승부면 판 점수, 단판이면 점수판을 썼을 때만)
    feed('result', { matchId: m.id, final: c.r === P.bracket.total - 1, third: c.r === 'third', score: sc.p1 + sc.p2 > 0 ? { p1: sc.p1, p2: sc.p2 } : null });
    advance(); tick(); changed();
  }
  function loserAuto() { const { m } = curMatch(); const p = [m.p1, m.p2].map(id => E.S.players[id]).find(x => x.pending && x.pending.type === 'loserPick'); if (!p) throw new Error('패배 후 선택을 기다리는 사람이 없어요.'); E.resolvePending(p.id, 'auto'); tick(); changed(); }
  function setLoserPick(on) { need(); P.loserPick = !!on; changed(); }
  function undoGame() {   // 잘못 누른 판 결과 되돌리기 (대진이 끝나기 전까지)
    const { m } = curMatch(); const s = (P.series || {})[m.id], g = s && s.games.pop();
    if (!g) throw new Error('되돌릴 판이 없어요.');
    s[g.side] -= g.pts; E.log(`판 결과 되돌림 — ${E.S.players[m.p1].name} ${s.p1} : ${s.p2} ${E.S.players[m.p2].name}`); changed();
  }
  // 마지막으로 끝난 경기의 결과 취소 (승자가 아직 고르지 않았고, 다음 경기가 공개 전일 때)
  function undo() {
    need(); if (!P.bracket) throw new Error('되돌릴 경기가 없습니다.');
    const done = slots().filter(x => x.s.mid && x.s.w).sort((a, b) => E.S.matches[b.s.mid].doneAt - E.S.matches[a.s.mid].doneAt)[0];
    if (!done) throw new Error('되돌릴 경기가 없습니다.');
    const { s, r, i } = done;
    const m = E.S.matches[s.mid], W = E.S.players[m[m.winner]];
    if (r === 'third' && !W.pending) W.pending = { type: 'afterWin', matchId: m.id };   // 3·4위전 승자는 선택이 없었으므로 되돌릴 수 있게
    if (!W.pending || W.pending.matchId !== m.id) throw new Error(`${W.name} 님이 이미 승리 후 선택을 마쳐 되돌릴 수 없습니다.`);
    const T3 = P.bracket.third;
    if (r === P.bracket.total - 2 && T3 && T3.mid) {   // 준결승을 되돌리면 이미 만든 3·4위전도 지움
      const m3 = E.S.matches[T3.mid];
      if (m3 && m3.status !== 'waiting') throw new Error('3·4위전이 이미 공개되어 되돌릴 수 없습니다.');
      delete E.S.matches[T3.mid]; E.S.matchOrder = E.S.matchOrder.filter(x => x !== T3.mid); T3.mid = null;
    }
    if (typeof r === 'number' && r + 1 < P.bracket.total) {
      const nx = P.bracket.rounds[r + 1][Math.floor(i / 2)], key = i % 2 ? 'b' : 'a';
      if (nx.mid) {
        const m2 = E.S.matches[nx.mid];
        if (m2 && m2.status !== 'waiting') throw new Error('다음 경기가 이미 공개되어 되돌릴 수 없습니다.');
        delete E.S.matches[nx.mid]; E.S.matchOrder = E.S.matchOrder.filter(x => x !== nx.mid); nx.mid = null;
      }
      nx[key] = null;
    }
    E.undoWinner(s.mid);
    s.w = null; fillThird();
    { const sr = (P.series || {})[s.mid]; if (sr && sr.closer) { const g = sr.games.pop(); if (g) sr[g.side] -= g.pts; sr.closer = false; } }   // 대진을 끝낸 마지막 판도 되돌림
    if (P.status === 'done') { P.status = 'playing'; P.champion = null; P.endedAt = null; }
    tick(); changed();
  }
  function reveal({ force } = {}) { const { m } = curMatch(); E.reveal(m.id, { force: !!force }); tick(); changed(); }
  // 공개 후 입력 (봉인술 기술명 · 거울 캐릭터 · 금태양 · 스핑크스 · 해제) — 주최자가 참가자 말을 듣고 대신 입력
  function answerAsk(id, value) { const { m } = curMatch(); const a = allAsks(m).find(x => x.id === id); if (!a) throw new Error('이미 정해졌어요.'); putAsk(m, a, value, '방장이 대신 입력'); tick(); changed(); }
  // 게임 시작(경기 중 화면) · 좌우 바꾸기 · 점수판 점수 — 화면 공유/OBS의 VS 화면(overlay-vs.html)용
  const ingameNow = () => { const c = P && current(), m = c && E.S.matches[c.s.mid]; return !!(m && P.ingame === m.id && m.status === 'revealed'); };
  function gameStart(on) { const { m } = curMatch(); if (on && m.status !== 'revealed') throw new Error('증강이 공개된 뒤에 시작할 수 있어요.'); if (on && allAsks(m).length) throw new Error('공개 후 입력을 먼저 마쳐 주세요.'); P.ingame = on ? m.id : null; changed(); }
  function sideSwap() { need(); P.sideSwap = !P.sideSwap; changed(); }
  function boardScore(side, d) { const { m } = curMatch(); if (needWins(m) > 1) throw new Error('판 승부에서는 🏆 판 승리 버튼으로 점수가 올라가요.'); if (!['p1', 'p2'].includes(side)) throw new Error('잘못된 요청'); if (!P.score || P.score.mid !== m.id) P.score = { mid: m.id, p1: 0, p2: 0 }; P.score[side] = Math.max(0, Math.min(99, P.score[side] + (Number(d) < 0 ? -1 : 1))); if (Number(d) > 0) E.rerollRandomChar(m.id, `점수 ${P.score.p1}:${P.score.p2}`); changed(); }   // 점수가 오르면 운명의 장난 다시 뽑기
  function boardReset() { const { m } = curMatch(); P.score = { mid: m.id, p1: 0, p2: 0 }; changed(); }
  const scoreOf = m => { if (m && bestOf(m) > 1) { const s = (P.series || {})[m.id]; return s ? { p1: s.p1, p2: s.p2 } : { p1: 0, p2: 0 }; } return P && P.score && m && P.score.mid === m.id ? P.score : { p1: 0, p2: 0 }; };
  function skipAsks() { const { m } = curMatch(); picks.skip(m); E.skipAsks(m.id, '주최자: 공개 후 입력을 건너뜀'); tick(); changed(); }
  function gm(action, side, arg) { const { m } = curMatch(); E.gmAction(m.id, action, side || null, arg); if (action === 'coin') P.ingame = null; tick(); changed(); }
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
    loser: (pid, arg) => { const p = E.S.players[pid]; if (!p.pending || p.pending.type !== 'loserPick') throw new Error('이미 선택을 마쳤어요.'); E.resolvePending(pid, arg); },
    adopt: (pid, arg) => { const p = E.S.players[pid]; if (!p.pending || p.pending.type !== 'adopt') throw new Error('이미 선택을 마쳤어요.'); E.resolvePending(pid, arg); },
    dice: pid => {
      const m = E.activeMatchOf(pid); if (!m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.');
      const side = m.p1 === pid ? 'p1' : 'p2';
      if (m.eff[side] !== 'throw-immune') throw new Error('잡기 면역 카드가 있을 때만 굴릴 수 있어요.');
      E.gmAction(m.id, 'dice', side, 5);
    },
    ask: (pid, { id, value }) => {
      const m = E.activeMatchOf(pid), a = m && allAsks(m).find(x => x.id === id);
      if (!a || m[a.side] !== pid || value === '__random' || E.S.featured !== m.id) throw new Error('이미 정해졌거나 지금 입력할 차례가 아니에요.');
      putAsk(m, a, value, '본인 입력');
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
    if (pd.type === 'loserPick') return { type: 'loserPick', keep: pd.keep, options: pd.options.map(E.cardView) };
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
      match = { id: m.id, round: m.round, status: m.status, current: isCur, side: mine, opponent: v[op].name, mine: v[mine].card, theirs: v[op].card, dlc: v.dlc, extras: m.extras || {}, notes: v.notes,
        canDice: m.status === 'revealed' && m.eff && m.eff[mine] === 'throw-immune' };
    }
    // 경기가 없으면 다음 상대가 정해지길 기다리는 중 (부전승 포함)
    let waitingFor = null;
    if (!m && p.status === 'active' && P.status === 'playing') {
      const at = slots().filter(x => x.s.a === uid || x.s.b === uid).pop();
      waitingFor = at && !at.s.w ? `${at.r === 'third' ? '3·4위전' : roundName(at.r, P.bracket.total)} 상대를 기다리는 중` : null;
    }
    let pending = P.status === 'done' ? null : pendingView(p);
    if (!pending && m && match && match.current) { const a = allAsks(m).find(x => x.side === match.side); if (a) pending = { type: 'ask', ask: a }; }
    return { ...base, status: p.status, card: E.cardView(p.card), pending, match, waitingFor,
      champion: P.champion ? nameOf(P.champion) : null, isChampion: P.champion === mem.uid };
  }
  // 방장 화면 / 디스코드 게시판용 전체 보기 (peek=false 면 공개 전 카드는 숨김)
  function view({ peek } = {}) {
    if (!P) return { open: false };
    const cur = current(), curM = cur ? E.S.matches[cur.s.mid] : null;
    const pl = mem => mem.pid ? E.S.players[mem.pid] : null;
    return {
      open: true, id: P.id, title: P.title, status: P.status, channelId: P.channelId, maxPlayers: P.maxPlayers, rev: P.rev, bestOf: P.bestOf || 1, finalBestOf: P.finalBestOf || 0, loserPick: P.loserPick !== false,
      members: P.members.map(mem => { const p = pl(mem); return { uid: mem.uid, name: mem.name, status: p ? p.status : 'lobby', pending: p && p.pending ? p.pending.type : null,
        card: p && peek ? E.cardView(p.card) : null, hasCard: !!(p && p.card) }; }),
      bracket: P.bracket ? (() => {
        const sv = s => ({ a: s.a ? nameOf(s.a) : null, b: s.b ? nameOf(s.b) : null, w: s.w ? nameOf(s.w) : null, bye: s.bye, mid: s.mid, now: !!(cur && cur.s === s) });
        const out = P.bracket.rounds.map((rd, r) => ({ name: roundName(r, P.bracket.total), slots: rd.map(sv) }));
        if (P.bracket.third) out.splice(out.length - 1, 0, { name: '3·4위전', third: true, slots: [sv(P.bracket.third)] });
        return out;
      })() : null,
      thirdPlace: !!P.thirdPlace, third: P.bracket && P.bracket.third && P.bracket.third.w ? nameOf(P.bracket.third.w) : null,
      current: curM ? { ...E.matchView(curM), ingame: ingameNow(), sideSwap: !!P.sideSwap, score: scoreOf(curM), series: seriesView(curM), loserPending: ((p => p ? p.name : null)([curM.p1, curM.p2].map(id => E.S.players[id]).find(x => x.pending && x.pending.type === 'loserPick'))), askList: allAsks(curM), coinWinner: picks.winnerOf(curM),
        blockers: [...[curM.p1, curM.p2].map(id => E.S.players[id]).filter(p => p.pending).map(p => p.name), ...allAsks(curM).map(a => `${a.who}(${a.title.split(' — ')[0]})`)] } : null,
      champion: P.champion ? { name: nameOf(P.champion), card: E.cardView((E.S.players[pidOf(P.champion)] || {}).card) } : null,
      overlay: P.overlay, discard: E.S.discard.length,
      log: E.S.log.slice(-40).reverse().map(l => ({ t: l.t, text: l.text })),
    };
  }
  // 우승 화면: 결승 결과를 4초 보여 준 뒤 (docs/adr/0014)
  function championView() {
    if (P.status !== 'done' || !P.champion || P.overlay.mode === 'hidden') return null;
    const T = P.bracket, fin = T.rounds[T.total - 1][0], m = E.S.matches[fin.mid], ru = fin.a === P.champion ? fin.b : fin.a;
    return { name: nameOf(P.champion), card: E.cardView(m && m.eff ? m.eff[m.winner] : null), runnerUp: ru ? nameOf(ru) : null, third: T.third && T.third.w ? nameOf(T.third.w) : null, title: P.title, at: P.endedAt || 0, used: E.usedCards(pidOf(P.champion), m && m.eff ? m.eff[m.winner] : null) };
  }
  function overlayView() {
    if (!P) return { rev: 0, tournament: '', overlay: { mode: 'hidden' }, match: null };
    const cur = current();
    let m = cur ? E.S.matches[cur.s.mid] : null;
    if (!m && P.status === 'done') { const fin = P.bracket.rounds[P.bracket.total - 1][0]; m = E.S.matches[fin.mid] || null; }
    return { rev: P.rev, tournament: P.title, overlay: P.overlay, match: m ? E.matchView(m) : null, ingame: ingameNow(), sideSwap: !!P.sideSwap, board: m ? { title: P.title, ...(({ p1, p2 }) => ({ p1, p2 }))(scoreOf(m)), sub: bestOf(m) > 1 ? `${bestOf(m)}판 ${needWins(m)}선승` : '' } : null, series: seriesView(m), champion: championView() };
  }

  return {
    answerAsk, skipAsks, gameStart, sideSwap, boardScore, boardReset, setBestOf, setFinalBestOf, undoGame, loserAuto, setLoserPick, setThirdPlace,
    raw: () => P, engine: () => E, save, changed,
    open, end, join, leave, kick, setMax, start, winner, undo, reveal, gm, setOverlay, setChannel,
    act, me, view, overlayView, nameOf, roundName,
  };
}

module.exports = { createParty, roundName };
