// 시청자 링크 인증 — 치지직은 개인 메시지를 보낼 수 없어서, 채팅으로 본인 확인을 합니다.
// 1) 시청자가 증강 선택 페이지(pick.html)를 열면 인증 번호(4자리)가 나옴
// 2) 그 시청자가 채팅에 "!인증 1234"를 치면, 채팅 친 사람(치지직 사용자 해시)과 그 페이지가 연결됨
// 번호는 본인 화면에만 나오고, 채팅에 친 순간 그 사람에게 묶이고 사라집니다.
const fs = require('fs');
const crypto = require('crypto');

const UNBOUND_TTL = 15 * 60 * 1000, BOUND_TTL = 12 * 60 * 60 * 1000, MAX_UNBOUND = 400;

function createAuth({ file, onChange }) {
  let S = {};
  try { S = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  let saveT = null;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => fs.writeFile(file, JSON.stringify(S), () => {}), 500); };
  function cleanup() {
    const now = Date.now();
    for (const [k, s] of Object.entries(S)) if ((!s.hash && now - s.createdAt > UNBOUND_TTL) || (s.hash && now - (s.lastSeen || s.boundAt) > BOUND_TTL)) delete S[k];
  }
  setInterval(() => { cleanup(); save(); }, 60000).unref();
  function newCode() {
    const used = new Set(Object.values(S).filter(s => !s.hash).map(s => s.code));
    for (let i = 0; i < 50; i++) { const c = String(crypto.randomInt(1000, 10000)); if (!used.has(c)) return c; }
    throw new Error('잠시 후 다시 시도해 주세요.');
  }
  // 페이지가 처음 열릴 때 (이미 있는 세션이면 그대로)
  function hello(sid) {
    if (sid && S[sid]) { S[sid].lastSeen = Date.now(); return S[sid]; }
    cleanup();
    if (Object.values(S).filter(s => !s.hash).length >= MAX_UNBOUND) throw new Error('지금 접속이 많아요. 잠시 후 다시 열어 주세요.');
    const id = crypto.randomBytes(16).toString('hex');
    S[id] = { sid: id, code: newCode(), hash: null, name: null, createdAt: Date.now(), lastSeen: Date.now() };
    save(); return S[id];
  }
  // 채팅 "!인증 1234" → 연결. 연결되면 true
  function bind(code, hash, name) {
    if (!hash) return false;
    const s = Object.values(S).find(x => !x.hash && x.code === String(code));
    if (!s) return false;
    s.hash = String(hash); s.name = String(name || '시청자').slice(0, 20); s.code = null; s.boundAt = Date.now();
    save(); onChange && onChange(); return true;
  }
  function reset(sid) { const s = S[sid]; if (!s) return null; s.hash = null; s.name = null; s.code = newCode(); s.createdAt = Date.now(); save(); return s; }
  const get = sid => (sid && S[sid]) || null;
  const count = () => ({ bound: Object.values(S).filter(s => s.hash).length });
  return { hello, bind, reset, get, count };
}

module.exports = { createAuth };
