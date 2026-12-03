// 운명의 화살 — 공개되면 카드 주인이 동전 면(앞/뒤)을 고르고, 바로 던져서 그 결과로 대진 승패를 반영
// 1:1 시청자 참여(stream.js)와 미니 토너먼트(tour.js)가 함께 씁니다. (docs/adr/0006)
// 고르는 사람: 스트리머는 조작 화면, 시청자는 링크 페이지. 시간이 지나면 랜덤 면. 결과는 몇 초 뒤 승자로 자동 반영(방송에서 결과를 볼 시간).
const APPLY_DELAY = 5000;
const other = s => (s === 'p1' ? 'p2' : 'p1');

function createArrow({ deck, rng, log, pickSec, gmCoin }) {
  const isArrow = id => { const c = deck.cards.find(x => x.id === id); return !!(c && c.special === 'coin'); };
  // 공개된 경기에서 화살 차례를 열고, 카드가 사라졌으면 닫음. 바뀌었으면 true
  function check(m, names) {
    if (!m || m.status !== 'revealed' || !m.eff) return false;
    let ch = false;
    for (const s of ['p1', 'p2']) {
      const k = `arrow_${s}`, a = m.extras[k];
      if (a && a.pending && (!isArrow(m.eff[s]) || (m.extras.coin && m.extras.coin.winner))) { delete m.extras[k]; m.notes.push(`운명의 화살 (${names[s]}): 효과가 사라져 동전을 던지지 않음`); ch = true; continue; }
      if (!a && isArrow(m.eff[s]) && !(m.extras.coin && m.extras.coin.winner)) {
        m.extras[k] = { pending: true, startedAt: Date.now(), endsAt: Date.now() + pickSec() * 1000 };
        m.notes.push(`운명의 화살: ${names[s]}이(가) 동전 면(앞/뒤)을 고르는 중`);
        ch = true;
      }
    }
    return ch;
  }
  const pending = m => (m && m.extras ? ['p1', 'p2'].filter(s => m.extras[`arrow_${s}`] && m.extras[`arrow_${s}`].pending) : []);
  // 면을 고르면 바로 던짐 → 결과와 반영 시각을 기록
  function choose(m, side, call, names, how) {
    const a = m.extras[`arrow_${side}`]; if (!a || !a.pending) throw new Error('지금 동전을 고를 차례가 아니에요.');
    if (!['앞', '뒤'].includes(call)) throw new Error('앞 또는 뒤를 골라 주세요.');
    gmCoin(m, side, call);   // 엔진의 동전 도구 (extras.coin, 메모)
    const c = m.extras.coin;
    m.extras[`arrow_${side}`] = { call, result: c.result, winner: c.winner, how: how || '', applyAt: Date.now() + APPLY_DELAY };
    for (const s of pending(m)) delete m.extras[`arrow_${s}`];   // 양쪽 다 화살이면 먼저 던진 쪽으로 끝
    log && log(`운명의 화살: ${names[side]} ${call} 선택 → ${c.result} — ${names[c.winner]} 대진 승리${how ? ` (${how})` : ''}`);
    return c.winner;
  }
  function random(m, side, names, how) { return choose(m, side, rng.int(2) ? '앞' : '뒤', names, how || '랜덤'); }
  // 시간 초과 → 랜덤 면. 바뀌었으면 true
  function timer(m, names) {
    let ch = false;
    for (const s of pending(m)) { const a = m.extras[`arrow_${s}`]; if (!a || !a.pending || Date.now() < a.endsAt) continue;   // 양쪽 다 화살이면 먼저 던진 쪽에서 끝남
      random(m, s, names, '시간 초과 → 랜덤'); ch = true; }
    return ch;
  }
  // 반영할 때가 된 결과 (승자 쪽 p1/p2), 없으면 null
  function due(m) {
    if (!m || m.status !== 'revealed') return null;
    for (const s of ['p1', 'p2']) { const a = m.extras[`arrow_${s}`]; if (a && a.winner && !a.applied && Date.now() >= a.applyAt) return { side: s, winner: a.winner }; }
    return null;
  }
  function markApplied(m, side) { const a = m.extras[`arrow_${side}`]; if (a) a.applied = true; }
  const view = m => (m && m.extras ? ['p1', 'p2'].map(s => { const a = m.extras[`arrow_${s}`]; return a ? { side: s, pending: !!a.pending, endsAt: a.endsAt || null, call: a.call || null, result: a.result || null, winner: a.winner || null, applyAt: a.applyAt || null, applied: !!a.applied } : null; }).filter(Boolean) : []);
  return { check, pending, choose, random, timer, due, markApplied, view, other };
}

module.exports = { createArrow };
