// 방송 참여 모드 엔진 — 치지직 방송 중 스트리머와 시청자가 가볍게 즐기는 증강 능력 대전
// 한 경기 = 스트리머 vs 상대. 상대는 고정 상대(게스트)이거나, 채팅 !참가로 줄 선 도전자입니다.
// 각 쪽의 카드 결정(첫 증강 3장 중 고르기 · 승리 후 유지/약탈/새 카드 · 진 뒤 유지/새로 뽑기 · 너 입양)은
//   direct(스트리머가 조작 화면에서) · vote(채팅 투표) · random(자동) · self(도전자 본인 채팅) · link(도전자 본인이 링크 페이지에서 몰래) 중 하나로 정합니다.
// 증강 규칙은 대회용 규칙 엔진(engine.js)을 그대로 씁니다. 진행 상황은 stream.json 에 저장합니다.
const fs = require('fs');
const crypto = require('crypto');
const { createEngine, defaultState } = require('./engine');
const { createBans } = require('./bans');
const { createArrow } = require('./arrow');
const { createFate } = require('./fate');
const { createTeam } = require('./team');

const CTL = ['direct', 'vote', 'random', 'self', 'link'];
const CTL_KO = { direct: '스트리머가 직접', vote: '채팅 투표', random: '랜덤', self: '도전자 본인 채팅', link: '도전자 본인 링크 (몰래)' };
const PERSONAL = ['self', 'link'];   // 도전자 본인이 고르는 방식 (줄 서기의 상대 쪽에서만)
const PRESETS = {
  vote: { label: '채팅 투표형', oppMode: 'fixed', ctl: { streamer: 'vote', opponent: 'vote' } },
  queue: { label: '도전자 줄서기형', oppMode: 'queue', ctl: { streamer: 'direct', opponent: 'link' } },
  team: { label: '시청자 팀 vs 스트리머', oppMode: 'fixed', ctl: { streamer: 'direct', opponent: 'vote' } },
};
const WIN_KO = { keep: '유지', loot: '약탈', new: '새 카드' };
const rid = () => crypto.randomBytes(4).toString('hex');
// 방송에서만 바뀌는 카드 (docs/adr/0002) — 스트리머가 스탠드 술사를 쓰면 참여 중인 다른 시청자가 대신 플레이
const STREAM_CARD_OVERRIDES = {
  'stand-user': {
    effect: '이번 대진에서 나 대신 주최자가 플레이함 (스트리머가 쓰면 참여 중인 다른 시청자가 대신 플레이)',
    memo: '방송 전용: 스트리머가 이 카드를 쓰면, 공개 후 스트리머가 참여 중인 시청자(도전자 줄 · 채팅 참여자) 중 한 명을 지목해 대신 플레이시킴. 지목된 시청자가 자기 계정·캐릭터로 대전하고 다른 증강 효과는 그대로 적용. 단 1장, 모방으로 복사 불가',
  },
};
STREAM_CARD_OVERRIDES.arrow = { memo: '방송 전용: 공개되면 카드 주인이 동전 면(앞/뒤)을 고르고 바로 던짐 (시청자는 링크 페이지, 스트리머는 조작 화면, 시간이 지나면 랜덤). 결과는 5초 뒤 대진 승패로 자동 반영. 스핑크스·금태양 등으로 먼저 사라지면 게임을 정상 진행' };
const streamDeck = deck => ({ ...deck, cards: deck.cards.map(c => STREAM_CARD_OVERRIDES[c.id] ? { ...c, ...STREAM_CARD_OVERRIDES[c.id] } : c) });

function blank() {
  const eng = defaultState();
  eng.tournament = '증강 능력 대전 · 시청자 참여';
  return {
    v: 1, title: eng.tournament, streamer: '스트리머', preset: 'team',
    oppMode: 'fixed', fixedName: '게스트', ctl: { streamer: 'direct', opponent: 'vote' },
    settings: { voteSec: 30, linkSec: 60, showCounts: true, bareDigits: true, oncePerViewer: false, initialChoices: 3, loserChoice: true },
    phase: 'idle', sPid: null, oPid: null, challenger: null, matchId: null,
    queue: [], played: [], vote: null, loser: null, decided: [],
    score: { w: 0, l: 0 }, history: [], chat: [],
    overlay: { mode: 'match', showEffect: true, sound: true, volume: 0.7, anim: 'clash', replayAt: 0, panel: true },
    eng, rev: 1,
  };
}

function createStream({ deck: baseDeck, chars, file, onChange, rng }) {
  const deck = streamDeck(baseDeck);
  const R = rng || { int: n => crypto.randomInt(n) };
  let ST = null, E = null, saveT = null;
  try { ST = { ...blank(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { ST = blank(); }
  E = createEngine({ deck, chars, state: ST.eng, rng: R, hostBans: true });
  ST.eng.settings.initialChoices = ST.settings.initialChoices;

  function save() { clearTimeout(saveT); saveT = setTimeout(() => fs.writeFile(file, JSON.stringify(ST), () => {}), 300); }
  function changed() { ST.rev++; save(); onChange && onChange(); }
  // 채팅은 많이 들어오므로 화면 갱신을 0.25초에 한 번으로 묶음
  let softT = null;
  function changedSoft() { ST.rev++; save(); if (softT) return; softT = setTimeout(() => { softT = null; onChange && onChange(); }, 250); }
  const P = pid => pid ? E.S.players[pid] : null;
  const sideOf = pid => pid === ST.sPid ? 'streamer' : 'opponent';
  const oppName = () => ST.oppMode === 'queue' ? (ST.challenger ? ST.challenger.name : null) : ST.fixedName;
  const match = () => ST.matchId ? E.S.matches[ST.matchId] : null;
  const pickRandom = a => a[R.int(a.length)];
  const bans = createBans({ chars, rng: R, log: t => E.log(t), banSec: () => ST.settings.linkSec || 60 });
  const names = m => ({ p1: P(m.p1).name, p2: P(m.p2).name });
  const fate = createFate({ chars, rng: R, log: t => E.log(t), stepSec: () => ST.settings.linkSec || 60 });
  const team = createTeam({ eng: () => E, fate, bans, rng: R, sec: () => ST.settings.linkSec || 60, log: t => E.log(t) });   // 시청자 팀 페이지
  team.setChars(() => chars().map(c => ({ id: c.id, ko: c.ko || c.name })));
  const arrow = createArrow({ deck, rng: R, log: t => E.log(t), pickSec: () => ST.settings.linkSec || 60, gmCoin: (m, side, call) => E.gmAction(m.id, 'coin', side, call) });

  // ---------------- 설정 ----------------
  function setup(p = {}) {
    if (ST.phase !== 'idle') throw new Error('경기가 진행 중일 때는 바꿀 수 없어요. 경기를 마치거나 새로 시작하세요.');
    if (p.preset && PRESETS[p.preset]) { const pr = PRESETS[p.preset]; ST.preset = p.preset; ST.oppMode = pr.oppMode; ST.ctl = { ...pr.ctl }; }
    if (p.title !== undefined) ST.title = String(p.title).trim().slice(0, 50) || ST.title;
    if (p.streamer !== undefined) { const n = String(p.streamer).trim().slice(0, 20); if (n && n !== ST.streamer) { if (ST.sPid) P(ST.sPid).name = n; ST.streamer = n; } }
    if (p.fixedName !== undefined) { const n = String(p.fixedName).trim().slice(0, 20) || '게스트'; if (n !== ST.fixedName) { if (ST.oppMode === 'fixed' && ST.oPid) { P(ST.oPid).name = n; } ST.fixedName = n; } }
    if (p.oppMode) { if (!['fixed', 'queue'].includes(p.oppMode)) throw new Error('상대 방식 오류'); if (p.oppMode !== ST.oppMode) { ST.oppMode = p.oppMode; ST.oPid = null; ST.challenger = null; } ST.preset = 'custom'; }
    for (const s of ['streamer', 'opponent']) if (p.ctl && p.ctl[s]) {
      if (!CTL.includes(p.ctl[s]) || (s === 'streamer' && PERSONAL.includes(p.ctl[s]))) throw new Error('결정 방식 오류');
      ST.ctl[s] = p.ctl[s]; ST.preset = 'custom';
    }
    if (ST.oppMode === 'fixed' && PERSONAL.includes(ST.ctl.opponent)) ST.ctl.opponent = 'vote';
    if (p.preset && PRESETS[p.preset]) ST.preset = p.preset;
    changed();
  }
  function setSettings(p = {}) {
    const s = ST.settings;
    if (p.voteSec !== undefined) s.voteSec = Math.max(5, Math.min(180, Math.round(Number(p.voteSec) || 30)));
    if (p.linkSec !== undefined) s.linkSec = Math.max(15, Math.min(300, Math.round(Number(p.linkSec) || 60)));
    for (const k of ['showCounts', 'bareDigits', 'oncePerViewer', 'loserChoice']) if (p[k] !== undefined) s[k] = !!p[k];
    if (p.initialChoices !== undefined) { s.initialChoices = Math.max(2, Math.min(5, Math.round(Number(p.initialChoices) || 3))); ST.eng.settings.initialChoices = s.initialChoices; }
    if (p.probs) { const pr = {}; for (const t of ['silver', 'gold', 'prism', 'double']) pr[t] = Math.max(0, Number(p.probs[t]) || 0); if (!Object.values(pr).some(Boolean)) throw new Error('확률 합이 0입니다.'); ST.eng.settings.probs = pr; }
    changed();
  }
  function setOverlay(p = {}) {
    const o = { ...ST.overlay };
    if (p.mode) { if (!['match', 'hidden'].includes(p.mode)) throw new Error('표시 모드 오류'); o.mode = p.mode; }
    for (const k of ['showEffect', 'sound', 'panel']) if (p[k] !== undefined) o[k] = !!p[k];
    if (p.volume !== undefined) o.volume = Math.max(0, Math.min(1, Number(p.volume) || 0));
    if (p.anim) { if (!['gacha', 'clash', 'flip'].includes(p.anim)) throw new Error('연출 종류 오류'); o.anim = p.anim; }
    if (p.replay) o.replayAt = Date.now();
    ST.overlay = o; changed();
  }
  // 모두 처음부터 (카드 · 점수 · 대기열 초기화, 설정은 유지)
  function reset({ keepQueue } = {}) {
    const keep = { title: ST.title, streamer: ST.streamer, preset: ST.preset, oppMode: ST.oppMode, fixedName: ST.fixedName, ctl: ST.ctl, settings: ST.settings, overlay: ST.overlay, chat: ST.chat, queue: keepQueue ? ST.queue : [] };
    const probs = ST.eng.settings.probs;
    ST = { ...blank(), ...keep, rev: ST.rev + 1 };
    ST.eng.settings.probs = probs; ST.eng.settings.initialChoices = ST.settings.initialChoices; ST.eng.tournament = ST.title;
    E = createEngine({ deck, chars, state: ST.eng, rng: R, hostBans: true });
    E.log('새로 시작'); changed();
  }

  // ---------------- 도전자 줄 ----------------
  function queueJoin(hash, name, { by } = {}) {
    hash = String(hash); name = String(name || '').trim().slice(0, 20) || '시청자';
    if (ST.queue.some(q => q.hash === hash)) return { already: true, pos: ST.queue.findIndex(q => q.hash === hash) + 1 };
    if (ST.challenger && ST.challenger.hash === hash) return { playing: true };
    if (ST.settings.oncePerViewer && ST.played.includes(hash) && by !== 'host') return { once: true };
    ST.queue.push({ hash, name, t: Date.now() });
    changed(); return { pos: ST.queue.length };
  }
  function queueLeave(hash) { const n = ST.queue.length; ST.queue = ST.queue.filter(q => q.hash !== String(hash)); if (ST.queue.length !== n) changed(); return n !== ST.queue.length; }
  function queueClear() { ST.queue = []; changed(); }

  // ---------------- 경기 진행 ----------------
  function ensureStreamer() { if (!ST.sPid) ST.sPid = E.ensurePlayer(ST.streamer).id; return P(ST.sPid); }
  function uniqueName(n) { let name = n, i = 2; while (E.playerByName(name) && (E.playerByName(name).id === ST.sPid || ST.oPid === E.playerByName(name).id)) name = `${n} (${i++})`; return name; }
  function offer(pid) {
    const p = P(pid); const n = ST.settings.initialChoices, opts = [];
    opts.push(...E.drawOptions(pid, n));   // 리롤이 후보로 나올 수 있음 (고르면 후보를 다시 뽑음)
    if (!opts.length) throw new Error('후보로 낼 카드가 없습니다.');
    p.pending = { type: 'initialPick', options: opts };
  }
  // 다음 경기 준비 — 줄 서기면 도전자를 데려옴 (pick: 해시 / 'random' / 없으면 맨 앞)
  function next({ pick } = {}) {
    if (ST.phase !== 'idle') throw new Error(ST.phase === 'after' ? '승리/패배 후 선택이 끝나야 다음 경기로 갈 수 있어요.' : '이미 경기가 준비 중이에요.');
    const s = ensureStreamer(); s.status = 'active';
    if (ST.oppMode === 'queue') {
      if (!ST.queue.length) throw new Error('줄 선 도전자가 없어요. 채팅에 !참가를 안내해 주세요.');
      const i = pick === 'random' ? R.int(ST.queue.length) : pick ? ST.queue.findIndex(q => q.hash === pick) : 0;
      if (i < 0) throw new Error('그 도전자는 줄에 없어요.');
      const q = ST.queue.splice(i, 1)[0];
      let p = E.playerByName(q.name);
      if (p && p.id === ST.sPid) p = null;
      if (!p) p = E.ensurePlayer(uniqueName(q.name));
      if (p.card) { E.toDiscard(p.card, `${p.name} 다시 도전`); p.card = null; }
      p.status = 'active'; p.pending = null;
      ST.challenger = { hash: q.hash, name: p.name, pid: p.id };
      ST.oPid = p.id;
      E.log(`도전자: ${p.name}`);
    } else {
      if (!ST.oPid) ST.oPid = E.ensurePlayer(uniqueName(ST.fixedName)).id;
      P(ST.oPid).status = 'active';
    }
    for (const pid of [ST.sPid, ST.oPid]) { const p = P(pid); if (!p.card && !p.pending) offer(pid); }
    ST.phase = 'prep'; ST.matchId = null;
    tick(); changed();
  }
  function winner(side) {
    if (ST.phase !== 'live') throw new Error('공개된 경기가 없어요.');
    const m = match(); if (!m || m.status !== 'revealed') throw new Error('아직 공개 전이에요.');
    if (ST.vote) throw new Error('진행 중인 투표를 먼저 마감하세요.');
    if (standPending()) throw new Error('스탠드 술사로 대신 플레이할 시청자를 먼저 지목하세요.');
    if (arrow.pending(match()).length) throw new Error('운명의 화살 동전 면을 먼저 골라야 해요 (안 되면 랜덤).');
    if (bans.pending(match()).length) throw new Error('캐릭터 밴을 먼저 정해 주세요 (안 되면 랜덤).');
    if (fate.pending(match()).length) throw new Error('운명 지정을 먼저 마쳐 주세요 (안 되면 랜덤).');
    const sideKey = m.p1 === ST.sPid ? { streamer: 'p1', opponent: 'p2' } : { streamer: 'p2', opponent: 'p1' };
    const ws = sideKey[side]; if (!ws) throw new Error('승자를 고르세요.');
    E.setWinner(m.id, ws, { eliminate: false });
    const W = P(m[ws]), L = P(m[ws === 'p1' ? 'p2' : 'p1']);
    const streamerWon = W.id === ST.sPid;
    const pts = m.eff[ws] === 'gambler' ? 2 : 1;   // 도박사: 이기면 한 게임을 2승으로 침 (이번 대진의 실제 증강 기준)
    streamerWon ? ST.score.w += pts : ST.score.l += pts; ST.games = (ST.games ?? ST.score.w + ST.score.l - pts) + 1;   // 경기 번호는 치른 경기 수로
    if (pts > 1) E.log(`🎲 도박사: ${W.name} 승리를 2승으로 침`);
    ST.history.unshift({ t: Date.now(), opp: P(ST.oPid).name, winner: W.name, streamerWon, pts, sCard: (E.cardView(m.eff[sideKey.streamer]) || {}).name || null, oCard: (E.cardView(m.eff[sideKey.opponent]) || {}).name || null });
    if (ST.history.length > 50) ST.history.length = 50;
    if (ST.oppMode === 'queue') {
      // 도전자는 한 경기만 — 이겨도 져도 떠남 (이긴 도전자의 선택은 없음)
      if (!streamerWon) { W.pending = null; }
      else { L.status = 'eliminated'; }
    }
    // 진 쪽 선택 (유지 / 새로 3장) — 줄 서기의 진 도전자는 떠나므로 없음
    ST.loser = null;
    if (ST.settings.loserChoice && !(ST.oppMode === 'queue' && L.id === ST.oPid)) ST.loser = { pid: L.id, mid: m.id };
    ST.phase = 'after';
    tick(); changed();
  }
  function cancelMatch() {
    const m = match();
    if (!['prep', 'live'].includes(ST.phase)) throw new Error('취소할 경기가 없어요.');
    if (m && m.status !== 'done') { delete E.S.matches[m.id]; E.S.matchOrder = E.S.matchOrder.filter(x => x !== m.id); }
    closeVote(null, true);
    for (const pid of [ST.sPid, ST.oPid]) { const p = P(pid); if (p && p.pending && p.pending.type !== 'initialPick') p.pending = null; }
    if (ST.oppMode === 'queue' && ST.challenger) {   // 도전자는 줄 맨 앞으로 되돌림
      const c = ST.challenger, p = P(c.pid);
      if (p) { if (p.pending) p.pending = null; if (p.card) { E.toDiscard(p.card, '경기 취소'); p.card = null; } }
      ST.queue.unshift({ hash: c.hash, name: c.name, t: Date.now() }); ST.challenger = null; ST.oPid = null;
    }
    ST.matchId = null; ST.phase = 'idle'; ST.loser = null;
    E.log('경기 취소'); changed();
  }

  // ---------------- 결정 (카드 고르기) ----------------
  function decisions() {
    const out = [];
    for (const pid of [ST.sPid, ST.oPid]) {
      const p = P(pid); if (!p || !p.pending) continue;
      const pd = p.pending, side = sideOf(pid);
      if (pd.type === 'initialPick' || pd.type === 'adopt') out.push({ key: `${pid}:${pd.type}:${pd.options.join(',')}`, pid, side, kind: pd.type, options: pd.options.map(id => ({ k: id, label: E.cardName(id), card: E.cardView(id) })) });
      else if (pd.type === 'afterWin') out.push({ key: `${pid}:afterWin:${pd.matchId}`, pid, side, kind: 'afterWin', options: pd.options.map(o => ({ k: o, label: WIN_KO[o], card: E.cardView(o === 'keep' ? p.card : o === 'loot' ? pd.loot : pd.newCard) })) });
    }
    // 진 쪽 선택은 이긴 쪽 선택이 끝난 뒤 (약탈로 카드가 바뀔 수 있어서)
    if (ST.loser && !out.some(d => d.kind === 'afterWin')) {
      const p = P(ST.loser.pid);
      if (p) out.push({ key: `${p.id}:loser:${ST.loser.mid}`, pid: p.id, side: sideOf(p.id), kind: 'loser', options: [...(p.card ? [{ k: 'keep', label: '유지', card: E.cardView(p.card) }] : []), { k: 'redraft', label: `새로 ${ST.settings.initialChoices}장에서 고르기`, card: null }] });
    }
    // 시청자 팀(채팅 투표로 조작하는 쪽)의 공개 후 선택: 스핑크스 O/X · 금태양 · 해제 · 운명의 화살 동전 면
    const m = match();
    if (m && ST.phase === 'live' && m.status === 'revealed') for (const s of teamSides(m)) {
      const pid = m[s], side = sideOf(pid);
      for (const a of E.pendingAsks(m.id)) if (a.side === s && a.options && ['sphinxA', 'goldSun', 'release'].includes(a.kind))
        out.push({ key: `ask:${a.id}`, pid, side, kind: 'ask', askId: a.id, title: a.kind === 'sphinxA' ? `스핑크스 문제: ${a.question || ''}` : a.title, options: a.options.map(o => ({ k: o.k, label: o.label })) });
      if (arrow.pending(m).includes(s)) out.push({ key: `coin:${m.id}:${s}`, pid, side, kind: 'coin', holder: s, title: '🪙 운명의 화살 — 우리가 걸 동전 면', options: [{ k: '앞', label: '앞면' }, { k: '뒤', label: '뒷면' }] });
    }
    const order = { ask: -1, coin: -1, afterWin: 0, loser: 1, adopt: 2, initialPick: 3 };
    return out.sort((a, b) => order[a.kind] - order[b.kind] || (a.side === 'streamer' ? -1 : 1));
  }
  // 본인 선택(self/link)은 줄 서기의 진짜 시청자 도전자만 (직접 추가한 이름은 스트리머가 대신)
  const ctlOf = d => {
    const c = ST.ctl[d.side];
    if (!PERSONAL.includes(c)) return c;
    if (!(ST.oppMode === 'queue' && d.side === 'opponent')) return 'vote';
    return ST.challenger && !String(ST.challenger.hash).startsWith('host:') ? c : 'direct';
  };
  function resolve(d, k, how) {
    if (!d.options.some(o => o.k === k)) throw new Error('고를 수 없는 항목이에요.');
    const p = P(d.pid);
    if (d.kind === 'ask' || d.kind === 'coin') {   // 시청자 팀의 공개 후 선택 (채팅 투표)
      const m = match();
      if (d.kind === 'ask') { E.answerAsk(m.id, d.askId, k, how || '채팅 투표'); askNotice(m, p.name); }
      else { arrow.choose(m, d.holder, k, names(m), how || '채팅 투표'); arrowNotice(m, d.holder); }
    } else if (d.kind === 'loser') {
      ST.loser = null;
      if (k === 'redraft') { if (p.card) { E.toDiscard(p.card, `${p.name} 새로 뽑기`); p.card = null; } offer(p.id); }
      E.log(`${p.name}: 진 뒤 선택 → ${k === 'keep' ? '유지' : '새로 뽑기'}${how ? ` (${how})` : ''}`);
    } else {
      E.resolvePending(d.pid, k);
      if (how) E.log(`${p.name}: ${d.kind === 'afterWin' ? '승리 후 ' + WIN_KO[k] : E.cardName(k)} (${how})`);
    }
    ST.decided.unshift({ t: Date.now(), side: d.side, name: p.name, kind: d.kind, label: d.options.find(o => o.k === k).label, how: how || CTL_KO[ctlOf(d)] });
    if (ST.decided.length > 20) ST.decided.length = 20;
  }
  // 조작 화면에서 직접 고르기 (투표 중이면 투표를 이 결과로 마감)
  function choose(key, k) {
    const d = decisions().find(x => x.key === key); if (!d) throw new Error('이미 정해졌어요.');
    if (ST.vote && ST.vote.key === key) ST.vote = null;
    resolve(d, k, ctlOf(d) === 'direct' ? null : '스트리머가 정함');
    tick(); changed();
  }

  // ---------------- 투표 ----------------
  function openVote(d) {
    const c = ctlOf(d), self = PERSONAL.includes(c), hidden = c === 'link';
    ST.vote = { id: rid(), key: d.key, side: d.side, kind: d.kind, self, hidden, voter: self && ST.challenger ? { hash: ST.challenger.hash, name: ST.challenger.name } : null,
      who: P(d.pid).name, title: d.title || null, options: d.options.map(o => ({ k: o.k, label: o.label, cardId: o.card ? o.card.id : null })), votes: {}, startedAt: Date.now(), endsAt: Date.now() + (hidden ? ST.settings.linkSec : ST.settings.voteSec) * 1000 };
  }
  function closeVote(forced, cancel, forcedHow) {
    const v = ST.vote; if (!v) return null;
    ST.vote = null; if (cancel) return null;
    const d = decisions().find(x => x.key === v.key); if (!d) return null;
    const tally = {}; for (const k of Object.values(v.votes)) tally[k] = (tally[k] || 0) + 1;
    let k = forced, how;
    if (!k) {
      const max = Math.max(0, ...Object.values(tally));
      const top = v.options.filter(o => (tally[o.k] || 0) === max && max > 0).map(o => o.k);
      if (top.length) { k = pickRandom(top); how = v.self ? `${v.voter ? v.voter.name : '도전자'} 선택` : `채팅 투표 ${max}표${top.length > 1 ? ' (동점 추첨)' : ''}`; }
      else { k = pickRandom(v.options.map(o => o.k)); how = v.self ? '시간 초과 → 랜덤' : '투표 없음 → 랜덤'; }
    } else how = forcedHow || '스트리머가 마감하며 정함';
    resolve(d, k, how);
    // 링크로 몰래 고른 것은 공개 전까지 결과도 숨김
    ST.lastVote = { t: Date.now(), who: v.who, kind: v.kind, label: v.hidden && v.kind !== 'afterWin' && v.kind !== 'loser' ? '선택 완료 (공개 때 확인)' : d.options.find(o => o.k === k).label, how, total: Object.keys(v.votes).length };
    return k;
  }
  function voteClose(k) { if (!ST.vote) throw new Error('진행 중인 투표가 없어요.'); if (k && ST.vote.hidden) throw new Error('몰래 고르는 중이라 대신 정할 수 없어요. 마감하면 랜덤이에요.'); closeVote(k || null); tick(); changed(); }
  // 도전자가 링크 페이지에서 고름
  function linkPick(hash, key, k) {
    const v = ST.vote;
    if (!v || v.key !== key) throw new Error('지금 고를 차례가 아니에요. (이미 정해졌거나 시간이 지났어요)');
    if (!v.self || !v.voter || v.voter.hash !== String(hash)) throw new Error('내 차례가 아니에요.');
    if (!v.options.some(o => o.k === k)) throw new Error('고를 수 없는 항목이에요.');
    closeVote(k, false, v.hidden ? '본인 선택 (링크)' : '본인 선택'); tick(); changed();
  }
  // 링크 페이지에 보여 줄 한 사람의 화면
  function personal(hash) {
    hash = String(hash);
    const out = { mode: 'match', title: ST.title, streamer: ST.streamer, phase: ST.phase };
    const qi = ST.queue.findIndex(q => q.hash === hash);
    if (qi >= 0) return { ...out, role: 'queue', pos: qi + 1, count: ST.queue.length };
    if (!ST.challenger || ST.challenger.hash !== hash) return { ...out, role: 'none', oppMode: ST.oppMode };
    const p = P(ST.challenger.pid), m = match();
    const v = ST.vote && ST.vote.self && ST.vote.voter && ST.vote.voter.hash === hash ? ST.vote : null;
    const revealed = m && (m.status === 'revealed' || m.status === 'done');
    const sk = m ? (m.p1 === ST.sPid ? 'p1' : 'p2') : null, ok = sk === 'p1' ? 'p2' : 'p1';
    return { ...out, role: 'player', name: p.name, card: E.cardView(p.card),
      pick: v ? { key: v.key, kind: v.kind, endsAt: v.endsAt, total: v.endsAt - v.startedAt, options: v.options.map((o, i) => ({ n: i + 1, k: o.k, label: o.label, card: o.cardId ? E.cardView(o.cardId) : null })) } : null,
      match: m ? { round: m.round, status: m.status, mine: revealed ? E.cardView(m.eff[ok]) : E.cardView(p.card), theirs: revealed ? E.cardView(m.eff[sk]) : null, opponent: ST.streamer, notes: m.notes.slice(-6), winner: m.winner ? (m[m.winner] === p.id ? 'me' : 'them') : null,
        bans: bans.view(m).map(b => ({ ...b, mine: b.side === ok })),
        asks: asksPersonal(m, ok), ...fatePersonal(m, ok),
        arrows: arrow.view(m).map(a => ({ ...a, mine: a.side === ok, winnerIsMe: a.winner ? a.winner === ok : null })),
        arrowPick: arrow.pending(m).includes(ok) ? { endsAt: m.extras[`arrow_${ok}`].endsAt, total: m.extras[`arrow_${ok}`].endsAt - m.extras[`arrow_${ok}`].startedAt } : null,
        banPick: bans.pending(m).includes(ok) ? { n: m.extras[`ban_${ok}`].n, endsAt: m.extras[`ban_${ok}`].endsAt, total: m.extras[`ban_${ok}`].endsAt - m.extras[`ban_${ok}`].startedAt, chars: bans.list() } : null } : null };
  }
  function voteExtend(sec) { if (!ST.vote) throw new Error('진행 중인 투표가 없어요.'); ST.vote.endsAt += (Number(sec) || 15) * 1000; changed(); }
  function voteTimer() {
    if (ST.vote && Date.now() >= ST.vote.endsAt) { closeVote(); tick(); changed(); }
    const m = match();
    if (m && ST.phase === 'live' && m.status === 'revealed') { const nm = names(m); bans.check(m, nm); fate.check(m, nm); arrow.check(m, nm); }   // 다시 공개 직후에도 바로 잡히게
    if (m && ST.phase === 'live' && team.tick(m, teamSides(m), teamApply)) { tick(); changed(); } if (m && ST.phase === 'live' && bans.pending(m).length) { const before = bans.pending(m); if (bans.timer(m, names(m))) { banNotice(m, before[0]); changed(); } }
    if (m && ST.phase === 'live' && arrow.pending(m).length) { const before = arrow.pending(m); if (arrow.timer(m, names(m))) { arrowNotice(m, before[0]); changed(); } }
    if (m && ST.phase === 'live' && fate.pending(m).length) { const before = fate.pending(m); if (fate.timer(m, names(m))) { fateNotice(m, before[0].side); changed(); } }
    if (m && ST.phase === 'live' && asksTick(m)) changed();
    const d = m && ST.phase === 'live' && arrow.due(m); if (d && !ST.vote) applyArrow(m, d);
  }
  // ---------------- 운명의 화살 ----------------
  function arrowNotice(m, side) { const a = m.extras[`arrow_${side}`]; if (a && a.result) ST.lastVote = { t: Date.now(), who: P(m[side]).name, kind: 'arrow', label: `🪙 ${a.call} 선택 → ${a.result} — ${P(m[a.winner]).name} 승리`, how: a.how || '' }; }
  // 동전 결과를 승자로 반영 (게임을 하지 않으므로 고르는 중인 밴 · 스탠드 술사는 건너뜀)
  function applyArrow(m, d) {
    arrow.markApplied(m, d.side);
    for (const s of bans.pending(m)) { m.extras[`ban_${s}`] = { n: m.extras[`ban_${s}`].n, chars: [], how: '운명의 화살로 게임을 하지 않음' }; }
    if (m.extras.stand && m.extras.stand.pending) { m.extras.stand = { side: m.extras.stand.side, name: null, skipped: true }; }
    fate.skip(m); E.skipAsks(m.id);
    try { winner(m[d.winner] === ST.sPid ? 'streamer' : 'opponent'); } catch (e) { E.log(`운명의 화살 반영 실패: ${e.message} — 승자를 직접 넣어 주세요`); changed(); }
  }

  // ---------------- 시청자 팀 (채팅 투표로 조작하는 쪽) ----------------
  // 채팅 투표 쪽 = 시청자 팀. 몰래 정하거나 글로 써야 하는 것은 시청자 팀 페이지(team.html)에서 함께 정함 (team.js)
  function teamSides(m) {
    if (!m) return [];
    return ['p1', 'p2'].filter(s => { const side = sideOf(m[s]); return side && ST.ctl[side] === 'vote' && !(side === 'opponent' && ST.oppMode === 'queue'); });
  }
  function teamApply(it, value, how) {
    const m = match(); if (!m) return;
    try {
      if (it.kind === 'fateSubmit') fate.submit(m, it.holder, value, names(m), how);
      else if (it.kind === 'fatePick') { fate.pick(m, it.holder, value, names(m), how); fateNotice(m, it.holder); }
      else if (it.kind === 'ban') { bans.set(m, it.holder, value, names(m), how); banNotice(m, it.holder); }
      else { E.answerAsk(m.id, it.askId, value, how); askNotice(m, P(m[it.side]).name); }
    } catch (e) { E.log(`시청자 팀 결정 반영 실패: ${e.message}`); }
  }
  function teamAct(hash, name, p) {
    const m = match(); if (!m || ST.phase !== 'live') throw new Error('지금 정할 것이 없어요.');
    team.act(String(hash), name, p || {}); changed();
  }
  function teamPersonal(hash) {
    const m = match(), sides = teamSides(m), revealed = m && (m.status === 'revealed' || m.status === 'done');
    const ts = sides[0];
    return { title: ST.title, streamer: ST.streamer, phase: ST.phase, on: sides.length > 0,
      teamName: ts ? P(m[ts]).name : null,
      match: m ? { round: m.round, status: m.status, ours: revealed && ts ? E.cardView(m.eff[ts]) : null, theirs: revealed && ts ? E.cardView(m.eff[ts === 'p1' ? 'p2' : 'p1']) : null, notes: m.notes.slice(-6) } : null,
      vote: ST.vote && !ST.vote.hidden ? { title: ST.vote.title, kind: ST.vote.kind, options: ST.vote.options.map((o, i) => ({ n: i + 1, label: o.label })), endsAt: ST.vote.endsAt } : null,
      items: team.personal(String(hash)) };
  }
  function teamClose(key) { const m = match(); if (!m) throw new Error('경기가 없어요.'); team.closeNow(m, key, teamApply); tick(); changed(); }

  // ---------------- 공개 후 입력 (봉인술·대봉인술 기술명, 거울 캐릭터, 금태양, 스핑크스, 해제) ----------------
  function askNotice(m, who) { ST.lastVote = { t: Date.now(), who: who || '', kind: 'ask', label: m.notes[m.notes.length - 1] || '입력 완료', how: '' }; }
  function answerAsk(id, value) {
    const m = fateMatch(); const a = E.pendingAsks(m.id).find(x => x.id === id); if (!a) throw new Error('이미 정해졌거나 아직 차례가 아니에요.');
    E.answerAsk(m.id, id, value, '스트리머가 입력'); askNotice(m, a.who); tick(); changed();
  }
  function linkAsk(hash, { id, value }) {
    const m = fateMatch(), mySide = (ST.challenger && ST.challenger.hash === String(hash)) ? (m.p1 === ST.challenger.pid ? 'p1' : 'p2') : null;
    const a = E.pendingAsks(m.id).find(x => x.id === id);
    if (!a || !mySide || a.side !== mySide) throw new Error('지금 내가 입력할 차례가 아니에요.');
    E.answerAsk(m.id, id, value, '본인 입력'); askNotice(m, a.who); tick(); changed();
  }
  const asksPersonal = (m, mySide) => (m && (m.status === 'revealed') ? E.pendingAsks(m.id).filter(a => a.side === mySide) : []);
  function asksTick(m) { if (!m || m.status !== 'revealed') return false; const n = m.notes.length; E.asksOpen(m.id); return m.notes.length !== n; }
  // ---------------- 운명 지정 ----------------
  function fateNotice(m, side) { const f = m.extras[`fate_${side}`]; if (f && f.stage === 'done' && f.chosen) ST.lastVote = { t: Date.now(), who: P(m[f.target]).name, kind: 'fate', label: `🎯 이번 대진 ${f.chosen.ko} 고정 (운명 지정)`, how: f.how || '' }; }
  const fateMatch = () => { const m = match(); if (!m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.'); return m; };
  function fateSubmit(side, ids) { const m = fateMatch(); fate.submit(m, side, ids, names(m), '스트리머가 냄'); changed(); }
  function fatePick(side, id) { const m = fateMatch(); fate.pick(m, side, id, names(m), '스트리머가 정함'); fateNotice(m, side); changed(); }
  function fateRandom(side) { const m = fateMatch(); fate.random(m, side, names(m), '랜덤'); fateNotice(m, side); changed(); }
  // 링크 페이지: 내가 후보를 낼 차례(상대의 운명 지정)거나, 고를 차례(내 운명 지정)일 때
  function linkFate(hash, { ids, id }) {
    const m = fateMatch(), mySide = (ST.challenger && ST.challenger.hash === String(hash)) ? (m.p1 === ST.challenger.pid ? 'p1' : 'p2') : null;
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
  const arrowMatch = () => { const m = match(); if (!m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.'); return m; };
  function arrowPick(side, call) { const m = arrowMatch(); arrow.choose(m, side, call, names(m), m[side] === ST.sPid ? '' : '스트리머가 정함'); arrowNotice(m, side); changed(); }
  function arrowRandom(side) { const m = arrowMatch(); arrow.random(m, side, names(m), '랜덤'); arrowNotice(m, side); changed(); }
  function linkArrow(hash, call) {
    const m = arrowMatch();
    if (!ST.challenger || ST.challenger.hash !== String(hash)) throw new Error('지금 동전을 고를 차례가 아니에요.');
    const side = m.p1 === ST.challenger.pid ? 'p1' : 'p2';
    if (!arrow.pending(m).includes(side)) throw new Error('지금 동전을 고를 차례가 아니에요.');
    arrow.choose(m, side, call, names(m), '본인 선택'); arrowNotice(m, side); changed();
  }
  // ---------------- 캐릭터 밴 ----------------
  function banNotice(m, side) { const b = m.extras[`ban_${side}`]; if (b && b.chars) ST.lastVote = { t: Date.now(), who: P(m[side]).name, kind: 'ban', label: `캐릭터 밴: ${b.chars.map(c => c.ko).join(', ')}`, how: b.how || '' }; }
  const banMatch = () => { const m = match(); if (!m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.'); return m; };
  function banSet(side, ids) { const m = banMatch(); const held = m.extras[`ban_${side}`]; if (!held) throw new Error('밴할 카드가 없어요.'); bans.set(m, side, ids, names(m), held.pending ? (m[side] === ST.sPid ? '' : '스트리머가 정함') : '스트리머가 고침'); banNotice(m, side); changed(); }
  function banRandom(side) { const m = banMatch(); bans.random(m, side, names(m), '랜덤'); banNotice(m, side); changed(); }
  function banRemove(side, id) { const m = banMatch(); bans.remove(m, side, id, names(m)); changed(); }
  function linkBan(hash, ids) {
    const m = banMatch();
    if (!ST.challenger || ST.challenger.hash !== String(hash)) throw new Error('지금 밴을 고를 차례가 아니에요.');
    const side = m.p1 === ST.challenger.pid ? 'p1' : 'p2';
    if (!bans.pending(m).includes(side)) throw new Error('지금 밴을 고를 차례가 아니에요.');
    bans.set(m, side, ids, names(m), '본인 선택'); banNotice(m, side); changed();
  }

  // ---------------- 채팅 ----------------
  const ALIAS = { '유지': 'keep', '약탈': 'loot', '새카드': 'new', '새': 'new', '뉴': 'new', '새로': 'redraft', '새로뽑기': 'redraft' };
  function chat({ hash, name, msg, t, keepOnly }) {
    hash = String(hash || name || '?'); name = String(name || '시청자').slice(0, 20); msg = String(msg || '').trim();
    ST.chat.push({ t: t || Date.now(), name, msg: msg.slice(0, 120) }); if (ST.chat.length > 60) ST.chat.splice(0, ST.chat.length - 60);
    if (keepOnly) { changedSoft(); return null; }   // 미니 토너먼트 중: 채팅 기록만
    let reply = null;
    if (/^!(참가|도전|참여)$/.test(msg)) {
      if (ST.oppMode === 'queue') { const r = queueJoin(hash, name); reply = r.already ? 'already' : r.playing ? 'playing' : r.once ? 'once' : 'joined'; }
    } else if (/^!(취소|나가기)$/.test(msg)) queueLeave(hash);
    else if (ST.vote) {
      const v = ST.vote;
      const m = msg.match(ST.settings.bareDigits ? /^!?\s*([1-9])$/ : /^!\s*([1-9])$/);
      let k = null;
      if (m) { const o = v.options[Number(m[1]) - 1]; if (o) k = o.k; }
      else { const a = msg.match(/^!(\S+)$/); if (a && ALIAS[a[1]] && v.options.some(o => o.k === ALIAS[a[1]])) k = ALIAS[a[1]]; }
      if (k && (!v.self || (v.voter && v.voter.hash === hash))) {
        v.votes[hash] = k;
        if (v.self) { closeVote(); tick(); }   // 도전자 본인은 바로 결정 (링크 대신 채팅에 쳐도 받음)
      }
    }
    changedSoft();
    return reply;
  }

  // ---------------- 자동 진행 ----------------
  function tick(depth = 0) {
    for (let guard = 0; guard < 20; guard++) {
      const ds = decisions();
      let progressed = false;
      for (const d of ds) {
        const c = ctlOf(d);
        if (c === 'random') { resolve(d, pickRandom(d.options).k, '랜덤'); progressed = true; break; }
      }
      if (progressed) continue;
      if (!ST.vote) { const d = ds.find(x => ['vote', 'self', 'link'].includes(ctlOf(x))); if (d) openVote(d); }
      else if (!ds.some(x => x.key === ST.vote.key)) ST.vote = null;
      break;
    }
    // 준비 끝 → 경기 만들고 공개
    if (ST.phase === 'prep') {
      const s = P(ST.sPid), o = P(ST.oPid);
      if (!ST.matchId && s && o && !s.pending && !o.pending) {
        const m = E.createMatch({ round: ST.oppMode === 'queue' ? '도전' : `${(ST.games ?? ST.score.w + ST.score.l) + 1}경기`, p1: s.name, p2: o.name });
        ST.matchId = m.id; E.S.featured = m.id;
      }
      const m = match();
      if (m && m.status === 'waiting' && E.canReveal(m)) E.reveal(m.id);
      if (m && m.status === 'revealed') { ST.phase = 'live'; if (depth < 3) tick(depth + 1); return; }
      if (m && m.status === 'preparing' && depth < 3) { tick(depth + 1); return; }   // 공개 중 생긴 너 입양 선택을 바로 처리
    }
    if (ST.phase === 'after' && !decisions().length) {
      if (ST.oppMode === 'queue' && ST.challenger) {
        const p = P(ST.challenger.pid); if (p) { if (p.card) { E.toDiscard(p.card, `${p.name} 도전 끝`); p.card = null; } p.status = 'eliminated'; }
        if (!ST.played.includes(ST.challenger.hash)) ST.played.push(ST.challenger.hash);
        ST.challenger = null; ST.oPid = null;
      }
      ST.phase = 'idle';
    }
    if (ST.phase === 'live') { standCheck(); bans.check(match(), names(match())); arrow.check(match(), names(match())); fate.check(match(), names(match())); }
    for (const a of E.S.announce) a.sent = true;
  }
  // ---------------- 스탠드 술사 (방송판) ----------------
  const sSideOf = m => m.p1 === ST.sPid ? 'p1' : 'p2';
  function standCheck() {
    const m = match(); if (!m || m.status !== 'revealed' || !m.eff) return;
    const side = sSideOf(m);
    if (m.eff[side] === 'stand-user' && !m.extras.stand) {
      m.extras.stand = { side, pending: true, t: Date.now() };
      m.notes.push(`스탠드 술사: ${ST.streamer} 대신 플레이할 시청자를 지목하는 중`);
    }
  }
  function standPending() { const m = match(); return !!(m && m.extras && m.extras.stand && m.extras.stand.pending); }
  // 후보: 도전자 줄 + 최근 채팅 참여자 (스트리머 · 지금 상대 제외)
  function standCandidates() {
    const out = [], seen = new Set([ST.streamer, oppName()].filter(Boolean));
    for (const n of [...ST.queue.map(q => q.name), ...ST.chat.slice().reverse().map(c => c.name)]) { if (!seen.has(n)) { seen.add(n); out.push(n); } if (out.length >= 15) break; }
    return out;
  }
  function standPick(name, { random } = {}) {
    if (!standPending()) throw new Error('지목할 스탠드 술사가 없어요.');
    if (random) { const c = standCandidates(); if (!c.length) throw new Error('후보가 없어요. 이름을 직접 넣어 주세요.'); name = pickRandom(c); }
    name = String(name || '').trim().slice(0, 20); if (!name) throw new Error('대신 플레이할 시청자 이름을 넣어 주세요.');
    const m = match(); m.extras.stand = { side: m.extras.stand.side, name, t: Date.now() };
    m.notes.push(`스탠드 술사: ${ST.streamer} 대신 ${name}이(가) 플레이${random ? ' (랜덤)' : ''}`);
    E.log(`스탠드 술사 → ${ST.streamer} 대신 ${name}`);
    ST.lastVote = { t: Date.now(), who: ST.streamer, kind: 'stand', label: `대신 플레이: ${name}`, how: random ? '스탠드 술사 · 랜덤 지목' : '스탠드 술사' };
    changed();
  }
  function gm(action, side, arg) {
    const m = match(); if (!m || m.status !== 'revealed') throw new Error('공개된 경기가 없어요.');
    const sk = side ? (side === 'streamer' ? (m.p1 === ST.sPid ? 'p1' : 'p2') : (m.p1 === ST.sPid ? 'p2' : 'p1')) : null;
    E.gmAction(m.id, action, sk, arg); standCheck(); changed();
  }

  // ---------------- 보기 ----------------
  function voteView(v, { counts } = {}) {
    if (!v) return null;
    if (v.hidden) return { id: v.id, key: v.key, side: v.side, kind: v.kind, self: true, hidden: true, voter: v.voter ? v.voter.name : null, who: v.who, endsAt: v.endsAt, startedAt: v.startedAt, total: 0, options: [] };
    const tally = {}; for (const k of Object.values(v.votes)) tally[k] = (tally[k] || 0) + 1;
    const total = Object.keys(v.votes).length;
    return { id: v.id, key: v.key, side: v.side, kind: v.kind, title: v.title || null, self: v.self, voter: v.voter ? v.voter.name : null, who: v.who, endsAt: v.endsAt, startedAt: v.startedAt, total,
      options: v.options.map((o, i) => ({ n: i + 1, k: o.k, label: o.label, card: o.cardId ? E.cardView(o.cardId) : null, votes: counts ? (tally[o.k] || 0) : null })) };
  }
  function status() {
    const ds = decisions();
    const waitDirect = ds.filter(d => ctlOf(d) === 'direct').map(d => ({ side: d.side, who: P(d.pid).name, kind: d.kind }));
    if (standPending()) waitDirect.unshift({ side: 'streamer', who: ST.streamer, kind: 'stand' });
    const bm = match(); if (bm && ST.phase === 'live') { for (const s of bans.pending(bm)) waitDirect.unshift({ side: bm[s] === ST.sPid ? 'streamer' : 'opponent', who: P(bm[s]).name, kind: 'ban' }); for (const s of arrow.pending(bm)) waitDirect.unshift({ side: bm[s] === ST.sPid ? 'streamer' : 'opponent', who: P(bm[s]).name, kind: 'arrow' }); for (const f of fate.pending(bm)) { const actor = f.stage === 'submit' ? (f.side === 'p1' ? 'p2' : 'p1') : f.side; waitDirect.unshift({ side: bm[actor] === ST.sPid ? 'streamer' : 'opponent', who: P(bm[actor]).name, kind: f.stage === 'submit' ? 'fateSubmit' : 'fatePick' }); } }
    if (bm && ST.phase === 'live' && bm.status === 'revealed') for (const a of E.pendingAsks(bm.id)) waitDirect.unshift({ side: bm[a.side] === ST.sPid ? 'streamer' : 'opponent', who: a.who, kind: 'ask', label: a.title });
    return { phase: ST.phase, waitDirect };
  }
  // 조작 화면용 (모든 정보)
  function view() {
    const m = match(), s = P(ST.sPid), o = P(ST.oPid);
    // 링크로 몰래 고르는 도전자의 카드는 공개 전까지 조작 화면에도 숨김 (스트리머가 보면 안 되니까)
    const secret = ST.oppMode === 'queue' && ST.ctl.opponent === 'link' && ST.challenger && !(m && (m.status === 'revealed' || m.status === 'done'));
    const cname = secret ? ST.challenger.name : null;
    return {
      rev: ST.rev, title: ST.title, streamer: ST.streamer, preset: ST.preset, presets: Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, v.label])),
      oppMode: ST.oppMode, fixedName: ST.fixedName, ctl: ST.ctl, settings: { ...ST.settings, probs: ST.eng.settings.probs }, phase: ST.phase,
      players: { streamer: s ? { name: s.name, card: E.cardView(s.card) } : { name: ST.streamer, card: null }, opponent: o ? { name: o.name, card: secret ? null : E.cardView(o.card), secret } : { name: oppName(), card: null } },
      challenger: ST.challenger ? { name: ST.challenger.name } : null,
      match: m ? { ...E.matchView(m), streamerSide: m.p1 === ST.sPid ? 'p1' : 'p2', bans: bans.view(m), arrows: arrow.view(m), fates: fate.view(m), askList: m.status === 'revealed' ? E.pendingAsks(m.id) : [] } : null, chars: bans.list(),
      team: team.summary(),
      decisions: decisions().map(d => { const c = ctlOf(d); return { key: d.key, side: d.side, who: P(d.pid).name, kind: d.kind, ctl: c, hidden: c === 'link', options: c === 'link' ? d.options.map(() => ({ k: null, label: '?', card: null })) : d.options }; }),
      stand: standPending() ? { candidates: standCandidates() } : null, ingame: ingameNow(), sideSwap: !!ST.sideSwap, playBlocker: playBlocker(),
      vote: voteView(ST.vote, { counts: true }), lastVote: ST.lastVote || null, decided: ST.decided.slice(0, 8),
      queue: ST.queue.map(q => ({ hash: q.hash, name: q.name, t: q.t, played: ST.played.includes(q.hash) })), playedCount: ST.played.length,
      score: ST.score, history: ST.history.slice(0, 12), chat: ST.chat.slice(-40), overlay: ST.overlay, discard: E.S.discard.length,
      log: E.S.log.slice(-30).reverse().filter(l => !cname || !String(l.text).includes(cname)).map(l => ({ t: l.t, text: l.text })),
    };
  }
  // 오버레이용 — 직접 고르는 쪽의 후보 카드는 숨김
  function overlayView() {
    const m = match();
    return {
      rev: ST.rev, title: ST.title, streamer: ST.streamer, opponent: oppName(), oppMode: ST.oppMode, phase: ST.phase, score: ST.score, overlay: ST.overlay, team: team.summary(),
      vote: voteView(ST.vote, { counts: ST.settings.showCounts }), lastVote: ST.lastVote || null, ...status(),
      queue: { count: ST.queue.length, next: ST.queue.slice(0, 5).map(q => q.name) },
      match: m ? E.matchView(m) : null, ingame: ingameNow(), ctl: { streamer: CTL_KO[ST.ctl.streamer], opponent: CTL_KO[ST.oppMode === 'fixed' && PERSONAL.includes(ST.ctl.opponent) ? 'vote' : ST.ctl.opponent] }, linkMode: ST.oppMode === 'queue' && ST.ctl.opponent === 'link',
    };
  }
  // VS 연출 화면(overlay-vs.html)이 읽는 모양
  // 결과가 난 뒤 투표가 열리면 VS 화면은 내려서 투표 패널이 잘 보이게 함
  // 게임 시작: 공개와 공개 후 결정이 다 끝나면 큰 VS 화면 대신 게임 중 띠로 바꿈
  function playBlocker() {
    const m = match();
    if (ST.phase !== 'live' || !m || m.status !== 'revealed') return '공개된 경기가 없어요.';
    if (ST.vote) return '진행 중인 투표를 먼저 마감하세요.';
    if (standPending()) return '스탠드 술사 지목이 남았어요.';
    if (arrow.pending(m).length) return '운명의 화살 동전 면이 남았어요.';
    if (bans.pending(m).length) return '캐릭터 밴이 남았어요.';
    if (fate.pending(m).length) return '운명 지정이 남았어요.';
    const a = E.pendingAsks(m.id)[0]; if (a) return `${a.who}: ${a.title}이(가) 남았어요.`;
    return null;
  }
  function gameStart(on) { if (on) { const b = playBlocker(); if (b) throw new Error(b); ST.ingame = match().id; E.log('게임 시작 — 방송 화면을 게임 중 띠로 바꿈'); } else ST.ingame = null; changed(); }
  const ingameNow = () => { const m = match(); return !!(m && ST.ingame === m.id && ST.phase === 'live' && m.status === 'revealed'); };
  // 게임 중 띠의 좌우 바꾸기: 철권에서 내가 오른쪽(2P)일 때 띠도 맞춰 바꿈. 다음 경기에도 유지
  function sideSwap(on) { ST.sideSwap = on === undefined ? !ST.sideSwap : !!on; changed(); }
  function vsView() { const m = match(); const show = m && (ST.phase === 'prep' || ST.phase === 'live' || (ST.phase === 'after' && !ST.vote)); return { rev: ST.rev, tournament: ST.title, overlay: ST.overlay, match: show ? E.matchView(m) : null, ingame: ingameNow(), sideSwap: !!ST.sideSwap,
    board: m ? { title: ST.title, p1: m.p1 === ST.sPid ? ST.score.w : ST.score.l, p2: m.p1 === ST.sPid ? ST.score.l : ST.score.w } : null }; }   // 게임 중 점수판: 스트리머 승 / 상대 승

  return { teamAct, teamPersonal, teamClose, gameStart, sideSwap, answerAsk, linkAsk, linkFate, fateSubmit, fatePick, fateRandom, linkPick, linkBan, linkArrow, arrowPick, arrowRandom, banSet, banRandom, banRemove, personal, standPick, setup, setSettings, setOverlay, reset, queueJoin, queueLeave, queueClear, next, winner, cancelMatch, choose, voteClose, voteExtend, voteTimer, chat, gm, view, overlayView, vsView, raw: () => ST, engine: () => E, save };
}

module.exports = { createStream, PRESETS, CTL_KO };
