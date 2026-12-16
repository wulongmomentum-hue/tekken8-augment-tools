// 휴식 화면 · 선물 뽑기 화면 (ADR 0015) — overlay-vs.html 위에 덮어 씌우는 화면
// 운영 화면 "☕ 휴식 · 기프티콘 이벤트"에서 켜면 VS 화면 소스가 그대로 바뀌고, 끄면 원래 화면으로 돌아옵니다.
//  - 휴식 화면(rest): 전체 화면. 제목 · 남은 시간 · 안내 · 다음 경기 · 기프티콘 지급 안내
//  - 선물 뽑기 화면(gift): 가운데는 투명(OBS에서 이 소스 아래에 둔 PlaySquad 화면이 보임), 위쪽에 제목 + 타이머만
//    추첨이 끝나면 아래쪽에 "받는 법" 띠(받기 주소 + QR)를 올릴 수 있음
// 휴식 화면만 따로 쓰고 싶으면 OBS에 overlay-vs.html?only=break 를 넣으세요 (휴식이 아닐 때는 투명).
(() => {
  const Q = new URLSearchParams(location.search);
  const st = document.createElement('style');
  st.textContent = `
  #brk{position:absolute;inset:0;z-index:80;opacity:0;pointer-events:none;transition:opacity .6s;font-family:'Noto Sans KR','Malgun Gothic',sans-serif;color:#fff;overflow:hidden}
  #brk.on{opacity:1}
  /* 휴식 화면 */
  #brk .rest{position:absolute;inset:0;transition:opacity .5s;
    background:radial-gradient(ellipse at 30% 20%,#3a1420 0%,transparent 55%),radial-gradient(ellipse at 75% 80%,#13265a 0%,transparent 55%),#07080c}
  #brk .rest::before{content:'';position:absolute;inset:-20%;background:repeating-linear-gradient(105deg,transparent 0 60px,rgba(255,255,255,.03) 60px 62px);animation:brkLines 6s linear infinite}
  @keyframes brkLines{to{transform:translateX(124px)}}
  #brk .tour{position:absolute;left:0;right:0;top:70px;text-align:center;font-size:30px;font-weight:900;letter-spacing:8px;color:#f2c14e}
  #brk .ttl{position:absolute;left:0;right:0;top:118px;text-align:center;font-family:'Black Han Sans',sans-serif;font-size:120px;line-height:1.1;text-shadow:0 8px 30px #000}
  #brk .clock{position:absolute;left:0;right:0;top:270px;text-align:center;font-family:'Black Han Sans',sans-serif;font-size:200px;line-height:1;letter-spacing:6px;text-shadow:0 0 60px rgba(242,193,78,.45),0 10px 0 #000;font-variant-numeric:tabular-nums}
  #brk .clock.soon{font-size:110px;top:320px;color:#f2c14e;animation:brkPulse 1.2s ease-in-out infinite}
  @keyframes brkPulse{50%{opacity:.55}}
  #brk .msg{position:absolute;left:0;right:0;top:500px;text-align:center;font-size:36px;font-weight:700;color:#d7dbe6}
  #brk .next{position:absolute;left:50%;top:575px;transform:translateX(-50%);display:flex;align-items:center;gap:26px;padding:18px 40px;border-radius:20px;background:rgba(8,10,14,.8);border:2px solid #2b3040;white-space:nowrap}
  #brk .next .lb{font-size:24px;font-weight:900;color:#9aa3b2;letter-spacing:3px}
  #brk .next .n{font-family:'Black Han Sans',sans-serif;font-size:52px}#brk .next .r{color:#c3283d}#brk .next .b{color:#5b8cff}#brk .next .x{font-family:'Black Han Sans',sans-serif;font-size:40px;color:#f2c14e}
  /* 기프티콘 지급 안내 */
  #brk .ev{position:absolute;left:50%;bottom:70px;transform:translateX(-50%);width:1500px;border-radius:28px;padding:28px 44px;box-sizing:border-box;display:none;
    background:linear-gradient(135deg,rgba(242,193,78,.16),rgba(8,10,14,.92) 45%);border:3px solid #f2c14e;box-shadow:0 0 60px rgba(242,193,78,.25)}
  #brk.ev-on .ev{display:flex;gap:40px;align-items:center}
  #brk.ev-on .next{top:545px}#brk.ev-on .msg{top:480px;font-size:32px}#brk.ev-on .clock{top:255px;font-size:180px}#brk.ev-on .clock.soon{top:300px;font-size:100px}
  #brk .ev .l{flex:0 0 auto;max-width:560px}
  #brk .ev h3{margin:0;font-family:'Black Han Sans',sans-serif;font-weight:400;font-size:52px;color:#f2c14e}
  #brk .ev .prize{font-size:36px;font-weight:900;margin-top:10px}
  #brk .ev .how{flex:1;font-size:30px;line-height:1.45;color:#e6e9f0;white-space:pre-line;border-left:3px solid rgba(242,193,78,.4);padding-left:36px}
  /* 선물 뽑기 화면: 위쪽 띠만 */
  #brk .gbar{position:absolute;left:50%;top:28px;transform:translate(-50%,-160%);transition:transform .5s cubic-bezier(.3,1.3,.5,1);display:flex;align-items:center;gap:30px;padding:12px 40px;border-radius:20px;white-space:nowrap;
    background:linear-gradient(90deg,rgba(195,40,61,.92),rgba(12,14,20,.95) 30%,rgba(12,14,20,.95) 70%,rgba(43,82,190,.92));border:3px solid #f2c14e;box-shadow:0 8px 30px rgba(0,0,0,.6)}
  #brk .gbar .t{font-family:'Black Han Sans',sans-serif;font-size:48px}
  #brk .gbar .c{font-family:'Black Han Sans',sans-serif;font-size:64px;color:#f2c14e;font-variant-numeric:tabular-nums;min-width:190px;text-align:center}
  #brk .gbar .c.soon{font-size:36px;min-width:0;animation:brkPulse 1.2s ease-in-out infinite}
  /* 선물 뽑기 화면 아래: 당첨자 받는 법 (주소 + QR) */
  #brk .claim{position:absolute;left:50%;bottom:36px;transform:translate(-50%,140%);transition:transform .55s cubic-bezier(.3,1.25,.5,1);display:flex;align-items:center;gap:36px;width:1500px;box-sizing:border-box;padding:22px 40px 22px 22px;border-radius:26px;
    background:linear-gradient(100deg,rgba(242,193,78,.2),rgba(10,12,18,.95) 30%);border:3px solid #f2c14e;box-shadow:0 0 50px rgba(242,193,78,.3),0 10px 30px rgba(0,0,0,.6)}
  #brk .claim .qr{flex:0 0 196px;height:196px;border-radius:14px;overflow:hidden;background:#fff}
  #brk .claim .qr svg{display:block;width:100%;height:100%}
  #brk .claim .tx{flex:1;min-width:0}
  #brk .claim .h{font-family:'Black Han Sans',sans-serif;font-size:44px;color:#f2c14e;line-height:1.1}
  #brk .claim .st{font-size:28px;font-weight:700;margin-top:10px;color:#e6e9f0;white-space:pre}
  #brk .claim .u{font-family:'Black Han Sans',sans-serif;font-size:64px;line-height:1.35;margin-top:0;padding-bottom:2px;letter-spacing:1px;color:#fff;text-shadow:0 0 24px rgba(242,193,78,.5);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #brk .claim .nt{font-size:22px;color:#9aa3b2;margin-top:4px}
  #brk.gift.claim-on .claim{transform:translate(-50%,0)}
  #brk.gift .rest{opacity:0}
  #brk.gift .gbar{transform:translate(-50%,0)}
  body.brk-only #root,body.brk-only #ig,body.brk-only #fx,body.brk-gift #root,body.brk-gift #ig,body.brk-gift #fx{display:none!important}
  body.brk-gift,html:has(body.brk-gift){background:transparent!important}`;
  document.head.appendChild(st);
  if (Q.get('only') === 'break') document.body.classList.add('brk-only');
  const el = document.createElement('div'); el.id = 'brk';
  el.innerHTML = `<div class="rest"><div class="tour"></div><div class="ttl"></div><div class="clock"></div><div class="msg"></div><div class="next"></div>
    <div class="ev"><div class="l"><h3></h3><div class="prize"></div></div><div class="how"></div></div></div>
    <div class="gbar"><span class="t"></span><span class="c"></span></div>
    <div class="claim"><div class="qr"></div><div class="tx"><div class="h">🎁 당첨자 선물 받는 법</div><div class="st"></div><div class="u"></div><div class="nt"></div></div></div>`;
  document.body.appendChild(el);
  const $ = s => el.querySelector(s);
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let B = null, qrFor = null;

  function tick() {
    if (!B || !B.on) return;
    const c = $('.clock'), g = $('.gbar .c');
    if (!B.until) { c.textContent = g.textContent = ''; c.className = 'clock'; g.className = 'c'; g.style.display = 'none'; return; }
    g.style.display = '';
    const left = Math.max(0, Math.round((B.until - Date.now()) / 1000));
    if (left <= 0) { c.textContent = '곧 경기가 시작됩니다'; c.className = 'clock soon'; g.textContent = '곧 경기 시작'; g.className = 'c soon'; return; }
    c.className = 'clock'; g.className = 'c';
    c.textContent = g.textContent = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
  }
  setInterval(tick, 250);

  function update(v) {
    B = v.breakInfo || null;
    const on = !!(B && B.on);
    el.classList.toggle('on', on);
    if (!B) return;
    const ev = B.event || {};
    el.classList.toggle('gift', B.mode === 'gift');
    document.body.classList.toggle('brk-gift', on && B.mode === 'gift');   // VS · 게임 중 화면도 숨겨서 아래 PlaySquad 화면이 보이게
    el.classList.toggle('ev-on', !!ev.on);
    $('.tour').textContent = v.tournament || '';
    $('.ttl').textContent = $('.gbar .t').textContent = B.title || '휴식 시간';
    $('.msg').textContent = B.msg || '';
    const n = B.next;
    $('.next').style.display = n ? '' : 'none';
    if (n) $('.next').innerHTML = `<span class="lb">다음 경기${n.round ? ' · ' + E(n.round) : ''}</span><span class="n r">${E(n.p1)}</span><span class="x">VS</span><span class="n b">${E(n.p2)}</span>`;
    $('.ev h3').textContent = ev.title || '🎁 기프티콘 이벤트';
    $('.ev .prize').textContent = ev.prize ? `🎁 ${ev.prize}` : '';
    $('.ev .how').textContent = ev.how || '';
    // 받는 법 띠: 선물 뽑기 화면에서만, 주소가 있을 때
    el.classList.toggle('claim-on', !!(ev.claimOn && ev.claimUrl));
    if (ev.claimUrl && ev.claimUrl !== qrFor) { try { $('.claim .qr').innerHTML = QR.svg(ev.claimUrl); } catch { $('.claim .qr').innerHTML = ''; } qrFor = ev.claimUrl; }
    $('.claim .u').textContent = (ev.claimUrl || '').replace(/^https?:\/\//i, '').replace(/\/$/, '');
    $('.claim .st').textContent = ev.claimSteps || '';
    $('.claim .nt').textContent = ev.claimNote || '';
    tick();
  }
  poll('/api/overlay/poll', update, () => {});
})();
