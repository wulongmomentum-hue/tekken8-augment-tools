// 공개 후 입력 화면 조각 — 봉인술·대봉인술 기술명, 거울 캐릭터, 금태양(무효/빼앗기), 스핑크스(문제 내기 · O/X 답하기), 해제
// 조작 화면(스트리머·운영자)과 선수/시청자 링크 화면이 같이 씁니다.
//   AsksUI.html(asks, { onBehalf })  → 입력 칸 HTML
//   AsksUI.bind(submit)              → 버튼 처리: submit(askId, value) 은 Promise 를 돌려줌
// 화면이 자주 다시 그려져도 쓰던 글자와 커서가 지워지지 않게 따로 보관합니다.
const AsksUI = (() => {
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const drafts = {};
  let focusKey = null, selS = 0, selE = 0, submit = null;
  const val = k => E(drafts[k] || '');
  const chosen = id => (drafts[`${id}:chars`] || '').split(',').filter(Boolean);
  const rnd = a => ` <button class="small ask-opt" data-ask-pick="${a.id}" data-v="__random">🎲 랜덤으로</button>`;
  function one(a, { onBehalf } = {}) {
    const who = onBehalf ? `<span class="ask-who">${E(a.who)}</span> ` : '';
    const head = `<div class="ask-h">✍ ${who}${E(a.title)}</div>`;
    const k = f => `${a.id}:${f}`;
    let body = '';
    if (a.kind === 'seal') {
      body = `<div class="ask-sub">상대가 이번 대진에서 쓸 수 없는 기술 ${a.n}개를 기술명으로 적어 주세요. 바로 공개돼요.</div>` +
        Array.from({ length: a.n }, (_, i) => `<input class="ask-in" data-draft="${k('m' + i)}" maxlength="40" placeholder="기술명 ${a.n > 1 ? i + 1 : ''} (예: 나락 떨구기, 초풍)" value="${val(k('m' + i))}">`).join('') +
        `<button class="go primary ask-go" data-ask-go="${a.id}" data-kind="seal" data-n="${a.n}">봉인 공개</button>`;
    } else if (a.kind === 'mirror') {
      body = `<div class="ask-sub">이번에 쓸 내 캐릭터를 골라 주세요. 상대는 이 캐릭터로 미러전을 해야 해요.</div>
        <select class="ask-in" data-draft="${k('c')}"><option value="">— 캐릭터 고르기 —</option>${(a.chars || []).map(c => `<option value="${E(c.id)}" ${drafts[k('c')] === c.id ? 'selected' : ''}>${E(c.ko)}${c.dlc ? ' (유료 DLC)' : ''}</option>`).join('')}</select>
        <div class="ask-sub">⚠ 유료(DLC) 캐릭터는 상대에게 없을 수 있어요. 없으면 그 게임은 상대 패배로 처리돼요.</div>
        <button class="go primary ask-go" data-ask-go="${a.id}" data-kind="mirror">확정</button>`;
    } else if (a.kind === 'sphinxQ') {
      const ans = drafts[k('a')] || '';
      body = `<div class="ask-sub">철권에 관한 O/X 문제를 내 주세요. 상대가 틀리면 상대 증강이 제거돼요. (정답은 상대에게 안 보여요)</div>
        <textarea class="ask-in" data-draft="${k('q')}" maxlength="200" rows="2" placeholder="예: 카즈야는 미시마 헤이하치의 아들이다">${val(k('q'))}</textarea>
        <div class="ask-row"><span class="ask-sub">정답</span><button class="ask-ox ${ans === 'O' ? 'on' : ''}" data-ask-ox="${a.id}" data-v="O">O</button><button class="ask-ox ${ans === 'X' ? 'on' : ''}" data-ask-ox="${a.id}" data-v="X">X</button>
        <button class="go primary ask-go" data-ask-go="${a.id}" data-kind="sphinxQ">문제 내기</button></div>`;
    } else if (a.kind === 'ban' || a.kind === 'fateSubmit') {   // 캐릭터 여러 개 고르기 (대회: 캐릭터 밴 · 운명 지정 후보)
      const on = chosen(a.id), sub = a.kind === 'ban' ? '상대가 이번 대진에서 쓸 수 없는 캐릭터를 골라 주세요. 바로 공개돼요.' : '이번 대진에서 내가 쓸 후보예요. 다 내면 상대가 그중 1개를 고르고, 나는 그 캐릭터를 써야 해요. 퍼리 애호가 등으로 쓸 수 없는 캐릭터는 내지 마세요.';
      body = `<div class="ask-sub">${sub}</div><div class="ask-chars">${(a.chars || []).map(c => `<button class="ask-char ${on.includes(c.id) ? 'on' : ''}" data-ask-char="${a.id}" data-n="${a.n}" data-v="${E(c.id)}">${E(c.ko)}</button>`).join('')}</div>
        <button class="go primary ask-go" data-ask-go="${a.id}" data-kind="chars" data-n="${a.n}">${a.kind === 'ban' ? '밴 확정' : '후보 내기'} (<span data-ask-cnt="${a.id}">${on.length}</span>/${a.n})</button>${onBehalf ? rnd(a) : ''}`;
    } else if (a.kind === 'stand') {
      body = `<div class="ask-sub">이번 대진을 대신 플레이할 사람이에요. 주최자도 괜찮아요. 목록에 없으면 이름을 적어 주세요.</div>
        <div class="ask-row">${(a.options || []).map(o => `<button class="small ask-opt" data-ask-pick="${a.id}" data-v="${E(o.k)}">${E(o.label)}</button>`).join('')}</div>
        <div class="ask-row"><input class="ask-in" style="flex:1;min-width:140px" data-draft="${k('n')}" maxlength="24" placeholder="이름 직접 적기" value="${val(k('n'))}"><button class="go primary ask-go" data-ask-go="${a.id}" data-kind="stand">이 사람으로</button></div>`;
    } else {
      // 고르기: 금태양 · 해제 · 스핑크스 답
      const q = a.kind === 'sphinxA' ? `<div class="ask-q">Q. ${E(a.question)}</div>` : '';
      const sub = a.kind === 'release' ? '<div class="ask-sub">지금 내게 걸린 제약 중 하나를 풀 수 있어요.</div>' : a.kind === 'arrow' ? '<div class="ask-sub">고르는 즉시 동전을 던져요. 고른 면이 나오면 이 대진을 이기고, 아니면 져요.</div>' : a.kind === 'fatePick' ? '<div class="ask-sub">상대가 낸 후보예요. 상대는 이번 대진 내내 이 캐릭터를 써야 해요.</div>' : a.kind === 'sphinxA' ? '<div class="ask-sub">틀리면 내 증강이 제거돼요!</div>' : '';
      body = q + sub + `<div class="ask-row">${(a.options || []).map(o => `<button class="go primary ask-opt" data-ask-pick="${a.id}" data-v="${E(o.k)}">${E(o.label)}</button>`).join('')}${onBehalf && ['fatePick', 'arrow'].includes(a.kind) ? rnd(a) : ''}</div>`;
    }
    return `<div class="ask">${head}${body}</div>`;
  }
  const css = `.ask{border:2px solid #f2c14e;border-radius:14px;padding:12px 14px;margin:10px 0;background:rgba(242,193,78,.06)}
    .ask-h{font-weight:900;font-size:17px;color:#f2c14e;margin-bottom:4px}.ask-who{color:#fff}.ask-sub{font-size:13px;color:#9aa3b2;margin:2px 0 6px}
    .ask-q{font-size:18px;font-weight:900;margin:6px 0}.ask-in{display:block;width:100%;box-sizing:border-box;margin:6px 0;padding:9px 11px;border-radius:10px;border:1px solid #2a3040;background:#0b0d12;color:#e8ebf2;font-size:16px;font-family:inherit}
    .ask-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px}.ask-ox{min-width:58px;min-height:44px;font-size:22px;font-weight:900;border-radius:10px;border:2px solid #2a3040;background:#161a24;color:#9aa3b2;cursor:pointer}
    .ask-ox.on{border-color:#f2c14e;color:#f2c14e}.ask-chars{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:6px;margin:6px 0}.ask-char{min-height:40px;padding:4px 6px;border-radius:9px;border:2px solid #2a3040;background:#161a24;color:#e8ebf2;font-size:14px;font-family:inherit;cursor:pointer}
    .ask-char.on{border-color:#f2c14e;background:#3a2f10;color:#f2c14e;font-weight:900}.ask-go{margin-top:4px}.ask-opt{min-height:44px}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  function html(asks, opts) { return (asks || []).map(a => one(a, opts)).join(''); }
  // 글자 · 커서 보관
  document.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.draft; if (k) { drafts[k] = e.target.value; focusKey = k; try { selS = e.target.selectionStart; selE = e.target.selectionEnd; } catch {} } });
  document.addEventListener('change', e => { const k = e.target.dataset && e.target.dataset.draft; if (k) drafts[k] = e.target.value; });
  document.addEventListener('focusin', e => { const k = e.target.dataset && e.target.dataset.draft; focusKey = k || null; });
  // 다른 곳을 눌러 빠져나간 거면 놓아 줌 (화면이 다시 그려져서 사라진 거면 계속 붙잡음)
  document.addEventListener('focusout', e => { const t = e.target; if (!(t.dataset && t.dataset.draft)) return; setTimeout(() => { if (t.isConnected && document.activeElement !== t && focusKey === t.dataset.draft) focusKey = null; }, 0); });
  document.addEventListener('keyup', e => { const k = e.target.dataset && e.target.dataset.draft; if (k) { try { selS = e.target.selectionStart; selE = e.target.selectionEnd; } catch {} } });
  new MutationObserver(() => {
    if (!focusKey) return; const a = document.activeElement;
    if (a && a.dataset && a.dataset.draft === focusKey) return;
    const el = document.querySelector(`[data-draft="${CSS.escape(focusKey)}"]`);
    if (el) { el.focus(); try { el.setSelectionRange(selS, selE); } catch {} }
  }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('click', e => {
    const ox = e.target.closest('[data-ask-ox]'); if (ox) { e.preventDefault(); drafts[`${ox.dataset.askOx}:a`] = ox.dataset.v; ox.parentElement.querySelectorAll('.ask-ox').forEach(b => b.classList.toggle('on', b === ox)); return; }
    const ch = e.target.closest('[data-ask-char]');
    if (ch) {
      e.preventDefault(); const id = ch.dataset.askChar, n = Number(ch.dataset.n); let on = chosen(id);
      on = on.includes(ch.dataset.v) ? on.filter(x => x !== ch.dataset.v) : [...on, ch.dataset.v].slice(-n);   // 넘치게 고르면 먼저 고른 것부터 빠짐
      drafts[`${id}:chars`] = on.join(',');
      document.querySelectorAll(`[data-ask-char="${id}"]`).forEach(b => b.classList.toggle('on', on.includes(b.dataset.v)));
      document.querySelectorAll(`[data-ask-cnt="${id}"]`).forEach(x => { x.textContent = on.length; });
      return;
    }
    const pk = e.target.closest('[data-ask-pick]');
    const go = e.target.closest('[data-ask-go]');
    if (!pk && !go) return;
    e.preventDefault(); if (!submit) return;
    let id, value;
    if (pk) { id = pk.dataset.askPick; value = pk.dataset.v; if (!confirm(`"${pk.textContent.trim()}"(으)로 정할까요?`)) return; }
    else {
      id = go.dataset.askGo; const kind = go.dataset.kind, k = f => drafts[`${id}:${f}`] || '';
      if (kind === 'seal') value = Array.from({ length: Number(go.dataset.n) }, (_, i) => k('m' + i).trim());
      if (kind === 'chars') {
        value = chosen(id); const n = Number(go.dataset.n);
        if (value.length !== n) { const t = `캐릭터를 ${n}개 골라 주세요.`; return void (window.toast ? toast(t, true) : alert(t)); }
        const nm = [...go.closest('.ask').querySelectorAll('.ask-char.on')].map(b => b.textContent).join(', '); if (!confirm(`${nm} — 이대로 정할까요?`)) return;
      }
      if (kind === 'mirror') value = k('c');
      if (kind === 'stand') value = k('n').trim();
      if (kind === 'sphinxQ') value = { q: k('q').trim(), a: k('a') };
    }
    const btns = document.querySelectorAll(`[data-ask-pick="${id}"],[data-ask-go="${id}"]`); btns.forEach(b => b.disabled = true);
    Promise.resolve(submit(id, value)).then(() => { focusKey = null; Object.keys(drafts).forEach(x => { if (x.startsWith(id + ':')) delete drafts[x]; }); })
      .catch(err => { btns.forEach(b => b.disabled = false); (window.toast ? toast(err.message, true) : alert(err.message)); });
  });
  return { html, bind: fn => { submit = fn; } };
})();
