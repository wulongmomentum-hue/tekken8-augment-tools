// 게임 중 점수판 스킨 고르기 (조작 화면용) — tekken_AR · tekken_AR_party · tekken_AR_stream 공통 파일. 고치면 세 폴더에 똑같이 복사하세요.
// 사용: SkinPicker.mount(요소, '/api/action')  — 두 번째 값은 그 프로그램의 조작 API 주소
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const call = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-ar': '1' }, body: JSON.stringify(body) }).then(r => r.json());
  async function load(el, actUrl) {
    let d;
    try { d = await fetch('/api/skins', { headers: { 'x-ar': '1' }, cache: 'no-store' }).then(r => r.json()); } catch { el.querySelector('.sp-info').textContent = '스킨 목록을 불러오지 못했어요.'; return; }
    const sel = el.querySelector('select');
    sel.innerHTML = d.list.map(s => `<option value="${esc(s.id)}"${s.id === d.current ? ' selected' : ''}>${esc(s.name)}${s.id !== 'default' ? ` (${esc(s.id)})` : ''}</option>`).join('');
    const info = () => {
      const s = d.list.find(x => x.id === sel.value);
      el.querySelector('.sp-info').innerHTML = !s || s.id === 'default'
        ? '그림 없이 그리는 기본 디자인이에요. 내 PNG 스킨은 <code>public/skins/폴더이름/</code>에 넣고 🔄 (자세히: public/skins/README.md)'
        : s.files.map(f => f.missing ? `<span style="color:#ff8a8a">${esc(f.f)} 없음 (그 자리는 비워 둠)</span>`
          : `<span${f.warn ? ' style="color:#ffb454"' : ''}>${esc(f.f)} ${f.w}×${f.h}${f.w === f.want[0] && f.h === f.want[1] ? '' : ` → 권장 ${f.want[0]}×${f.want[1]}`}${f.warn ? ' ⚠ 비율이 많이 달라 늘어나 보여요' : ''}</span>`).join('<br>');
    };
    sel.onchange = async () => { const r = await call(actUrl, { type: 'boardSkin', id: sel.value }); if (!r.ok) alert(r.error || '바꾸지 못했어요'); info(); };
    info();
  }
  function mount(el, actUrl) {
    if (!el) return;
    el.innerHTML = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="white-space:nowrap">📊 게임 중 점수판 스킨</b><select style="min-width:220px"></select><button type="button" class="sp-re" title="스킨 폴더 다시 읽기">🔄</button></div><div class="sp-info" style="font-size:12px;opacity:.8;margin-top:6px;line-height:1.6"></div>`;
    el.querySelector('.sp-re').onclick = () => load(el, actUrl);
    load(el, actUrl);
  }
  window.SkinPicker = { mount };
})();
