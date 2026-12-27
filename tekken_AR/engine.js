// 증강 대회 규칙 엔진 — 카드 뽑기, 공개, 승리 후 선택, 버림 더미, 한정 카드
// 서버/디스코드와 분리해 두어 규칙만 따로 테스트할 수 있습니다.
const crypto = require('crypto');

const rid = () => crypto.randomBytes(4).toString('hex');
const rkey = () => crypto.randomBytes(9).toString('base64url');
const normName = n => String(n || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const pick = arr => arr[crypto.randomInt(arr.length)];
const SIDES = ['p1', 'p2'];
const other = s => (s === 'p1' ? 'p2' : 'p1');

// hostBans: 밴한 캐릭터를 프로그램이 ban_p1 / ban_p2 로 기록하는지 (대회 · 방송용 O, 파티 X → 말로 정한 밴도 해제로 하나 풀 수 있게)
// hostOpen(m): 엔진 밖에서 받는 입력(밴 · 운명 지정) 중 남은 것 [{ who, title }] — 남아 있으면 결과를 넣을 수 없음
function createEngine({ deck, chars, state, rng, hostBans = false, hostOpen = null }) {
  const S = state;
  const R = rng || { int: n => crypto.randomInt(n) };
  const choose = arr => arr[R.int(arr.length)];
  const card = id => deck.cards.find(c => c.id === id) || null;
  const cardName = id => (id ? (card(id) || {}).name || id : '없음');
  const tierOf = id => (card(id) || {}).tier;

  // ---------------- 기록 ----------------
  function log(text, pid) {
    S.log.push({ t: Date.now(), text, pid: pid || null });
    if (S.log.length > 500) S.log.shift();
  }
  // 선수에게 보낼 알림 (디스코드 봇이 순서대로 전송)
  function notify(pid, type, data = {}) {
    const p = S.players[pid]; if (!p) return;
    p.outbox.push({ id: rid(), type, data, t: Date.now(), sent: false });
    if (p.outbox.length > 200) p.outbox.splice(0, p.outbox.length - 200);
  }
  function announce(type, data = {}) {
    S.announce.push({ id: rid(), type, data, t: Date.now(), sent: false });
    if (S.announce.length > 300) S.announce.splice(0, S.announce.length - 300);
  }

  // ---------------- 선수 ----------------
  function playerByName(name) { const k = normName(name); return Object.values(S.players).find(p => normName(p.name) === k) || null; }
  function ensurePlayer(name) {
    const n = String(name || '').trim(); if (!n) return null;
    let p = playerByName(n);
    if (!p) {
      p = { id: rid(), name: n, key: rkey(), card: null, status: 'active', pending: null, outbox: [], cardLog: [], createdAt: Date.now() };
      S.players[p.id] = p; S.order.push(p.id);
      log(`선수 추가: ${n}`, p.id);
    }
    return p;
  }
  function removePlayer(pid) {
    const p = S.players[pid]; if (!p) return;
    if (Object.values(S.matches).some(m => (m.p1 === pid || m.p2 === pid) && m.status !== 'done')) throw new Error('진행 중인 대진이 있는 선수는 삭제할 수 없습니다.');
    if (p.card) toDiscard(p.card, `${p.name} 삭제`);
    delete S.players[pid]; S.order = S.order.filter(x => x !== pid);
    log(`선수 삭제: ${p.name}`);
  }

  // ---------------- 카드 뽑기 ----------------
  // 한정 카드는 누군가 가지고 있거나, 버림 더미에 있거나, 대회에서 빠졌으면 뽑히지 않음
  // 선택지로 제시 중인 카드(첫 증강 3장, 승리 후 새 카드)도 한정 카드라면 예약된 것으로 봄
  function reserved(id) {
    return Object.values(S.players).some(p => p.pending && ((p.pending.options || []).includes(id) || p.pending.newCard === id));
  }
  function limitedTaken(id) {
    return Object.values(S.players).some(p => p.card === id) || S.discard.includes(id) || S.removed.includes(id) || reserved(id);
  }
  function available(tier, exclude = []) {
    return deck.cards.filter(c => c.tier === tier && !exclude.includes(c.id) && !(c.limited && limitedTaken(c.id)));
  }
  function drawTier(exclude) {
    const probs = S.settings.probs;
    const tiers = Object.keys(deck.tiers).filter(t => (Number(probs[t]) || 0) > 0 && available(t, exclude).length);
    if (!tiers.length) throw new Error('뽑을 수 있는 카드가 없습니다. 등급 확률을 확인하세요.');
    const total = tiers.reduce((a, t) => a + Number(probs[t]), 0);
    let x = R.int(Math.max(1, Math.round(total * 100))) / 100;
    for (const t of tiers) { x -= Number(probs[t]); if (x < 0) return t; }
    return tiers[tiers.length - 1];
  }
  // 리롤 카드: 후보 여러 장을 보여줄 때(allowReroll)만 후보로 나오고, 고르면 후보를 전부 다시 뽑음.
  // 그 밖의 뽑기(승리 후 새 카드, 새로 뽑기, 강제 리롤 등)에서는 나오는 즉시 다시 뽑음
  function draw(pid, reason, exclude = [], { allowReroll } = {}) {
    for (let i = 0; i < 30; i++) {
      const c = choose(available(drawTier(exclude), exclude));
      if (c.special === 'reroll' && !allowReroll) continue;
      return c.id;
    }
    throw new Error('카드를 뽑지 못했습니다 (리롤만 계속 나옴).');
  }
  // 후보 n장 뽑기 (서로 다른 카드, 리롤은 한 장까지)
  function drawOptions(pid, n, { allowReroll = true, exclude = [] } = {}) {
    const opts = [];
    for (let i = 0; i < n; i++) { try { opts.push(draw(pid, '증강 후보', [...exclude, ...opts], { allowReroll })); } catch { break; } }
    return opts;
  }
  function toDiscard(id, why) {
    if (!id) return;
    const c = card(id);
    if (c && c.oneShot && S.usedOneShot.includes(id)) return;     // 원등룰은 사용 후 버림 더미로 가지 않음
    S.discard.push(id);
    log(`버림 더미 ← ${cardName(id)}${why ? ' (' + why + ')' : ''}`);
  }
  function setCard(pid, id, how, { silent } = {}) {
    const p = S.players[pid]; if (!p) throw new Error('선수 없음');
    if (id && !card(id)) throw new Error('알 수 없는 카드');
    p.card = id || null;
    p.cardLog.push({ t: Date.now(), card: p.card, how });
    log(`${p.name}: ${how} → ${cardName(p.card)}`, pid);
    if (!silent) notify(pid, 'card', { card: p.card, how });
  }

  // 아직 카드가 없는 모든 활성 선수에게 랜덤 3장을 보여주고 1장을 고르게 함 (서로 다른 카드 3장)
  function offerInitial(pid) {
    const p = S.players[pid];
    const n = Math.max(1, Math.min(5, Number(S.settings.initialChoices) || 3));
    const opts = drawOptions(pid, n);
    if (!opts.length) throw new Error('후보로 낼 카드가 없습니다.');
    p.pending = { type: 'initialPick', options: opts };
    log(`${p.name}: 첫 증강 후보 ${opts.length}장 제시`, pid);
    notify(pid, 'initialPick', { options: opts });
  }
  function assignAll() {
    let n = 0;
    for (const pid of S.order) {
      const p = S.players[pid];
      if (!p || p.status !== 'active' || p.card || p.pending) continue;
      offerInitial(pid); n++;
    }
    return n;
  }
  function redraw(pid, { discardOld = true, how = '새로 뽑기' } = {}) {
    const p = S.players[pid]; if (!p) throw new Error('선수 없음');
    const old = p.card; p.card = null;
    if (discardOld && old) toDiscard(old, `${p.name} ${how}`);
    setCard(pid, draw(pid), how);
  }
  // 운영자가 카드를 직접 지정 (버림 더미에서 꺼내는 경우 더미에서 제거)
  function assign(pid, id, { discardOld = false } = {}) {
    const p = S.players[pid]; if (!p) throw new Error('선수 없음');
    const c = id ? card(id) : null;
    if (id && !c) throw new Error('알 수 없는 카드');
    if (c && c.limited && (Object.values(S.players).some(x => x.card === id && x.id !== pid) || S.removed.includes(id))) throw new Error(`${c.name}은(는) 대회에 1장뿐이라 이미 사용 중입니다.`);
    const di = id ? S.discard.indexOf(id) : -1; if (di >= 0) S.discard.splice(di, 1);
    if (discardOld && p.card) toDiscard(p.card, `${p.name} 카드 교체`);
    setCard(pid, id, '운영자 지정');
  }

  // ---------------- 대진 ----------------
  const matchOf = mid => S.matches[mid] || null;
  function activeMatchOf(pid) { return Object.values(S.matches).find(m => (m.p1 === pid || m.p2 === pid) && m.status !== 'done') || null; }
  function createMatch({ round, p1, p2, tonamelId, side }) {
    if (tonamelId) { const ex = Object.values(S.matches).find(m => m.tonamelId === tonamelId); if (ex) return ex; }
    const a = ensurePlayer(p1), b = ensurePlayer(p2);
    if (!a || !b || a.id === b.id) throw new Error('대진 선수를 확인하세요.');
    for (const p of [a, b]) {
      if (p.status !== 'active') throw new Error(`${p.name}은(는) 탈락한 선수입니다.`);
      if (activeMatchOf(p.id)) throw new Error(`${p.name}은(는) 아직 끝나지 않은 대진이 있습니다.`);
    }
    const m = { id: rid(), tonamelId: tonamelId || null, side: side || null, round: round || '', p1: a.id, p2: b.id,
      status: 'waiting', cards: null, eff: null, extras: {}, winner: null, createdAt: Date.now(), revealedAt: null, doneAt: null, notes: [] };
    S.matches[m.id] = m; S.matchOrder.push(m.id);
    log(`대진 생성: ${round || ''} ${a.name} vs ${b.name}`);
    // 간파: 다음 상대가 정해지면 상대 증강을 먼저 봄
    for (const s of SIDES) {
      const me = S.players[m[s]], op = S.players[m[other(s)]];
      if (me.card === 'foresight') notify(me.id, 'foresight', { matchId: m.id, opponent: op.name, card: op.card });
    }
    return m;
  }
  // 공개 전에 끝나야 하는 선택 (승리 후 선택, 너 입양)
  const blockers = m => SIDES.map(s => S.players[m[s]]).filter(p => p && p.pending);

  function canReveal(m) { return m.status === 'waiting' && !blockers(m).length && SIDES.every(s => { const p = S.players[m[s]]; return p.card || p.cardLog.length; }); }
  // 대진 공개: 공개 시 효과 순서 ① 너 입양 → 전환 → ② 강제 리롤 → 바꿔! → ④ 모방(자동) → 그리고 아무 일도 없었다 → ⑤ 주사위·랜덤 → 공개 후 입력(봉인술·거울·금태양·스핑크스·해제)
  function reveal(mid, { force } = {}) {
    const m = matchOf(mid); if (!m) throw new Error('대진 없음');
    if (m.status !== 'waiting') throw new Error('이미 공개된 대진입니다.');
    const b = blockers(m);
    if (b.length && !force) throw new Error(`아직 선택하지 않은 선수가 있습니다: ${b.map(p => p.name).join(', ')}`);
    if (force) b.forEach(p => resolvePending(p.id, 'auto'));   // 고르지 않은 선수는 자동 선택 (첫 증강이면 리롤이 아닌 첫 카드)
    const unassigned = SIDES.map(s => S.players[m[s]]).filter(p => !p.card && !p.cardLog.length);
    if (unassigned.length) throw new Error(`증강을 받지 않은 선수가 있습니다: ${unassigned.map(p => p.name).join(', ')} — 먼저 랜덤 배정을 하세요.`);

    // ① 너 입양: 버림 더미에서 3장 제시 → 선수가 고를 때까지 '준비 중'
    let waitingAdopt = false;
    for (const s of SIDES) {
      const p = S.players[m[s]];
      if (p.card === 'adopt') {
        const pool = S.discard.filter(id => !(card(id) || {}).limited || !limitedTaken2(id));
        const opts = shuffle([...new Set(pool)]).slice(0, 3);
        if (!opts.length) { m.notes.push(`${p.name}: 너 입양 — 가져올 수 있는 증강이 없습니다 (효과 없음)`); m.extras[`adoptEmpty_${s}`] = { t: Date.now() }; notify(p.id, 'adoptEmpty', { matchId: m.id }); continue; }
        p.pending = { type: 'adopt', matchId: m.id, options: opts };
        notify(p.id, 'adopt', { matchId: m.id, options: opts });
        waitingAdopt = true;
      }
    }
    if (waitingAdopt) { m.status = 'preparing'; log(`${roundText(m)} 공개 준비: 너 입양 선택 대기`); return m; }
    finishReveal(m);
    return m;
  }
  function limitedTaken2(id) { return Object.values(S.players).some(p => p.card === id) || S.removed.includes(id) || reserved(id); }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = R.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // 전환 : (등급) — 공개될 때 그 등급의 무작위 증강으로 바뀜 (이번 대진에 나온 카드·전환 카드 제외)
  function applyConvert(m) {
    for (const s of SIDES) {
      const p = S.players[m[s]], c = card(p.card);
      if (!c || c.special !== 'convert') continue;
      const ex = [...SIDES.map(x => S.players[m[x]].card), ...deck.cards.filter(x => x.special === 'convert').map(x => x.id)];
      const pool = available(c.convertTo, ex);
      if (!pool.length) { m.notes.push(`${p.name}: ${c.name} — 바꿀 수 있는 증강이 없어 효과 없음`); continue; }
      const to = choose(pool).id;
      setCard(p.id, to, c.name);
      m.notes.push(`${c.name} 발동: ${p.name}의 증강이 ${cardName(to)}(으)로 바뀜`);
      m.extras = m.extras || {}; m.extras[`convert_${s}`] = { from: c.id, to, fromName: c.name, toName: cardName(to) };
    }
  }
  // 들고 공개된 리롤(드문 경우): 그 자리에서 새로 뽑음
  function applyHeldReroll(m) {
    for (const s of SIDES) { const p = S.players[m[s]]; if ((card(p.card) || {}).special === 'reroll') { redraw(p.id, { how: '리롤' }); m.notes.push(`리롤: ${p.name}의 증강을 새로 뽑음 → ${cardName(p.card)}`); } }
  }
  function finishReveal(m) {
    m.extras = m.extras || {};
    applyConvert(m); applyHeldReroll(m);
    // ② 강제 리롤 (동시 적용: 둘 중 하나라도 있으면 양쪽 모두 새로 뽑음). 방송 화면은 3초 뒤 바뀌는 연출
    const has = id => SIDES.filter(s => S.players[m[s]].card === id);
    if (has('force-reroll').length) {
      const before = { p1: cardView(S.players[m.p1].card), p2: cardView(S.players[m.p2].card) };
      m.notes.push('강제 리롤 발동: 양쪽 모두 새로 뽑음');
      for (const s of SIDES) redraw(m[s], { how: '강제 리롤' });
      m.extras.forceReroll = { before, t: Date.now() };
      // 새로 뽑은 카드가 너 입양이면 그 단계부터 다시
      if (SIDES.some(s => S.players[m[s]].card === 'adopt')) { m.status = 'waiting'; return reveal(m.id); }
      applyConvert(m); applyHeldReroll(m);
    }
    m.cards = { p1: S.players[m.p1].card, p2: S.players[m.p2].card };
    m.used = m.used || { p1: [], p2: [] };   // 이 대진에서 들고 공개한 증강 (판 사이에 바꾸면 이어서 쌓임 · 우승 화면용)
    for (const s of SIDES) if (m.cards[s] && m.used[s][m.used[s].length - 1] !== m.cards[s]) m.used[s].push(m.cards[s]);
    m.eff = { ...m.cards };
    // ② 바꿔! (대진 한정 맞바꿈, 둘 다면 서로 무효)
    const sw = SIDES.filter(s => m.cards[s] === 'swap');
    if (sw.length === 2) { m.eff = { p1: null, p2: null }; m.notes.push('양쪽 모두 바꿔! — 서로 무효'); }
    else if (sw.length === 1) { m.eff = { p1: m.cards.p2, p2: m.cards.p1 }; m.notes.push(`바꿔! 발동: 이번 대진 동안 증강을 맞바꿈`); }
    // ④ 모방: 공개되면 자동으로 상대 증강 복사 (방송 화면은 3초 뒤 빛나며 바뀜)
    applyMimic(m);
    // 그리고 아무 일도 없었다: 상대의 봉인·밴·금지 계열 증강을 무효
    applyNothingHappened(m);
    // 단판 승부: 라운드를 내주고 시작하는 효과는 무효
    if (SIDES.some(s => m.eff[s] === 'one-shot')) for (const s of SIDES) if (['head-start', 'glass-cannon', 'berserker'].includes(m.eff[s])) m.notes.push(`단판 승부: ${cardName(m.eff[s])}의 라운드를 내주고 시작하는 효과는 무효 — 첫 라운드 하나로 승부`);
    // ⑤ 자동 주사위·랜덤
    rollExtras(m);
    blockBans(m);
    openAsks(m);
    m.status = 'revealed'; m.revealedAt = Date.now();
    if (!S.featured) S.featured = m.id;
    log(`${roundText(m)} 증강 공개: ${S.players[m.p1].name}[${cardName(m.eff.p1)}] vs ${S.players[m.p2].name}[${cardName(m.eff.p2)}]`);
    for (const s of SIDES) notify(m[s], 'reveal', { matchId: m.id });
    tellAsks(m);
    announce('reveal', { matchId: m.id });
    return m;
  }
  function rollExtras(m) {
    m.extras = m.extras || {};
    // 서로 거울이면(둘 다 거울 · 모방한 거울) 운명의 장난처럼 랜덤 캐릭터로 양쪽 미러전, 점수가 바뀌면 다시 뽑음
    if (SIDES.every(s => m.eff[s] === 'mirror') && !m.extras.mirrorChar) { m.extras.mirrorChar = { ...randomChar(), roulette: true, t: Date.now() }; m.notes.push(`거울 대 거울 → 운명의 장난: 양쪽 ${m.extras.mirrorChar.name} 미러전`); }
    for (const s of SIDES) {
      const rk = `rand_${s}`; if (m.extras[rk] && m.extras[rk].card !== m.eff[s]) delete m.extras[rk];   // 빼앗기·무효로 카드가 바뀌면 랜덤 캐릭터도 지움
      const c = card(m.eff[s]); if (!c) continue;
      if (c.dice && !m.extras[`dice_${s}`]) { const i = R.int(c.dice.sides); m.extras[`dice_${s}`] = { card: c.id, value: i + 1, label: c.dice.labels ? c.dice.labels[i] : String(i + 1), kind: c.dice.kind || 'button', sides: c.dice.sides, labels: c.dice.labels || null, t: Date.now() }; }
      if (c.randomChar === 'onReveal' && !m.extras.mirrorChar) m.extras.mirrorChar = { ...randomChar(), roulette: true, t: Date.now() };
      if (SELF_RANDOM[c.id] && !m.extras[`rand_${s}`]) m.extras[`rand_${s}`] = { card: c.id, cardName: c.name, ...randomChar(), t: Date.now(), game: 1 };
    }
    charRules(m); noteDlc(m);
  }
  // 도박사 · 모쿠진: 매 게임 카드 주인의 캐릭터를 랜덤으로 (rand_p1 / rand_p2)
  const SELF_RANDOM = { gambler: 1, mokujin: 1 };
  // 캐릭터를 정하는 효과끼리 부딪칠 때: 모쿠진 > 운명 지정 > 랜덤(운명의 장난·거울 대 거울 > 도박사) > 거울. 아래 효과는 '발동할 수 없었습니다' 안내
  function charRules(m) {
    const ex = m.extras, mc = ex.mirrorChar, twistBy = SIDES.some(s => m.eff[s] === 'twist-of-fate') ? '운명의 장난' : '거울 대 거울';
    const once = (k, text) => { if (ex[k]) return; ex[k] = { t: Date.now(), text }; m.notes.push(text); };
    for (const s of SIDES) {
      const r = ex[`rand_${s}`], name = S.players[m[s]].name;
      if (mc && mc.roulette && m.eff[s] === 'mokujin') once(`rule_twistMoku_${s}`, `${twistBy}: ${name}은(는) 모쿠진 효과로 따르지 않음 — 모쿠진 캐릭터로 플레이`);
      if (r && r.card === 'gambler' && mc && mc.roulette && !r.blocked) { r.blocked = twistBy; once(`rule_twistGamb_${s}`, `도박사: ${twistBy} 효과로 캐릭터 랜덤이 발동할 수 없었습니다 (이기면 2승은 그대로)`); }
      const t = other(s);
      if (m.eff[s] === 'mirror' && m.eff[t] === 'mokujin') once(`rule_mirrorMoku_${s}`, `거울: 모쿠진 효과로 발동할 수 없었습니다.`);
      if (m.eff[s] === 'mirror' && ex[`rand_${t}`] && ex[`rand_${t}`].card === 'gambler' && !ex[`rand_${t}`].blocked) once(`rule_mirrorGamb_${s}`, `거울: 도박사 효과가 우선 — ${S.players[m[t]].name}의 랜덤 캐릭터로 양쪽 미러전`);
    }
  }
  // 유료(DLC) 캐릭터 경고: 막지는 않고, 써야 하는 사람이 없을 수 있다고 알리기만 함. 스스로 고른 캐릭터는 알리지 않음 (docs/adr/0027)
  function dlcWarnings(m) {
    const ex = m.extras || {}, out = []; if (!m.eff) return out;
    const isDlc = id => !!(chars().find(c => c.id === id) || {}).dlc, mc = ex.mirrorChar;
    const fixed = s => { const f = ex[`fate_${other(s)}`]; return !!(f && f.chosen); };   // 운명 지정으로 정해진 쪽은 랜덤을 따르지 않음
    const add = (c, sides, k) => { if (sides.length) out.push({ key: `${k}:${c.id}`, sides, text: `유료(DLC) 캐릭터 ${c.name || c.ko} — ${sides.map(s => S.players[m[s]].name).join(' · ')} 님에게 없으면 그 게임 패배 처리` }); };
    if (mc && isDlc(mc.id)) add(mc, SIDES.filter(s => m.eff[s] !== 'mokujin' && !fixed(s)), `twist${mc.t}.${mc.game || 1}`);
    for (const s of SIDES) {
      const t = other(s), r = ex[`rand_${s}`], mr = ex[`mirror_${s}`], f = ex[`fate_${s}`];
      if (r && !r.blocked && isDlc(r.id)) add(r, r.card === 'gambler' && m.eff[t] === 'mirror' ? [s, t] : [s], `rand${r.t}.${r.game || 1}`);
      if (mr && isDlc(mr.char.id) && m.eff[s] === 'mirror' && !ex[`rand_${t}`]) add(mr.char, [t], `mirror${mr.t}`);
      if (f && f.chosen && isDlc(f.chosen.id) && /랜덤/.test(f.submitHow || '')) add(f.chosen, [t], 'fate');
    }
    return out;
  }
  function noteDlc(m) {
    const told = m.extras.dlcTold || [];
    for (const w of dlcWarnings(m)) if (!told.includes(w.key)) { told.push(w.key); m.notes.push(`⚠ ${w.text}`); }
    if (told.length) m.extras.dlcTold = told;
  }
  const randomChar = () => { const c = choose(chars()); return { id: c.id, name: c.ko || c.name }; };
  // 캐릭터를 강제로 정하는 상위 효과가 있으면 캐릭터 밴 계열은 발동할 수 없음 → 안내만 남기고 밴 단계를 건너뜀
  const BAN_CARDS = { 'char-ban': '캐릭터 밴', 'double-ban': '이중 밴', 'triple-ban': '삼중 밴' };
  function banBlocker(m, holder) {
    const t = other(holder), mc = m.extras && m.extras.mirrorChar;
    if (mc && mc.roulette) return SIDES.some(s => m.eff[s] === 'twist-of-fate') ? '운명의 장난' : '거울 대 거울';
    if (m.eff[t] === 'mokujin') return '모쿠진';
    if (m.eff[t] === 'gambler') return '도박사';
    return null;
  }
  function blockBans(m) {
    for (const s of SIDES) {
      const id = m.eff[s]; if (!BAN_CARDS[id] || m.extras[`ban_${s}`]) continue;
      const by = banBlocker(m, s); if (!by) continue;
      m.extras[`ban_${s}`] = { n: 0, chars: [], blocked: by, how: `${by} 효과로 발동할 수 없음` };
      m.notes.push(`${BAN_CARDS[id]}: ${by} 효과로 발동할 수 없었습니다.`);
    }
  }
  // 점수가 바뀔 때마다(새 게임) 운명의 장난 캐릭터를 새로 뽑음 — 같은 대진에서 여러 게임을 할 때
  function rerollRandomChar(mid, why) {
    const m = matchOf(mid); if (!m || m.status !== 'revealed') return false;
    const fresh = prev => { let c = randomChar(); for (let i = 0; i < 5 && c.id === prev && chars().length > 1; i++) c = randomChar(); return c; };
    let done = false;
    const mc = m.extras && m.extras.mirrorChar;
    if (mc && mc.roulette) {
      const c = fresh(mc.id);
      m.extras.mirrorChar = { ...c, roulette: true, t: Date.now(), game: (mc.game || 1) + 1 };
      const by = SIDES.some(s => m.eff[s] === 'twist-of-fate') ? '운명의 장난' : '거울 대 거울';
      m.notes.push(`🎰 ${by}: ${why || '새 게임'} — 이번 게임은 ${c.name} 미러전`);
      log(`${roundText(m)} ${by} 다시 뽑기: ${c.name}`); done = true;
    }
    for (const s of SIDES) {   // 도박사 · 모쿠진도 게임마다 새 캐릭터
      const r = m.extras && m.extras[`rand_${s}`]; if (!r || r.blocked) continue;
      const c = fresh(r.id);
      m.extras[`rand_${s}`] = { ...r, ...c, t: Date.now(), game: (r.game || 1) + 1 };
      m.notes.push(`🎲 ${r.cardName}: ${why || '새 게임'} — ${S.players[m[s]].name}의 이번 게임 캐릭터는 ${c.name}`);
      log(`${roundText(m)} ${r.cardName} 다시 뽑기 (${S.players[m[s]].name}): ${c.name}`); done = true;
    }
    noteDlc(m);
    return done;
  }

  // ---------------- 공개 후 효과 (자동) ----------------
  const restricts = id => !!(card(id) || {}).restricts;
  const SCOPE_CARDS = ['furry', 'mishima', 'robots', 'weapons'];   // 쓸 캐릭터 범위를 정하는 카드 — 그리고 아무 일도 없었다로 무효 (해제로는 못 풂)
  function applyMimic(m) {
    const ms = SIDES.filter(s => m.eff[s] === 'mimic');
    if (ms.length === 2) { m.notes.push('양쪽 모두 모방 — 서로 따라 해서 효과 없음'); m.eff = { p1: null, p2: null }; return; }
    for (const s of ms) {
      const t = other(s), c = card(m.eff[t]);
      if (!c) { m.notes.push(`모방: ${S.players[m[t]].name}에게 복사할 증강이 없어 효과 없음`); m.extras[`mimic_${s}`] = { none: true, t: Date.now() }; continue; }
      if (c.limited) { m.notes.push(`모방: ${c.name}은(는) 복사할 수 없어 효과 없음`); m.extras[`mimic_${s}`] = { none: true, t: Date.now() }; continue; }
      m.eff[s] = c.id; m.notes.push(`모방: ${S.players[m[s]].name}이(가) ${c.name} 복사`);
      m.extras[`mimic_${s}`] = { from: cardView('mimic'), to: cardView(c.id), t: Date.now() };
    }
  }
  function applyNothingHappened(m) {
    for (const s of SIDES) if (m.eff[s] === 'nothing-happened') {
      const t = other(s), id = m.eff[t];
      if (id && (restricts(id) || SCOPE_CARDS.includes(id))) { m.notes.push(`그리고 아무 일도 없었다: ${S.players[m[t]].name}의 ${cardName(id)} 무효 — 평범한 게임`); m.extras[`nothing_${s}`] = { nullified: cardName(id), t: Date.now() }; m.eff[t] = null; }
      else { m.notes.push('그리고 아무 일도 없었다: 네, 정말 아무 일도 없었네요'); m.extras[`nothing_${s}`] = { none: true, t: Date.now() }; }
    }
  }

  // 증강이 무효 · 제거 · 빼앗김으로 사라지면 그 증강이 남긴 표시(주사위 · 봉인 · 밴 · 룰렛)와 남은 입력도 정리
  function dropCard(m, side) {
    for (const k of ['dice', 'seal', 'mirror', 'rand', 'ban', 'fate', 'stand']) delete m.extras[`${k}_${side}`];
    if (m.extras.stand && m.extras.stand.side === side) delete m.extras.stand;   // 방송용 스탠드 술사
    if (m.extras.mirrorChar && !SIDES.some(s => m.eff[s] === 'twist-of-fate') && !SIDES.every(s => m.eff[s] === 'mirror')) delete m.extras.mirrorChar;
    for (const a of m.asks || []) if (a.holder === side && a.status === 'open') a.status = 'skipped';
  }

  // ---------------- 공개 후 입력 (asks) ----------------
  // 카드 주인(또는 상대)이 공개 뒤에 직접 정해야 하는 것. 다 끝날 때까지 승자를 넣을 수 없음.
  //  seal(봉인술 1개·대봉인술 2개 기술명) · mirror(내 캐릭터) · goldSun(무효/빼앗기) · sphinxQ(문제+정답) → sphinxA(상대가 O/X) · release(해제할 제약)
  const ASK_KO = { seal: '봉인할 기술명 입력', mirror: '내 캐릭터 입력', goldSun: '금태양 — 상대 증강을 어떻게 할까요?', sphinxQ: '스핑크스 문제 내기', sphinxA: '스핑크스 문제 풀기', release: '해제할 제약 고르기' };
  function addAsk(m, kind, side, holder, extra = {}) {
    m.asks = m.asks || [];
    if (m.asks.some(a => a.kind === kind && a.holder === holder && a.status !== 'skipped')) return;
    m.asks.push({ id: rid(), kind, side, holder, status: 'open', t: Date.now(), ...extra });
  }
  // 지금 답할 차례가 된 입력만 선수에게 알림 (한 번씩)
  function tellAsks(m) { for (const a of asksOpen(m)) { const raw = m.asks.find(x => x.id === a.id); if (raw.told) continue; raw.told = true; notify(m[a.side], 'ask', { matchId: m.id, kind: a.kind, title: ASK_KO[a.kind] }); } }
  function openAsks(m) {
    for (const s of SIDES) {
      const id = m.eff[s];
      if (id === 'seal') addAsk(m, 'seal', s, s, { n: 1 });
      if (id === 'great-seal') addAsk(m, 'seal', s, s, { n: 2 });
      if (id === 'mirror' && !m.extras.mirrorChar && !['mokujin', 'gambler'].includes(m.eff[other(s)])) addAsk(m, 'mirror', s, s);
      if (id === 'gold-sun') addAsk(m, 'goldSun', s, s);
      if (id === 'sphinx') addAsk(m, 'sphinxQ', s, s);
      if (id === 'release') addAsk(m, 'release', s, s);
    }
  }
  // 해제할 수 있는 것: 상대 증강으로 내게 걸린 제약 (밴은 캐릭터마다, 봉인은 기술마다, 나머지는 증강 통째로)
  function releaseOptions(m, holder) {
    const t = other(holder), id = m.eff[t], out = [];
    if (!id || !restricts(id)) return out;
    const ban = m.extras[`ban_${t}`], seal = m.extras[`seal_${t}`];
    if (ban && ban.chars && ban.chars.length) ban.chars.forEach(c => out.push({ k: 'ban:' + c.id, label: `캐릭터 밴 해제: ${c.ko || c.name}` }));
    else if (BAN_CARDS[id] && !ban && !hostBans) out.push({ k: 'banOne', label: '캐릭터 밴 1개 해제 (어느 캐릭터인지 상대와 확인)' });
    else if (seal && seal.moves && seal.moves.length) seal.moves.forEach((mv, i) => out.push({ k: 'seal:' + i, label: `봉인 해제: ${mv}` }));
    else if (!/ban$/.test(id) && !['seal', 'great-seal'].includes(id)) out.push({ k: 'card', label: `${cardName(id)} 해제` });
    return out;
  }
  // 지금 답할 수 있는 입력 (해제는 밴·봉인·스핑크스 등이 다 끝난 뒤)
  function asksOpen(m) {
    if (!m || !m.asks) return [];
    const open = m.asks.filter(a => a.status === 'open');
    const busy = open.some(a => a.kind !== 'release') || Object.keys(m.extras || {}).some(k => /^ban_/.test(k) && m.extras[k] && !m.extras[k].chars)
      || (hostBans && SIDES.some(s => BAN_CARDS[m.eff[s]] && !m.extras[`ban_${s}`]));
    const out = [];
    // 상대 증강을 없앨 수 있는 것부터: 금태양 → 스핑크스 → 나머지 → 해제. 앞 순서가 끝나야 다음 입력이 열림 (사라질 증강의 입력을 미리 받지 않게)
    const rank = a => (a.kind === 'goldSun' ? 0 : /^sphinx/.test(a.kind) ? 1 : 2), first = Math.min(...open.map(rank));
    for (const a of open) {
      if (rank(a) > first) continue;
      if (a.kind === 'release') {
        if (busy) continue;
        const opts = releaseOptions(m, a.holder);
        if (!opts.length) {   // 풀 것이 없으면 바로 안내하고 끝
          a.status = 'done'; a.answer = null;
          m.extras[`release_${a.holder}`] = { none: true, t: Date.now() };
          m.notes.push(`해제: ${S.players[m[a.holder]].name} — 해제할 수 있는 것이 없습니다`);
          continue;
        }
        out.push({ ...a, options: opts });
      } else out.push(a);
    }
    return out;
  }
  function askView(m, a) {
    const holder = S.players[m[a.holder]], who = S.players[m[a.side]];
    const v = { id: a.id, kind: a.kind, title: ASK_KO[a.kind], side: a.side, holder: a.holder, who: who.name, holderName: holder.name, n: a.n || 1, status: a.status };
    if (a.kind === 'goldSun') v.options = [{ k: 'nullify', label: `무효로 한다 — ${cardName(m.eff[other(a.holder)])}을(를) 이번 대진에서 무효` }, { k: 'steal', label: `뺏어온다 — ${cardName(m.eff[other(a.holder)])}을(를) 이번 대진 동안 내가 사용` }];
    if (a.kind === 'sphinxA') { v.question = a.q; v.options = [{ k: 'O', label: 'O (맞다)' }, { k: 'X', label: 'X (아니다)' }]; }
    if (a.kind === 'release') v.options = a.options || releaseOptions(m, a.holder);
    if (a.kind === 'mirror') v.chars = chars().map(c => ({ id: c.id, ko: c.ko || c.name, dlc: !!c.dlc }));
    return v;
  }
  function pendingAsks(mid) { const m = matchOf(mid); return m ? asksOpen(m).map(a => askView(m, a)) : []; }
  function answerAsk(mid, askId, value, by) {
    const m = matchOf(mid); if (!m) throw new Error('대진 없음');
    const a = asksOpen(m).find(x => x.id === askId); if (!a) throw new Error('이미 정해졌거나 아직 차례가 아니에요.');
    const raw = (m.asks || []).find(x => x.id === askId);
    const H = S.players[m[a.holder]], T = S.players[m[other(a.holder)]];
    const how = by ? ` (${by})` : '';
    if (a.kind === 'seal') {
      const moves = [].concat(value).map(x => String(x || '').trim().slice(0, 40)).filter(Boolean);
      if (moves.length !== a.n) throw new Error(`기술명 ${a.n}개를 입력해 주세요.`);
      m.extras[`seal_${a.holder}`] = { moves, n: a.n, t: Date.now() };
      m.notes.push(`${cardName(m.eff[a.holder])}: ${T.name}은(는) ${moves.map(x => `「${x}」`).join(', ')} 사용 금지${how}`);
    } else if (a.kind === 'mirror') {
      const c = chars().find(x => x.id === value || (x.ko || x.name) === value); if (!c) throw new Error('캐릭터를 골라 주세요.');
      m.extras[`mirror_${a.holder}`] = { char: { id: c.id, name: c.ko || c.name }, t: Date.now() };
      m.notes.push(`거울: ${H.name}의 캐릭터는 ${c.ko || c.name} → ${T.name}도 ${c.ko || c.name}(으)로 미러전${how}`);
    } else if (a.kind === 'goldSun') {
      const t = other(a.holder), name = cardName(m.eff[t]);
      if (!m.eff[t]) { m.notes.push('금태양: 상대에게 증강이 없어 효과 없음'); }
      else if (value === 'nullify') gm.goldSunNullify(m, a.holder);
      else if (value === 'steal') gm.goldSunSteal(m, a.holder);
      else throw new Error('무효/뺏어오기 중에서 골라 주세요.');
      m.extras[`goldsun_${a.holder}`] = { mode: value, card: name, t: Date.now() };
      if (value === 'steal') { openAsks(m); }   // 빼앗은 증강에 공개 후 입력이 있으면 이어서
    } else if (a.kind === 'sphinxQ') {
      const q = String((value && value.q) || '').trim().slice(0, 200), ans = String((value && value.a) || '').toUpperCase();
      if (q.length < 4) throw new Error('문제를 입력해 주세요.');
      if (!['O', 'X'].includes(ans)) throw new Error('정답(O/X)을 골라 주세요.');
      raw.q = q; raw.a = ans;
      m.extras[`sphinx_${a.holder}`] = { q, stage: 'answer', t: Date.now() };
      m.notes.push(`스핑크스: ${H.name}이(가) 문제를 냈어요 — ${T.name}이(가) O/X로 답하는 중${how}`);
      raw.status = 'done'; raw.answer = '(문제 제출)';
      addAsk(m, 'sphinxA', other(a.holder), a.holder, { q, a: ans }); tellAsks(m);
      log(`${roundText(m)} ${m.notes[m.notes.length - 1]}`); announce('update', { matchId: m.id });
      return;
    } else if (a.kind === 'sphinxA') {
      const v = String(value || '').toUpperCase(); if (!['O', 'X'].includes(v)) throw new Error('O 또는 X를 골라 주세요.');
      const correct = v === raw.a, removed = correct ? null : cardName(m.eff[other(a.holder)] || T.card);
      if (correct) gm.sphinxFail(m, a.holder);
      else { try { gm.sphinx(m, a.holder); } catch { m.notes.push(`스핑크스 성공: ${T.name}에게 제거할 증강이 없음`); } }
      m.extras[`sphinx_${a.holder}`] = { q: raw.q, answer: raw.a, reply: v, correct, removed, removedCard: removed ? m.extras[`sphinxCard_${a.holder}`] || null : null, stage: 'done', t: Date.now() };
    } else if (a.kind === 'release') {
      const t = other(a.holder), o = (a.options || releaseOptions(m, a.holder)).find(x => x.k === value); if (!o) throw new Error('해제할 것을 골라 주세요.');
      if (value === 'banOne') { /* 밴을 말로 정하는 프로그램: 표시만 남김 */ }
      else if (value.startsWith('ban:')) { const b = m.extras[`ban_${t}`]; b.chars = b.chars.filter(c => 'ban:' + c.id !== value); }
      else if (value.startsWith('seal:')) { const sl = m.extras[`seal_${t}`]; sl.moves = sl.moves.filter((_, i) => 'seal:' + i !== value); }
      else { m.eff[t] = null; dropCard(m, t); }
      m.extras[`release_${a.holder}`] = { label: o.label, t: Date.now() };
      m.notes.push(`해제: ${H.name} — ${o.label}${how}`);
    }
    raw.status = 'done'; raw.answer = value; tellAsks(m);
    if (a.kind === 'mirror') { const last = m.notes.pop(); noteDlc(m); m.notes.push(last); }   // 경고는 결과 안내 앞에
    log(`${roundText(m)} ${m.notes[m.notes.length - 1]}`);
    announce('update', { matchId: m.id });
    for (const s of SIDES) notify(m[s], 'matchUpdate', { matchId: m.id, note: m.notes[m.notes.length - 1] });
  }
  // 게임을 하지 않게 됐거나(운명의 화살) 운영자가 넘길 때
  function skipAsks(mid, reason) {
    const m = matchOf(mid); if (!m || !m.asks) return;
    for (const a of m.asks) if (a.status === 'open') { a.status = 'skipped'; }
    if (reason) m.notes.push(reason);
  }
  const roundText = m => `[${m.round || '대진'}]`;

  // ---------------- GM 도구 (공개 시 효과 ③④ 등) ----------------
  const gm = {
    // 스핑크스 성공: 상대 증강 제거 → 버림 더미, 상대는 이 대진을 증강 없이
    sphinx(m, holder) {
      const t = other(holder), tp = S.players[m[t]], id = tp.card;
      m.extras[`sphinxCard_${holder}`] = cardView(m.eff[t] || id);
      if (!id) throw new Error('상대에게 제거할 증강이 없습니다.');
      tp.card = null; toDiscard(id, '스핑크스로 제거');
      tp.cardLog.push({ t: Date.now(), card: null, how: '스핑크스로 제거됨' });
      m.eff[t] = null; dropCard(m, t); m.notes.push(`스핑크스 성공: ${tp.name}의 ${cardName(id)} 제거`);
      notify(tp.id, 'card', { card: null, how: '스핑크스로 제거됨' });
    },
    sphinxFail(m, holder) { m.notes.push(`스핑크스 실패: ${S.players[m[other(holder)]].name}이(가) 정답을 맞힘`); },
    // 금태양: 무효 또는 빼앗기 (대진 한정)
    goldSunNullify(m, holder) { const t = other(holder); m.notes.push(`금태양: ${S.players[m[t]].name}의 ${cardName(m.eff[t])} 무효 (이번 대진)`); m.eff[t] = null; dropCard(m, t); },
    goldSunSteal(m, holder) { const t = other(holder); m.notes.push(`금태양: ${S.players[m[t]].name}의 ${cardName(m.eff[t])}을(를) 빼앗음 (이번 대진)`); const id = m.eff[t]; m.eff[t] = null; m.eff[holder] = id; dropCard(m, t); rollExtras(m); blockBans(m); },
    // 모방: 상대 카드 복사 (스탠드 술사·원등룰은 불가, 거울 복사는 랜덤 미러전)
    mimic(m, holder) {
      const t = other(holder), c = card(m.eff[t]);
      if (!c) throw new Error('복사할 증강이 없습니다.');
      if (c.limited) throw new Error(`${c.name}은(는) 복사할 수 없습니다.`);
      m.eff[holder] = c.id; m.notes.push(`모방: ${c.name} 복사`);
      rollExtras(m);
    },
    nullify(m, side) { m.notes.push(`운영자: ${S.players[m[side]].name}의 ${cardName(m.eff[side])} 무효 (이번 대진)`); m.eff[side] = null; dropCard(m, side); },
    restore(m, side) { m.eff[side] = S.players[m[side]].card; m.notes.push(`운영자: ${S.players[m[side]].name} 증강 원래대로`); rollExtras(m); },
    coin(m, side, call) {
      const res = R.int(2) === 0 ? '앞' : '뒤';
      const win = call ? (call === res ? side : other(side)) : null;
      m.extras.coin = { by: side, call: call || null, result: res, winner: win, t: Date.now() };
      m.notes.push(`운명의 화살: ${call ? S.players[m[side]].name + '이(가) ' + call + ' 선택 → ' : ''}동전 결과 ${res}${win ? ' — ' + S.players[m[win]].name + ' 대진 승리' : ''}`);
    },
    dice(m, side, sides) {
      const n = Math.max(2, Math.min(20, Number(sides) || 6)), v = R.int(n) + 1;
      m.extras.lastDice = { by: side || null, sides: n, value: v, t: Date.now() };
      m.notes.push(`주사위(1~${n}): ${v}${side ? ' — ' + S.players[m[side]].name : ''}`);
    },
    randomChar(m, side) {
      const c = randomChar();
      m.extras.randomChar = { by: side || null, ...c, t: Date.now() };
      m.notes.push(`랜덤 캐릭터${side ? ' (' + S.players[m[side]].name + ')' : ''}: ${c.name}`);
    },
  };
  function gmAction(mid, action, side, arg) {
    const m = matchOf(mid); if (!m) throw new Error('대진 없음');
    if (!gm[action]) throw new Error('알 수 없는 도구');
    if (!['coin', 'dice', 'randomChar'].includes(action) && m.status !== 'revealed') throw new Error('공개된 대진에서만 쓸 수 있습니다.');
    if (side && !SIDES.includes(side)) throw new Error('선수를 선택하세요.');
    gm[action](m, side, arg);
    log(`${roundText(m)} ${m.notes[m.notes.length - 1] || action}`);
    announce('update', { matchId: m.id });
    for (const s of SIDES) notify(m[s], 'matchUpdate', { matchId: m.id, note: m.notes[m.notes.length - 1] });
  }

  // ---------------- 결과와 승리 후 선택 ----------------
  function setWinner(mid, side, { eliminate } = {}) {
    const m = matchOf(mid); if (!m) throw new Error('대진 없음');
    if (!SIDES.includes(side)) throw new Error('승자를 선택하세요.');
    if (m.status === 'done') throw new Error('이미 결과가 입력된 대진입니다.');
    if (m.status !== 'revealed') { if (m.status === 'waiting' && !canReveal(m)) throw new Error('아직 공개 전입니다.'); if (m.status === 'waiting') reveal(m.id); }
    if (m.status !== 'revealed') throw new Error('공개가 끝나지 않았습니다 (너 입양 선택 대기).');
    const open = asksOpen(m);
    if (open.length) throw new Error(`공개 후 입력이 남아 있어요: ${S.players[m[open[0].side]].name} — ${ASK_KO[open[0].kind]}`);
    const host = hostOpen ? hostOpen(m) : []; if (host.length) throw new Error(`공개 후 입력이 남아 있어요: ${host[0].who} — ${host[0].title}`);
    m.winner = side; m.status = 'done'; m.doneAt = Date.now();
    const W = S.players[m[side]], L = S.players[m[other(side)]];
    // 원등룰: 이 대진이 끝나면 대회에서 제외
    for (const p of [W, L]) if (p.card && (card(p.card) || {}).oneShot) {
      S.usedOneShot.push(p.card); S.removed.push(p.card);
      log(`${cardName(p.card)} 사용 완료 → 대회에서 제외`);
      p.cardLog.push({ t: Date.now(), card: null, how: `${cardName(p.card)} 사용 후 제외` });
      p.card = null;
    }
    const elim = eliminate !== undefined ? eliminate : !(m.side === 'WINNERS' && S.settings.doubleElim);
    if (elim) { L.status = 'eliminated'; notify(L.id, 'eliminated', { matchId: m.id }); }
    log(`${roundText(m)} 결과: ${W.name} 승`);
    // 승리 후 선택
    const opts = [];
    if (W.card) opts.push('keep');
    if (L.card) opts.push('loot');
    opts.push('new');
    // 새로 뽑기 카드는 미리 뽑아 두고 선택 전에 보여줌 (고르지 않으면 덱으로 돌아감)
    const newCard = draw(W.id, '승리 후 새 카드 미리보기', [W.card, L.card].filter(Boolean));
    W.pending = { type: 'afterWin', matchId: m.id, loot: L.card, from: L.id, options: opts, newCard };
    notify(W.id, 'afterWin', { matchId: m.id, loot: L.card, options: opts, newCard });
    announce('result', { matchId: m.id });
    if (S.featured === m.id) S.featuredDone = true;
    return m;
  }
  function undoWinner(mid) {
    const m = matchOf(mid); if (!m || m.status !== 'done') throw new Error('결과가 없습니다.');
    const W = S.players[m[m.winner]], L = S.players[m[other(m.winner)]];
    if (!W.pending || W.pending.matchId !== m.id) throw new Error('승자가 이미 선택을 마쳐 결과를 되돌릴 수 없습니다. 카드를 직접 조정하세요.');
    W.pending = null; L.status = 'active'; m.winner = null; m.status = 'revealed'; m.doneAt = null;
    log(`${roundText(m)} 결과 취소`);
    announce('update', { matchId: m.id });
  }

  // 선택 처리 — afterWin: keep | loot | new / adopt: 카드 id / auto: 유지(가능하면) 또는 새로 뽑기
  function resolvePending(pid, choice) {
    const p = S.players[pid]; if (!p || !p.pending) throw new Error('선택할 것이 없습니다.');
    const pd = p.pending;
    if (pd.type === 'afterWin') {
      let c = choice === 'auto' ? (pd.options.includes('keep') ? 'keep' : 'new') : choice;
      if (!pd.options.includes(c)) throw new Error('선택할 수 없는 항목입니다.');
      const L = S.players[pd.from];
      const lootStill = L && L.card === pd.loot;
      p.pending = null;
      if (c === 'keep') {
        log(`${p.name}: 승리 후 선택 → 유지 (${cardName(p.card)})`, pid);
        notify(pid, 'card', { card: p.card, how: '유지' });
        if (lootStill && S.settings.eliminatedToDiscard && L.status === 'eliminated') { L.card = null; toDiscard(pd.loot, `${L.name} 탈락`); }
      } else if (c === 'loot') {
        if (!lootStill) throw new Error('상대 카드가 이미 바뀌었습니다. 다른 항목을 고르세요.');
        if (p.card) toDiscard(p.card, `${p.name} 약탈`);
        L.card = null; L.cardLog.push({ t: Date.now(), card: null, how: `${p.name}에게 약탈당함` });
        setCard(pid, pd.loot, `약탈 (${L.name}의 카드)`);
        if (L.status === 'active') { setCard(L.id, draw(L.id), '약탈당해 새로 뽑기'); }
      } else if (c === 'new') {
        if (p.card) toDiscard(p.card, `${p.name} 새로 뽑기`);
        setCard(pid, pd.newCard, '새로 뽑기 (미리 본 카드)');
        if (lootStill && S.settings.eliminatedToDiscard && L.status === 'eliminated') { L.card = null; toDiscard(pd.loot, `${L.name} 탈락`); }
      }
      announce('choice', { pid, choice: c });
    } else if (pd.type === 'initialPick') {
      const id = choice === 'auto' ? (pd.options.find(x => (card(x) || {}).special !== 'reroll') || pd.options[0]) : choice;
      if (!pd.options.includes(id)) throw new Error('제시된 카드 중에서 골라 주세요.');
      if ((card(id) || {}).special === 'reroll') {   // 리롤: 후보를 전부 새로 뽑음 (다시 뽑은 후보에는 리롤 없음)
        const opts = drawOptions(pid, pd.options.length, { allowReroll: false, exclude: pd.options });
        const fin = opts.length ? opts : drawOptions(pid, pd.options.length, { allowReroll: false });
        p.pending = { ...pd, options: fin, rerolled: (pd.rerolled || 0) + 1 };
        log(`${p.name}: 리롤 선택 → 후보 ${fin.length}장을 새로 뽑음`, pid);
        notify(pid, 'initialPick', { options: fin, rerolled: true });
        announce('choice', { pid, choice: 'reroll' });
        return 'reroll';
      }
      p.pending = null;
      setCard(pid, id, '첫 증강 선택');
      announce('choice', { pid, choice: 'initial' });
    } else if (pd.type === 'loserPick') {
      // 판에서 진 선수: 지금 카드 유지 / 새 카드 2장 중 하나. 바꾸면 대진을 다시 공개(공개 시 효과도 다시)
      const id = choice === 'auto' ? pd.keep : choice;
      if (!pd.options.includes(id)) throw new Error('제시된 카드 중에서 골라 주세요.');
      p.pending = null;
      if (id === pd.keep) { log(`${p.name}: 패배 후 선택 → 유지 (${cardName(p.card)})`, pid); notify(pid, 'card', { card: p.card, how: '유지' }); }
      else {
        if (p.card) toDiscard(p.card, `${p.name} 패배 후 새 카드`);
        setCard(pid, id, '패배 후 새 카드');
        const m = matchOf(pd.matchId);
        if (m && m.status === 'revealed') rereveal(m, `${p.name}의 증강이 ${cardName(id)}(으)로 바뀜`);
      }
      announce('choice', { pid, choice: id === pd.keep ? 'keep' : 'new' });
    } else if (pd.type === 'adopt') {
      let id = choice === 'auto' ? pd.options[0] : choice;
      if (!pd.options.includes(id)) throw new Error('제시된 카드 중에서 골라 주세요.');
      const i = S.discard.indexOf(id); if (i >= 0) S.discard.splice(i, 1);
      p.pending = null;
      setCard(pid, id, '너 입양으로 선택');
      const m = matchOf(pd.matchId);
      if (m && m.status === 'preparing' && !blockers(m).length) { m.status = 'waiting'; finishReveal(m); }
    }
    return true;
  }

  // 판에서 진 선수에게 '유지 / 새 카드 2장' 제시 (미니 토너먼트 3판 2선승)
  function offerLoserPick(mid, side, n = 2) {
    const m = matchOf(mid); if (!m || m.status !== 'revealed') throw new Error('공개된 대진이 아닙니다.');
    const p = S.players[m[side]]; if (!p) throw new Error('선수 없음');
    const opp = S.players[m[other(side)]];
    const news = drawOptions(p.id, n, { allowReroll: false, exclude: [p.card, opp && opp.card].filter(Boolean) });
    if (!news.length) return false;
    p.pending = { type: 'loserPick', matchId: m.id, keep: p.card, options: [p.card, ...news].filter((x, i, a) => x && a.indexOf(x) === i) };
    if (!p.card) p.pending.options = news;
    log(`${p.name}: 패배 후 선택 — 유지 또는 새 카드 ${news.length}장`, p.id);
    notify(p.id, 'loserPick', { matchId: m.id, options: p.pending.options });
    return true;
  }
  // 경기가 끝난 뒤 진 쪽에게 '유지 / 새 카드 2장' 제시 (판마다 경기를 새로 만드는 1:1 · 스트리머 대전)
  function offerSwap(pid, avoid = [], n = 2) {
    const p = S.players[pid]; if (!p) return false;
    const news = drawOptions(pid, n, { allowReroll: false, exclude: [p.card, ...avoid].filter(Boolean) });
    if (!news.length) return false;
    p.pending = { type: 'loserPick', matchId: null, keep: p.card, options: [p.card, ...news].filter(Boolean) };
    log(`${p.name}: 패배 후 선택 — ${p.card ? '유지 또는 ' : ''}새 카드 ${news.length}장`, pid);
    return true;
  }
  // 대진 다시 공개: 카드가 바뀌었을 때 공개 시 효과(모방·밴·주사위·공개 후 입력 등)를 처음부터 다시 적용
  function rereveal(m, why) {
    m.extras = {}; m.asks = []; m.notes = [why ? `🔄 ${why} — 대진을 다시 공개` : '🔄 대진을 다시 공개'];
    m.status = 'waiting';
    log(`${roundText(m)} 다시 공개${why ? ': ' + why : ''}`);
    const old = m.revealedAt || 0;
    reveal(m.id);
    if (m.revealedAt && m.revealedAt <= old) m.revealedAt = old + 1;   // 방송 화면이 '다시 공개'를 알아채도록 항상 달라지게
  }

  // ---------------- 보기용 ----------------
  const cardView = id => { const c = card(id); return c ? { ...c, tierName: deck.tiers[c.tier].name, color: deck.tiers[c.tier].color } : null; };
  // 한 선수가 지나온 증강 [{ round, id, name, tierName, color }] — 이어서 쓴 같은 증강은 한 번만, 마지막에 쓴 now 는 뺌 (우승 화면)
  function usedCards(pid, now) {
    const out = [];
    for (const id of S.matchOrder) {
      const m = S.matches[id], s = m && SIDES.find(x => m[x] === pid); if (!s || !m.cards) continue;
      for (const c of (m.used && m.used[s].length ? m.used[s] : [m.cards[s]])) { const v = cardView(c); if (v && (!out.length || out[out.length - 1].id !== c)) out.push({ round: String(m.round || '').replace(/\s*#.*$/, ''), id: c, name: v.name, tierName: v.tierName, color: v.color }); }
    }
    if (out.length && out[out.length - 1].id === now) out.pop();
    return out;
  }
  function matchView(m, viewer) {
    const P = s => S.players[m[s]];
    const revealed = m.status === 'revealed' || m.status === 'done';
    const see = s => revealed || (viewer && P(s).id === viewer);
    return {
      id: m.id, round: m.round, status: m.status, winner: m.winner, tonamelId: m.tonamelId,
      p1: { id: m.p1, name: P('p1').name, card: see('p1') ? cardView(revealed ? m.eff.p1 : P('p1').card) : null, own: revealed ? cardView(m.cards.p1) : null },
      p2: { id: m.p2, name: P('p2').name, card: see('p2') ? cardView(revealed ? m.eff.p2 : P('p2').card) : null, own: revealed ? cardView(m.cards.p2) : null },
      extras: m.extras, dlc: revealed ? dlcWarnings(m).map(w => w.text) : [], notes: m.notes.slice(-12), revealedAt: m.revealedAt,
      asks: revealed ? asksOpen(m).map(a => ({ id: a.id, kind: a.kind, title: ASK_KO[a.kind], side: a.side, holder: a.holder, who: S.players[m[a.side]].name })) : [],
    };
  }

  return {
    S, card, cardName, cardView, tierOf, normName, rkey,
    ensurePlayer, removePlayer, playerByName, assignAll, redraw, assign, draw, toDiscard,
    createMatch, reveal, canReveal, gmAction, setWinner, undoWinner, resolvePending, offerLoserPick, offerSwap, rereveal, rerollRandomChar, activeMatchOf, matchView, usedCards, log, notify, announce,
    drawOptions, tellAsks, pendingAsks, answerAsk, skipAsks, asksOpen: mid => { const m = matchOf(mid); return m ? asksOpen(m) : []; }, ASK_KO,
  };
}

function defaultState() {
  return {
    tournament: '철권8 증강 능력 대전',
    tonamelUrl: '', autoSync: false,
    settings: { probs: { silver: 40, gold: 30, prism: 15, double: 15 }, initialChoices: 3, eliminatedToDiscard: false, autoReveal: true, doubleElim: false },
    players: {}, order: [], roster: [],
    matches: {}, matchOrder: [],
    discard: [], removed: [], usedOneShot: [],
    featured: null, overlay: { mode: 'match', showEffect: true, sound: true, volume: 0.7, ingame: false, ingameAuto: 0, ingameUntil: 0, anim: 'clash', replayAt: 0 },
    announce: [], log: [], rev: 0,
  };
}

module.exports = { createEngine, defaultState, normName };
