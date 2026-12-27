// 미니 토너먼트 (시청자 참여) — 채팅 !참가로 모인 시청자(+스트리머)가 즉석 토너먼트 한 판
// 경기 차례가 온 사람만 카드를 받고(첫 증강 3장 중 1장), 이기면 유지/약탈/새 카드, 지면 탈락합니다.
// 카드 결정: 시청자는 link(본인이 링크 페이지에서 몰래) · self(본인 채팅) · vote(채팅 투표) · random, 스트리머는 direct(조작 화면) · vote · random.
// 진행 상황은 tour.json 에 저장합니다. (docs/adr/0003)
const fs = require('fs');
const crypto = require('crypto');
const { createEngine, defaultState } = require('./engine');
const { createBans } = require('./bans');
const { createArrow, openPicks } = require('./arrow');
const { createFate } = require('./fate');

const rid = () => crypto.randomBytes(4).toString('hex');
const WIN_KO = { keep: '유지', loot: '약탈', new: '새 카드' };
const CTL_KO = { direct: '스트리머가 직접', vote: '채팅 투표', random: '랜덤', self: '본인 채팅', link: '본인 링크 (몰래)' };
const roundName = (r, total) => { const left = 2 ** (total - r); return left === 2 ? '결승' : left === 4 ? '4강' : `${left}강`; };

function blank(keep = {}) {
  const eng = defaultState();
  return {
    v: 1, status: 'off', title: keep.title || '시청자 미니 토너먼트', maxPlayers: keep.maxPlayers || 8, includeStreamer: keep.includeStreamer !== undefined ? keep.includeStreamer : false,
    pickMode: keep.pickMode || 'first', ctl: keep.ctl || { viewer: 'link', streamer: 'direct' }, voteSec: keep.voteSec || 30, initialChoices: keep.initialChoices || 3, bestOf: keep.bestOf || 3, finalBestOf: keep.finalBestOf !== undefined ? keep.finalBestOf : 5, thirdPlace: !!keep.thirdPlace, loserPick: keep.loserPick !== undefined ? keep.loserPick : true,   // 판에서 진 쪽이 유지/새 카드 2장 중 고르기   // 대진마다 몇 판(3 = 3판 2선승)
    entries: [], members: [], bracket: null, vote: null, lastVote: null, champion: null, decided: [], chatLog: [], eng, rev: 1, series: {},   // series[대진 id] = { p1, p2, games: [{ side, pts }] }
  };
}

function createTour({ deck, chars, file, onChange, rng, streamerName, getSettings }) {
  const R = rng || { int: n => crypto.randomInt(n) };
  let T, E, saveT = null, softT = null;
  try { T = { ...blank(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { T = blank(); }
  const mkE = () => { E = createEngine({ deck, chars, state: T.eng, rng: R, hostBans: true }); T.eng.settings.initialChoices = T.initialChoices; };
  mkE();
  function save() { clearTimeout(saveT); saveT = setTimeout(() => fs.writeFile(file, JSON.stringify(T), () => {}), 300); }
  function changed() { T.rev++; save(); onChange && onChange(); }
  function changedSoft() { T.rev++; save(); if (softT) return; softT = setTimeout(() => { softT = null; onChange && onChange(); }, 250); }
  const pickRandom = a => a[R.int(a.length)];
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = R.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const mem = id => T.members.find(m => m.id === id) || null;
  const memByPid = pid => T.members.find(m => m.pid === pid) || null;
  const nameOf = id => (mem(id) || {}).name || '?';
  const P = pid => E.S.players[pid];
  const bare = () => (getSettings ? getSettings().bareDigits : true);
  const bans = createBans({ chars, rng: R, log: t => E.log(t), banSec: () => (getSettings && getSettings().linkSec) || 60 });
  const names = m => ({ p1: P(m.p1).name, p2: P(m.p2).name });
  const fate = createFate({ chars, rng: R, log: t => E.log(t), stepSec: () => (getSettings && getSettings().linkSec) || 60 });
  const arrow = createArrow({ deck, rng: R, log: t => E.log(t), pickSec: () => (getSettings && getSettings().linkSec) || 60, gmCoin: (m, side, call) => E.gmAction(m.id, 'coin', side, call) });

  // ---------------- 설정 · 접수 ----------------
  function setup(p = {}) {
    if (!['off', 'signup', 'done'].includes(T.status)) throw new Error('토너먼트가 진행 중일 때는 바꿀 수 없어요.');
    if (p.title !== undefined) T.title = String(p.title).trim().slice(0, 50) || T.title;
    if (p.maxPlayers !== undefined) T.maxPlayers = Math.max(4, Math.min(16, Math.round(Number(p.maxPlayers) || 8)));
    if (p.includeStreamer !== undefined) T.includeStreamer = !!p.includeStreamer;
    if (p.pickMode) { if (!['first', 'random'].includes(p.pickMode)) throw new Error('뽑는 방식 오류'); T.pickMode = p.pickMode; }
    if (p.ctl) {
      if (p.ctl.viewer) { if (!['link', 'self', 'vote', 'random'].includes(p.ctl.viewer)) throw new Error('결정 방식 오류'); T.ctl.viewer = p.ctl.viewer; }
      if (p.ctl.streamer) { if (!['direct', 'vote', 'random'].includes(p.ctl.streamer)) throw new Error('결정 방식 오류'); T.ctl.streamer = p.ctl.streamer; }
    }
    if (p.voteSec !== undefined) T.voteSec = Math.max(5, Math.min(180, Math.round(Number(p.voteSec) || 30)));
    if (p.loserPick !== undefined) T.loserPick = !!p.loserPick;
    if (p.bestOf !== undefined) { const b = Math.round(Number(p.bestOf)); if (![1, 3, 5].includes(b)) throw new Error('몇 판 승부는 1 · 3 · 5 중에서 골라 주세요.'); T.bestOf = b; }
    if (p.finalBestOf !== undefined) { const b = Math.round(Number(p.finalBestOf)); if (![0, 1, 3, 5].includes(b)) throw new Error('결승 판 수는 1 · 3 · 5 중에서 골라 주세요.'); T.finalBestOf = b; }   // 0 = 다른 대진과 같음
    if (p.thirdPlace !== undefined) T.thirdPlace = !!p.thirdPlace;
    if (p.initialChoices !== undefined) { T.initialChoices = Math.max(2, Math.min(5, Math.round(Number(p.initialChoices) || 3))); T.eng.settings.initialChoices = T.initialChoices; }
    changed();
  }
  function openSignup() {
    if (!['off', 'done'].includes(T.status)) throw new Error('이미 접수 중이거나 진행 중이에요.');
    const keep = { title: T.title, maxPlayers: T.maxPlayers, includeStreamer: T.includeStreamer, pickMode: T.pickMode, ctl: T.ctl, voteSec: T.voteSec, initialChoices: T.initialChoices, bestOf: T.bestOf, finalBestOf: T.finalBestOf, thirdPlace: T.thirdPlace, loserPick: T.loserPick };
    const probs = T.eng.settings.probs;
    T = { ...blank(keep), status: 'signup', rev: T.rev + 1 };
    T.eng.settings.probs = (getSettings && getSettings().probs) || probs; T.eng.tournament = T.title; mkE();
    E.log('참가 접수 시작'); changed();
  }
  function join(hash, name, { by } = {}) {
    if (T.status !== 'signup') return { closed: true };
    hash = String(hash); name = String(name || '').trim().slice(0, 20) || '시청자';
    if (T.entries.some(e => e.hash === hash)) return { already: true };
    T.entries.push({ hash, name, t: Date.now(), by: by || 'chat' });
    changedSoft(); return { ok: true };
  }
  function leave(hash) { if (T.status !== 'signup') return; const n = T.entries.length; T.entries = T.entries.filter(e => e.hash !== String(hash)); if (n !== T.entries.length) changedSoft(); }
  function addEntry(name) { const n = String(name || '').trim(); if (!n) throw new Error('이름을 넣어 주세요.'); if (T.status !== 'signup') throw new Error('접수 중이 아니에요.'); join('host:' + n, n, { by: 'host' }); changed(); }
  function removeEntry(hash) { leave(hash); changed(); }
  function cancel() { T.status = 'off'; T.vote = null; E.log('토너먼트 닫음'); changed(); }

  // ---------------- 시작 · 대진 ----------------
  function start() {
    if (T.status !== 'signup') throw new Error('참가 접수 중일 때 시작할 수 있어요.');
    const seats = T.maxPlayers - (T.includeStreamer ? 1 : 0);
    let picked = T.entries.slice();
    if (T.pickMode === 'random') shuffle(picked);
    picked = picked.slice(0, seats);
    const total = picked.length + (T.includeStreamer ? 1 : 0);
    if (total < 2) throw new Error('2명 이상 모여야 시작할 수 있어요.');
    const used = new Set();
    const uniq = n => { let x = n, i = 2; while (used.has(x.toLowerCase())) x = `${n} (${i++})`; used.add(x.toLowerCase()); return x; };
    T.members = [];
    if (T.includeStreamer) { const n = uniq(streamerName()); T.members.push({ id: 'streamer', hash: null, name: n, isStreamer: true, pid: E.ensurePlayer(n).id }); }
    for (const e of picked) { const n = uniq(e.name); T.members.push({ id: e.hash, hash: e.hash.startsWith('host:') ? null : e.hash, name: n, isStreamer: false, pid: E.ensurePlayer(n).id }); }
    // 대진 (부전승 포함)
    const ids = shuffle(T.members.map(m => m.id));
    let size = 2; while (size < ids.length) size *= 2;
    while (ids.length < size) ids.push(null);
    const pairs = []; for (let i = 0; i < size / 2; i++) pairs.push([ids[i], ids[size - 1 - i]]);
    const rounds = [shuffle(pairs).map(([a, b]) => ({ a, b, w: null, mid: null, bye: false }))];
    for (let n = size / 4; n >= 1; n /= 2) rounds.push(Array.from({ length: n }, () => ({ a: null, b: null, w: null, mid: null, bye: false })));
    T.bracket = { rounds, total: rounds.length };
    advance();
    T.status = 'playing';
    E.log(`토너먼트 시작: ${T.members.length}명`);
    tick(); changed();
  }
  function advance() {
    const B = T.bracket; let moved = true;
    while (moved) {
      moved = false;
      B.rounds.forEach((rd, r) => rd.forEach((s, i) => {
        if (!s.w && r === 0 && (s.a === null) !== (s.b === null)) { s.w = s.a || s.b; s.bye = true; moved = true; }
        if (s.w && r + 1 < B.total) { const nx = B.rounds[r + 1][Math.floor(i / 2)], key = i % 2 ? 'b' : 'a'; if (nx[key] !== s.w) { nx[key] = s.w; moved = true; } }
      }));
    }
    fillThird();
  }
  // 3·4위전: 준결승 두 경기의 진 사람끼리, 결승 전에 (준결승이 부전승이면 열지 않음 · 파티 모드와 같은 규칙)
  function fillThird() {
    const B = T.bracket; if (!B || !T.thirdPlace || B.total < 2) return;
    const semis = B.rounds[B.total - 2];
    if (semis.some(s => s.bye || (s.w && (!s.a || !s.b)))) { if (B.third && !B.third.mid) delete B.third; return; }
    B.third = B.third || { a: null, b: null, w: null, mid: null, bye: false };
    semis.forEach((s, i) => { if (!B.third.mid) B.third[i % 2 ? 'b' : 'a'] = s.w ? (s.w === s.a ? s.b : s.a) : null; });
  }
  const slotName = r => (r === 'third' ? '3·4위전' : roundName(r, T.bracket.total));
  const slots = () => {
    if (!T.bracket) return [];
    const B = T.bracket, all = B.rounds.flatMap((rd, r) => rd.map((s, i) => ({ s, r, i })));
    if (B.third) all.splice(all.length - 1, 0, { s: B.third, r: 'third', i: 0 });
    return all;
  };
  const current = () => slots().find(x => x.s.a && x.s.b && !x.s.w) || null;
  const curMatch = () => { const c = current(); return c && c.s.mid ? E.S.matches[c.s.mid] : null; };

  // ---------------- 결정 ----------------
  function ctlFor(m) { if (m.isStreamer) return T.ctl.streamer; if (['self', 'link'].includes(T.ctl.viewer) && !m.hash) return 'direct'; return T.ctl.viewer; }
  const linkSec = () => (getSettings && getSettings().linkSec) || 60;
  function offer(pid) {
    const opts = [];
    opts.push(...E.drawOptions(pid, T.initialChoices));   // 리롤이 후보로 나올 수 있음
    if (!opts.length) throw new Error('후보로 낼 카드가 없습니다.');
    P(pid).pending = { type: 'initialPick', options: opts };
  }
  function decisions() {
    const out = [];
    const c = current(); if (!c) return out;
    // 지금 경기 두 사람 + 방금 이긴 사람(승리 후 선택)
    const pids = new Set([mem(c.s.a).pid, mem(c.s.b).pid]);
    for (const m of T.members) { const p = P(m.pid); if (p.pending && p.pending.type === 'afterWin') pids.add(m.pid); }
    for (const pid of pids) {
      const p = P(pid), m = memByPid(pid); if (!p.pending) continue;
      const pd = p.pending;
      if (pd.type === 'initialPick' || pd.type === 'adopt') out.push({ key: `${pid}:${pd.type}:${pd.options.join(',')}`, pid, member: m, kind: pd.type, options: pd.options.map(id => ({ k: id, label: E.cardName(id), card: E.cardView(id) })) });
      else if (pd.type === 'loserPick') out.push({ key: `${pid}:loser:${pd.options.join(',')}`, pid, member: m, kind: 'loser', options: pd.options.map(id => ({ k: id, label: id === pd.keep ? `유지 — ${E.cardName(id)}` : `새 카드 — ${E.cardName(id)}`, card: E.cardView(id) })) });
      else if (pd.type === 'afterWin') out.push({ key: `${pid}:afterWin:${pd.matchId}`, pid, member: m, kind: 'afterWin', options: pd.options.map(o => ({ k: o, label: WIN_KO[o], card: E.cardView(o === 'keep' ? p.card : o === 'loot' ? pd.loot : pd.newCard) })) });
    }
    const order = { loser: 0, afterWin: 0, adopt: 1, initialPick: 2 };
    return out.sort((a, b) => order[a.kind] - order[b.kind]);
  }
  function resolve(d, k, how) {
    if (!d.options.some(o => o.k === k)) throw new Error('고를 수 없는 항목이에요.');
    E.resolvePending(d.pid, k);
    const label = d.options.find(o => o.k === k).label;
    T.decided.unshift({ t: Date.now(), name: d.member.name, kind: d.kind, label, how }); if (T.decided.length > 20) T.decided.length = 20;
    E.log(`${d.member.name}: ${d.kind === 'afterWin' ? '승리 후 ' + label : d.kind === 'loser' ? '패배 후 ' + label : label} (${how})`);
  }
  function openVote(d) {
    const c = ctlFor(d.member), self = c === 'self' || c === 'link', hidden = c === 'link';
    T.vote = { id: rid(), key: d.key, kind: d.kind, self, hidden, voter: self ? { hash: d.member.hash, name: d.member.name } : null, who: d.member.name,
      options: d.options.map(o => ({ k: o.k, label: o.label, cardId: o.card ? o.card.id : null })), votes: {}, startedAt: Date.now(), endsAt: Date.now() + (hidden ? linkSec() : T.voteSec) * 1000 };
  }
  function closeVote(forced, forcedHow) {
    const v = T.vote; if (!v) return; T.vote = null;
    const d = decisions().find(x => x.key === v.key); if (!d) return;
    const tally = {}; for (const k of Object.values(v.votes)) tally[k] = (tally[k] || 0) + 1;
    let k = forced, how;
    if (!k) {
      const max = Math.max(0, ...Object.values(tally));
      const top = v.options.filter(o => (tally[o.k] || 0) === max && max > 0).map(o => o.k);
      if (top.length) { k = pickRandom(top); how = v.self ? '본인 선택' : `채팅 투표 ${max}표${top.length > 1 ? ' (동점 추첨)' : ''}`; }
      else { k = pickRandom(v.options.map(o => o.k)); how = v.self ? '시간 초과 → 랜덤' : '투표 없음 → 랜덤'; }
    } else how = forcedHow || '스트리머가 정함';
    resolve(d, k, how);
    T.lastVote = { t: Date.now(), who: v.who, kind: v.kind, label: v.hidden && v.kind !== 'afterWin' ? '선택 완료 (공개 때 확인)' : d.options.find(o => o.k === k).label, how, total: Object.keys(v.votes).length };
  }
  function choose(key, k) {
    const d = decisions().find(x => x.key === key); if (!d) throw new Error('이미 정해졌어요.');
    if (T.vote && T.vote.key === key) T.vote = null;
    resolve(d, k, ctlFor(d.member) === 'direct' ? '스트리머가 직접' : '스트리머가 정함');
    tick(); changed();
  }
  function voteClose(k) { if (!T.vote) throw new Error('진행 중인 투표가 없어요.'); if (k && T.vote.hidden) throw new Error('몰래 고르는 중이라 대신 정할 수 없어요. 마감하면 랜덤이에요.'); closeVote(k || null); tick(); changed(); }
  function linkPick(hash, key, k) {
    const v = T.vote;
    if (!v || v.key !== key) throw new Error('지금 고를 차례가 아니에요. (이미 정해졌거나 시간이 지났어요)');
    if (!v.self || !v.voter || v.voter.hash !== String(hash)) throw new Error('내 차례가 아니에요.');
    if (!v.options.some(o => o.k === k)) throw new Error('고를 수 없는 항목이에요.');
    closeVote(k, v.hidden ? '본인 선택 (링크)' : '본인 선택'); tick(); changed();
  }
  function personal(hash) {
    hash = String(hash);
    const out = { mode: 'tour', title: T.title, status: T.status, streamer: streamerName() };
    if (T.status === 'signup') { const i = T.entries.findIndex(e => e.hash === hash); return { ...out, role: i >= 0 ? 'entry' : 'none', pos: i + 1, count: T.entries.length, max: T.maxPlayers }; }
    const mm = T.members.find(x => x.hash === hash);
    if (!mm) return { ...out, role: 'none', champion: T.champion ? nameOf(T.champion) : null };
    const p = P(mm.pid), c = current(), m = curMatch();
    const v = T.vote && T.vote.self && T.vote.voter && T.vote.voter.hash === hash ? T.vote : null;
    const inCur = c && (c.s.a === mm.id || c.s.b === mm.id);
    let match = null;
    if (inCur) {
      const opp = mem(c.s.a === mm.id ? c.s.b : c.s.a), revealed = m && (m.status === 'revealed' || m.status === 'done');
      const mySide = m ? (m.p1 === mm.pid ? 'p1' : 'p2') : null, opSide = mySide === 'p1' ? 'p2' : 'p1';
      match = { round: slotName(c.r), status: m ? m.status : 'preparing', opponent: opp.name, mine: revealed ? E.cardView(m.eff[mySide]) : E.cardView(p.card), theirs: revealed ? E.cardView(m.eff[opSide]) : null, notes: m ? m.notes.slice(-6) : [],
        bans: m ? bans.view(m).map(b => ({ ...b, mine: b.side === mySide })) : [],
        asks: asksPersonal(m, mySide), ...fatePersonal(m, mySide),
        arrows: m ? arrow.view(m).map(a => ({ ...a, mine: a.side === mySide, winnerIsMe: a.winner ? a.winner === mySide : null })) : [],
        arrowPick: m && arrow.pending(m).includes(mySide) ? { endsAt: m.extras[`arrow_${mySide}`].endsAt, total: m.extras[`arrow_${mySide}`].endsAt - m.extras[`arrow_${mySide}`].startedAt } : null,
        banPick: m && bans.pending(m).includes(mySide) ? { n: m.extras[`ban_${mySide}`].n, endsAt: m.extras[`ban_${mySide}`].endsAt, total: m.extras[`ban_${mySide}`].endsAt - m.extras[`ban_${mySide}`].startedAt, chars: bans.list() } : null };
    }
    // 다음 상대가 정해지길 기다리는지
    let waiting = null;
    if (!inCur && p.status === 'active' && T.status === 'playing') { const at = slots().filter(x => x.s.a === mm.id || x.s.b === mm.id).pop(); if (at) waiting = `${slotName(at.r)} 차례를 기다리는 중`; }
    return { ...out, role: 'player', name: mm.name, status: p.status, card: E.cardView(p.card), waiting, match, champion: T.champion ? nameOf(T.champion) : null, isChampion: T.champion === mm.id,
      pick: v ? { key: v.key, kind: v.kind, endsAt: v.endsAt, total: v.endsAt - v.startedAt, options: v.options.map((o, i) => ({ n: i + 1, k: o.k, label: o.label, card: o.cardId ? E.cardView(o.cardId) : null })) } : null };
  }
  function voteExtend(sec) { if (!T.vote) throw new Error('진행 중인 투표가 없어요.'); T.vote.endsAt += (Number(sec) || 15) * 1000; changed(); }
  function voteTimer() {
    if (T.vote && Date.now() >= T.vote.endsAt) { closeVote(); tick(); changed(); }
    const m = curMatch(); if (m && bans.pending(m).length) { const before = bans.pending(m); if (bans.timer(m, names(m))) { banNotice(m, before[0]); changed(); } }
    if (m && arrow.pending(m).length) { const before = arrow.pending(m); if (arrow.timer(m, names(m))) { tossed(m); arrowNotice(m, before[0]); changed(); } }
    if (m && fate.pending(m).length) { const before = fate.pending(m); if (fate.timer(m, names(m))) { fateNotice(m, before[0].side); changed(); } }
    if (m && asksTick(m)) changed();
  }
  // ---------------- 운명의 화살 ----------------
  function arrowNotice(m, side) { const a = m.extras[`arrow_${side}`]; if (a && a.result) T.lastVote = { t: Date.now(), who: P(m[side]).name, kind: 'arrow', label: `🪙 ${a.call} 선택 → ${a.result} — ${P(m[a.winner]).name} 승리`, how: a.how || '' }; }
  // 동전을 던진 뒤: 게임을 하지 않으므로 남은 입력은 건너뛰고, 연출이 보이게 VS 화면으로
  function tossed(m) {
    for (const s of bans.pending(m)) m.extras[`ban_${s}`] = { n: m.extras[`ban_${s}`].n, chars: [], how: '운명의 화살로 게임을 하지 않음' };
    for (const s of ['p1', 'p2']) { const x = m.extras[`stand_${s}`]; if (x && x.pending) m.extras[`stand_${s}`] = { name: null, skipped: true }; }
    fate.skip(m); E.skipAsks(m.id); T.ingame = null;
  }
  // '승리로 결과 보내기' 버튼: 동전으로 정해진 승자를 대진 승리로 확정
  function arrowFinish() {
    const m = arrowMatch(), w = arrow.winnerOf(m); if (!w) throw new Error('동전으로 정해진 승자가 없어요.');
    tossed(m); winner(w, { whole: true });
  }
  // ---------------- 스탠드 술사: 카드 주인 대신 플레이할 사람 (주최자 포함) ----------------
  function standCheck(m) {
    if (['p1', 'p2'].some(s => m.eff[s] === 'arrow')) return;
    for (const s of ['p1', 'p2']) if (m.eff[s] === 'stand-user' && !m.extras[`stand_${s}`]) { m.extras[`stand_${s}`] = { pending: true, t: Date.now() }; m.notes.push(`스탠드 술사: ${names(m)[s]} 대신 플레이할 사람을 정하는 중`); }
  }
  // 공개 후 입력 + 스탠드 술사 (같은 입력 칸을 씀)
  function asksOf(m) {
    if (!m || m.status !== 'revealed') return [];
    const out = E.pendingAsks(m.id);
    for (const s of ['p1', 'p2']) { const x = m.extras[`stand_${s}`]; if (x && x.pending) out.push({ id: `stand:${s}`, kind: 'stand', side: s, holder: s, who: names(m)[s], title: '스탠드 술사 — 대신 플레이할 사람 정하기', status: 'open',
      options: ['주최자', ...T.members.filter(q => q.pid !== m.p1 && q.pid !== m.p2 && !(q.isStreamer)).map(q => q.name)].map(n => ({ k: n, label: n })) }); }
    return out;
  }
  function putAsk(m, a, value, how) {
    if (a.kind !== 'stand') return E.answerAsk(m.id, a.id, value, how);
    const name = String(value || '').trim().slice(0, 20); if (!name) throw new Error('대신 플레이할 사람을 골라 주세요.');
    m.extras[`stand_${a.side}`] = { name, t: Date.now() };
    m.notes.push(`스탠드 술사: ${a.who} 대신 ${name} 플레이 (${how})`); E.log(`스탠드 술사 → ${a.who} 대신 ${name} (${how})`);
  }

  // ---------------- 공개 후 입력 (봉인술·대봉인술 기술명, 거울 캐릭터, 금태양, 스핑크스, 해제) ----------------
  function askNotice(m, who) { T.lastVote = { t: Date.now(), who: who || '', kind: 'ask', label: m.notes[m.notes.length - 1] || '입력 완료', how: '' }; }
  function answerAsk(id, value) {
    const m = fateMatch(); const a = asksOf(m).find(x => x.id === id); if (!a) throw new Error('이미 정해졌거나 아직 차례가 아니에요.');
    putAsk(m, a, value, '스트리머가 입력'); askNotice(m, a.who); tick(); changed();
  }
  function linkAsk(hash, { id, value }) {
    const m = fateMatch(), mySide = (() => { const mm = T.members.find(x => x.hash === String(hash)); return mm ? (m.p1 === mm.pid ? 'p1' : m.p2 === mm.pid ? 'p2' : null) : null; })();
    const a = asksOf(m).find(x => x.id === id);
    if (!a || !mySide || a.side !== mySide) throw new Error('지금 내가 입력할 차례가 아니에요.');
    putAsk(m, a, value, '본인 입력'); askNotice(m, a.who); tick(); changed();
  }
  const asksPersonal = (m, mySide) => asksOf(m).filter(a => a.side === mySide);
  function asksTick(m) { if (!m || m.status !== 'revealed') return false; const n = m.notes.length; E.asksOpen(m.id); return m.notes.length !== n; }
  // ---------------- 운명 지정 ----------------
  function fateNotice(m, side) { const f = m.extras[`fate_${side}`]; if (f && f.stage === 'done' && f.chosen) T.lastVote = { t: Date.now(), who: P(m[f.target]).name, kind: 'fate', label: `🎯 이번 대진 ${f.chosen.ko} 고정 (운명 지정)`, how: f.how || '' }; }
  const fateMatch = () => { const m = curMatch(); if (!m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.'); return m; };
  function fateSubmit(side, ids) { const m = fateMatch(); fate.submit(m, side, ids, names(m), '스트리머가 냄'); changed(); }
  function fatePick(side, id) { const m = fateMatch(); fate.pick(m, side, id, names(m), '스트리머가 정함'); fateNotice(m, side); changed(); }
  function fateRandom(side) { const m = fateMatch(); fate.random(m, side, names(m), '랜덤'); fateNotice(m, side); changed(); }
  // 링크 페이지: 내가 후보를 낼 차례(상대의 운명 지정)거나, 고를 차례(내 운명 지정)일 때
  function linkFate(hash, { ids, id }) {
    const m = fateMatch(), mySide = (() => { const mm = T.members.find(x => x.hash === String(hash)); return mm ? (m.p1 === mm.pid ? 'p1' : m.p2 === mm.pid ? 'p2' : null) : null; })();
    if (!mySide) throw new Error('지금 차례가 아니에요.');
    if (ids) { const holder = mySide === 'p1' ? 'p2' : 'p1'; const f = m.extras[`fate_${holder}`]; if (!f || f.stage !== 'submit') throw new Error('지금 후보를 낼 차례가 아니에요.'); fate.submit(m, holder, ids, names(m), '본인 제출'); }
    else { const f = m.extras[`fate_${mySide}`]; if (!f || f.stage !== 'pick') throw new Error('지금 고를 차례가 아니에요.'); fate.pick(m, mySide, id, names(m), '본인 선택'); fateNotice(m, mySide); }
    changed();
  }
  function fatePersonal(m, mySide) {
    if (!m) return { fates: [], fateSubmit: null, fatePick: null };
    const holder = mySide === 'p1' ? 'p2' : 'p1', fs = m.extras[`fate_${holder}`], fp = m.extras[`fate_${mySide}`];
    return { fates: fate.view(m).map(f => ({ ...f, mine: f.side === mySide, onMe: f.target === mySide })),
      fateSubmit: fs && fs.stage === 'submit' ? { n: fate.N, endsAt: fs.endsAt, total: fs.endsAt - fs.startedAt, chars: fate.allowed(m, holder) } : null,
      fatePick: fp && fp.stage === 'pick' ? { candidates: fp.candidates, endsAt: fp.endsAt, total: fp.endsAt - fp.startedAt } : null };
  }
  const arrowMatch = () => { const m = curMatch(); if (!m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.'); return m; };
  function arrowPick(side, call) { const m = arrowMatch(); arrow.choose(m, side, call, names(m), '스트리머가 정함'); tossed(m); arrowNotice(m, side); changed(); }
  function arrowRandom(side) { const m = arrowMatch(); arrow.random(m, side, names(m), '랜덤'); tossed(m); arrowNotice(m, side); changed(); }
  function linkArrow(hash, call) {
    const m = arrowMatch(), mm = T.members.find(x => x.hash === String(hash)); if (!mm) throw new Error('참가자가 아니에요.');
    const side = m.p1 === mm.pid ? 'p1' : m.p2 === mm.pid ? 'p2' : null;
    if (!side || !arrow.pending(m).includes(side)) throw new Error('지금 동전을 고를 차례가 아니에요.');
    arrow.choose(m, side, call, names(m), '본인 선택'); tossed(m); arrowNotice(m, side); changed();
  }
  // ---------------- 캐릭터 밴 ----------------
  function banNotice(m, side) { const b = m.extras[`ban_${side}`]; if (b && b.chars) T.lastVote = { t: Date.now(), who: P(m[side]).name, kind: 'ban', label: `캐릭터 밴: ${b.chars.map(c => c.ko).join(', ')}`, how: b.how || '' }; }
  const banMatch = () => { const m = curMatch(); if (!m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.'); return m; };
  function banSet(side, ids) { const m = banMatch(); const held = m.extras[`ban_${side}`]; if (!held) throw new Error('밴할 카드가 없어요.'); bans.set(m, side, ids, names(m), held.pending ? '스트리머가 정함' : '스트리머가 고침'); banNotice(m, side); changed(); }
  function banRandom(side) { const m = banMatch(); bans.random(m, side, names(m), '랜덤'); banNotice(m, side); changed(); }
  function banRemove(side, id) { const m = banMatch(); bans.remove(m, side, id, names(m)); changed(); }
  function linkBan(hash, ids) {
    const m = banMatch(), mm = T.members.find(x => x.hash === String(hash));
    if (!mm) throw new Error('참가자가 아니에요.');
    const side = m.p1 === mm.pid ? 'p1' : m.p2 === mm.pid ? 'p2' : null;
    if (!side || !bans.pending(m).includes(side)) throw new Error('지금 밴을 고를 차례가 아니에요.');
    bans.set(m, side, ids, names(m), '본인 선택'); banNotice(m, side); changed();
  }
  // 자리에 없는 사람 등: 남은 선택을 모두 랜덤으로 정하고 진행
  function forceAll() {
    if (T.status !== 'playing') throw new Error('진행 중이 아니에요.');
    for (let g = 0; g < 10; g++) { if (T.vote) closeVote(); const ds = decisions(); if (!ds.length) break; resolve(ds[0], pickRandom(ds[0].options).k, '강제 진행 → 랜덤'); tick(); }
    tick(); changed();
  }

  // ---------------- 채팅 ----------------
  const ALIAS = { '유지': 'keep', '약탈': 'loot', '새카드': 'new', '새': 'new' };
  function chat({ hash, name, msg }) {
    hash = String(hash || name || '?'); msg = String(msg || '').trim();
    if (/^!(참가|도전|참여)$/.test(msg)) { join(hash, name); return; }
    if (/^!(취소|나가기)$/.test(msg)) { leave(hash); return; }
    const v = T.vote; if (!v) return;
    const mm = msg.match(bare() ? /^!?\s*([1-9])$/ : /^!\s*([1-9])$/);
    let k = null;
    if (mm) { const o = v.options[Number(mm[1]) - 1]; if (o) k = o.k; }
    else { const a = msg.match(/^!(\S+)$/); if (a && ALIAS[a[1]] && v.options.some(o => o.k === ALIAS[a[1]])) k = ALIAS[a[1]]; }
    if (!k) return;
    if (v.self && (!v.voter || v.voter.hash !== hash)) return;   // 본인 선택은 그 사람 채팅만 (링크 대신 채팅에 쳐도 받음)
    v.votes[hash] = k;
    if (v.self) { closeVote(); tick(); changed(); } else changedSoft();
  }

  // ---------------- 자동 진행 ----------------
  function tick(depth = 0) {
    if (T.status !== 'playing') return;
    const c = current();
    if (!c) {   // 결승까지 끝
      const fin = T.bracket.rounds[T.bracket.total - 1][0];
      if (fin.w) { T.status = 'done'; T.champion = fin.w; T.doneAt = Date.now(); T.vote = null; E.log(`우승: ${nameOf(fin.w)}`); }
      return;
    }
    const A = mem(c.s.a), B = mem(c.s.b);
    const hold = c.r === 'third' && T.members.some(x => { const p = P(x.pid); return p.pending && p.pending.type === 'afterWin'; });   // 준결승 승자의 약탈이 끝난 뒤에 카드를 확인
    if (c.r === 'third') for (const m of [A, B]) { const p = P(m.pid); if (p.status !== 'active') { p.status = 'active'; E.log(`${m.name}: 3·4위전 출전`); } }
    // 카드가 없는 사람에게 후보 제시 (승리 후 선택이 남은 사람은 그게 먼저)
    if (!hold) for (const m of [A, B]) { const p = P(m.pid); if (!p.card && !p.pending) offer(m.pid); }
    for (let g = 0; g < 20; g++) {
      const ds = decisions(); let prog = false;
      for (const d of ds) if (ctlFor(d.member) === 'random') { resolve(d, pickRandom(d.options).k, '랜덤'); prog = true; break; }
      if (prog) continue;
      if (T.vote && !ds.some(x => x.key === T.vote.key)) T.vote = null;
      if (!T.vote) { const d = ds.find(x => ['vote', 'self', 'link'].includes(ctlFor(x.member))); if (d) openVote(d); }
      break;
    }
    const pa = P(A.pid), pb = P(B.pid);
    if (!hold && !c.s.mid && !pa.pending && !pb.pending) { const m = E.createMatch({ round: slotName(c.r), p1: A.name, p2: B.name }); c.s.mid = m.id; E.S.featured = m.id; }
    const m = curMatch();
    if (m && m.status === 'waiting' && E.canReveal(m)) E.reveal(m.id);
    if (m && m.status === 'preparing' && depth < 3) return tick(depth + 1);
    if (m && m.status === 'revealed') { openPicks(m, names(m), { bans, fate, arrow }); standCheck(m); }
    for (const a of E.S.announce) a.sent = true;
  }
  // 3판 2선승: 판마다 점수를 쌓고, 먼저 필요한 승수에 닿으면 대진 승리. 도박사는 이긴 판을 2승으로 침
  const bestOf = m => ((T.finalBestOf && m && m.round === '결승') ? T.finalBestOf : T.bestOf || 3), need = m => Math.ceil(bestOf(m) / 2);   // 결승만 다르게 할 수 있음
  const seriesOf = m => { T.series = T.series || {}; return T.series[m.id] || (T.series[m.id] = { p1: 0, p2: 0, games: [] }); };
  function seriesView(m) { if (!m || bestOf(m) === 1) return null; const s = (T.series || {})[m.id] || { p1: 0, p2: 0, games: [] }; return { p1: s.p1, p2: s.p2, game: s.games.length + 1, need: need(m), bestOf: bestOf(m) }; }
  function winner(side, opt = {}) {
    if (T.status !== 'playing') throw new Error('진행 중이 아니에요.');
    const c = current(), m = curMatch();
    if (!m || m.status !== 'revealed') throw new Error('아직 공개 전이에요. 카드가 다 정해져야 해요 (안 되면 "강제 진행").');
    if (T.vote) throw new Error('진행 중인 투표를 먼저 마감하세요.');
    { const lp = [m.p1, m.p2].map(P).find(p => p.pending && p.pending.type === 'loserPick'); if (lp) throw new Error(`${lp.name}의 패배 후 선택을 먼저 마쳐 주세요.`); }
    if (arrow.pending(m).length) throw new Error('운명의 화살 동전 면을 먼저 골라야 해요 (안 되면 랜덤).');
    if (bans.pending(m).length) throw new Error('캐릭터 밴을 먼저 정해 주세요 (안 되면 랜덤).');
    if (fate.pending(m).length) throw new Error('운명 지정을 먼저 마쳐 주세요 (안 되면 랜덤).');
    if (!['p1', 'p2'].includes(side)) throw new Error('승자를 고르세요.');
    if (!opt.whole && need(m) > 1) {
      const s = seriesOf(m), pts = m.eff[side] === 'gambler' ? 2 : 1;
      if (asksOf(m).length) throw new Error('공개 후 입력이 남아 있어요. 먼저 마쳐 주세요.');
      s[side] += pts; s.games.push({ side, pts });
      E.log(`${s.games.length}판: ${P(m[side]).name} 승리${pts > 1 ? ' (🎲 도박사 2승)' : ''} — ${P(m.p1).name} ${s.p1} : ${s.p2} ${P(m.p2).name}`);
      if (s[side] < need(m)) { T.ingame = null; E.rerollRandomChar(m.id, `${s.games.length + 1}판째`); }   // 운명의 장난은 판마다 새 캐릭터   // 판이 끝나면 VS 화면으로 (다음 판은 게임 시작을 다시)
      if (s[side] < need(m) && T.loserPick !== false) { const ls = side === 'p1' ? 'p2' : 'p1'; try { E.offerLoserPick(m.id, ls); } catch (e) { E.log(`패배 후 선택을 열지 못함: ${e.message}`); } }
      if (s[side] < need(m)) { T.lastVote = { t: Date.now(), who: P(m[side]).name, kind: 'game', label: `${s.games.length}판 ${P(m[side]).name} 승리 — ${s.p1} : ${s.p2}`, how: '' }; tick(); changed(); return; }
    }
    E.setWinner(m.id, side, { eliminate: true });
    c.s.w = side === 'p1' ? c.s.a : c.s.b;
    if (c.r === T.bracket.total - 1 || c.r === 'third') P(mem(c.s.w).pid).pending = null;   // 결승 승자는 선택 없이 우승
    advance(); tick(); changed();
  }
  function undoGame() {   // 잘못 누른 판 결과 되돌리기 (대진이 끝나기 전까지만)
    const m = curMatch(); if (!m || m.status !== 'revealed') throw new Error('진행 중인 대진이 없어요.');
    const s = seriesOf(m), g = s.games.pop(); if (!g) throw new Error('되돌릴 판이 없어요.');
    s[g.side] -= g.pts; E.log(`판 결과 되돌림 — ${P(m.p1).name} ${s.p1} : ${s.p2} ${P(m.p2).name}`); changed();
  }
  function gm(action, side, arg) { const m = curMatch(); if (!m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.'); E.gmAction(m.id, action, side || null, arg); if (action === 'coin' && arrow.winnerOf(m)) { for (const x of arrow.pending(m)) delete m.extras[`arrow_${x}`]; tossed(m); } tick(); changed(); }

  // ---------------- 보기 ----------------
  function voteView(v, counts) {
    if (!v) return null;
    if (v.hidden) return { id: v.id, key: v.key, kind: v.kind, self: true, hidden: true, voter: v.voter ? v.voter.name : null, who: v.who, endsAt: v.endsAt, startedAt: v.startedAt, total: 0, options: [] };
    const tally = {}; for (const k of Object.values(v.votes)) tally[k] = (tally[k] || 0) + 1;
    return { id: v.id, key: v.key, kind: v.kind, self: v.self, voter: v.voter ? v.voter.name : null, who: v.who, endsAt: v.endsAt, startedAt: v.startedAt, total: Object.keys(v.votes).length,
      options: v.options.map((o, i) => ({ n: i + 1, k: o.k, label: o.label, card: o.cardId ? E.cardView(o.cardId) : null, votes: counts ? (tally[o.k] || 0) : null })) };
  }
  function bracketView() {
    if (!T.bracket) return null;
    const cur = current();
    const sv = s => ({ a: s.a ? nameOf(s.a) : null, b: s.b ? nameOf(s.b) : null, w: s.w ? nameOf(s.w) : null, bye: s.bye, now: !!(cur && cur.s === s) });
    const out = T.bracket.rounds.map((rd, r) => ({ name: roundName(r, T.bracket.total), slots: rd.map(sv) }));
    if (T.bracket.third) out.splice(out.length - 1, 0, { name: '3·4위전', third: true, slots: [sv(T.bracket.third)] });
    return out;
  }
  function waitDirect() {
    const out = decisions().filter(d => ctlFor(d.member) === 'direct').map(d => ({ who: d.member.name, kind: d.kind, side: d.member.isStreamer ? 'streamer' : 'viewer' }));
    const m = curMatch(); if (m && m.status === 'revealed') for (const a of asksOf(m)) out.unshift({ who: a.who, kind: 'ask', label: a.title, side: 'viewer' });
    if (m) { for (const s of bans.pending(m)) out.unshift({ who: P(m[s]).name, kind: 'ban', side: 'viewer' }); for (const s of arrow.pending(m)) out.unshift({ who: P(m[s]).name, kind: 'arrow', side: 'viewer' }); for (const f of fate.pending(m)) out.unshift({ who: P(m[f.stage === 'submit' ? (f.side === 'p1' ? 'p2' : 'p1') : f.side]).name, kind: f.stage === 'submit' ? 'fateSubmit' : 'fatePick', side: 'viewer' }); }
    return out;
  }
  function view() {
    const m = curMatch(), c = current();
    // 링크(몰래) 모드에서는 시청자 카드를 공개 전까지 조작 화면에도 숨김 (스트리머가 함께 뛰는 경우 대비)
    const secret = T.ctl.viewer === 'link' && T.status === 'playing';
    const revealedNow = new Set(m && (m.status === 'revealed' || m.status === 'done') ? [m.p1, m.p2] : []);
    const seeCard = mm => !secret || mm.isStreamer || P(mm.pid).status === 'eliminated' || revealedNow.has(mm.pid);
    const viewerNames = secret ? T.members.filter(x => !x.isStreamer).map(x => x.name) : [];
    return {
      rev: T.rev, status: T.status, title: T.title, maxPlayers: T.maxPlayers, includeStreamer: T.includeStreamer, pickMode: T.pickMode, ctl: T.ctl, voteSec: T.voteSec, initialChoices: T.initialChoices, bestOf: T.bestOf || 3, finalBestOf: T.finalBestOf || 0, thirdPlace: !!T.thirdPlace, loserPick: T.loserPick !== false, series: seriesView(m),
      entries: T.entries.map(e => ({ hash: e.hash, name: e.name, by: e.by })),
      members: T.members.map(mm => { const p = P(mm.pid); return { id: mm.id, name: mm.name, isStreamer: mm.isStreamer, status: p.status, card: seeCard(mm) ? E.cardView(p.card) : null, hidden: !seeCard(mm) && !!p.card, pending: p.pending ? p.pending.type : null }; }),
      bracket: bracketView(), round: c ? slotName(c.r) : null,
      match: m ? { ...E.matchView(m), bans: bans.view(m), arrows: arrow.view(m), coinWinner: arrow.winnerOf(m), fates: fate.view(m), askList: asksOf(m) } : null, ingame: ingameNow(), sideSwap: !!T.sideSwap, playBlocker: playBlocker(), now: c ? { a: nameOf(c.s.a), b: nameOf(c.s.b) } : null, chars: bans.list(),
      decisions: decisions().map(d => { const c = ctlFor(d.member); return { key: d.key, who: d.member.name, isStreamer: d.member.isStreamer, kind: d.kind, ctl: c, hidden: c === 'link', options: c === 'link' ? d.options.map(() => ({ k: null, label: '?', card: null })) : d.options }; }),
      vote: voteView(T.vote, true), lastVote: T.lastVote, decided: T.decided.slice(0, 8), champion: T.champion ? { name: nameOf(T.champion), card: E.cardView(P(mem(T.champion).pid).card) } : null,
      log: E.S.log.slice(-30).reverse().filter(l => !secret || !(/(선택|약탈|새로 뽑기|유지|입양|후보|→)/.test(l.text) && viewerNames.some(n => l.text.includes(n)))).map(l => ({ t: l.t, text: l.text })),
    };
  }
  function overlayView(showCounts) {
    const m = curMatch(), c = current();
    return { status: T.status, title: T.title, maxPlayers: T.maxPlayers, entries: T.entries.map(e => e.name), entryCount: T.entries.length, includeStreamer: T.includeStreamer,
      bracket: bracketView(), round: c ? slotName(c.r) : null, now: c ? { a: nameOf(c.s.a), b: nameOf(c.s.b) } : null,
      matchStatus: m ? m.status : null, series: seriesView(m), vote: voteView(T.vote, showCounts), lastVote: T.lastVote, waitDirect: waitDirect(), ingame: ingameNow(), champion: T.champion ? nameOf(T.champion) : null, ctl: CTL_KO[T.ctl.viewer], linkMode: T.ctl.viewer === 'link' };
  }
  function playBlocker() {
    const m = curMatch();
    if (T.status !== 'playing' || !m || m.status !== 'revealed') return '공개된 경기가 없어요.';
    if (T.vote) return '진행 중인 투표를 먼저 마감하세요.';
    { const lp = [m.p1, m.p2].map(P).find(p => p.pending && p.pending.type === 'loserPick'); if (lp) return `${lp.name}의 패배 후 선택이 남았어요.`; }
    if (arrow.pending(m).length) return '운명의 화살 동전 면이 남았어요.';
    if (arrow.winnerOf(m)) return '동전으로 승패가 정해졌어요. 결과 보내기를 눌러 주세요.';
    if (bans.pending(m).length) return '캐릭터 밴이 남았어요.';
    if (fate.pending(m).length) return '운명 지정이 남았어요.';
    const a = asksOf(m)[0]; if (a) return `${a.who}: ${a.title}이(가) 남았어요.`;
    return null;
  }
  function gameStart(on) { if (on) { const b = playBlocker(); if (b) throw new Error(b); T.ingame = curMatch().id; E.log('게임 시작 — 방송 화면을 게임 중 띠로 바꿈'); } else T.ingame = null; changed(); }
  const ingameNow = () => { const m = curMatch(); return !!(m && T.ingame === m.id && m.status === 'revealed' && T.status === 'playing'); };
  function sideSwap(on) { T.sideSwap = on === undefined ? !T.sideSwap : !!on; changed(); }   // 게임 중 띠 좌우 바꾸기
  function vsView(overlay) {
    let m = curMatch();
    if (!m && T.status === 'done') { const fin = T.bracket.rounds[T.bracket.total - 1][0]; m = E.S.matches[fin.mid] || null; }
    const show = m && !T.vote && T.status !== 'off';
    return { rev: T.rev, tournament: T.title, overlay, match: show ? E.matchView(m) : null, series: show ? seriesView(m) : null, ingame: ingameNow(), sideSwap: !!T.sideSwap,
      champion: T.status === 'done' && T.champion ? (() => { const fin = T.bracket.rounds[T.bracket.total - 1][0], ru = fin.a === T.champion ? fin.b : fin.a; return { name: nameOf(T.champion), card: E.cardView(P(mem(T.champion).pid).card), runnerUp: ru ? nameOf(ru) : null, third: T.bracket.third && T.bracket.third.w ? nameOf(T.bracket.third.w) : null, title: T.title, at: T.doneAt || 0, used: E.usedCards(mem(T.champion).pid, P(mem(T.champion).pid).card) }; })() : null,   // 우승 화면 (결승 결과를 4초 보여 준 뒤)
      board: show ? (() => { const sv = seriesView(m); return { title: T.title, p1: sv ? sv.p1 : 0, p2: sv ? sv.p2 : 0, sub: sv ? `${sv.bestOf}판 ${sv.need}선승` : '' }; })() : null };   // 게임 중 점수판: 이번 대진 판 점수
  }
  return { undoGame, gameStart, sideSwap, answerAsk, linkAsk, linkFate, fateSubmit, fatePick, fateRandom, linkPick, linkBan, linkArrow, arrowPick, arrowRandom, arrowFinish, banSet, banRandom, banRemove, personal, setup, openSignup, join, leave, addEntry, removeEntry, cancel, start, choose, voteClose, voteExtend, voteTimer, forceAll, chat, winner, gm, view, overlayView, vsView, raw: () => T, engine: () => E };
}

module.exports = { createTour, roundName };
