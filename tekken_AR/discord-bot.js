// 디스코드 봇 — 선수마다 비공개 채널을 만들어 개인 증강을 전달하고, 버튼으로 선택을 받음
// 의존성 없음 (Node 22+ 내장 fetch / WebSocket). 구조는 밴픽 프로그램의 봇을 참고했습니다.
// 봇 토큰은 .env 의 DISCORD_BOT_TOKEN 에서만 읽습니다 (설정 파일에 저장하지 않음).
const fs = require('fs');
const path = require('path');

const API = 'https://discord.com/api/v10';
const GATEWAY = 'wss://gateway.discord.gg/?v=10&encoding=json';
const PERM = { VIEW: 1n << 10n, SEND: 1n << 11n, EMBED: 1n << 14n, HISTORY: 1n << 16n, MANAGE_CH: 1n << 4n, MANAGE_ROLES: 1n << 28n, ADMIN: 1n << 3n };
const ERR_KO = {
  50001: '봇이 이 카테고리/채널에 접근할 수 없습니다 (카테고리 권한에서 봇 역할에 "채널 보기" 허용 필요)',
  50013: '봇 권한이 부족합니다 ("채널 관리"·"권한 관리" 허용 필요)',
  50007: '이 사용자에게 메시지를 보낼 수 없습니다',
  10003: '채널을 찾을 수 없습니다', 10004: '서버를 찾을 수 없습니다 (서버 ID 확인)', 10011: '역할을 찾을 수 없습니다 (운영진 역할 ID 확인)', 10013: '사용자를 찾을 수 없습니다',
};
const bits = (...p) => p.reduce((a, b) => a | b, 0n).toString();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isId = v => /^\d{15,21}$/.test(String(v || ''));
const chName = s => ('증강-' + String(s)).toLowerCase().replace(/[\s_]+/g, '-').replace(/[^\p{L}\p{N}-]/gu, '').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 95) || 'augment';

function createBot(ctx) {
  const CONFIG_FILE = path.join(ctx.root, 'discord-config.json');
  let cfg = { enabled: true, guildId: '', categoryId: '', staffRoleId: '', publicChannelId: '', revealChannelId: '' };   // publicChannelId = #경기결과 (결과만), revealChannelId = 증강 공개 기록 (선택, ADR 0016)
  try { const f = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); delete f.token; cfg = { ...cfg, ...f }; } catch {}
  const token = () => process.env.DISCORD_BOT_TOKEN || '';
  const st = { status: 'off', message: '', botUser: null, problems: [] };
  let ws = null, hb = null, seq = null, sessionId = null, resumeUrl = null, acked = true, stopped = false, retry = 0;

  async function api(method, p, body) {
    for (let i = 0; i < 6; i++) {
      const r = await fetch(API + p, { method, headers: { Authorization: 'Bot ' + token(), 'content-type': 'application/json', 'user-agent': 'DiscordBot (tekken8-augment, 1.0)' }, body: body === undefined ? undefined : JSON.stringify(body) });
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
    [['guildId', '서버 ID'], ['categoryId', '카테고리 ID'], ['staffRoleId', '운영진 역할 ID']].forEach(([k, n]) => { if (!isId(cfg[k])) m.push(n); });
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
    const KO = { VIEW: '채널 보기', SEND: '메시지 보내기', EMBED: '링크 첨부', HISTORY: '메시지 기록 보기', MANAGE_CH: '채널 관리', MANAGE_ROLES: '권한 관리' };
    const lack = (p, keys) => p === -1n ? [] : keys.filter(k => !(p & PERM[k])).map(k => KO[k]);
    const cat = chans.find(c => c.id === cfg.categoryId);
    if (!cat) problems.push('카테고리 ID에 해당하는 카테고리가 없습니다.');
    else if (cat.type !== 4) problems.push(`카테고리 ID가 "${cat.name}" 채널의 ID입니다. 카테고리 ID를 넣어 주세요.`);
    else { const l = lack(permsIn(cat), ['VIEW', 'MANAGE_CH', 'MANAGE_ROLES', 'SEND', 'EMBED', 'HISTORY']); if (l.length) problems.push(`"${cat.name}" 카테고리에서 봇에게 없는 권한: ${l.join(', ')}`); }
    for (const [k, label] of [['publicChannelId', '경기 결과 채널'], ['revealChannelId', '증강 공개 채널']]) {
      if (!isId(cfg[k])) continue;
      const pc = chans.find(c => c.id === cfg[k]); if (!pc) { problems.push(`${label} ID에 해당하는 채널이 없습니다.`); continue; }
      const l = lack(permsIn(pc), ['VIEW', 'SEND', 'EMBED']); if (l.length) problems.push(`#${pc.name} (${label})에서 봇에게 없는 권한: ${l.join(', ')}`);
    }
    if (!roles.some(r => r.id === cfg.staffRoleId)) problems.push('운영진 역할 ID에 해당하는 역할이 없습니다.');
    if (cat && cat.type === 4) { const n = chans.filter(c => c.parent_id === cat.id).length; if (n >= 45) problems.push(`카테고리 채널이 ${n}개입니다. 디스코드 카테고리는 최대 50개라 선수가 많으면 카테고리를 하나 더 써야 합니다.`); }
    return problems;
  }

  // ---------------- 버튼 ----------------
  async function onInteraction(d) {
    if (d.type !== 3) return;
    const id = (d.data && d.data.custom_id) || '';
    if (!id.startsWith('ar:')) return;
    const uid = (d.member && d.member.user && d.member.user.id) || (d.user && d.user.id);
    const isStaff = !!(d.member && (d.member.roles || []).includes(cfg.staffRoleId));
    let reply;
    try { reply = await ctx.onButton(id, uid, isStaff); } catch (e) { reply = { content: '⚠ ' + e.message }; }
    await api('POST', `/interactions/${d.id}/${d.token}/callback`, { type: 4, data: { content: reply.content || '처리했습니다.', embeds: reply.embeds, flags: 64, allowed_mentions: { parse: [] } } });
    kick();
  }

  // ---------------- 명단 확인 ----------------
  async function resolve(value) {
    let v = String(value || '').trim().replace(/^<@!?(\d+)>$/, '$1');
    if (isId(v)) {
      if (st.status !== 'ready') return { id: v, note: '확인 보류 (봇 미연결)' };
      try { const mem = await api('GET', `/guilds/${cfg.guildId}/members/${v}`); return { id: v, label: mem.nick || mem.user.global_name || mem.user.username }; }
      catch (e) { return { id: null, note: e.status === 404 ? '서버에 없는 계정' : e.message }; }
    }
    v = v.replace(/^@/, ''); if (!v) return { id: null, note: '디스코드 정보 없음' };
    if (st.status !== 'ready') return { id: null, note: '사용자명은 봇이 연결된 뒤 확인할 수 있습니다' };
    const list = await api('GET', `/guilds/${cfg.guildId}/members/search?query=${encodeURIComponent(v)}&limit=10`);
    const lo = v.toLowerCase(), hit = (list || []).filter(x => [x.user.username, x.user.global_name, x.nick].some(n => n && n.toLowerCase() === lo));
    if (hit.length === 1) return { id: hit[0].user.id, label: hit[0].nick || hit[0].user.global_name || hit[0].user.username };
    return { id: null, note: hit.length > 1 ? '같은 이름이 여러 명 — 사용자 ID로 적어 주세요' : '서버에서 찾을 수 없음' };
  }

  // ---------------- 동기화 (채널 생성, 알림 전송) ----------------
  let chain = Promise.resolve(), queued = false; const badChan = new Set();   // 찾을 수 없는 공개 채널 (설정을 다시 저장하면 초기화)
  function kick() { if (queued) return; queued = true; setTimeout(() => { queued = false; chain = chain.then(sync).catch(e => console.log('  ✖ 디스코드 동기화 오류:', e.message)); }, 400); }
  setInterval(kick, 20000).unref();
  const post = (cid, body) => api('POST', `/channels/${cid}/messages`, { allowed_mentions: { parse: [] }, ...body });

  async function sync() {
    if (st.status !== 'ready' || !cfg.enabled) return;
    const S = ctx.state(); let dirty = false;
    while (S.discordTrash && S.discordTrash.length) { await api('DELETE', `/channels/${S.discordTrash[0]}`).catch(e => { if (e.status !== 404) throw e; }); S.discordTrash.shift(); dirty = true; }
    for (const p of ctx.players()) {
      try { if (await syncPlayer(p)) dirty = true; }
      catch (e) {
        p.discord = p.discord || {};
        if (e.code === 10003) { p.discord.channelId = null; p.discord.error = '채널이 없어져 다시 만듭니다'; }
        else { p.discord.error = e.message; console.log(`  ✖ 디스코드 (${p.name}): ${e.message}`); }
        dirty = true;
      }
    }
    // 공개 채널 알림: 경기 결과 → #경기결과(publicChannelId), 증강 공개 → 증강 공개 채널(revealChannelId, 비워 두면 안 보냄)
    for (const a of S.announce.filter(x => !x.sent)) {
      const cid = a.type === 'result' ? cfg.publicChannelId : a.type === 'reveal' ? cfg.revealChannelId : '';
      const body = isId(cid) ? ctx.renderAnnounce(a) : null;
      if (body) {
        try { await post(cid, body); }
        catch (e) {
          // 없는 채널 · 볼 수 없는 채널(지워졌거나 다른 서버의 ID): 다시 보내도 소용없으니 이 알림은 건너뛰고, 채널마다 한 번만 알림
          if (e.code === 10003 || e.code === 50001 || e.status === 404) {
            const which = a.type === 'result' ? '#경기결과' : '증강 공개';
            if (!badChan.has(cid)) { badChan.add(cid); console.log(`  ✖ ${which} 채널을 찾을 수 없습니다 — ⑦ 디스코드 봇에서 채널 ID를 확인하세요 (그동안 이 채널 알림은 건너뜀)`); st.problems = [...(st.problems || []), `${which} 채널을 찾을 수 없습니다 (지워졌거나 다른 서버의 채널). 채널 ID를 다시 넣고 저장하세요.`]; ctx.changed(); }
            a.sent = true; a.skipped = true; dirty = true; continue;
          }
          console.log('  ✖ 공개 채널 알림 실패:', e.message); break;   // 일시적인 오류는 다음 동기화 때 다시
        }
      }
      a.sent = true; dirty = true;
    }
    if (dirty) ctx.save();
  }

  async function syncPlayer(p) {
    const uid = ctx.idOf(p.name); const d = p.discord = p.discord || {};
    if (!uid) return false;
    let changed = false;
    if (!d.channelId) {
      const ow = [
        { id: cfg.guildId, type: 0, deny: bits(PERM.VIEW) },
        { id: cfg.staffRoleId, type: 0, allow: bits(PERM.VIEW, PERM.SEND, PERM.HISTORY) },
        ...(st.botUser ? [{ id: st.botUser.id, type: 1, allow: bits(PERM.VIEW, PERM.SEND, PERM.EMBED, PERM.HISTORY, PERM.MANAGE_CH) }] : []),
        { id: uid, type: 1, allow: bits(PERM.VIEW, PERM.HISTORY), deny: bits(PERM.SEND) },
      ];
      const ch = await api('POST', `/guilds/${cfg.guildId}/channels`, { name: chName(p.name), type: 0, parent_id: cfg.categoryId, topic: `${p.name} 님의 개인 증강 채널 (본인과 운영진만 보임)`, permission_overwrites: ow });
      Object.assign(d, { channelId: ch.id, uid, error: null }); changed = true;
      await post(ch.id, ctx.renderWelcome(p, uid));
    } else if (d.uid !== uid) {
      if (d.uid) await api('DELETE', `/channels/${d.channelId}/permissions/${d.uid}`).catch(() => {});
      await api('PUT', `/channels/${d.channelId}/permissions/${uid}`, { type: 1, allow: bits(PERM.VIEW, PERM.HISTORY), deny: bits(PERM.SEND) });
      d.uid = uid; changed = true;
    }
    for (const ev of p.outbox.filter(x => !x.sent)) {
      const body = ctx.renderEvent(p, ev, uid);
      if (body) await post(d.channelId, body);
      ev.sent = true; changed = true;
    }
    if (changed && d.error) d.error = null;
    return changed;
  }

  function setConfig(p) {
    const next = { ...cfg };
    for (const k of ['guildId', 'categoryId', 'staffRoleId', 'publicChannelId', 'revealChannelId']) if (p[k] !== undefined) { const v = String(p[k]).trim(); if (v && !isId(v)) throw new Error(`ID 형식이 아닙니다: ${v}`); next[k] = v; }
    if (p.enabled !== undefined) next.enabled = !!p.enabled;
    cfg = next; fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2)); badChan.clear();
    stop(); start();
  }
  const publicConfig = () => ({ ...cfg, tokenSet: !!token() });
  const recheck = async () => { if (st.status === 'ready') { st.problems = await checkSetup().catch(e => ['권한 점검 실패: ' + e.message]); ctx.changed(); } return st.problems || []; };
  return { start, stop, kick, resolve, setConfig, publicConfig, recheck, status: () => ({ ...st }) };
}

module.exports = { createBot, isId };
