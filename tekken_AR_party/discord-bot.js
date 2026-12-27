// 디스코드 봇 (파티 모드 전용) — 채널 하나에 파티 게시판 메시지를 두고, 개인 카드와 선택은 "나만 보기" 메시지로 진행
// 의존성 없음 (Node 22+ 내장 fetch / WebSocket). 구조는 밴픽 프로그램의 봇을 참고했습니다.
// 봇 토큰은 .env 의 DISCORD_BOT_TOKEN 에서만 읽습니다 (설정 파일에 저장하지 않음).
const fs = require('fs');
const path = require('path');

const API = 'https://discord.com/api/v10';
const GATEWAY = 'wss://gateway.discord.gg/?v=10&encoding=json';
const PERM = { VIEW: 1n << 10n, SEND: 1n << 11n, EMBED: 1n << 14n, HISTORY: 1n << 16n, ADMIN: 1n << 3n };
const ERR_KO = {
  50001: '봇이 이 채널에 접근할 수 없습니다 (채널 권한에서 봇 역할에 "채널 보기" 허용 필요)',
  50013: '봇 권한이 부족합니다 (메시지 보내기·링크 첨부·메시지 기록 보기 허용 필요)',
  50007: '이 사용자에게 메시지를 보낼 수 없습니다',
  10003: '채널을 찾을 수 없습니다', 10004: '서버를 찾을 수 없습니다 (서버 ID 확인)', 10011: '역할을 찾을 수 없습니다 (운영진 역할 ID 확인)', 10013: '사용자를 찾을 수 없습니다',
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isId = v => /^\d{15,21}$/.test(String(v || ''));

function createBot(ctx) {
  const CONFIG_FILE = path.join(ctx.root, 'discord-config.json');
  let cfg = { enabled: true, guildId: '', partyChannelId: '' };
  try { const f = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); delete f.token; cfg = { ...cfg, ...f }; } catch {}
  const token = () => process.env.DISCORD_BOT_TOKEN || '';
  const st = { status: 'off', message: '', botUser: null, problems: [] };
  let ws = null, hb = null, seq = null, sessionId = null, resumeUrl = null, acked = true, stopped = false, retry = 0;

  async function api(method, p, body) {
    for (let i = 0; i < 6; i++) {
      const r = await fetch(API + p, { method, headers: { Authorization: 'Bot ' + token(), 'content-type': 'application/json', 'user-agent': 'DiscordBot (tekken8-augment-party, 1.0)' }, body: body === undefined ? undefined : JSON.stringify(body) });
      if (r.status === 429) { const j = await r.json().catch(() => ({})); await sleep(((j.retry_after || 1) * 1000) + 150); continue; }
      if (r.status === 204) return null;
      const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
      if (!r.ok) { const code = j && j.code; const e = new Error(`${ERR_KO[code] || '디스코드 오류'} [${r.status}${code ? '/' + code : ''}: ${(j && j.message) || method}]`); e.status = r.status; e.code = code; throw e; }
      return j;
    }
    throw new Error('디스코드 요청 제한에 계속 걸리고 있습니다.');
  }

  // ---------------- Gateway ----------------
  function missing() {
    const m = []; if (!token()) m.push('봇 토큰(.env의 DISCORD_BOT_TOKEN)');
    if (!isId(cfg.guildId)) m.push('서버 ID');
    return m;
  }
  function start() {
    stopped = false;
    if (!cfg.enabled) { st.status = 'off'; st.message = '꺼져 있음'; ctx.changed(); return; }
    const m = missing(); if (m.length) { st.status = 'off'; st.message = '설정 필요: ' + m.join(', '); ctx.changed(); return; }
    if (typeof WebSocket === 'undefined') { st.status = 'error'; st.message = 'Node.js 22 이상이 필요합니다.'; ctx.changed(); return; }
    connect(false);
  }
  function stop() { stopped = true; clearInterval(hb); hb = null; try { ws && ws.close(1000); } catch {} ws = null; sessionId = null; seq = null; }
  const send = (op, d) => { try { ws && ws.readyState === 1 && ws.send(JSON.stringify({ op, d })); } catch {} };
  function connect(resume) {
    st.status = 'connecting'; st.message = '디스코드에 연결하는 중...'; ctx.changed();
    const sock = new WebSocket(resume && resumeUrl ? resumeUrl + '/?v=10&encoding=json' : GATEWAY); ws = sock;
    sock.onmessage = ev => {
      let p; try { p = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString()); } catch { return; }
      if (p.s != null) seq = p.s;
      if (p.op === 10) {
        clearInterval(hb); acked = true;
        hb = setInterval(() => { if (!acked) { try { sock.close(4009); } catch {} return; } acked = false; send(1, seq); }, p.d.heartbeat_interval);
        if (resume && sessionId) send(6, { token: token(), session_id: sessionId, seq });
        else send(2, { token: token(), intents: 1, properties: { os: process.platform, browser: 'tekken8-augment', device: 'tekken8-augment' } });
      } else if (p.op === 11) acked = true;
      else if (p.op === 1) send(1, seq);
      else if (p.op === 7) { try { sock.close(4000); } catch {} }
      else if (p.op === 9) { if (!p.d) { sessionId = null; seq = null; } setTimeout(() => { try { sock.close(4000); } catch {} }, 1500); }
      else if (p.op === 0) dispatch(p.t, p.d);
    };
    sock.onclose = ev => {
      if (ws !== sock) return; clearInterval(hb); hb = null; if (stopped) return;
      const fatal = { 4004: '봇 토큰이 올바르지 않습니다.', 4013: '인텐트 설정 오류', 4014: 'Developer Portal에서 허용되지 않은 인텐트입니다.' };
      if (fatal[ev.code]) { st.status = 'error'; st.message = fatal[ev.code]; ctx.changed(); return; }
      st.status = 'connecting'; st.message = '연결이 끊어져 다시 연결하는 중...'; ctx.changed();
      setTimeout(() => !stopped && connect(!!sessionId), Math.min(30000, 2000 * (2 ** Math.min(retry++, 4))));
    };
    sock.onerror = () => {};
  }
  async function dispatch(t, d) {
    if (t === 'READY') {
      sessionId = d.session_id; resumeUrl = d.resume_gateway_url; st.botUser = { id: d.user.id, name: d.user.username }; retry = 0;
      try { await api('GET', `/guilds/${cfg.guildId}`); st.status = 'ready'; st.message = ''; st.problems = await checkSetup().catch(e => ['권한 점검 실패: ' + e.message]); }
      catch (e) { st.status = 'error'; st.message = e.status === 403 || e.status === 404 ? '봇이 설정한 서버에 초대되어 있지 않거나 서버 ID가 틀렸습니다.' : e.message; }
      ctx.changed(); kick();
    } else if (t === 'RESUMED') { st.status = 'ready'; st.message = ''; retry = 0; ctx.changed(); kick(); }
    else if (t === 'INTERACTION_CREATE') onInteraction(d).catch(e => console.log('  ✖ 디스코드 버튼 처리 실패:', e.message));
  }

  async function checkSetup() {
    const problems = [];
    const [roles, chans, me, guild] = await Promise.all([api('GET', `/guilds/${cfg.guildId}/roles`), api('GET', `/guilds/${cfg.guildId}/channels`), api('GET', `/guilds/${cfg.guildId}/members/${st.botUser.id}`), api('GET', `/guilds/${cfg.guildId}`)]);
    const myRoles = new Set([cfg.guildId, ...(me.roles || [])]);
    let base = 0n; for (const r of roles) if (myRoles.has(r.id)) base |= BigInt(r.permissions);
    const permsIn = ch => {
      if (guild.owner_id === st.botUser.id || (base & PERM.ADMIN)) return -1n;
      let p = base; const ow = ch.permission_overwrites || [];
      const ev = ow.find(o => o.id === cfg.guildId); if (ev) { p &= ~BigInt(ev.deny); p |= BigInt(ev.allow); }
      let al = 0n, de = 0n; for (const o of ow) if (o.type === 0 && o.id !== cfg.guildId && myRoles.has(o.id)) { al |= BigInt(o.allow); de |= BigInt(o.deny); }
      p &= ~de; p |= al; const mo = ow.find(o => o.type === 1 && o.id === st.botUser.id); if (mo) { p &= ~BigInt(mo.deny); p |= BigInt(mo.allow); }
      return p;
    };
    const KO = { VIEW: '채널 보기', SEND: '메시지 보내기', EMBED: '링크 첨부', HISTORY: '메시지 기록 보기' };
    const lack = (p, keys) => p === -1n ? [] : keys.filter(k => !(p & PERM[k])).map(k => KO[k]);
    if (!isId(cfg.partyChannelId)) problems.push('아직 파티 채널을 정하지 않았습니다 (파티를 열 때 정합니다).');
    else { const pc = chans.find(c => c.id === cfg.partyChannelId); if (!pc) problems.push('파티 채널 ID에 해당하는 채널이 없습니다.'); else { const l = lack(permsIn(pc), ['VIEW', 'SEND', 'EMBED', 'HISTORY']); if (l.length) problems.push(`#${pc.name} (파티 채널)에서 봇에게 없는 권한: ${l.join(', ')}`); } }
    return problems;
  }

  // ---------------- 버튼 (ap: 로 시작하는 파티 버튼만 처리) ----------------
  async function onInteraction(d) {
    if (d.type !== 3 && d.type !== 5) return;   // 3 = 버튼 · 목록, 5 = 입력 창 제출
    const id = (d.data && d.data.custom_id) || '';
    if (!id.startsWith('ap:')) return;
    if (d.guild_id && d.guild_id !== cfg.guildId) {   // 설정한 서버가 아닌 곳의 게시판 버튼: 조용히 무시하면 "응답하지 않았어요"만 떠서 이유를 알려 줌
      console.log(`  ⚠ 다른 서버(${d.guild_id})에서 파티 버튼이 눌렸어요. 방장 화면의 서버 ID(${cfg.guildId || '미설정'})를 확인하세요.`);
      await api('POST', `/interactions/${d.id}/${d.token}/callback`, { type: 4, data: { flags: 64, content: '⚠ 이 서버는 파티 프로그램에 설정된 서버가 아니에요. 방장에게 "서버 ID 설정을 확인해 달라"고 알려 주세요.' } }).catch(() => {});
      return;
    }
    const u = (d.member && d.member.user) || d.user || {};
    const name = (d.member && d.member.nick) || u.global_name || u.username || '참가자';
    const fields = {}; for (const rw of (d.data && d.data.components) || []) for (const c of rw.components || (rw.component ? [rw.component] : [])) if (c.custom_id) fields[c.custom_id] = c.value;
    let r;
    try { r = ctx.onParty(id, { id: u.id, name }, { values: (d.data && d.data.values) || [], fields }); } catch (e) { r = { mode: 'new', body: { content: '⚠ ' + e.message } }; }
    if (r.mode === 'modal') return void await api('POST', `/interactions/${d.id}/${d.token}/callback`, { type: 9, data: r.body });   // 9 = 입력 창 띄우기
    const type = r.mode === 'update' ? 7 : 4;   // 7 = 누른 "나만 보기" 메시지를 그 자리에서 바꿈
    await api('POST', `/interactions/${d.id}/${d.token}/callback`, { type, data: { allowed_mentions: { parse: [] }, ...r.body, ...(type === 4 ? { flags: 64 } : {}) } });
    kick();
  }

  // ---------------- 동기화 (게시판 · 알림) ----------------
  let chain = Promise.resolve(), queued = false;
  function kick() { if (queued) return; queued = true; setTimeout(() => { queued = false; chain = chain.then(sync).catch(e => console.log('  ✖ 파티 게시판 오류:', e.message)); }, 400); }
  setInterval(kick, 20000).unref();
  const post = (cid, body) => api('POST', `/channels/${cid}/messages`, { allowed_mentions: { parse: [] }, ...body });
  async function sync() {
    if (st.status !== 'ready' || !cfg.enabled) return;
    await ctx.partySync({ api, post });
  }

  function setConfig(p) {
    const next = { ...cfg };
    for (const k of ['guildId', 'partyChannelId']) if (p[k] !== undefined) { const v = String(p[k]).trim(); if (v && !isId(v)) throw new Error(`ID 형식이 아닙니다: ${v}`); next[k] = v; }
    if (p.enabled !== undefined) next.enabled = !!p.enabled;
    const reconnect = next.guildId !== cfg.guildId || next.enabled !== cfg.enabled;
    cfg = next; fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
    if (reconnect) { stop(); start(); } else recheck();
  }
  const publicConfig = () => ({ ...cfg, tokenSet: !!token() });
  const recheck = async () => { if (st.status === 'ready') { st.problems = await checkSetup().catch(e => ['권한 점검 실패: ' + e.message]); ctx.changed(); } return st.problems || []; };
  // 채널이 어느 서버에 있는지 (파티 열 때 확인용). 봇이 연결 전이면 확인을 건너뜀
  async function channelGuild(cid) {
    if (st.status !== 'ready') return {};
    try { const c = await api('GET', `/channels/${cid}`); return { guildId: c.guild_id || null }; }
    catch (e) { return { error: e.status === 404 || e.code === 10003 ? '그 채널 ID를 찾을 수 없어요. 채널 우클릭 → 채널 ID 복사로 다시 넣어 주세요.' : e.status === 403 || e.code === 50001 ? '봇이 그 채널을 볼 수 없어요. 채널 권한에서 봇에게 "채널 보기"를 허용해 주세요.' : '채널 확인 실패: ' + e.message }; }
  }
  return { start, stop, kick, setConfig, publicConfig, recheck, channelGuild, status: () => ({ ...st }) };
}

module.exports = { createBot, isId };
