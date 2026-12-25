// VS 화면 특수 연출 — 세 프로그램(대회·파티·방송)의 overlay-vs.html 이 같이 씁니다.
//  공개 직후: 원등룰 강조 · 강제 리롤(3초 뒤 두 증강이 바뀜) · 모방(3초 뒤 빛나며 복사) · 잡기 면역 주사위 · 샹크스 버튼 룰렛 · 운명의 장난 캐릭터 룰렛
//  진행 중: 스핑크스(문제 내는 중 → 문제 공개 → 답 → 틀리면 증강이 깨져 사라짐), 공개 후 입력 진행 표시
const FX = (() => {
  const css = `
  #fx{position:absolute;inset:0;pointer-events:none;z-index:40}
  #fx .dim{position:absolute;inset:0;background:rgba(0,0,0,.72);opacity:0;transition:opacity .4s}#fx .dim.on{opacity:1}
  #fx .ttl{position:absolute;left:0;right:0;top:170px;text-align:center;font-family:'Black Han Sans',sans-serif;font-size:96px;color:#fff;text-shadow:0 0 30px rgba(255,80,80,.8),0 8px 0 #000;opacity:0;transform:scale(.6);transition:.35s cubic-bezier(.3,1.6,.5,1)}
  #fx .ttl.on{opacity:1;transform:scale(1)}#fx .sub{position:absolute;left:0;right:0;top:300px;text-align:center;font-size:40px;font-weight:900;color:#f2c14e;opacity:0;transition:.4s}#fx .sub.on{opacity:1}
  #fx .btns{position:absolute;left:50%;top:430px;transform:translateX(-50%);display:flex;gap:40px}
  #fx .bt{width:230px;height:230px;border-radius:50%;display:grid;place-items:center;font-family:'Black Han Sans',sans-serif;font-size:84px;color:#ddd;background:radial-gradient(circle at 35% 30%,#3a3f4e,#141720 70%);border:8px solid #2b3040;box-shadow:0 14px 0 #07080c;transition:transform .08s,box-shadow .08s,border-color .08s}
  #fx .bt.hl{border-color:#f2c14e;color:#fff;transform:translateY(-10px) scale(1.08);box-shadow:0 0 50px #f2c14e,0 24px 0 #07080c}
  #fx .bt.sealed{border-color:#ff3b4f;color:#fff;background:radial-gradient(circle at 35% 30%,#a3182b,#3a0710 70%);box-shadow:0 0 90px #ff3b4f,0 24px 0 #07080c;animation:fxPulse .5s 3}
  #fx .slash{position:absolute;width:420px;height:16px;background:linear-gradient(90deg,transparent,#fff,transparent);transform:rotate(-30deg) scaleX(0);transform-origin:center;top:530px;opacity:.95}
  #fx .slash.go{animation:fxSlash .35s ease-out forwards}
  #fx .dice{position:absolute;left:50%;top:400px;width:260px;height:260px;margin-left:-130px;border-radius:44px;background:linear-gradient(145deg,#fff,#d6dae4);box-shadow:0 20px 0 #8d93a3,0 0 60px rgba(255,255,255,.4);display:grid;place-items:center;font-family:'Black Han Sans',sans-serif;font-size:170px;color:#c4142b}
  #fx .dice.roll{animation:fxRoll .18s linear infinite}#fx .dice.land{animation:fxLand .5s cubic-bezier(.3,1.7,.5,1)}
  #fx .reel{position:absolute;left:50%;top:400px;width:900px;height:260px;margin-left:-450px;overflow:hidden;border-radius:26px;border:6px solid #f2c14e;background:#0b0d14;box-shadow:0 0 70px rgba(242,193,78,.5)}
  #fx .reel .strip{position:absolute;left:0;right:0;top:0}#fx .reel .it{height:260px;display:grid;place-items:center;font-family:'Black Han Sans',sans-serif;font-size:118px;color:#fff}
  #fx .reel::before,#fx .reel::after{content:'';position:absolute;left:0;right:0;height:70px;z-index:2}#fx .reel::before{top:0;background:linear-gradient(#0b0d14,transparent)}#fx .reel::after{bottom:0;background:linear-gradient(transparent,#0b0d14)}
  #fx .banner{position:absolute;left:50%;top:150px;transform:translateX(-50%);min-width:1100px;max-width:1700px;padding:26px 46px;border-radius:24px;background:rgba(8,9,14,.94);border:4px solid #f2c14e;text-align:center;opacity:0;transition:.4s}
  #fx .banner.on{opacity:1}#fx .banner .h{font-family:'Black Han Sans',sans-serif;font-size:58px;color:#f2c14e}#fx .banner .q{font-size:46px;font-weight:900;color:#fff;margin-top:10px;line-height:1.3}
  #fx .banner .ox{display:flex;justify-content:center;gap:60px;margin-top:20px;font-family:'Black Han Sans',sans-serif;font-size:120px}#fx .banner .ox span{width:180px;height:180px;border-radius:30px;display:grid;place-items:center;border:5px solid #333;color:#666}
  #fx .banner .ox span.pick{border-color:#fff;color:#fff;box-shadow:0 0 40px #fff}#fx .banner .ox span.right{border-color:#3be38a;color:#3be38a;box-shadow:0 0 50px #3be38a}#fx .banner .ox span.wrong{border-color:#ff3b4f;color:#ff3b4f;box-shadow:0 0 50px #ff3b4f}
  #fx .banner .r{font-family:'Black Han Sans',sans-serif;font-size:64px;margin-top:14px}
  /* 원등룰: 라운드 등 다섯 개가 하나씩 꺼지고 마지막 하나만 남음 */
  #fx .one{position:absolute;inset:0;opacity:0;transition:opacity .35s}#fx .one.on{opacity:1}#fx .one .bk{position:absolute;inset:0;background:#050609;opacity:.93}
  #fx .one .lps{position:absolute;left:0;right:0;top:400px;display:flex;justify-content:center;gap:56px}
  #fx .one .lp{width:170px;height:170px;box-sizing:border-box;border-radius:50%;border:8px solid #4a3a22;background:radial-gradient(circle at 42% 36%,#fff6d8,#ffb52e 45%,#d96a00);box-shadow:0 0 70px rgba(255,160,30,.65)}
  #fx .one .lp.off{background:#14120f;box-shadow:none;border-color:#2a251d}#fx .one .lp.gone{opacity:0;transition:opacity .35s}
  #fx .one .lp.last{transform:translate(452px,-120px) scale(1.7);transition:transform .65s cubic-bezier(.3,0,.2,1)}
  #fx .one .tx{position:absolute;left:0;right:0;top:505px;text-align:center;opacity:0;transform:scale(1.25)}#fx .one .tx.on{opacity:1;transform:none;transition:transform .22s ease-out,opacity .12s}
  #fx .one .t{font-family:'Black Han Sans',sans-serif;font-size:200px;color:#fff;text-shadow:0 0 40px #ffb02e,0 0 120px #ff6a00,0 10px 0 #5a2c00}#fx .one .s{font-size:54px;font-weight:900;color:#ffe08a;text-align:center;margin-top:-30px;text-shadow:0 4px 12px #000}
  .slot.fx-glow{animation:fxGlow 1s ease-in-out infinite alternate}.slot.fx-spin .front{animation:fxSpin .8s ease-in-out}
  .slot.fx-oneround{animation:fxGold 1.2s ease-in-out infinite alternate}
  .slot.fx-crack .front{animation:fxCrack 1.6s forwards}.slot.fx-crack::after{content:'';position:absolute;inset:0;background:repeating-linear-gradient(115deg,transparent 0 60px,rgba(255,255,255,.9) 60px 63px,transparent 63px 140px),repeating-linear-gradient(25deg,transparent 0 90px,rgba(255,255,255,.7) 90px 92px,transparent 92px 170px);mix-blend-mode:screen;animation:fxCrackLines 1.6s forwards;border-radius:22px}
  /* 모방 불가: 모방 카드가 깨졌다가 조각이 다시 붙어 돌아옴 (카드는 그대로 남음) */
  .slot.fx-reform .front{animation:fxReform .9s cubic-bezier(.2,1.3,.5,1)}
  .slot.fx-mighty{animation:fxMighty .7s ease-in-out infinite alternate}
  #fx .banner.deny{border-color:#ff3b4f;box-shadow:0 0 60px rgba(255,59,79,.55)}#fx .banner.deny .h{color:#ff5d6f}#fx .banner.deny b{color:#f2c14e}
  @keyframes fxReform{0%{transform:translateY(120px) rotate(-6deg) scale(.8);opacity:0;filter:brightness(3)}100%{transform:none;opacity:1;filter:none}}
  @keyframes fxMighty{from{filter:drop-shadow(0 0 12px #b57cff)}to{filter:drop-shadow(0 0 70px #b57cff) brightness(1.35)}}
  @keyframes fxPulse{50%{transform:scale(1.15)}}@keyframes fxSlash{0%{transform:rotate(-30deg) scaleX(0)}100%{transform:rotate(-30deg) scaleX(1.4);opacity:0}}
  @keyframes fxRoll{0%{transform:rotate(0) scale(1)}50%{transform:rotate(180deg) scale(.88)}100%{transform:rotate(360deg) scale(1)}}@keyframes fxLand{0%{transform:scale(1.6) rotate(-20deg)}100%{transform:scale(1) rotate(0)}}
  
  @keyframes fxGlow{from{filter:drop-shadow(0 0 0 #fff)}to{filter:drop-shadow(0 0 40px #fff) brightness(1.4)}}@keyframes fxGold{from{filter:drop-shadow(0 0 10px #ffb02e)}to{filter:drop-shadow(0 0 60px #ffb02e) brightness(1.25)}}
  @keyframes fxSpin{0%{transform:rotateY(0)}50%{transform:rotateY(90deg) scale(1.1);filter:brightness(3)}100%{transform:rotateY(0)}}
  @keyframes fxCrack{0%{filter:none}35%{filter:brightness(1.6) saturate(0)}70%{transform:translateY(0) rotate(0);opacity:1}100%{transform:translateY(260px) rotate(9deg);opacity:0}}@keyframes fxCrackLines{0%{opacity:0}30%{opacity:1}70%{opacity:1}100%{opacity:0}}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const layer = document.createElement('div'); layer.id = 'fx'; (document.getElementById('root') || document.body).appendChild(layer);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const snd = (n, d) => { try { SFX.play(n, d); } catch {} };
  const el = (cls, html) => { const d = document.createElement('div'); d.className = cls; if (html !== undefined) d.innerHTML = html; layer.appendChild(d); return d; };
  const clear = () => { layer.innerHTML = ''; };
  const slot = s => document.querySelector(`#${s} .slot`);
  const other = s => (s === 'p1' ? 'p2' : 'p1');
  let api = null, played = {}, showEff = true;
  const CHAR_NAMES = ["알리사", "아스카", "아주세나", "브라이언", "클라우디오", "데빌 진", "드라구노프", "펭", "화랑", "잭-8", "진", "준", "카즈야", "킹", "쿠마", "라스", "로우", "리", "레오", "리로이", "리리", "니나", "팬더", "폴", "레이븐", "레이나", "샤힌", "스티브", "빅터", "샤오유", "요시미츠", "자피나", "에디", "리디아", "헤이하치", "클라이브", "안나", "파쿰람", "아머킹", "미아리 조", "쿠니미츠", "밥", "로저 주니어"];   // 운명의 장난 룰렛용 (config/characters.json)

  // 카드 앞면 다시 그리기 (fill 과 같은 모양)
  function setFront(s, c) {
    const sl = slot(s); if (!sl) return; const f = sl.querySelector('.front');
    f.className = 'cardx front' + (c ? '' : ' none'); f.style.setProperty('--tc', c ? c.color : '#555'); sl.style.setProperty('--tc', c ? c.color : '#555');
    sl.classList.toggle('t-prism', !!c && c.tier === 'prism');
    const sz = c && c.name.length > 13 ? 'xlong' : c && c.name.length > 9 ? 'long' : '';
    f.innerHTML = c ? `<div class="tier">${E(c.tierName)}<span>${E(c.timing)}</span></div><div class="name ${sz}">${E(c.name)}</div>${showEff ? `<div class="eff">${E(c.effect)}</div>` : ''}` : `<div class="tier">증강 없음</div><div class="name">—</div>`;
  }
  // 공개 전에 바꿔 둘 앞면 (강제 리롤 전 카드, 모방 카드)
  function preReveal(v) {
    const m = v.match, ex = m.extras || {};
    showEff = !v.overlay || v.overlay.showEffect !== false;
    if (v.overlay && v.overlay.replayAt && Date.now() - v.overlay.replayAt < 15000) forceFresh = true;   // 다시 재생(📺 늦게 올림 포함)이면 공개 전 앞면부터 다시
    if (!fresh(m)) return;
    if (ex.forceReroll && ex.forceReroll.before) for (const s of ['p1', 'p2']) setFront(s, ex.forceReroll.before[s]);
    for (const s of ['p1', 'p2']) { const mm = ex['mimic_' + s]; if (mm && mm.from) setFront(s, mm.from); }
  }
  // 경기 화면을 새로 열었을 때 지난 연출을 다시 틀지 않음 (공개 25초 안이거나 다시 재생일 때만)
  let forceFresh = false;
  const fresh = m => forceFresh || (m.revealedAt && Date.now() - m.revealedAt < 25000);

  async function oneRound(m) {
    const s = ['p1', 'p2'].find(x => m[x].card && m[x].card.id === 'one-round'); if (!s) return;
    const o = el('one', `<div class="bk"></div><div class="lps">${'<div class="lp"></div>'.repeat(5)}</div><div class="tx"><div class="t">⚡ 원등룰 ⚡</div><div class="s">${E(m[s].name)} — 맨 첫 라운드를 이기면 대진 승리!</div></div>`);
    const lp = o.querySelectorAll('.lp'); void o.offsetWidth; o.classList.add('on'); await wait(1100);
    for (const i of [4, 3, 2, 1]) { lp[i].classList.add('off'); snd('lampOff'); await wait(i === 2 ? 620 : 420); }   // 오른쪽부터 하나씩 꺼짐
    await wait(500); snd('lampOne'); for (const i of [1, 2, 3, 4]) lp[i].classList.add('gone');
    lp[0].classList.add('last'); await wait(650);   // 남은 하나가 가운데로
    snd('slam'); api.hit(); o.querySelector('.tx').classList.add('on');
    slot(s) && slot(s).classList.add('fx-oneround');
    await wait(3000); o.classList.remove('on'); await wait(350); o.remove();
  }
  async function forceReroll(m) {
    const ex = m.extras; if (!ex.forceReroll) return;
    await wait(3000);
    for (const s of ['p1', 'p2']) slot(s).classList.add('fx-glow');
    snd('charge'); await wait(900);
    for (const s of ['p1', 'p2']) { slot(s).classList.remove('fx-glow'); slot(s).classList.add('fx-spin'); }
    snd('flip'); await wait(400);
    for (const s of ['p1', 'p2']) setFront(s, m[s].card);
    snd('impact'); api.hit(); snd(SFX.tierSound(m.p1.card), 0.1); snd(SFX.tierSound(m.p2.card), 0.3);
    await wait(500); for (const s of ['p1', 'p2']) slot(s).classList.remove('fx-spin');
    api.toast('🔀 강제 리롤', `${m.p1.card ? m.p1.card.name : '없음'}  ·  ${m.p2.card ? m.p2.card.name : '없음'}`);
    await wait(1200);
  }
  // 모방할 수 없는 카드 (engine.js 의 limited 카드와 같음: 대회에 1장뿐)
  const NO_MIMIC = ['stand-user', 'one-round'];
  async function mimicDenied(m, s) {
    const t = other(s), c = m[t].card;
    await wait(3000);   // 복사할 때와 같은 뜸 — 될 것처럼 빛나고 돌다가 튕겨 깨짐
    slot(s).classList.add('fx-glow'); snd('shine'); await wait(1000);
    slot(t).classList.add('fx-mighty'); snd('charge'); await wait(500);
    slot(s).classList.remove('fx-glow'); slot(s).classList.add('fx-crack'); snd('impact'); api.hit();
    const b = el('banner deny', `<div class="h">🚫 모방 불가!</div><div class="q"><b>${E(c.name)}</b> — 이 증강은 너무 강해서 모방이 불가합니다!</div>`);
    void b.offsetWidth; b.classList.add('on'); snd('slam', 0.15);
    await wait(1600);
    slot(s).classList.remove('fx-crack'); slot(s).classList.add('fx-reform'); snd('popDown'); await wait(900);   // 모방 카드는 사라지지 않고 돌아옴
    slot(s).classList.remove('fx-reform'); await wait(1900);
    slot(t).classList.remove('fx-mighty'); b.remove();
  }
  async function mimic(m) {
    const ex = m.extras;
    for (const s of ['p1', 'p2']) {
      const mm = ex['mimic_' + s]; if (!mm) continue;
      if (mm.none && m[other(s)].card && NO_MIMIC.includes(m[other(s)].card.id)) { await mimicDenied(m, s); continue; }
      if (!mm.to) continue;
      await wait(3000);
      slot(s).classList.add('fx-glow'); snd('shine'); await wait(1000);
      slot(s).classList.remove('fx-glow'); slot(s).classList.add('fx-spin'); snd('flip'); await wait(400);
      setFront(s, m[s].card || mm.to); snd('impact'); api.hit();
      await wait(500); slot(s).classList.remove('fx-spin');
      api.toast('🪞 모방', `${m[s].name} → ${mm.to.name} 복사`);
      await wait(1000);
    }
  }
  const GAP = 1500;
  let pendingGap = false;   // 앞 연출이 끝났으면 다음 연출 시작 전에 GAP 만큼 쉼
  async function step(fn) {
    const t0 = Date.now(); let ran = false;
    if (pendingGap) { await wait(GAP); pendingGap = false; }   // 쉼은 한 번만 (다음 단계가 비어 있어도 1.5초면 끝)
    await fn(); ran = Date.now() - t0 > 80;
    if (ran) pendingGap = true;
  }
  async function diceSide(m, s) { const d = (m.extras || {})['dice_' + s]; if (!d) return; if (d.kind === 'button') await shanks(m, s, d); else await roundDice(m, s, d); }
  async function dice(m) {
    const ex = m.extras;
    for (const s of ['p1', 'p2']) {
      const d = ex['dice_' + s]; if (!d) continue;
      if (d.kind === 'button') await shanks(m, s, d); else await roundDice(m, s, d);
    }
  }
  async function roundDice(m, s, d) {
    const dim = el('dim'), t = el('ttl', '🎲 잡기 면역'), sub = el('sub', `${E(m[other(s)].name)}이(가) 잡기를 못 쓰는 라운드는...`);
    const dc = el('dice roll', '1');
    void dim.offsetWidth; dim.classList.add('on'); t.classList.add('on'); sub.classList.add('on');
    const n = d.sides || 5; let k = 0;
    const end = Date.now() + 2600;
    while (Date.now() < end) { k = (k % n) + 1; dc.textContent = k; snd('dice'); await wait(110 + Math.max(0, 2600 - (end - Date.now())) / 18); }
    dc.classList.remove('roll'); dc.textContent = d.label; void dc.offsetWidth; dc.classList.add('land'); snd('slam'); api.hit();
    sub.innerHTML = `<b style="color:#fff;font-size:56px">${E(d.label)}라운드</b> 동안 ${E(m[other(s)].name)} 잡기 금지!`;
    await wait(2300); clear();
  }
  async function shanks(m, s, d) {
    const labels = d.labels || ['LP', 'RP', 'LK', 'RK'];
    const dim = el('dim'), t = el('ttl', '✂ 샹크스!! 팔이!!!'), sub = el('sub', `${E(m[other(s)].name)}의 어떤 버튼이 봉인될까...`);
    const row = el('btns', labels.map(l => `<div class="bt">${E(l)}</div>`).join(''));
    void dim.offsetWidth; dim.classList.add('on'); t.classList.add('on'); snd('charge'); await wait(500); sub.classList.add('on'); await wait(600);
    const bts = [...row.children], target = Math.max(0, labels.indexOf(d.label));
    // 빠르게 돌다가 점점 느려짐 (약 6초). 마지막엔 한 칸 지나쳤다 되돌아오는 척
    const steps = 30 + target; let i = 0;
    for (let k = 0; k <= steps; k++) {
      bts.forEach(b => b.classList.remove('hl')); i = k % 4; bts[i].classList.add('hl'); snd('pop');
      const p = k / steps; await wait(60 + Math.pow(p, 3) * 420);
    }
    await wait(500);
    bts.forEach(b => b.classList.remove('hl')); bts[target].classList.add('sealed');
    const sl = el('slash'); sl.style.left = (bts[target].getBoundingClientRect().left - 95) + 'px';
    void sl.offsetWidth; sl.classList.add('go'); snd('slam'); api.hit(); await wait(200); snd('impact'); api.hit();
    sub.innerHTML = `<b style="color:#ff5d6f;font-size:60px">${E(d.label)}</b> 버튼 봉인! — 이번 대진 동안 ${E(m[other(s)].name)} 사용 금지`;
    await wait(2800); clear();
  }
  async function fateRoulette(m, names) {
    const ex = m.extras, mc = ex.mirrorChar; if (!mc || !mc.roulette) return;
    await roulette(names, '🎲 운명의 장난', mc.game > 1 ? `${mc.game}번째 게임 — 양쪽이 쓸 캐릭터는...` : '양쪽이 쓸 캐릭터는...', mc.name, '미러전!');
  }
  // 도박사 · 모쿠진: 카드 주인이 이번 게임에 쓸 캐릭터
  async function selfRoulette(m, s, names) {
    const r = (m.extras || {})['rand_' + s]; if (!r || r.blocked) return;
    await roulette(names, `🎲 ${r.cardName}`, `${m[s].name}의 ${r.game > 1 ? r.game + '번째 ' : '이번 '}게임 캐릭터는...`, r.name, '');
  }
  async function roulette(names, title, subText, pick, tail) {
    const mc = { name: pick };
    const dim = el('dim'), t = el('ttl', title), sub = el('sub', subText);
    const pool = (names && names.length ? names : [mc.name]).filter(n => n !== mc.name);
    const list = []; for (let i = 0; i < 34; i++) list.push(pool[Math.floor(Math.random() * pool.length)] || mc.name); list.push(mc.name);
    const reel = el('reel', `<div class="strip">${list.map(n => `<div class="it">${E(n)}</div>`).join('')}</div>`);
    void dim.offsetWidth; dim.classList.add('on'); t.classList.add('on'); sub.classList.add('on'); snd('charge');
    const strip = reel.querySelector('.strip'); const H = 260, total = (list.length - 1) * H;
    const dur = 4800, t0 = performance.now(); let lastIdx = -1;
    await new Promise(res => {
      const step = now => {
        const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 4);
        const y = e * total; strip.style.transform = `translateY(${-y}px)`;
        const idx = Math.round(y / H); if (idx !== lastIdx) { lastIdx = idx; snd('pop'); }
        if (p < 1) requestAnimationFrame(step); else res();
      };
      requestAnimationFrame(step);
    });
    snd('slam'); api.hit(); reel.style.borderColor = '#fff'; reel.style.boxShadow = '0 0 90px #fff';
    sub.innerHTML = `<b style="color:#fff;font-size:56px">${E(mc.name)}</b> ${tail || ''}`;
    await wait(2400); clear();
  }
  // 공개 직후 연출 (순서대로)
  async function afterReveal(v, a, { replay } = {}) {
    api = a; const m = v.match; if (!m) return;
    forceFresh = !!replay;
    if (!fresh(m)) return;
    const key = m.id + ':' + (m.revealedAt || 0) + ':' + (replay || 0); if (played[key]) return; played[key] = 1;
    // 연출이 겹치지 않게: 앞 연출이 실제로 나왔으면 다음 연출 전에 1.5초 쉼 (강제 리롤·모방의 3초 대기는 그대로)
    await step(() => oneRound(m));
    await step(() => forceReroll(m));
    await step(() => mimic(m));
    for (const s of ['p1', 'p2']) await step(() => diceSide(m, s));
    await step(() => fateRoulette(m, CHAR_NAMES));
    for (const s of ['p1', 'p2']) await step(() => selfRoulette(m, s, CHAR_NAMES));
    rollSeen(m);
    // 공개 순간 정해진 안내 (그리고 아무 일도 없었다 · 너 입양 빈 더미)
    for (const s of ['p1', 'p2']) {
      const n = m.extras['nothing_' + s];
      if (n) await step(async () => { a.toast('😶 그리고 아무 일도 없었다', n.none ? '네, 정말 아무 일도 없었네요' : `${n.nullified} 무효 — 평범한 게임`); snd('shine'); await wait(2600); });
      if (m.extras['adoptEmpty_' + s]) await step(async () => { a.toast('📭 너 입양', `${m[s].name} — 가져올 수 있는 증강이 없습니다`); snd('popDown'); await wait(2600); });
    }
    forceFresh = false; pendingGap = false;
  }
  // 진행 중 이벤트 (스핑크스)
  let seen = {}, sphinxBanner = null;
  // 점수가 바뀌어 새 게임 캐릭터를 다시 뽑으면 룰렛을 다시 보여 줌
  let rolls = {};
  const rollKeys = m => { const ex = m.extras || {}; return { mirror: ex.mirrorChar && ex.mirrorChar.roulette ? ex.mirrorChar.t : null, p1: ex.rand_p1 && !ex.rand_p1.blocked ? ex.rand_p1.t : null, p2: ex.rand_p2 && !ex.rand_p2.blocked ? ex.rand_p2.t : null }; };
  function rollSeen(m) { rolls[m.id] = rollKeys(m); }
  async function update(v, a) {
    api = a; const m = v.match; if (!m) { seen = {}; return; }
    const ex = m.extras || {}, asks = m.asks || [];
    if (rolls[m.id]) {
      const now = rollKeys(m), was = rolls[m.id]; rolls[m.id] = now;
      if (now.mirror && now.mirror !== was.mirror) await step(() => fateRoulette(m, CHAR_NAMES));
      for (const s of ['p1', 'p2']) if (now[s] && now[s] !== was[s]) await step(() => selfRoulette(m, s, CHAR_NAMES));
      pendingGap = false;
    } else rolls[m.id] = rollKeys(m);
    for (const s of ['p1', 'p2']) {
      const sp = ex['sphinx_' + s], key = 'sphinx_' + s + ':' + m.id;
      const qOpen = asks.some(x => x.kind === 'sphinxQ' && x.holder === s);
      if (qOpen && !sp) { showSphinx(`<div class="h">🦁 스핑크스가 문제를 내고 있습니다...</div><div class="q" style="color:#9aa3b2">${E(m[s].name)}이(가) OX 문제를 만드는 중</div>`); continue; }
      if (!sp) continue;
      if (sp.stage === 'answer') { showSphinx(`<div class="h">🦁 스핑크스의 문제</div><div class="q">Q. ${E(sp.q)}</div><div class="ox"><span>O</span><span>X</span></div><div class="q" style="font-size:30px;color:#9aa3b2">${E(m[other(s)].name)}의 대답을 기다리는 중...</div>`); continue; }
      if (sp.stage === 'done' && seen[key] !== sp.t) {
        const first = seen[key] === undefined && !(Date.now() - sp.t < 15000); seen[key] = sp.t;
        if (first) { hideSphinx(); continue; }
        await sphinxResult(m, s, sp);
      }
    }
    if (!['p1', 'p2'].some(s => (asks.some(x => x.kind === 'sphinxQ' && x.holder === s) && !ex['sphinx_' + s]) || (ex['sphinx_' + s] && ex['sphinx_' + s].stage === 'answer'))) { if (sphinxBanner && !sphinxBanner.dataset.busy) hideSphinx(); }
  }
  function showSphinx(html) {
    if (!sphinxBanner) { sphinxBanner = el('banner'); void sphinxBanner.offsetWidth; snd('shine'); }
    if (sphinxBanner.dataset.html !== html) { sphinxBanner.innerHTML = html; sphinxBanner.dataset.html = html; }
    sphinxBanner.classList.add('on');
  }
  function hideSphinx() { if (sphinxBanner) { sphinxBanner.remove(); sphinxBanner = null; } }
  async function sphinxResult(m, s, sp) {
    const t = other(s);
    if (!sp.correct && sp.removedCard) setFront(t, sp.removedCard);   // 깨지는 연출 전까지는 원래 카드를 보여 줌
    showSphinx(`<div class="h">🦁 스핑크스의 문제</div><div class="q">Q. ${E(sp.q)}</div><div class="ox"><span class="${sp.reply === 'O' ? 'pick' : ''}">O</span><span class="${sp.reply === 'X' ? 'pick' : ''}">X</span></div><div class="q" style="font-size:34px">${E(m[t].name)}의 대답: <b>${E(sp.reply)}</b></div>`);
    sphinxBanner.dataset.busy = '1'; snd('pop'); await wait(1800);
    snd('charge'); await wait(900);
    const ox = sphinxBanner.querySelectorAll('.ox span');
    ox.forEach(x => x.className = ''); ox[sp.answer === 'O' ? 0 : 1].className = sp.correct ? 'right' : 'right'; if (!sp.correct) ox[sp.reply === 'O' ? 0 : 1].className = 'wrong';
    sphinxBanner.insertAdjacentHTML('beforeend', `<div class="r" style="color:${sp.correct ? '#3be38a' : '#ff3b4f'}">${sp.correct ? '정답! 스핑크스 실패' : '땡! 오답 — 증강 제거!'}</div>`);
    snd(sp.correct ? 'shine' : 'slam'); api.hit();
    await wait(1800);
    if (!sp.correct) {
      const sl = slot(t);
      delete sphinxBanner.dataset.busy; hideSphinx();   // 카드가 보이게 문제 창을 내림
      sl && sl.classList.add('fx-crack'); snd('impact'); api.hit(); await wait(1700);
      sl && sl.classList.remove('fx-crack'); setFront(t, null);
      api.toast('🦁 스핑크스', `${m[t].name}의 ${sp.removed || '증강'} 제거`);
    }
    await wait(800); if (sphinxBanner) { delete sphinxBanner.dataset.busy; hideSphinx(); }
  }
  function reset() { clear(); sphinxBanner = null; seen = {}; }
  return { preReveal, afterReveal, update, reset, setFront };
})();
