// 조작 화면 두 개(1:1 시청자 참여 / 미니 토너먼트)가 함께 쓰는 조각
// 위쪽 메뉴: 어느 모드를 방송(오버레이·채팅 명령어)에 쓰는지 보여 주고 바꿈
function navHTML(here, active) {
  const tab = (k, href, label) => `<a href="${href}" style="padding:6px 12px;border-radius:10px;text-decoration:none;font-weight:700;${k === here ? 'background:#1f2430;color:#f2c14e' : 'color:#9aa3b2'}">${label}${active === k ? ' <span class="badge ok">방송 중</span>' : ''}</a>`;
  $('#nav').innerHTML = tab('match', '/', '1:1 시청자 참여') + tab('tour', '/tour.html', '미니 토너먼트') + tab('duel', '/duel.html', '스트리머 대전') +
    (active !== here ? `<button class="small go" data-act="useHere">이 모드를 방송에 쓰기</button>` : '');
}
// 🔗 링크 선택 (시청자가 휴대폰으로 몰래 고르는 페이지)
function linkPanelHTML(t, authed) {
  t = t || { status: 'off' };
  const on = t.status === 'up' && t.url;
  return `<div class="panel"><h2>🔗 링크 선택 (몰래 고르기)</h2>
    <p class="sub">참가한 시청자가 휴대폰으로 이 주소를 열고, 화면에 나온 번호를 채팅에 <code>!인증 1234</code>처럼 치면 본인 확인이 돼요. 그다음 내 차례가 오면 그 화면에서 몰래 카드를 골라요.</p>
    ${on ? `<div class="row"><code style="flex:1;overflow:auto;font-size:15px">${esc(t.url)}</code><button class="small" data-act="copy" data-text="${esc(t.url)}">복사</button></div>
      <p class="sub">${t.fixed ? '<b style="color:var(--good)">고정 주소</b> — 켤 때마다 같은 주소예요. ' : ''}오버레이에도 이 주소가 나와요. 채팅 공지로도 올려 주세요. · 인증한 시청자 ${authed || 0}명</p>
      <button class="small ghost" data-act="onlineStop">온라인 주소 끄기</button>`
      : `<div class="row"><button class="go small" data-act="onlineStart" ${t.status === 'starting' ? 'disabled' : ''}>${t.status === 'starting' ? (t.fixed ? '연결하는 중...' : '만드는 중...') : t.status === 'restarting' ? '지금 다시 연결' : '온라인 주소 켜기'}</button><span class="sub" ${t.status === 'restarting' || t.status === 'error' ? 'style="color:var(--bad)"' : ''}>${esc(t.message || '꺼져 있음')}</span></div>
      ${t.status === 'restarting' ? '<button class="small ghost" data-act="onlineStop">온라인 주소 끄기</button>' : ''}
      <p class="sub">cloudflared 프로그램이 필요해요 (tekken_AR 폴더에 있는 것을 자동으로 찾아요). ${t.fixed ? '.env에 고정 주소가 설정돼 있어 켤 때마다 같은 주소로 열려요.' : '주소는 켤 때마다 바뀌어요. 내 도메인이 있으면 고정 주소로 쓸 수 있어요 (매뉴얼 참고).'}</p>`}
  </div>`;
}
// 🚫 캐릭터 밴 (조작 화면) — 고르는 중이면 캐릭터 버튼, 정해졌으면 목록과 해제(✕)
// tour=true 면 미니 토너먼트용 동작(tourBanSet …)을 씀
const banSel = {};
function banPanelHTML(m, chars, tour) {
  if (!m || !m.bans || !m.bans.length) return '';
  const nm = s => m[s].name, ot = s => (s === 'p1' ? 'p2' : 'p1');
  return m.bans.map(b => {
    if (b.blocked) return `<div class="panel" style="margin-top:10px"><b>🚫 ${esc(nm(b.side))} → ${esc(nm(ot(b.side)))} 캐릭터 밴</b> <span class="sub">${esc(b.blocked)} 효과로 발동할 수 없었습니다.</span></div>`;
    if (!b.pending) return `<div class="panel" style="margin-top:10px"><b>🚫 ${esc(nm(b.side))} → ${esc(nm(ot(b.side)))} 캐릭터 밴</b>
      <div class="row" style="margin-top:6px">${b.chars.map(c => `<span class="badge bad" style="font-size:14px">${esc(c.ko)} <a href="#" data-act="banRemove" data-side="${b.side}" data-id="${esc(c.id)}" data-tour="${tour ? 1 : ''}" title="해제로 풀기" style="color:inherit;text-decoration:none">✕</a></span>`).join('') || '<span class="sub">모두 해제됨</span>'}
      ${b.released.length ? `<span class="sub">해제: ${b.released.map(c => esc(c.ko)).join(', ')}</span>` : ''}</div></div>`;
    const sel = banSel[b.side] || [];
    const left = b.endsAt ? Math.max(0, Math.ceil((b.endsAt - Date.now()) / 1000)) : 0;
    return `<div class="panel" style="border-color:var(--gold);margin-top:10px"><div class="row" style="justify-content:space-between"><div><b>🚫 ${esc(nm(b.side))}</b>의 캐릭터 밴 — ${esc(nm(ot(b.side)))}이(가) 못 쓸 캐릭터 <b>${b.n}개</b> 고르는 중 <span class="sub">(시청자는 링크 페이지에서 직접 골라요 · ${left}초 지나면 랜덤)</span></div>
      <div class="row"><button class="small" data-act="banRandom" data-side="${b.side}" data-tour="${tour ? 1 : ''}">🎲 랜덤</button><button class="small go" data-act="banConfirm" data-side="${b.side}" data-n="${b.n}" data-tour="${tour ? 1 : ''}" ${sel.length === b.n ? '' : 'disabled'}>확정 (${sel.length}/${b.n})</button></div></div>
      <div class="row" style="margin-top:8px">${chars.map(c => `<button class="small ${sel.includes(c.id) ? 'red' : ''}" data-act="banToggle" data-side="${b.side}" data-n="${b.n}" data-id="${esc(c.id)}">${esc(c.ko)}</button>`).join('')}</div></div>`;
  }).join('');
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act^=ban]'); if (!b) return;
  e.preventDefault();
  const d = b.dataset, pre = d.tour ? 'tour' : '', T = n => pre ? pre + n[0].toUpperCase() + n.slice(1) : n;
  if (d.act === 'banToggle') { const s = banSel[d.side] = banSel[d.side] || []; const i = s.indexOf(d.id); if (i >= 0) s.splice(i, 1); else if (s.length < Number(d.n)) s.push(d.id); else return toast(`${d.n}개까지 고를 수 있어요`, true); if (typeof V !== 'undefined' && V) onData(V); return; }
  const call = (type, body, ok) => post('/api/action', { type, ...body }).then(() => { if (ok) toast(ok); }).catch(err => toast(err.message, true));
  if (d.act === 'banConfirm') { const ids = banSel[d.side] || []; call(T('banSet'), { side: d.side, ids }, '밴을 정했어요').then(() => { delete banSel[d.side]; }); }
  if (d.act === 'banRandom') call(T('banRandom'), { side: d.side }, '랜덤으로 정했어요');
  if (d.act === 'banRemove' && confirm('이 밴을 풀까요? (해제 카드 등)')) call(T('banRemove'), { side: d.side, id: d.id }, '해제했어요');
});
// 🪙 운명의 화살 (조작 화면) — 고르는 중이면 앞/뒤 버튼, 던졌으면 결과 보내기 버튼
function arrowPanelHTML(m, tour) {
  if (!m || !((m.arrows && m.arrows.length) || m.coinWinner)) return '';
  const t = tour ? 1 : '';
  const fin = m.coinWinner ? `<div class="panel" style="border-color:var(--gold);margin-top:10px"><div class="row"><button class="go big" data-act="arrowFinish" data-tour="${t}">🪙 ${esc(m[m.coinWinner].name)} 승리로 결과 보내기</button><span class="sub">동전 연출이 끝난 뒤 누르세요</span></div></div>` : '';
  return fin + (m.arrows || []).map(a => {
    const nm = m[a.side].name;
    if (a.pending) { const left = a.endsAt ? Math.max(0, Math.ceil((a.endsAt - Date.now()) / 1000)) : 0;
      return `<div class="panel" style="border-color:var(--gold);margin-top:10px"><div class="row" style="justify-content:space-between"><div><b>🪙 ${esc(nm)}</b>의 운명의 화살 — 동전 면을 고르는 중 <span class="sub">(시청자는 링크 페이지에서 직접 골라요 · ${left}초 지나면 랜덤)</span></div>
        <div class="row"><button class="small go" data-act="arrowPick" data-side="${a.side}" data-call="앞" data-tour="${t}">앞</button><button class="small go" data-act="arrowPick" data-side="${a.side}" data-call="뒤" data-tour="${t}">뒤</button><button class="small" data-act="arrowRandom" data-side="${a.side}" data-tour="${t}">🎲 랜덤</button></div></div>
        <p class="sub" style="margin:6px 0 0">스핑크스·금태양 등으로 이 카드가 먼저 사라지면 동전을 던지지 않아요. 고르는 순간 바로 던지고, 결과 보내기를 눌러 승자를 확정해요.</p></div>`; }
    if (!a.result) return '';
    return `<div class="panel" style="margin-top:10px"><b>🪙 운명의 화살</b> — ${esc(nm)}: ${esc(a.call)} 선택 → 결과 <b>${esc(a.result)}</b> → <b style="color:var(--gold)">${esc(m[a.winner].name)} 대진 승리</b></div>`;
  }).join('');
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act^=arrow]'); if (!b) return;
  const d = b.dataset, pre = d.tour ? 'tour' : '';
  const type = pre ? pre + d.act[0].toUpperCase() + d.act.slice(1) : d.act;
  post('/api/action', { type, side: d.side, call: d.call }).then(() => toast(d.act === 'arrowFinish' ? '결과를 보냈어요' : '동전을 던졌어요!')).catch(err => toast(err.message, true));
});
// 🎯 운명 지정 (조작 화면) — ① 상대가 후보 3개 제출 ② 카드 주인이 1개 고름
const fateSel = {};
function fatePanelHTML(m, chars, tour) {
  if (!m || !m.fates || !m.fates.length) return '';
  const t = tour ? 1 : '', nm = s => m[s].name;
  return m.fates.map(f => {
    const left = f.endsAt ? Math.max(0, Math.ceil((f.endsAt - Date.now()) / 1000)) : 0;
    if (f.stage === 'done') return `<div class="panel" style="margin-top:10px"><b>🎯 운명 지정</b> — ${f.chosen ? `${esc(nm(f.target))}은(는) 이번 대진 내내 <b style="color:var(--gold)">${esc(f.chosen.ko)}</b> 사용 <span class="sub">(후보: ${f.candidates.map(c => esc(c.ko)).join(', ')})</span>` : '<span class="sub">게임을 하지 않아 건너뜀</span>'}</div>`;
    if (f.stage === 'submit') {
      const sel = fateSel[f.side] || [];
      return `<div class="panel" style="border-color:var(--gold);margin-top:10px"><div class="row" style="justify-content:space-between"><div><b>🎯 운명 지정 ①</b> — ${esc(nm(f.target))}이(가) 후보 캐릭터 3개를 몰래 내는 중 <span class="sub">(시청자는 링크 페이지에서 내요 · ${left}초 지나면 랜덤)</span></div>
        <div class="row"><button class="small" data-act="fateRandom" data-side="${f.side}" data-tour="${t}">🎲 랜덤 3개</button><button class="small go" data-act="fateSubmit" data-side="${f.side}" data-tour="${t}" ${sel.length === 3 ? '' : 'disabled'}>대신 제출 (${sel.length}/3)</button></div></div>
        <details style="margin-top:6px"><summary class="sub">스트리머가 대신 낼 때 (스트리머가 낼 차례이거나, 시청자가 링크를 못 열 때)</summary><div class="row" style="margin-top:8px">${chars.filter(c => !(m.bans || []).some(b => b.side === f.side && b.chars.some(x => x.id === c.id))).map(c => `<button class="small ${sel.includes(c.id) ? 'red' : ''}" data-act="fateToggle" data-side="${f.side}" data-id="${esc(c.id)}">${esc(c.ko)}</button>`).join('')}</div></details></div>`;
    }
    return `<div class="panel" style="border-color:var(--gold);margin-top:10px"><div class="row" style="justify-content:space-between"><div><b>🎯 운명 지정 ②</b> — ${esc(nm(f.side))}이(가) ${esc(nm(f.target))}의 캐릭터를 고르는 중 <span class="sub">(${left}초 지나면 랜덤)</span></div><button class="small" data-act="fateRandom" data-side="${f.side}" data-tour="${t}">🎲 랜덤</button></div>
      <div class="row" style="margin-top:8px">${f.candidates.map(c => `<button class="go small" data-act="fatePick" data-side="${f.side}" data-id="${esc(c.id)}" data-tour="${t}">${esc(c.ko)}</button>`).join('')}<span class="sub">← 스트리머가 고를 차례거나 대신 정할 때</span></div></div>`;
  }).join('');
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act^=fate]'); if (!b) return;
  e.preventDefault();
  const d = b.dataset, pre = d.tour ? 'tour' : '', T = n => pre ? pre + n[0].toUpperCase() + n.slice(1) : n;
  if (d.act === 'fateToggle') { const s = fateSel[d.side] = fateSel[d.side] || []; const i = s.indexOf(d.id); if (i >= 0) s.splice(i, 1); else if (s.length < 3) s.push(d.id); else return toast('3개까지 고를 수 있어요', true); if (typeof V !== 'undefined' && V) onData(V); return; }
  const call = (type, body, ok) => post('/api/action', { type, ...body }).then(() => { if (ok) toast(ok); }).catch(err => toast(err.message, true));
  if (d.act === 'fateSubmit') call(T('fateSubmit'), { side: d.side, ids: fateSel[d.side] || [] }, '후보를 냈어요').then(() => { delete fateSel[d.side]; });
  if (d.act === 'fatePick') call(T('fatePick'), { side: d.side, id: d.id }, '정했어요');
  if (d.act === 'fateRandom') call(T('fateRandom'), { side: d.side }, '랜덤으로 진행했어요');
});

// ✍ 공개 후 입력 (봉인술·대봉인술 기술명, 거울 캐릭터, 금태양, 스핑크스, 해제) — asks-ui.js 필요
let ASK_TOUR = false;
function asksPanelHTML(m, tour) {
  ASK_TOUR = !!tour;
  const list = (m && m.askList) || [];
  if (!list.length || typeof AsksUI === 'undefined') return '';
  return `<div class="panel" style="border-color:var(--gold);margin-top:10px"><b>✍ 공개 후 입력</b> <span class="sub">스트리머 차례는 여기서, 시청자 차례는 시청자가 링크 페이지에서 입력해요(못 하면 대신 입력). 다 끝나야 승자를 넣을 수 있어요.</span>${AsksUI.html(list, { onBehalf: true })}</div>`;
}
if (typeof AsksUI !== 'undefined') AsksUI.bind((id, value) => post('/api/action', { type: ASK_TOUR ? 'tourAsk' : 'ask', id, value }).then(() => toast('입력했어요')));
