// 공통 도우미 — 롱폴링, 요청, 카드 그리기
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = t => t ? new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';

// 롱폴링: rev가 바뀔 때마다 onData 호출
function poll(url, onData, onError) {
  let rev = -1, stopped = false;
  (async function loop() {
    while (!stopped) {
      try {
        const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'rev=' + rev, { headers: { 'x-ar': '1' }, cache: 'no-store' });
        const j = await r.json();
        if (!r.ok || j.ok === false) { onError && onError(j.error || ('HTTP ' + r.status)); await new Promise(z => setTimeout(z, r.status === 403 ? 15000 : 3000)); continue; }
        rev = j.rev; onData(j);
      } catch (e) { onError && onError('서버에 연결할 수 없습니다'); await new Promise(z => setTimeout(z, 2000)); }
    }
  })();
  return () => { stopped = true; };
}
async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ar': '1' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({ ok: false, error: 'HTTP ' + r.status }));
  if (!r.ok || j.ok === false) throw new Error(j.error || 'HTTP ' + r.status);
  return j;
}
function toast(msg, bad) {
  let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.className = bad ? 'show bad' : 'show';
  clearTimeout(t._h); t._h = setTimeout(() => (t.className = ''), bad ? 5000 : 2200);
}
// 카드 한 장 (c: cardView 또는 null)
function cardHTML(c, opts = {}) {
  if (!c) return `<div class="card empty ${opts.size || ''}"><div class="c-name">${esc(opts.emptyText || '증강 없음')}</div></div>`;
  return `<div class="card t-${c.tier} ${opts.size || ''}" style="--tc:${c.color}">
    <div class="c-tier">${esc(c.tierName)}<span class="c-timing">${esc(c.timing)}</span></div>
    <div class="c-name">${esc(c.name)}</div>
    ${opts.noEffect ? '' : `<div class="c-effect">${esc(c.effect)}</div>`}
    ${opts.memo && c.memo ? `<div class="c-memo">${esc(c.memo)}</div>` : ''}
  </div>`;
}
function copyText(text) { return navigator.clipboard.writeText(text).then(() => toast('복사했습니다'), () => toast('복사하지 못했습니다', true)); }
