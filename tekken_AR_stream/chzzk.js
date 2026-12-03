// 치지직 채팅 읽기 (로그인 없이 읽기 전용)
// 치지직이 공개 문서로 내놓은 방식이 아니라 웹 플레이어가 쓰는 방식을 따른 것이라, 치지직이 바꾸면 고쳐야 할 수 있습니다.
// 1) 채널의 방송 상태에서 채팅방 ID(chatChannelId)를 얻고
// 2) 채팅 접속 토큰을 받아
// 3) 채팅 서버(WebSocket)에 READ 권한으로 붙어 채팅(cmd 93101)을 받습니다.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const CMD = { PING: 0, PONG: 10000, CONNECT: 100, CONNECTED: 10100, CHAT: 93101, DONATION: 93102 };

// 채널 주소나 ID 어느 쪽을 넣어도 32자리 채널 ID만 꺼냄
function parseChannel(input) {
  const s = String(input || '').trim();
  const m = s.match(/[0-9a-f]{32}/i);
  return m ? m[0].toLowerCase() : null;
}

function createChzzk({ onChat, onStatus }) {
  let ws = null, channelId = null, chatChannelId = null, pingT = null, retryT = null, stopped = true, connectedAt = 0;
  const st = { status: 'off', message: '연결 안 함', channelId: null, channelName: null, live: null, since: null };
  const set = (status, message, extra = {}) => { Object.assign(st, { status, message }, extra); onStatus && onStatus({ ...st }); };

  async function getJSON(url) {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    if (j.code !== undefined && j.code !== 200) throw new Error(j.message || `코드 ${j.code}`);
    return j.content;
  }
  async function liveStatus(id) {
    for (const v of ['v3', 'v2']) {
      try { return await getJSON(`https://api.chzzk.naver.com/polling/${v}/channels/${id}/live-status`); } catch (e) { if (v === 'v2') throw e; }
    }
  }
  async function channelInfo(id) { try { return await getJSON(`https://api.chzzk.naver.com/service/v1/channels/${id}`); } catch { return null; } }

  async function connect() {
    clearTimeout(retryT);
    if (stopped) return;
    try {
      set('connecting', '치지직 채널 확인 중...');
      const [ls, info] = await Promise.all([liveStatus(channelId), st.channelName ? null : channelInfo(channelId)]);
      if (info && info.channelName) st.channelName = info.channelName;
      chatChannelId = ls && ls.chatChannelId;
      if (!chatChannelId) { set('waiting', '방송 중이 아니에요. 방송을 켜면 자동으로 연결합니다.', { live: false }); return retry(30000); }
      const tk = await getJSON(`https://comm-api.game.naver.com/nng_main/v1/chats/access-token?channelId=${chatChannelId}&chatType=STREAMING`);
      const sid = Math.abs([...chatChannelId].reduce((a, c) => a + c.charCodeAt(0), 0)) % 9 + 1;
      set('connecting', '채팅 서버에 연결 중...', { live: ls.status === 'OPEN' });
      ws = new WebSocket(`wss://kr-ss${sid}.chat.naver.com/chat`);
      ws.onopen = () => {
        send({ ver: '3', cmd: CMD.CONNECT, svcid: 'game', cid: chatChannelId, bdy: { uid: null, devType: 2001, accTkn: tk.accessToken, auth: 'READ', libVer: '4.9.3', osVer: 'Windows/10', devName: 'Google Chrome/124', locale: 'ko', timezone: 'Asia/Seoul' }, tid: 1 });
        clearInterval(pingT); pingT = setInterval(() => send({ ver: '3', cmd: CMD.PING }), 20000);
      };
      ws.onmessage = ev => {
        let d; try { d = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString()); } catch { return; }
        if (d.cmd === CMD.PING) return send({ ver: '3', cmd: CMD.PONG });
        if (d.cmd === CMD.CONNECTED) { connectedAt = Date.now(); set('ready', '채팅 연결됨', { since: connectedAt }); return; }
        if (d.cmd === CMD.CHAT || d.cmd === CMD.DONATION) {
          for (const c of [].concat(d.bdy || [])) {
            let prof = {}; try { prof = typeof c.profile === 'string' ? JSON.parse(c.profile) : (c.profile || {}); } catch {}
            const t = Number(c.msgTime || c.ctime) || Date.now();
            if (connectedAt && t < connectedAt - 5000) continue;   // 접속 전 채팅은 무시
            const msg = c.msg || c.content || '';
            if (!msg && d.cmd !== CMD.DONATION) continue;   // 후원은 메시지가 없어도 받음 (응원 게이지)
            let amount = 0; if (d.cmd === CMD.DONATION) { try { const ex = typeof c.extras === 'string' ? JSON.parse(c.extras) : (c.extras || {}); amount = Number(ex.payAmount) || 0; } catch {} }
            onChat({ hash: prof.userIdHash || c.uid || '', name: prof.nickname || '익명', msg, t, donation: d.cmd === CMD.DONATION, amount });
          }
        }
      };
      ws.onclose = () => { clearInterval(pingT); ws = null; if (!stopped) { set('connecting', '채팅 연결이 끊겨 다시 연결합니다...'); retry(3000); } };
      ws.onerror = () => {};
    } catch (e) {
      set('error', `연결 실패: ${e.message} — 잠시 뒤 다시 시도합니다.`);
      retry(15000);
    }
  }
  const send = o => { try { ws && ws.readyState === 1 && ws.send(JSON.stringify(o)); } catch {} };
  const retry = ms => { clearTimeout(retryT); if (!stopped) retryT = setTimeout(connect, ms); };

  function start(input) {
    const id = parseChannel(input);
    if (!id) throw new Error('치지직 채널 주소(또는 32자리 채널 ID)를 넣어 주세요.');
    stop(); stopped = false; channelId = id; st.channelId = id; st.channelName = null;
    connect();
    return id;
  }
  function stop() {
    stopped = true; clearTimeout(retryT); clearInterval(pingT);
    if (ws) { try { ws.close(); } catch {} ws = null; }
    set('off', '연결 안 함');
  }
  return { start, stop, status: () => ({ ...st }) };
}

module.exports = { createChzzk, parseChannel };
