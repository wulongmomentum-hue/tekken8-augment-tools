// 스트리머 vs 스트리머 — 두 스트리머가 대결하고, 각자 방송의 시청자들이 자기 스트리머의 카드를 골라 주는 모드 (docs/adr/0009)
// 주최 스트리머(a)가 이 프로그램을 켜고, 상대 스트리머(b)는 전용 링크로 조작 화면과 오버레이를 엽니다.
// 각 쪽의 결정은 그 쪽 방송 채팅이 투표(vote) · 스트리머가 직접(direct) · 랜덤(random) 중 하나로 정합니다.
//   카드 결정: 첫 증강(3장 중 1장) · 너 입양 · 승리 후 유지/약탈/새 카드 · 진 뒤 유지/새로 뽑기
//   공개 시 결정: 캐릭터 밴 · 운명 지정(후보 제출 · 고르기) · 운명의 화살 동전 면. 스탠드 술사는 카드 주인이 직접 지목
// 응원: 각 쪽 채팅의 !응원 과 후원이 응원 게이지를 채우고, 가득 차면 '응원 리롤' 1회(내 증강 후보를 다시 뽑기)를 얻음.
// 양쪽 투표는 동시에 진행됩니다. 상대 쪽 후보 카드와 투표는 공개 전까지 내 화면에 보이지 않습니다.
const fs = require('fs');
const crypto = require('crypto');
const { createEngine, defaultState } = require('./engine');
const { createBans } = require('./bans');
const { createArrow } = require('./arrow');
const { createFate } = require('./fate');

const SIDES = ['a', 'b'];
const PS = { a: 'p1', b: 'p2' };                 // 경기에서 a 는 항상 p1, b 는 항상 p2
const SK = { p1: 'a', p2: 'b' };
const other = s => (s === 'a' ? 'b' : 'a');
const CTL = ['vote', 'direct', 'random'];
const CTL_KO = { vote: '채팅 투표', direct: '스트리머가 직접', random: '랜덤' };
const WIN_KO = { keep: '유지', loot: '약탈', new: '새 카드' };
const KIND_KO = { initialPick: '증강 고르기', adopt: '너 입양', afterWin: '승리 후 선택', loser: '패배 후 선택', ban: '캐릭터 밴', fateSubmit: '운명 지정 후보', fatePick: '운명 지정', arrow: '운명의 화살', stand: '스탠드 술사' };
const SECRET = ['initialPick', 'adopt', 'afterWin', 'loser', 'fateSubmit'];   // 공개 전까지 상대 쪽에 숨기는 결정
const REVEAL_KINDS = ['ban', 'fateSubmit', 'fatePick', 'arrow'];
const rid = () => crypto.randomBytes(4).toString('hex');
const DUEL_CARD_OVERRIDES = {
  'stand-user': {
    effect: '이번 대진에서 나 대신 주최자가 플레이함 (스트리머 대전에서는 내 방송 시청자 한 명이 대신 플레이)',
    memo: '스트리머 대전 전용: 공개 후 카드 주인 스트리머가 자기 방송 시청자 중 한 명을 지목해 대신 플레이시킴. 다른 증강 효과는 그대로 적용. 단 1장, 모방으로 복사 불가',
  },
  arrow: { memo: '스트리머 대전: 공개되면 카드 주인 쪽(채팅 투표 또는 스트리머)이 동전 면(앞/뒤)을 고르고 바로 던짐. 결과는 5초 뒤 대진 승패로 자동 반영' },
};
const duelDeck = deck => ({ ...deck, cards: deck.cards.map(c => DUEL_CARD_OVERRIDES[c.id] ? { ...c, ...DUEL_CARD_OVERRIDES[c.id] } : c) });

function blank() {
  const eng = defaultState();
  eng.tournament = '스트리머 대전';
  return {
    v: 1, title: '증강 능력 대전 · 스트리머 대전',
    sides: { a: { name: '주최 스트리머', channel: '' }, b: { name: '상대 스트리머', channel: '' } },
    ctl: { a: 'vote', b: 'vote' },
    settings: { voteSec: 30, revealSec: 40, showCounts: true, bareDigits: true, initialChoices: 3, loserChoice: true, target: 3,
      cheer: { on: true, max: { a: 50, b: 50 }, cooldownSec: 30, wonPerPoint: 1000, maxTokens: 2 } },
    phase: 'idle', pid: { a: null, b: null }, matchId: null,
    votes: { a: null, b: null }, lastVote: { a: null, b: null }, decided: [],
    score: { a: 0, b: 0 }, history: [], champion: null, loser: null,
    chat: { a: [], b: [] }, cheer: { a: { pts: 0, tokens: 0, total: 0, last: {} }, b: { pts: 0, tokens: 0, total: 0, last: {} } }, cheerFeed: [],
    stand: null, guestToken: crypto.randomBytes(12).toString('hex'),
    overlay: { showEffect: true, sound: true, volume: 0.7, anim: 'clash', replayAt: 0 },
    eng, rev: 1,
  };
}

function createDuel({ deck: baseDeck, chars, file, onChange, rng }) {
  const deck = duelDeck(baseDeck);
  const R = rng || { int: n => crypto.randomInt(n) };
  let D = null, E = null, saveT = null;
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); const b = blank(); D = { ...b, ...j, settings: { ...b.settings, ...(j.settings || {}), cheer: { ...b.settings.cheer, ...((j.settings || {}).cheer || {}) } } }; } catch { D = blank(); }
  E = createEngine({ deck, chars, state: D.eng, rng: R, hostBans: true });
  D.eng.settings.initialChoices = D.settings.initialChoices;

  function save() { clearTimeout(saveT); saveT = setTimeout(() => fs.writeFile(file, JSON.stringify(D), () => {}), 300); }
  function changed() { D.rev++; save(); onChange && onChange(); }
  let softT = null;
  function changedSoft() { D.rev++; save(); if (softT) return; softT = setTimeout(() => { softT = null; onChange && onChange(); }, 250); }
  const P = pid => (pid ? E.S.players[pid] : null);
  const sideOfPid = pid => SIDES.find(s => D.pid[s] === pid);
  const match = () => (D.matchId ? E.S.matches[D.matchId] : null);
  const pickRandom = a => a[R.int(a.length)];
  const names = m => ({ p1: P(m.p1).name, p2: P(m.p2).name });
  const stepSec = () => D.settings.revealSec + 30;   // 채팅 투표가 먼저 끝나도록 모듈 시간은 조금 길게
  const bans = createBans({ chars, rng: R, log: t => E.log(t), banSec: stepSec });
  const fate = createFate({ chars, rng: R, log: t => E.log(t), stepSec });
  const arrow = createArrow({ deck, rng: R, log: t => E.log(t), pickSec: stepSec, gmCoin: (m, side, call) => E.gmAction(m.id, 'coin', side, call) });
  const nm = s => D.sides[s].name;

  // ---------------- 설정 ----------------
  function setup(p = {}, role = 'a') {
    if (role === 'b') {   // 상대 스트리머는 자기 이름 · 결정 방식만 바꿀 수 있음
      p = { sides: { b: (p.sides || {}).b }, ctl: { b: (p.ctl || {}).b } };
    }
    if (p.title !== undefined && role === 'a') D.title = String(p.title).trim().slice(0, 50) || D.title;
    for (const s of SIDES) {
      const sp = p.sides && p.sides[s]; if (!sp) continue;
      if (sp.name !== undefined) { const n = String(sp.name).trim().slice(0, 20); if (n && n !== D.sides[s].name) { if (n === D.sides[other(s)].name) throw new Error('두 스트리머 이름이 같아요.'); if (D.pid[s]) P(D.pid[s]).name = n; D.sides[s].name = n; D.sides[s].auto = false; } }
    }
    for (const s of SIDES) if (p.ctl && p.ctl[s]) { if (!CTL.includes(p.ctl[s])) throw new Error('결정 방식 오류'); D.ctl[s] = p.ctl[s]; }
    tick(); changed();
  }
  function setSettings(p = {}) {
    const s = D.settings;
    if (p.voteSec !== undefined) s.voteSec = Math.max(10, Math.min(180, Math.round(Number(p.voteSec) || 30)));
    if (p.revealSec !== undefined) s.revealSec = Math.max(15, Math.min(180, Math.round(Number(p.revealSec) || 40)));
    for (const k of ['showCounts', 'bareDigits', 'loserChoice']) if (p[k] !== undefined) s[k] = !!p[k];
    if (p.target !== undefined) s.target = Math.max(0, Math.min(15, Math.round(Number(p.target) || 0)));
    if (p.initialChoices !== undefined) { s.initialChoices = Math.max(2, Math.min(5, Math.round(Number(p.initialChoices) || 3))); D.eng.settings.initialChoices = s.initialChoices; }
    if (p.probs) { const pr = {}; for (const t of ['silver', 'gold', 'prism', 'double']) pr[t] = Math.max(0, Number(p.probs[t]) || 0); if (!Object.values(pr).some(Boolean)) throw new Error('확률 합이 0입니다.'); D.eng.settings.probs = pr; }
    if (p.cheer) {
      const c = s.cheer, q = p.cheer;
      if (q.on !== undefined) c.on = !!q.on;
      if (q.max) for (const x of SIDES) if (q.max[x] !== undefined) c.max[x] = Math.max(5, Math.min(1000, Math.round(Number(q.max[x]) || 50)));
      if (q.cooldownSec !== undefined) c.cooldownSec = Math.max(0, Math.min(600, Math.round(Number(q.cooldownSec) || 0)));
      if (q.wonPerPoint !== undefined) c.wonPerPoint = Math.max(100, Math.min(100000, Math.round(Number(q.wonPerPoint) || 1000)));
      if (q.maxTokens !== undefined) c.maxTokens = Math.max(1, Math.min(5, Math.round(Number(q.maxTokens) || 2)));
    }
    changed();
  }
  function setOverlay(p = {}) {
    const o = { ...D.overlay };
    for (const k of ['showEffect', 'sound']) if (p[k] !== undefined) o[k] = !!p[k];
    if (p.volume !== undefined) o.volume = Math.max(0, Math.min(1, Number(p.volume) || 0));
    if (p.anim) { if (!['gacha', 'clash', 'flip'].includes(p.anim)) throw new Error('연출 종류 오류'); o.anim = p.anim; }
    if (p.replay) o.replayAt = Date.now();
    D.overlay = o; changed();
  }
  function setChannel(s, id) { D.sides[s].channel = id || ''; changed(); }
  // 치지직 채팅을 연결하면 채널명을 이름으로: 아직 기본 이름이거나 전에 자동으로 넣은 이름일 때만(직접 쓴 이름은 그대로)
  const DEFAULT_NAME = { a: '주최 스트리머', b: '상대 스트리머' };
  function autoName(s, channelName) {
    const n = String(channelName || '').trim().slice(0, 20), side = D.sides[s];
    if (!n || side.name === n || n === D.sides[other(s)].name) return;
    if (side.name !== DEFAULT_NAME[s] && !side.auto) return;
    if (D.pid[s]) P(D.pid[s]).name = n;
    side.name = n; side.auto = true; E.log(`${n} — 치지직 채널명으로 이름을 정함`); changed();
  }
  function newToken() { D.guestToken = crypto.randomBytes(12).toString('hex'); changed(); return D.guestToken; }
  function reset() {
    const keep = { title: D.title, sides: D.sides, ctl: D.ctl, settings: D.settings, overlay: D.overlay, chat: D.chat, guestToken: D.guestToken, sideSwap: D.sideSwap };
    const probs = D.eng.settings.probs;
    D = { ...blank(), ...keep, rev: D.rev + 1 };
    D.eng.settings.probs = probs; D.eng.settings.initialChoices = D.settings.initialChoices; D.eng.tournament = D.title;
    E = createEngine({ deck, chars, state: D.eng, rng: R, hostBans: true });
    E.log('스트리머 대전 새로 시작'); changed();
  }

  // ---------------- 경기 진행 ----------------
  function ensure(s) { if (!D.pid[s]) D.pid[s] = E.ensurePlayer(nm(s)).id; const p = P(D.pid[s]); p.status = 'active'; return p; }
  function offer(pid) {
    const p = P(pid); const n = D.settings.initialChoices, opts = [];
    opts.push(...E.drawOptions(pid, n));   // 리롤이 후보로 나올 수 있음 (고르면 후보를 다시 뽑음)
    if (!opts.length) throw new Error('후보로 낼 카드가 없습니다.');
    p.pending = { type: 'initialPick', options: opts };
  }
  function next() {
    if (D.phase === 'over') throw new Error(`${D.champion} 승리로 대결이 끝났어요. 새로 시작을 눌러 주세요.`);
    if (D.phase !== 'idle') throw new Error(D.phase === 'after' ? '승리/패배 후 선택이 끝나야 다음 경기로 갈 수 있어요.' : '이미 경기가 준비 중이에요.');
    for (const s of SIDES) { const p = ensure(s); if (!p.card && !p.pending) offer(p.id); }
    D.phase = 'prep'; D.matchId = null; D.stand = null;
    tick(); changed();
  }
  function blockers() {
    const m = match(); const out = [];
    if (SIDES.some(s => D.votes[s])) out.push('진행 중인 투표를 먼저 마감하세요.');
    if (D.stand && D.stand.pending) out.push('스탠드 술사로 대신 플레이할 시청자를 먼저 지목하세요.');
    if (m && arrow.pending(m).length) out.push('운명의 화살 동전 면을 먼저 골라야 해요.');
    if (m && bans.pending(m).length) out.push('캐릭터 밴을 먼저 정해 주세요.');
    if (m && fate.pending(m).length) out.push('운명 지정을 먼저 마쳐 주세요.');
    if (m && m.status === 'revealed') { const a = E.pendingAsks(m.id)[0]; if (a) out.push(`${a.who}: ${a.title}을(를) 먼저 마쳐 주세요.`); }
    return out;
  }
  function winner(ws, by) {
    if (D.phase !== 'live') throw new Error('공개된 경기가 없어요.');
    const m = match(); if (!m || m.status !== 'revealed') throw new Error('아직 공개 전이에요.');
    if (!SIDES.includes(ws)) throw new Error('승자를 고르세요.');
    const b = blockers(); if (b.length) throw new Error(b[0]);
    E.setWinner(m.id, PS[ws], { eliminate: false });
    const pts = m.eff[PS[ws]] === 'gambler' ? 2 : 1;   // 도박사: 이기면 한 게임을 2승으로 침 (바꿔!·금태양·모방이 반영된 이번 대진의 증강 기준)
    D.score[ws] += pts; D.games = (D.games ?? D.score.a + D.score.b - pts) + 1;   // 경기 번호는 점수가 아니라 치른 경기 수로
    const ls = other(ws);
    D.history.unshift({ t: Date.now(), n: D.history.length + 1, winner: nm(ws), side: ws, pts, cards: { a: (E.cardView(m.eff.p1) || {}).name || null, b: (E.cardView(m.eff.p2) || {}).name || null }, by: by || '' });
    if (D.history.length > 50) D.history.length = 50;
    E.log(`${D.history[0].n}경기: ${nm(ws)} 승리${pts > 1 ? ' (🎲 도박사 2승)' : ''}${by ? ` (${by} 입력)` : ''} — ${nm('a')} ${D.score.a} : ${D.score.b} ${nm('b')}`);
    const T = D.settings.target;
    if (T && D.score[ws] >= T) {   // 선승 목표 달성 → 대결 끝 (승리 후 선택 없음)
      for (const s of SIDES) { const p = P(D.pid[s]); if (p) p.pending = null; }
      D.champion = nm(ws); D.phase = 'over'; D.loser = null;
      D.lastVote.a = D.lastVote.b = { t: Date.now(), kind: 'champion', label: `🏆 ${nm(ws)} 우승! (${D.score.a} : ${D.score.b})` };
      E.log(`🏆 ${nm(ws)} 우승`); changed(); return;
    }
    D.loser = D.settings.loserChoice ? { pid: D.pid[ls], mid: m.id } : null;
    D.phase = 'after';
    tick(); changed();
  }
  function cancelMatch() {
    const m = match();
    if (!['prep', 'live'].includes(D.phase)) throw new Error('취소할 경기가 없어요.');
    if (m && m.status !== 'done') { delete E.S.matches[m.id]; E.S.matchOrder = E.S.matchOrder.filter(x => x !== m.id); }
    D.votes = { a: null, b: null };
    for (const s of SIDES) { const p = P(D.pid[s]); if (p && p.pending && p.pending.type !== 'initialPick') p.pending = null; }
    D.matchId = null; D.phase = 'idle'; D.loser = null; D.stand = null;
    E.log('경기 취소'); changed();
  }

  // ---------------- 결정 목록 ----------------
  // actor: 이 결정을 내리는 쪽(a/b). 공개 시 결정은 카드 주인과 다를 수 있음(운명 지정 후보는 상대 쪽이 냄)
  function cardDecisions() {
    const out = [];
    for (const s of SIDES) {
      const p = P(D.pid[s]); if (!p || !p.pending) continue;
      const pd = p.pending;
      if (pd.type === 'initialPick' || pd.type === 'adopt') out.push({ key: `${s}:${pd.type}:${pd.options.join(',')}`, actor: s, kind: pd.type, options: pd.options.map(id => ({ k: id, label: E.cardName(id), card: E.cardView(id) })) });
      else if (pd.type === 'afterWin') out.push({ key: `${s}:afterWin:${pd.matchId}`, actor: s, kind: 'afterWin', options: pd.options.map(o => ({ k: o, label: WIN_KO[o], card: E.cardView(o === 'keep' ? p.card : o === 'loot' ? pd.loot : pd.newCard) })) });
    }
    if (D.loser && !out.some(d => d.kind === 'afterWin')) {
      const p = P(D.loser.pid), s = sideOfPid(D.loser.pid);
      if (p) out.push({ key: `${s}:loser:${D.loser.mid}`, actor: s, kind: 'loser', options: [...(p.card ? [{ k: 'keep', label: '유지', card: E.cardView(p.card) }] : []), { k: 'redraft', label: `새로 ${D.settings.initialChoices}장에서 고르기`, card: null }] });
    }
    return out;
  }
  function revealDecisions() {
    const m = match(); if (!m || m.status !== 'revealed' || D.phase !== 'live') return [];
    const out = [];
    for (const ps of bans.pending(m)) { const b = m.extras[`ban_${ps}`]; out.push({ key: `${SK[ps]}:ban:${m.id}`, actor: SK[ps], holder: ps, kind: 'ban', n: b.n, options: bans.list().map(c => ({ k: c.id, label: c.ko })) }); }
    for (const f of fate.pending(m)) {
      const holder = f.side, ff = m.extras[`fate_${holder}`];
      if (f.stage === 'submit') out.push({ key: `${SK[ff.target]}:fateSubmit:${m.id}`, actor: SK[ff.target], holder, kind: 'fateSubmit', n: fate.N, options: fate.allowed(m, holder).map(c => ({ k: c.id, label: c.ko })) });
      else out.push({ key: `${SK[holder]}:fatePick:${m.id}`, actor: SK[holder], holder, kind: 'fatePick', n: 1, options: ff.candidates.map(c => ({ k: c.id, label: c.ko })) });
    }
    for (const ps of arrow.pending(m)) out.push({ key: `${SK[ps]}:arrow:${m.id}`, actor: SK[ps], holder: ps, kind: 'arrow', n: 1, options: [{ k: '앞', label: '앞면' }, { k: '뒤', label: '뒷면' }] });
    return out;
  }
  const decisions = () => [...cardDecisions(), ...revealDecisions()];
  const decisionsOf = s => decisions().filter(d => d.actor === s);

  function resolve(d, k, how) {
    const m = match();
    if (REVEAL_KINDS.includes(d.kind)) {
      const ks = [].concat(k);
      if (d.kind === 'ban') { bans.set(m, d.holder, ks, names(m), how); notice(d.actor, d.kind, `캐릭터 밴: ${m.extras[`ban_${d.holder}`].chars.map(c => c.ko).join(', ')}`, how); }
      else if (d.kind === 'fateSubmit') { fate.submit(m, d.holder, ks, names(m), how); notice(d.actor, d.kind, '운명 지정 후보 3개 제출 완료', how); }
      else if (d.kind === 'fatePick') { fate.pick(m, d.holder, ks[0], names(m), how); const f = m.extras[`fate_${d.holder}`]; notice(d.actor, d.kind, `🎯 ${P(m[f.target]).name} 캐릭터 고정: ${f.chosen.ko}`, how); }
      else if (d.kind === 'arrow') { arrow.choose(m, d.holder, ks[0], names(m), how); const a = m.extras[`arrow_${d.holder}`]; notice(d.actor, d.kind, `🪙 ${a.call} 선택 → ${a.result} — ${P(m[a.winner]).name} 승리`, how); }
    } else {
      if (!d.options.some(o => o.k === k)) throw new Error('고를 수 없는 항목이에요.');
      const p = P(D.pid[d.actor]);
      if (d.kind === 'loser') {
        D.loser = null;
        if (k === 'redraft') { if (p.card) { E.toDiscard(p.card, `${p.name} 새로 뽑기`); p.card = null; } offer(p.id); }
        E.log(`${p.name}: 진 뒤 선택 → ${k === 'keep' ? '유지' : '새로 뽑기'}${how ? ` (${how})` : ''}`);
      } else {
        E.resolvePending(p.id, k);
        if (how) E.log(`${p.name}: ${d.kind === 'afterWin' ? '승리 후 ' + WIN_KO[k] : E.cardName(k)} (${how})`);
      }
      const label = d.options.find(o => o.k === k).label;
      notice(d.actor, d.kind, SECRET.includes(d.kind) && d.kind !== 'loser' ? null : label, how, label);
    }
    D.decided.unshift({ t: Date.now(), side: d.actor, kind: d.kind, how: how || '' });
    if (D.decided.length > 20) D.decided.length = 20;
  }
  // 알림: 내 쪽 오버레이엔 결과를, 상대 쪽에는 숨길 결정이면 "선택 완료"만
  function notice(s, kind, publicLabel, how, privateLabel) {
    const t = Date.now();
    D.lastVote[s] = { t, kind, who: nm(s), label: privateLabel || publicLabel || '선택 완료', how: how || '' };
    if (publicLabel && REVEAL_KINDS.includes(kind)) D.lastVote[other(s)] = { t, kind, who: nm(s), label: publicLabel, how: how || '' };
  }
  // 직접 고르기 (그 쪽 스트리머의 조작 화면에서). 투표 중이면 그 결과로 마감
  function choose(role, key, k) {
    const d = decisions().find(x => x.key === key); if (!d) throw new Error('이미 정해졌어요.');
    if (d.actor !== role) throw new Error('내 쪽 결정이 아니에요.');
    if (D.votes[role] && D.votes[role].key === key) D.votes[role] = null;
    if (REVEAL_KINDS.includes(d.kind)) {
      const ks = [].concat(k);
      if (ks.length !== d.n || ks.some(x => !d.options.some(o => o.k === x))) throw new Error(`${d.n}개를 골라 주세요.`);
    }
    resolve(d, k, D.ctl[role] === 'direct' ? '스트리머가 고름' : '스트리머가 정함');
    afterResolve(); tick(); changed();
  }
  function randomPick(role, key) {
    const d = decisions().find(x => x.key === key); if (!d) throw new Error('이미 정해졌어요.');
    if (d.actor !== role) throw new Error('내 쪽 결정이 아니에요.');
    if (D.votes[role] && D.votes[role].key === key) D.votes[role] = null;
    resolve(d, randomKeys(d), '랜덤');
    afterResolve(); tick(); changed();
  }
  function randomKeys(d) {
    if (!REVEAL_KINDS.includes(d.kind)) return pickRandom(d.options).k;
    const pool = d.options.map(o => o.k), out = [];
    while (out.length < d.n && pool.length) out.push(pool.splice(R.int(pool.length), 1)[0]);
    return d.n === 1 ? out[0] : out;
  }

  // ---------------- 투표 (양쪽 동시) ----------------
  function openVote(s, d) {
    const reveal = REVEAL_KINDS.includes(d.kind);
    D.votes[s] = { id: rid(), key: d.key, kind: d.kind, n: d.n || 1, who: nm(s),
      options: d.options.map(o => ({ k: o.k, label: o.label, cardId: o.card ? o.card.id : null })), votes: {},
      startedAt: Date.now(), endsAt: Date.now() + (reveal ? D.settings.revealSec : D.settings.voteSec) * 1000 };
  }
  function tally(v) { const t = {}; for (const k of Object.values(v.votes)) t[k] = (t[k] || 0) + 1; return t; }
  function closeVote(s, forced) {
    const v = D.votes[s]; if (!v) return;
    D.votes[s] = null;
    const d = decisions().find(x => x.key === v.key); if (!d) return;
    const t = tally(v), total = Object.keys(v.votes).length;
    let k, how;
    if (forced) { k = forced; how = '스트리머가 마감하며 정함'; }
    else if (v.n > 1) {
      // 여러 개 고르기(밴 2·3개, 운명 지정 후보 3개): 표가 많은 순서로, 모자라면 랜덤으로 채움
      const ranked = v.options.filter(o => t[o.k]).sort((x, y) => t[y.k] - t[x.k] || R.int(3) - 1).map(o => o.k).slice(0, v.n);
      const rest = v.options.map(o => o.k).filter(x => !ranked.includes(x));
      while (ranked.length < v.n && rest.length) ranked.push(rest.splice(R.int(rest.length), 1)[0]);
      k = ranked; how = total ? `채팅 투표 ${total}명${Object.keys(t).length < v.n ? ' (모자란 만큼 랜덤)' : ''}` : '투표 없음 → 랜덤';
    } else {
      const max = Math.max(0, ...Object.values(t));
      const top = v.options.filter(o => (t[o.k] || 0) === max && max > 0).map(o => o.k);
      if (top.length) { k = pickRandom(top); how = `채팅 투표 ${max}표${top.length > 1 ? ' (동점 추첨)' : ''}`; }
      else { k = pickRandom(v.options.map(o => o.k)); how = '투표 없음 → 랜덤'; }
    }
    resolve(d, k, how);
    if (D.lastVote[s]) D.lastVote[s].total = total;
  }
  function voteClose(role, k) { if (!D.votes[role]) throw new Error('진행 중인 투표가 없어요.'); closeVote(role, k || null); afterResolve(); tick(); changed(); }
  function voteExtend(role, sec) { if (!D.votes[role]) throw new Error('진행 중인 투표가 없어요.'); D.votes[role].endsAt += (Number(sec) || 15) * 1000; changed(); }
  function voteTimer() {
    let ch = false;
    for (const s of SIDES) if (D.votes[s] && Date.now() >= D.votes[s].endsAt) { closeVote(s); ch = true; }
    const m = match();
    if (m && D.phase === 'live') {
      // 스트리머가 직접 고르는 중인데 시간이 다 되면 모듈이 랜덤으로 정함
      if (bans.pending(m).length && bans.timer(m, names(m))) ch = true;
      if (arrow.pending(m).length && arrow.timer(m, names(m))) ch = true;
      if (fate.pending(m).length && fate.timer(m, names(m))) ch = true;
      { const n = m.notes.length; E.asksOpen(m.id); if (m.notes.length !== n) ch = true; }
      const due = arrow.due(m); if (due && !SIDES.some(s => D.votes[s])) { applyArrow(m, due); return; }
    }
    if (ch) { afterResolve(); tick(); changed(); }
  }
  function afterResolve() {}
  function applyArrow(m, d) {
    arrow.markApplied(m, d.side);
    for (const s of bans.pending(m)) m.extras[`ban_${s}`] = { n: m.extras[`ban_${s}`].n, chars: [], how: '운명의 화살로 게임을 하지 않음' };
    if (D.stand && D.stand.pending) D.stand = { side: D.stand.side, name: null, skipped: true };
    fate.skip(m); E.skipAsks(m.id);
    for (const s of SIDES) if (D.votes[s] && REVEAL_KINDS.includes(D.votes[s].kind)) D.votes[s] = null;
    try { winner(SK[d.winner], '운명의 화살'); } catch (e) { E.log(`운명의 화살 반영 실패: ${e.message} — 승자를 직접 넣어 주세요`); changed(); }
  }

  // ---------------- 채팅 ----------------
  const ALIAS = { '유지': 'keep', '약탈': 'loot', '새카드': 'new', '새': 'new', '뉴': 'new', '새로': 'redraft', '새로뽑기': 'redraft', '앞': '앞', '앞면': '앞', '뒤': '뒤', '뒷면': '뒤' };
  function chat(s, { hash, name, msg, t, donation, amount }) {
    if (!SIDES.includes(s)) return;
    hash = String(hash || name || '?'); name = String(name || '시청자').slice(0, 20); msg = String(msg || '').trim();
    D.chat[s].push({ t: t || Date.now(), name, msg: msg.slice(0, 120) }); if (D.chat[s].length > 60) D.chat[s].splice(0, D.chat[s].length - 60);
    const c = D.settings.cheer;
    if (c.on && donation) addCheer(s, name, Math.max(1, Math.floor((Number(amount) || c.wonPerPoint) / c.wonPerPoint)), '후원');
    else if (c.on && /^!?응원/.test(msg)) {
      const last = D.cheer[s].last[hash] || 0;
      if (Date.now() - last >= c.cooldownSec * 1000) { D.cheer[s].last[hash] = Date.now(); addCheer(s, name, 1, '응원'); }
    }
    const v = D.votes[s];
    if (v) {
      let k = null;
      const dm = msg.match(D.settings.bareDigits ? /^!?\s*(\d{1,2})$/ : /^!\s*(\d{1,2})$/);
      if (dm) { const o = v.options[Number(dm[1]) - 1]; if (o) k = o.k; }
      else {
        const word = msg.replace(/^!\s*/, '').replace(/\s+/g, '');
        if (ALIAS[word] && v.options.some(o => o.k === ALIAS[word])) k = ALIAS[word];
        else if (msg.startsWith('!') || REVEAL_KINDS.includes(v.kind)) { const o = v.options.find(x => x.label.replace(/\s+/g, '') === word); if (o) k = o.k; }   // 캐릭터 이름으로도 투표
      }
      if (k) v.votes[hash] = k;
    }
    changedSoft();
  }
  // 응원 게이지 — 가득 차면 응원 리롤 1회
  function addCheer(s, name, pts, how) {
    const ch = D.cheer[s], c = D.settings.cheer, max = c.max[s];
    ch.pts += pts; ch.total += pts;
    D.cheerFeed.unshift({ t: Date.now(), side: s, name, pts, how }); if (D.cheerFeed.length > 12) D.cheerFeed.length = 12;
    while (ch.pts >= max) {
      if (ch.tokens >= c.maxTokens) { ch.pts = max; break; }
      ch.pts -= max; ch.tokens++;
      D.lastVote[s] = { t: Date.now(), kind: 'cheer', who: nm(s), label: `📣 응원 게이지 가득! 응원 리롤 +1 (보유 ${ch.tokens})`, how: '' };
      E.log(`${nm(s)}: 응원 게이지 가득 → 응원 리롤 +1`);
    }
  }
  // 응원 리롤: 내 쪽 증강 후보(첫 증강 · 새로 뽑기)를 다시 뽑음. 투표 중이면 새 후보로 다시 투표
  function useReroll(role) {
    const ch = D.cheer[role]; if (!ch.tokens) throw new Error('응원 리롤이 없어요. 응원 게이지를 채워 주세요.');
    const p = P(D.pid[role]); if (!p || !p.pending || p.pending.type !== 'initialPick') throw new Error('증강 후보를 고르는 중에만 쓸 수 있어요.');
    const old = p.pending.options;
    p.pending = null;
    offer(p.id);
    if (p.pending.options.join() === old.join()) throw new Error('다른 후보를 뽑지 못했어요.');
    ch.tokens--;
    if (D.votes[role] && D.votes[role].kind === 'initialPick') D.votes[role] = null;
    D.lastVote[role] = { t: Date.now(), kind: 'reroll', who: nm(role), label: `🔄 응원 리롤! 증강 후보를 새로 뽑았어요`, how: '' };
    D.lastVote[other(role)] = { t: Date.now(), kind: 'reroll', who: nm(role), label: `🔄 ${nm(role)} 응원 리롤 사용`, how: '' };
    E.log(`${nm(role)}: 응원 리롤 사용`);
    tick(); changed();
  }
  function cheerAdjust(s, pts) { addCheer(s, '스트리머', Math.round(Number(pts) || 0), '수동'); changed(); }

  // ---------------- 스탠드 술사 (카드 주인 스트리머가 자기 시청자를 지목) ----------------
  function standCheck() {
    const m = match(); if (!m || m.status !== 'revealed' || !m.eff || D.stand) return;
    for (const ps of ['p1', 'p2']) if (m.eff[ps] === 'stand-user') {
      D.stand = { side: SK[ps], pending: true, t: Date.now() };
      m.notes.push(`스탠드 술사: ${P(m[ps]).name}이(가) 대신 플레이할 시청자를 지목하는 중`);
      return;
    }
  }
  function standCandidates(s) {
    const out = [], seen = new Set([nm('a'), nm('b')]);
    for (const c of D.chat[s].slice().reverse()) { if (!seen.has(c.name)) { seen.add(c.name); out.push(c.name); } if (out.length >= 15) break; }
    return out;
  }
  function standPick(role, name, { random } = {}) {
    if (!D.stand || !D.stand.pending) throw new Error('지목할 스탠드 술사가 없어요.');
    if (D.stand.side !== role) throw new Error('카드 주인 스트리머가 지목해요.');
    if (random) { const c = standCandidates(role); if (!c.length) throw new Error('후보가 없어요. 이름을 직접 넣어 주세요.'); name = pickRandom(c); }
    name = String(name || '').trim().slice(0, 20); if (!name) throw new Error('대신 플레이할 시청자 이름을 넣어 주세요.');
    D.stand = { side: role, name, t: Date.now() };
    const m = match(); m.notes.push(`스탠드 술사: ${nm(role)} 대신 ${name}이(가) 플레이${random ? ' (랜덤)' : ''}`);
    E.log(`스탠드 술사 → ${nm(role)} 대신 ${name}`);
    for (const s of SIDES) D.lastVote[s] = { t: Date.now(), kind: 'stand', who: nm(role), label: `대신 플레이: ${name}`, how: '스탠드 술사' };
    changed();
  }
  // 공개 후 입력 (봉인술 기술명 · 거울 캐릭터 · 금태양 · 스핑크스 · 해제): 그 쪽 스트리머가 조작 화면에서 직접 입력
  function answerAsk(role, id, value) {
    const m = match(); if (!m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.');
    const a = E.pendingAsks(m.id).find(x => x.id === id); if (!a) throw new Error('이미 정해졌거나 아직 차례가 아니에요.');
    if (a.side !== PS[role]) throw new Error('상대 쪽 입력이에요.');
    E.answerAsk(m.id, id, value, nm(role));
    const note = m.notes[m.notes.length - 1] || '입력 완료';
    for (const s of SIDES) D.lastVote[s] = { t: Date.now(), kind: 'ask', who: nm(role), label: note, how: '' };
    tick(); changed();
  }
  function gm(action, s, arg) {
    const m = match(); if (!m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.');
    E.gmAction(m.id, action, s ? PS[s] : null, arg); standCheck(); tick(); changed();
  }

  // ---------------- 자동 진행 ----------------
  function tick(depth = 0) {
    for (let guard = 0; guard < 30; guard++) {
      let progressed = false;
      for (const s of SIDES) {
        const ds = decisionsOf(s);
        if (D.ctl[s] === 'random' && ds.length) { resolve(ds[0], randomKeys(ds[0]), '랜덤'); progressed = true; break; }
        if (D.votes[s] && !ds.some(x => x.key === D.votes[s].key)) D.votes[s] = null;
        if (D.ctl[s] === 'vote' && !D.votes[s] && ds.length) openVote(s, ds[0]);
      }
      if (!progressed) break;
    }
    if (D.phase === 'prep') {
      const a = P(D.pid.a), b = P(D.pid.b);
      if (!D.matchId && a && b && !a.pending && !b.pending) {
        const m = E.createMatch({ round: `${(D.games ?? D.score.a + D.score.b) + 1}경기`, p1: a.name, p2: b.name });
        D.matchId = m.id; E.S.featured = m.id;
      }
      const m = match();
      if (m && m.status === 'waiting' && E.canReveal(m)) E.reveal(m.id);
      if (m && m.status === 'revealed') { D.phase = 'live'; if (depth < 3) tick(depth + 1); return; }
      if (m && m.status === 'preparing' && depth < 3) { tick(depth + 1); return; }
    }
    if (D.phase === 'after' && !decisions().length) D.phase = 'idle';
    if (D.phase === 'live') {
      const m = match(), n = names(m);
      standCheck();
      const c1 = bans.check(m, n), c2 = arrow.check(m, n), c3 = fate.check(m, n);
      if ((c1 || c2 || c3) && depth < 3) { tick(depth + 1); return; }
    }
    for (const a of E.S.announce) a.sent = true;
  }

  // ---------------- 보기 ----------------
  const revealedNow = () => { const m = match(); return !!(m && (m.status === 'revealed' || m.status === 'done')); };
  // viewer: 'a' | 'b' — 상대 쪽 비밀 결정은 숨김
  function voteView(v, s, viewer, { counts } = {}) {
    if (!v) return null;
    const hide = viewer && viewer !== s && SECRET.includes(v.kind);
    const t = tally(v), total = Object.keys(v.votes).length;
    const base = { id: v.id, key: v.key, side: s, kind: v.kind, kindKo: KIND_KO[v.kind], n: v.n, who: v.who, endsAt: v.endsAt, startedAt: v.startedAt, total, hidden: hide };
    if (hide) return { ...base, options: [] };
    return { ...base, options: v.options.map((o, i) => ({ n: i + 1, k: o.k, label: o.label, card: o.cardId ? E.cardView(o.cardId) : null, votes: counts ? (t[o.k] || 0) : null })) };
  }
  function decisionView(d, viewer) {
    const mine = d.actor === viewer, hide = !mine && SECRET.includes(d.kind);
    return { key: d.key, side: d.actor, who: nm(d.actor), kind: d.kind, kindKo: KIND_KO[d.kind], n: d.n || 1, ctl: D.ctl[d.actor], mine, hidden: hide,
      options: hide ? [] : d.options.map(o => ({ k: o.k, label: o.label, card: o.card || null })) };
  }
  function cheerView() {
    const c = D.settings.cheer;
    return { on: c.on, cooldownSec: c.cooldownSec, wonPerPoint: c.wonPerPoint, maxTokens: c.maxTokens,
      a: { pts: D.cheer.a.pts, max: c.max.a, tokens: D.cheer.a.tokens, total: D.cheer.a.total }, b: { pts: D.cheer.b.pts, max: c.max.b, tokens: D.cheer.b.tokens, total: D.cheer.b.total },
      feed: D.cheerFeed.slice(0, 6) };
  }
  function lastFor(viewer) { return D.lastVote[viewer] || null; }
  // 조작 화면 (주최 a · 상대 b)
  function view(role) {
    const m = match(), rv = revealedNow();
    const players = {};
    for (const s of SIDES) {
      const p = P(D.pid[s]);
      const hide = s !== role && !rv;   // 상대 카드는 공개 전까지 숨김
      players[s] = { name: nm(s), card: p && !hide ? E.cardView(p.card) : null, hasCard: !!(p && p.card), hidden: hide && !!(p && p.card), channel: D.sides[s].channel };
    }
    const ds = decisions().map(d => decisionView(d, role));
    return {
      rev: D.rev, role, title: D.title, sides: D.sides, ctl: D.ctl, settings: { ...D.settings, probs: D.eng.settings.probs }, phase: D.phase,
      players, score: D.score, champion: D.champion, history: D.history.slice(0, 15),
      match: m ? { ...E.matchView(m), bans: bans.view(m), arrows: arrow.view(m), fates: fate.view(m) } : null, chars: bans.list(),
      decisions: ds, votes: { a: voteView(D.votes.a, 'a', role, { counts: true }), b: voteView(D.votes.b, 'b', role, { counts: true }) },
      lastVote: lastFor(role), cheer: cheerView(),
      stand: D.stand ? { side: D.stand.side, pending: !!D.stand.pending, name: D.stand.name || null, candidates: D.stand.pending && D.stand.side === role ? standCandidates(role) : [] } : null,
      blockers: D.phase === 'live' ? blockers() : [], ingame: ingameNow(), sideSwap: swapOf(role),
      asks: m && m.status === 'revealed' ? E.pendingAsks(m.id).map(a => a.side === PS[role] ? { ...a, mine: true } : { id: a.id, kind: a.kind, title: a.title, who: a.who, mine: false }) : [],
      chat: D.chat[role].slice(-30), overlay: D.overlay,
      // 공개 전에는 상대 이름이 들어간 기록(카드 선택 등)을 숨김
      log: E.S.log.slice(-30).reverse().filter(l => rv || !String(l.text).includes(nm(other(role)))).map(l => ({ t: l.t, text: l.text })),
    };
  }
  // 각 방송 오버레이 (side 쪽 시청자가 봄)
  function overlayView(side) {
    const m = match();
    return {
      rev: D.rev, side, title: D.title, names: { a: nm('a'), b: nm('b') }, phase: D.phase, score: D.score, target: D.settings.target, champion: D.champion,
      vote: voteView(D.votes[side], side, side, { counts: D.settings.showCounts }),
      otherVote: D.votes[other(side)] ? { kind: D.votes[other(side)].kind, kindKo: KIND_KO[D.votes[other(side)].kind], who: nm(other(side)) } : null,
      lastVote: lastFor(side), cheer: cheerView(), ctl: CTL_KO[D.ctl[side]], overlay: D.overlay, bareDigits: D.settings.bareDigits,
      waitDirect: decisionsOf(side).filter(() => D.ctl[side] === 'direct').map(d => ({ kind: d.kind, kindKo: KIND_KO[d.kind] })).concat(D.stand && D.stand.pending && D.stand.side === side ? [{ kind: 'stand', kindKo: KIND_KO.stand }] : [])
        .concat(m && m.status === 'revealed' ? E.pendingAsks(m.id).filter(a => a.side === PS[side]).map(a => ({ kind: 'ask', kindKo: a.title })) : []),
      match: m ? { status: m.status } : null, ingame: ingameNow(), sideSwap: swapOf(side),
    };
  }
  // 게임 시작: 두 스트리머 누구나. 공개와 공개 후 결정이 다 끝나야 함
  function gameStart(on, by) {
    if (on) { const m = match(); if (D.phase !== 'live' || !m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.'); const b = blockers(); if (b.length) throw new Error(b[0]); D.ingame = m.id; E.log(`게임 시작${by ? ` (${by})` : ''} — 방송 화면을 게임 중 띠로 바꿈`); }
    else D.ingame = null;
    changed();
  }
  const ingameNow = () => { const m = match(); return !!(m && D.ingame === m.id && D.phase === 'live' && m.status === 'revealed'); };
  // 게임 중 띠 좌우 바꾸기: 두 스트리머가 각자 자기 방송 화면 기준으로 정함(둘 다 왼쪽일 수 있음)
  const swapOf = role => !!(D.sideSwap && D.sideSwap[role]);
  function sideSwap(role, on) { if (!SIDES.includes(role)) throw new Error('잘못된 요청'); D.sideSwap = { a: swapOf('a'), b: swapOf('b') }; D.sideSwap[role] = on === undefined ? !D.sideSwap[role] : !!on; changed(); }
  function vsView(role = 'a') {
    const m = match(); const show = m && (D.phase === 'prep' || D.phase === 'live' || D.phase === 'over' || (D.phase === 'after' && !SIDES.some(s => D.votes[s])));
    const mv = show ? E.matchView(m) : null;
    if (mv && D.stand && D.stand.name) mv.extras = { ...mv.extras, stand: { name: D.stand.name, side: PS[D.stand.side] } };
    return { rev: D.rev, tournament: D.title, overlay: D.overlay, match: mv, ingame: ingameNow(), sideSwap: swapOf(role),
      board: mv ? { title: D.title, p1: D.score.a, p2: D.score.b } : null };   // 게임 중 점수판 (a = p1)
  }

  return { autoName, gameStart, sideSwap, answerAsk, setup, setSettings, setOverlay, setChannel, newToken, reset, next, winner, cancelMatch, choose, randomPick, voteClose, voteExtend, voteTimer, chat, useReroll, cheerAdjust, standPick, gm,
    view, overlayView, vsView, token: () => D.guestToken, raw: () => D, engine: () => E, decisions, save };
}

module.exports = { createDuel, CTL_KO, KIND_KO };
