// 시청자 팀 페이지 (1:1 시청자 참여) — 채팅 투표로 조작하는 쪽(시청자 팀)이 몰래 정하거나 글로 써야 하는 것을
// 링크 페이지(team.html)에서 여러 시청자가 함께 정합니다. (docs/adr/0013)
//  · 캐릭터 고르기: 운명 지정 후보 3개(몰래) · 운명 지정 고르기 · 캐릭터 밴 · 거울 캐릭터 → 많이 받은 순
//  · 글 쓰기: 스핑크스 문제+정답(몰래) · 봉인술/대봉인술 기술명 → 제안 + 투표, 1등 제안으로 결정
// 시간이 지나면 모인 표로 정하고, 표가 없으면 캐릭터는 랜덤 · 글은 스트리머가 대신 입력(조작 화면).
// O/X · 금태양 · 해제 · 운명의 화살은 채팅 투표(stream.js decisions)로 정합니다.
const crypto = require('crypto');
const other = s => (s === 'p1' ? 'p2' : 'p1');
const rid = () => crypto.randomBytes(5).toString('hex');
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

function createTeam({ eng, fate, bans, rng, sec, log }) {   // eng(): 지금 엔진 (처음부터 하면 바뀜)
  let items = {};   // key → { key, kind, side, endsAt, startedAt, votes: { hash: [ids] }, proposals: [] , askId }
  const names = m => ({ p1: eng().S.players[m.p1].name, p2: eng().S.players[m.p2].name });
  const deadline = (endsAt) => { const now = Date.now(); return { startedAt: now, endsAt: endsAt || now + sec() * 1000 }; };

  // 지금 시청자 팀이 정해야 하는 것들 (teamSides: 채팅 투표로 조작하는 쪽 p1/p2 목록)
  function wanted(m, teamSides) {
    const out = [];
    if (!m || m.status !== 'revealed') return out;
    for (const s of teamSides) {
      const holder = other(s), fs = m.extras[`fate_${holder}`], fp = m.extras[`fate_${s}`], ban = m.extras[`ban_${s}`];
      if (fs && fs.stage === 'submit') out.push({ key: `fs:${m.id}:${holder}`, kind: 'fateSubmit', side: s, holder, n: fate.N, endsAt: fs.endsAt - 1500, chars: () => fate.allowed(m, holder) });
      if (fp && fp.stage === 'pick') out.push({ key: `fp:${m.id}:${s}`, kind: 'fatePick', side: s, holder: s, n: 1, endsAt: fp.endsAt - 1500, chars: () => fp.candidates });
      if (ban && ban.pending) out.push({ key: `ban:${m.id}:${s}`, kind: 'ban', side: s, holder: s, n: ban.n, endsAt: ban.endsAt ? ban.endsAt - 1500 : 0, chars: () => bans.list() });
      for (const a of eng().asksOpen(m.id)) {
        if (a.side !== s) continue;
        if (a.kind === 'mirror') out.push({ key: `ask:${a.id}`, kind: 'mirror', side: s, holder: a.holder, askId: a.id, n: 1, chars: () => charList() });
        if (a.kind === 'seal') out.push({ key: `ask:${a.id}`, kind: 'seal', side: s, holder: a.holder, askId: a.id, n: a.n || 1 });
        if (a.kind === 'sphinxQ') out.push({ key: `ask:${a.id}`, kind: 'sphinxQ', side: s, holder: a.holder, askId: a.id, n: 1 });
      }
    }
    return out;
  }
  let charList = () => [];

  const TITLE = { fateSubmit: '운명 지정 — 상대에게 줄 후보 캐릭터 고르기 (몰래)', fatePick: '운명 지정 — 상대가 쓸 캐릭터 고르기', ban: '캐릭터 밴 — 상대가 못 쓸 캐릭터 고르기', mirror: '거울 — 우리가 쓸 캐릭터 고르기', seal: '봉인술 — 상대가 못 쓸 기술명 정하기', sphinxQ: '스핑크스 — 상대에게 낼 O/X 문제 정하기 (몰래)' };
  const SECRET = new Set(['fateSubmit', 'sphinxQ']);
  const isText = k => k === 'seal' || k === 'sphinxQ';

  // 매 tick: 새로 생긴 것은 열고, 사라진 것은 닫고, 시간이 다 된 것은 모인 표로 정함. 정해졌으면 true
  function tick(m, teamSides, apply) {
    const want = wanted(m, teamSides), keys = new Set(want.map(w => w.key));
    let ch = false;
    for (const k of Object.keys(items)) if (!keys.has(k)) { delete items[k]; ch = true; }
    for (const w of want) {
      if (!items[w.key]) { items[w.key] = { ...w, ...deadline(w.endsAt > Date.now() + 5000 ? w.endsAt : 0), votes: {}, proposals: [], chars: undefined }; items[w.key].getChars = w.chars; ch = true; }
      const it = items[w.key];
      if (!it.failed && Date.now() >= it.endsAt) { finish(m, it, apply); ch = true; }
    }
    return ch;
  }
  function tally(it) {
    const t = {};
    for (const ids of Object.values(it.votes)) for (const id of ids) t[id] = (t[id] || 0) + 1;
    return t;
  }
  // 모인 표로 결정
  function finish(m, it, apply, forced) {
    const nm = names(m), voters = Object.keys(it.votes).length;
    if (!isText(it.kind)) {
      const t = tally(it), pool = (it.getChars ? it.getChars() : []).map(c => c.id);
      const ranked = Object.keys(t).filter(id => pool.includes(id)).sort((a, b) => t[b] - t[a] || (rng.int(3) - 1));
      const ids = ranked.slice(0, it.n);
      while (ids.length < it.n && pool.length > ids.length) { const r = pool[rng.int(pool.length)]; if (!ids.includes(r)) ids.push(r); }
      const how = voters ? `시청자 팀 ${voters}명 투표` : '투표 없음 → 랜덤';
      apply(it, it.n === 1 ? ids[0] : ids, how);
    } else {
      const top = [...it.proposals].sort((a, b) => b.voters.length - a.voters.length || a.t - b.t)[0];
      if (!top) { it.failed = true; log(`시청자 팀: ${TITLE[it.kind]} — 제안이 없어 스트리머가 대신 입력해야 해요`); return; }
      const how = `시청자 팀 제안 (${top.voters.length}표)`;
      apply(it, it.kind === 'sphinxQ' ? { q: top.q, a: top.a } : top.moves, how);
    }
    delete items[it.key];
  }
  // 시청자 행동: { key, ids } 캐릭터 투표 · { key, propose: {...} } 제안 · { key, vote: proposalId } 제안에 투표
  function act(hash, name, p) {
    const it = items[p.key]; if (!it || it.failed) throw new Error('이미 정해졌거나 시간이 지났어요.');
    if (p.ids) {
      const pool = new Set((it.getChars ? it.getChars() : []).map(c => c.id));
      const ids = [...new Set([].concat(p.ids).map(String))].filter(id => pool.has(id));
      if (ids.length !== it.n) throw new Error(`${it.n}개를 골라 주세요.`);
      it.votes[hash] = ids; return;
    }
    if (p.propose) {
      if (it.proposals.some(x => x.by === hash)) throw new Error('제안은 한 사람당 하나예요. 다른 제안에 투표해 주세요.');
      if (it.proposals.length >= 30) throw new Error('제안이 너무 많아요. 있는 제안에 투표해 주세요.');
      const pr = { id: rid(), by: hash, name: clean(name, 20), t: Date.now(), voters: [hash] };
      if (it.kind === 'sphinxQ') { pr.q = clean(p.propose.q, 120); pr.a = p.propose.a === 'X' ? 'X' : p.propose.a === 'O' ? 'O' : null; if (pr.q.length < 4 || !pr.a) throw new Error('문제(4자 이상)와 정답(O/X)을 넣어 주세요.'); }
      else { pr.moves = [].concat(p.propose.moves || []).map(x => clean(x, 40)).filter(Boolean); if (pr.moves.length !== it.n) throw new Error(`기술명 ${it.n}개를 넣어 주세요.`); }
      for (const x of it.proposals) x.voters = x.voters.filter(h => h !== hash);
      it.proposals.push(pr); return;
    }
    if (p.vote) {
      const pr = it.proposals.find(x => x.id === p.vote); if (!pr) throw new Error('없는 제안이에요.');
      for (const x of it.proposals) x.voters = x.voters.filter(h => h !== hash);
      pr.voters.push(hash); return;
    }
    throw new Error('잘못된 요청');
  }
  // 시청자 한 명에게 보여 줄 화면 (몰래 정하는 것도 팀원에게는 보임)
  function personal(hash) {
    return Object.values(items).map(it => {
      const t = tally(it), mine = it.votes[hash] || [];
      const v = { key: it.key, kind: it.kind, title: TITLE[it.kind], secret: SECRET.has(it.kind), n: it.n, endsAt: it.endsAt, total: it.endsAt - it.startedAt, failed: !!it.failed, voters: Object.keys(it.votes).length };
      if (!isText(it.kind)) v.chars = (it.getChars ? it.getChars() : []).map(c => ({ id: c.id, ko: c.ko || c.name, votes: t[c.id] || 0, mine: mine.includes(c.id) }));
      else { v.proposals = it.proposals.map(x => ({ id: x.id, name: x.name, q: x.q, a: x.a, moves: x.moves, votes: x.voters.length, mine: x.voters.includes(hash), own: x.by === hash })).sort((a, b) => b.votes - a.votes); v.voters = new Set(it.proposals.flatMap(x => x.voters)).size; }
      return v;
    });
  }
  // 스트리머·방송 화면용 요약 (몰래 정하는 내용은 숨김)
  const summary = () => Object.values(items).map(it => ({ key: it.key, kind: it.kind, title: TITLE[it.kind], side: it.side, endsAt: it.endsAt, failed: !!it.failed, voters: isText(it.kind) ? new Set(it.proposals.flatMap(x => x.voters)).size : Object.keys(it.votes).length }));
  function closeNow(m, key, apply) { const it = items[key]; if (!it) throw new Error('이미 정해졌어요.'); finish(m, it, apply); }
  function reset() { items = {}; }
  return { tick, act, personal, summary, closeNow, reset, setChars: f => { charList = f; }, active: () => Object.keys(items).length > 0 };
}
module.exports = { createTeam };
