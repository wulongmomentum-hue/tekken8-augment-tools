// 캐릭터 밴 (캐릭터 밴 1 · 이중 밴 2 · 삼중 밴 3) — 공개 때 카드 주인이 상대가 못 쓸 캐릭터를 고르고, 모두에게 보여 줌
// 1:1 시청자 참여(stream.js)와 미니 토너먼트(tour.js)가 함께 씁니다. (docs/adr/0005)
// 고르는 사람: 스트리머는 조작 화면, 시청자는 링크 페이지(인증했을 때). 시간이 지나면 랜덤. 스트리머가 대신 정하거나 지울(해제) 수도 있음.
const BAN_N = { 'char-ban': 1, 'double-ban': 2, 'triple-ban': 3 };
const other = s => (s === 'p1' ? 'p2' : 'p1');

function createBans({ chars, rng, log, banSec }) {
  const list = () => chars().map(c => ({ id: c.id, ko: c.ko || c.name }));
  const byId = id => list().find(c => c.id === id);
  // 공개된 경기에서 밴 카드가 있으면 고를 차례를 염 (한 번만). 바뀌었으면 true
  function check(m, names) {
    if (!m || m.status !== 'revealed' || !m.eff) return false;
    let ch = false;
    for (const s of ['p1', 'p2']) {
      const n = BAN_N[m.eff[s]];
      if (!n || m.extras[`ban_${s}`]) continue;
      m.extras[`ban_${s}`] = { n, pending: true, endsAt: Date.now() + banSec() * 1000, startedAt: Date.now() };
      m.notes.push(`${names[s]}: ${n === 1 ? '캐릭터 밴' : n === 2 ? '이중 밴' : '삼중 밴'} — 밴할 캐릭터 ${n}개를 고르는 중`);
      ch = true;
    }
    return ch;
  }
  const pending = m => (m && m.extras ? ['p1', 'p2'].filter(s => m.extras[`ban_${s}`] && m.extras[`ban_${s}`].pending) : []);
  function set(m, side, ids, names, how) {
    const b = m.extras[`ban_${side}`]; if (!b) throw new Error('밴할 카드가 없어요.');
    ids = [...new Set([].concat(ids || []).map(String))];
    if (ids.length !== b.n) throw new Error(`캐릭터를 ${b.n}개 골라 주세요.`);
    const cs = ids.map(byId); if (cs.some(x => !x)) throw new Error('없는 캐릭터예요.');
    m.extras[`ban_${side}`] = { n: b.n, chars: cs, how: how || '' };
    const txt = cs.map(c => c.ko).join(', ');
    m.notes.push(`🚫 ${names[side]} → ${names[other(side)]} 캐릭터 밴: ${txt}${how ? ` (${how})` : ''}`);
    log && log(`캐릭터 밴: ${names[side]} → ${names[other(side)]} ${txt}${how ? ` (${how})` : ''}`);
    return txt;
  }
  function random(m, side, names, how) {
    const b = m.extras[`ban_${side}`]; if (!b) throw new Error('밴할 카드가 없어요.');
    const pool = list().slice(), ids = [];
    while (ids.length < b.n && pool.length) ids.push(pool.splice(rng.int(pool.length), 1)[0].id);
    return set(m, side, ids, names, how || '랜덤');
  }
  // 해제 등으로 밴 하나 풀기
  function remove(m, side, id, names) {
    const b = m.extras[`ban_${side}`]; if (!b || !b.chars) throw new Error('풀 밴이 없어요.');
    const c = b.chars.find(x => x.id === id); if (!c) throw new Error('그 캐릭터는 밴되어 있지 않아요.');
    b.chars = b.chars.filter(x => x.id !== id); b.released = (b.released || []).concat(c);
    m.notes.push(`🔓 ${c.ko} 밴 해제 (${names[other(side)]})`);
    log && log(`밴 해제: ${c.ko}`);
  }
  // 시간이 지난 밴은 랜덤으로 확정. 바뀌었으면 true
  function timer(m, names) {
    let ch = false;
    for (const s of pending(m)) if (Date.now() >= m.extras[`ban_${s}`].endsAt) { random(m, s, names, '시간 초과 → 랜덤'); ch = true; }
    return ch;
  }
  // 보기용: 확정된 밴 목록
  const view = m => (m && m.extras ? ['p1', 'p2'].map(s => { const b = m.extras[`ban_${s}`]; return b ? { side: s, n: b.n, pending: !!b.pending, endsAt: b.endsAt || null, chars: b.chars || [], released: b.released || [], blocked: b.blocked || null } : null; }).filter(Boolean) : []);
  return { check, pending, set, random, remove, timer, view, list };
}

module.exports = { createBans, BAN_N };
