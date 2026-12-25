// 대회용 공개 후 캐릭터 입력 — 캐릭터 밴(1·2·3개) · 운명 지정(후보 3개 → 1개) · 스탠드 술사(주최자 표시)  (docs/adr/0024)
// bans.js · fate.js 는 시청자 참여 프로그램(tekken_AR_stream)과 같은 파일. 대회는 시간제한이 없고, 막히면 운영자가 대신 입력 · 랜덤 · 건너뛰기
const crypto = require('crypto');
const { createBans, BAN_N } = require('./bans');
const { createFate } = require('./fate');
const SIDES = ['p1', 'p2'];
const other = s => (s === 'p1' ? 'p2' : 'p1');
const NO_LIMIT = 10 * 365 * 86400;   // 시간제한 없음 (초)
const BAN_KO = { 1: '캐릭터 밴', 2: '이중 밴', 3: '삼중 밴' };

function createPicks({ E, chars, players }) {
  const rng = { int: n => crypto.randomInt(n) }, log = t => E().log(t), sec = () => NO_LIMIT;
  const bans = createBans({ chars, rng, log, banSec: sec });
  const fate = createFate({ chars, rng, log, stepSec: sec });
  const names = m => ({ p1: players()[m.p1].name, p2: players()[m.p2].name });

  // 공개된 대진에서 열어야 할 입력을 엶. 상대 증강을 없앨 수 있는 금태양 · 스핑크스가 끝난 다음에
  function check(m) {
    if (!m || m.status !== 'revealed' || !m.eff || !m.extras) return;
    if ((m.asks || []).some(a => a.status === 'open' && /^(goldSun|sphinx)/.test(a.kind))) return;
    const nm = names(m);
    bans.check(m, nm); fate.check(m, nm);
    for (const s of SIDES) if (m.eff[s] === 'stand-user' && !m.extras[`stand_${s}`]) {
      m.extras[`stand_${s}`] = { name: '주최자', t: Date.now() };
      m.notes.push(`스탠드 술사: 이번 대진은 ${nm[s]} 대신 주최자가 플레이 (캐릭터도 주최자가 고름)`);
    }
    for (const a of list(m)) {   // 새로 열린 입력만 선수에게 한 번 알림
      const x = m.extras[a.key]; if (x.told) continue;
      x.told = true; E().notify(m[a.side], 'ask', { matchId: m.id, kind: a.kind, title: a.title });
    }
    E().tellAsks(m);
  }
  // 지금 남은 입력
  function list(m) {
    if (!m || m.status !== 'revealed' || !m.extras) return [];
    const nm = names(m), out = [], add = (key, kind, side, holder, title, x) => out.push({ id: `${kind}:${holder}`, key, kind, side, holder, who: nm[side], holderName: nm[holder], title, status: 'open', ...x });
    for (const s of bans.pending(m)) { const n = m.extras[`ban_${s}`].n; add(`ban_${s}`, 'ban', s, s, `${BAN_KO[n]} — 상대가 못 쓸 캐릭터 ${n}개 고르기`, { n, chars: bans.list() }); }
    for (const { side: h, stage } of fate.pending(m)) {
      const t = other(h);
      if (stage === 'submit') add(`fate_${h}`, 'fateSubmit', t, h, `운명 지정 — 후보 캐릭터 ${fate.N}개 내기`, { n: fate.N, chars: fate.allowed(m, h) });
      else add(`fate_${h}`, 'fatePick', h, h, '운명 지정 — 상대가 쓸 캐릭터 고르기', { n: 1, options: m.extras[`fate_${h}`].candidates.map(c => ({ k: c.id, label: c.ko })) });
    }
    return out;
  }
  // 운명 지정을 당한 쪽이 거울 주인이면, 거울 캐릭터는 운명 지정으로 정해짐 → 그동안 거울 입력은 숨김
  const mirrorWaits = (m, a) => a.kind === 'mirror' && m.eff[other(a.holder)] === 'fate' && fate.pending(m).some(f => f.side === other(a.holder));
  const merge = m => [...E().pendingAsks(m.id).filter(a => !mirrorWaits(m, a)), ...list(m)];
  const owns = id => /^(ban|fateSubmit|fatePick):p[12]$/.test(String(id));
  function done(m) {
    const note = m.notes[m.notes.length - 1];
    E().announce('update', { matchId: m.id });
    for (const s of SIDES) E().notify(m[s], 'matchUpdate', { matchId: m.id, note });
  }
  function answer(m, id, value, how) {
    const a = list(m).find(x => x.id === id); if (!a) throw new Error('이미 정해졌거나 아직 차례가 아니에요.');
    const nm = names(m), rand = value === '__random';
    if (a.kind === 'ban') { if (rand) bans.random(m, a.holder, nm, how); else bans.set(m, a.holder, value, nm, how); }
    else if (rand) fate.random(m, a.holder, nm, how);
    else if (a.kind === 'fateSubmit') fate.submit(m, a.holder, value, nm, how);
    else fate.pick(m, a.holder, value, nm, how);
    done(m);
    const f = a.kind === 'fatePick' && m.extras[`fate_${a.holder}`];
    if (f && f.chosen) { const mir = E().pendingAsks(m.id).find(x => x.kind === 'mirror' && x.holder === f.target); if (mir) E().answerAsk(m.id, mir.id, f.chosen.id, '운명 지정으로 정해짐'); }
    check(m);
  }
  function skip(m) {
    if (!m || !m.extras) return;
    for (const s of bans.pending(m)) m.extras[`ban_${s}`] = { n: m.extras[`ban_${s}`].n, chars: [], skipped: true };
    fate.skip(m);
  }
  return { check, list, merge, owns, answer, skip };
}
module.exports = { createPicks, BAN_N };
