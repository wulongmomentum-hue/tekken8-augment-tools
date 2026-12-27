// 운명 지정 — 상대가 후보 캐릭터 3개를 몰래(블라인드) 내고, 카드 주인이 그중 1개를 골라 상대가 이번 대진 내내 쓰게 함
// 1:1 시청자 참여(stream.js)와 미니 토너먼트(tour.js)가 함께 씁니다. (docs/adr/0007)
// ① submit: 상대가 후보 3개 제출 (시청자는 링크 페이지, 스트리머는 조작 화면) → ② pick: 카드 주인이 1개 고름 → done
// 시간이 지나면 각 단계를 랜덤으로 진행. 밴된 캐릭터는 후보로 낼 수 없음.
const N = 3;
const other = s => (s === 'p1' ? 'p2' : 'p1');

function createFate({ chars, rng, log, stepSec }) {
  const list = () => chars().map(c => ({ id: c.id, ko: c.ko || c.name, dlc: !!c.dlc }));
  const byId = id => list().find(c => c.id === id);
  // target이 쓸 수 없는 캐릭터 (카드 주인 쪽 밴으로 막힌 것)
  const bannedFor = (m, holder) => { const b = m.extras[`ban_${holder}`]; return new Set(b && b.chars ? b.chars.map(c => c.id) : []); };
  const allowed = (m, holder) => { const no = bannedFor(m, holder); return list().filter(c => !no.has(c.id)); };
  const deadline = () => ({ startedAt: Date.now(), endsAt: Date.now() + stepSec() * 1000 });
  function check(m, names) {
    if (!m || m.status !== 'revealed' || !m.eff) return false;
    let ch = false;
    for (const s of ['p1', 'p2']) {
      const k = `fate_${s}`, f = m.extras[k];
      if (f && f.stage !== 'done' && m.eff[s] !== 'fate') { delete m.extras[k]; m.notes.push(`운명 지정 (${names[s]}): 효과가 사라져 취소`); ch = true; continue; }
      if (!f && m.eff[s] === 'fate' && m.eff[other(s)] === 'mokujin') {   // 모쿠진은 운명 지정을 무시
        m.extras[k] = { stage: 'done', target: other(s), candidates: [], chosen: null, blocked: '모쿠진' };
        m.extras[`rule_fateMoku_${s}`] = { t: Date.now(), text: '운명 지정: 모쿠진 효과로 발동할 수 없었습니다.' };
        m.notes.push('운명 지정: 모쿠진 효과로 발동할 수 없었습니다.'); ch = true; continue;
      }
      if (!f && m.eff[s] === 'fate') {
        m.extras[k] = { stage: 'submit', target: other(s), candidates: [], ...deadline() };
        m.notes.push(`🎯 운명 지정: ${names[other(s)]}이(가) 후보 캐릭터 ${N}개를 몰래 내는 중`);
        ch = true;
      }
    }
    return ch;
  }
  // 진행 중인 것: [{ side(카드 주인), stage }]
  const pending = m => (m && m.extras ? ['p1', 'p2'].filter(s => m.extras[`fate_${s}`] && m.extras[`fate_${s}`].stage !== 'done').map(s => ({ side: s, stage: m.extras[`fate_${s}`].stage })) : []);
  function submit(m, side, ids, names, how) {
    const f = m.extras[`fate_${side}`]; if (!f || f.stage !== 'submit') throw new Error('지금 후보를 낼 차례가 아니에요.');
    ids = [...new Set([].concat(ids || []).map(String))];
    if (ids.length !== N) throw new Error(`후보 캐릭터를 ${N}개 골라 주세요.`);
    const ok = new Set(allowed(m, side).map(c => c.id));
    const cs = ids.map(byId); if (cs.some(x => !x)) throw new Error('없는 캐릭터예요.');
    if (cs.some(c => !ok.has(c.id))) throw new Error('밴된 캐릭터는 후보로 낼 수 없어요.');
    m.extras[`fate_${side}`] = { stage: 'pick', target: f.target, candidates: cs, submitHow: how || '', ...deadline() };
    m.notes.push(`🎯 운명 지정: ${names[f.target]}이(가) 후보 ${N}개 제출 완료${how ? ` (${how})` : ''} — ${names[side]}이(가) 고르는 중`);
    log && log(`운명 지정 후보: ${names[f.target]} → ${cs.map(c => c.ko).join(', ')}${how ? ` (${how})` : ''}`);
  }
  function pick(m, side, id, names, how) {
    const f = m.extras[`fate_${side}`]; if (!f || f.stage !== 'pick') throw new Error('지금 고를 차례가 아니에요.');
    const c = f.candidates.find(x => x.id === String(id)); if (!c) throw new Error('후보 중에서 골라 주세요.');
    m.extras[`fate_${side}`] = { stage: 'done', target: f.target, candidates: f.candidates, chosen: c, submitHow: f.submitHow || '', how: how || '' };
    m.notes.push(`🎯 운명 지정: ${names[f.target]}은(는) 이번 대진 내내 ${c.ko} 사용${how ? ` (${how})` : ''}`);
    if (c.dlc && /랜덤/.test(f.submitHow || '')) m.notes.push(`⚠ 유료(DLC) 캐릭터 ${c.ko} — ${names[f.target]} 님에게 없으면 그 게임 패배 처리`);
    const r = m.extras[`rand_${f.target}`];   // 운명 지정이 도박사의 랜덤보다 우선
    if (r && r.card === 'gambler' && !r.blocked) { r.blocked = '운명 지정'; m.extras[`rule_fateGamb_${f.target}`] = { t: Date.now(), text: '도박사: 운명 지정 효과로 캐릭터 랜덤이 발동할 수 없었습니다 (이기면 2승은 그대로)' }; m.notes.push('도박사: 운명 지정 효과로 캐릭터 랜덤이 발동할 수 없었습니다 (이기면 2승은 그대로)'); }
    log && log(`운명 지정: ${names[f.target]} → ${c.ko}${how ? ` (${how})` : ''}`);
    return c;
  }
  function random(m, side, names, how) {
    const f = m.extras[`fate_${side}`]; if (!f) throw new Error('운명 지정이 없어요.');
    if (f.stage === 'submit') { const pool = allowed(m, side), ids = []; while (ids.length < N && pool.length) ids.push(pool.splice(rng.int(pool.length), 1)[0].id); submit(m, side, ids, names, how || '랜덤'); return 'submit'; }
    if (f.stage === 'pick') { pick(m, side, f.candidates[rng.int(f.candidates.length)].id, names, how || '랜덤'); return 'pick'; }
    throw new Error('이미 정해졌어요.');
  }
  function timer(m, names) {
    let ch = false;
    for (const { side } of pending(m)) if (Date.now() >= m.extras[`fate_${side}`].endsAt) { random(m, side, names, '시간 초과 → 랜덤'); ch = true; }
    return ch;
  }
  // 운명의 화살 등으로 게임을 하지 않을 때
  function skip(m) { for (const { side } of pending(m)) m.extras[`fate_${side}`] = { stage: 'done', target: m.extras[`fate_${side}`].target, candidates: [], chosen: null, how: '게임을 하지 않음' }; }
  // 보기용. hideCandidates: 제출 전 단계에서는 후보가 없으니 상관없고, 제출 뒤 후보는 모두에게 공개
  const view = m => (m && m.extras ? ['p1', 'p2'].map(s => { const f = m.extras[`fate_${s}`]; return f ? { side: s, target: f.target, stage: f.stage, endsAt: f.endsAt || null, candidates: f.candidates || [], chosen: f.chosen || null } : null; }).filter(Boolean) : []);
  return { check, pending, submit, pick, random, timer, skip, view, allowed, N };
}

module.exports = { createFate };
