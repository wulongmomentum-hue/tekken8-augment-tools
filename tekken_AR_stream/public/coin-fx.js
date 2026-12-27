// 운명의 화살 — 동전 튕기기 연출 (오버레이 공용)
// 엄지로 튕기는 "팅" → 빙글빙글 솟구쳤다 떨어짐 → 땡그랑 착지 · 흔들림 → 앞/뒤 공개 → 승자 안내
// 이미지 · 소리 파일 없이 CSS 3D + Web Audio(sfx.js)로만 만든다. 동전 디자인은 이 대회용 자체 디자인.
// 사용: CoinFX.play({ result: '앞' | '뒤', title, sub, winner })
const CoinFX = (() => {
  let root = null, timer = null;
  const css = `
  #coinfx { position: fixed; inset: 0; z-index: 50; pointer-events: none; opacity: 0; transition: opacity .3s; font-family: "Black Han Sans", "Pretendard", "Malgun Gothic", sans-serif; }
  #coinfx.on { opacity: 1; }
  #coinfx .cf-dim { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 55%, rgba(10,8,2,.55), rgba(0,0,0,.82)); }
  #coinfx .cf-title { position: absolute; top: 46px; left: 0; right: 0; text-align: center; font-size: 58px; color: #f2c14e; letter-spacing: 4px; text-shadow: 0 4px 18px rgba(0,0,0,.8); }
  #coinfx .cf-sub { position: absolute; top: 122px; left: 0; right: 0; text-align: center; font-size: 36px; color: #fff; opacity: .9; text-shadow: 0 3px 12px rgba(0,0,0,.8); }
  #coinfx .cf-stage { position: absolute; left: 50%; top: 50%; width: 0; height: 0; perspective: 1300px; }
  #coinfx .cf-shadow { position: absolute; left: -120px; top: 330px; width: 240px; height: 46px; border-radius: 50%; background: radial-gradient(ellipse, rgba(0,0,0,.65), transparent 70%); }
  #coinfx .cf-fly { position: absolute; left: -130px; top: -130px; width: 260px; height: 260px; transform-style: preserve-3d; }
  #coinfx .cf-coin { position: absolute; inset: 0; transform-style: preserve-3d; }
  #coinfx .cf-edge { position: absolute; inset: 0; border-radius: 50%; background: linear-gradient(90deg, #6e4f0c, #c9971f 30%, #8a6512 60%, #5c420a); }
  #coinfx .cf-face { position: absolute; inset: 0; border-radius: 50%; backface-visibility: hidden; overflow: hidden;
    background: repeating-conic-gradient(from 0deg, #a77c16 0 2deg, #e8b93e 2deg 4deg); box-shadow: 0 0 0 2px #5c420a; }
  #coinfx .cf-face::before { content: ""; position: absolute; inset: 12px; border-radius: 50%;
    background: radial-gradient(circle at 34% 28%, #fff8d2 0, #f7d66b 22%, #e0a82c 55%, #9a7012 88%); box-shadow: inset 0 0 0 4px rgba(92,66,10,.55), inset 0 -10px 22px rgba(90,60,0,.45); }
  #coinfx .cf-face::after { content: ""; position: absolute; inset: 30px; border-radius: 50%; border: 3px dotted rgba(92,66,10,.55); }
  #coinfx .cf-face .cf-mark { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; z-index: 1; color: #6b4b08; text-shadow: 0 2px 0 rgba(255,240,180,.75), 0 -1px 0 rgba(60,40,0,.5); }
  #coinfx .cf-face .cf-mark b { font-size: 92px; line-height: 1; font-weight: 400; }
  #coinfx .cf-face .cf-mark svg { width: 120px; height: 46px; margin-bottom: 6px; }
  #coinfx .cf-face .cf-mark i { font-style: normal; font-size: 30px; letter-spacing: 6px; margin-top: 4px; }
  #coinfx .cf-front { transform: translateZ(9px); }
  #coinfx .cf-back { transform: rotateX(180deg) translateZ(9px); }
  #coinfx .cf-glow { position: absolute; left: -260px; top: -260px; width: 520px; height: 520px; border-radius: 50%; background: radial-gradient(circle, rgba(255,214,102,.75), rgba(255,180,40,.25) 40%, transparent 68%); opacity: 0; }
  #coinfx .cf-result { position: absolute; left: 0; right: 0; top: 700px; text-align: center; font-size: 150px; color: #fff; opacity: 0; transform: scale(.4); text-shadow: 0 0 30px rgba(242,193,78,.9), 0 8px 0 #7a5a10; }
  #coinfx .cf-win { position: absolute; left: 0; right: 0; top: 880px; text-align: center; font-size: 60px; color: #f2c14e; opacity: 0; text-shadow: 0 4px 18px rgba(0,0,0,.9); }
  `;
  const arrow = '<svg viewBox="0 0 120 46"><path d="M4 23 H92" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="M84 8 L114 23 L84 38 Z" fill="currentColor"/><path d="M4 9 L18 23 L4 37 M16 9 L30 23 L16 37" stroke="currentColor" stroke-width="5" stroke-linecap="round"/></svg>';
  function build() {
    if (root) return root;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    root = document.createElement('div'); root.id = 'coinfx';
    let edge = ''; for (let z = -8; z <= 8; z += 2) edge += `<div class="cf-edge" style="transform:translateZ(${z}px)"></div>`;
    root.innerHTML = `<div class="cf-dim"></div><div class="cf-title"></div><div class="cf-sub"></div>
      <div class="cf-stage"><div class="cf-shadow"></div><div class="cf-glow"></div>
        <div class="cf-fly"><div class="cf-coin">${edge}
          <div class="cf-face cf-front"><div class="cf-mark">${arrow}<b>앞</b><i>FATE</i></div></div>
          <div class="cf-face cf-back"><div class="cf-mark"><i>★ ★ ★</i><b>뒤</b><i>FATE</i></div></div>
        </div></div></div>
      <div class="cf-result"></div><div class="cf-win"></div>`;
    (window.COINFX_PARENT || document.body).appendChild(root);
    return root;
  }
  const $ = s => root.querySelector(s);
  const sfx = (n, d) => { try { if (typeof SFX !== 'undefined') SFX.play(n, d); } catch {} };
  function play({ result = '앞', title = '🪙 운명의 화살', sub = '', winner = '' } = {}) {
    build();
    clearTimeout(timer);
    root.getAnimations({ subtree: true }).forEach(a => a.cancel());
    $('.cf-title').textContent = title; $('.cf-sub').textContent = sub;
    $('.cf-result').textContent = result + '!'; $('.cf-win').textContent = winner;
    root.classList.add('on');
    const back = result === '뒤';
    const turns = 8, end = 360 * turns + (back ? 180 : 0);
    const fly = $('.cf-fly'), coin = $('.cf-coin'), shadow = $('.cf-shadow');
    const T0 = 450, UP = 650, DOWN = 650, LAND = T0 + UP + DOWN;   // 튕김 · 올라감 · 내려옴 (ms)
    // 엄지로 튕기기 전: 아래쪽에서 살짝 눌렸다가
    fly.animate([{ transform: 'translateY(260px) scale(.9)' }, { transform: 'translateY(268px) scale(.88)' }, { transform: 'translateY(260px) scale(.9)' }], { duration: T0, fill: 'forwards' });
    coin.animate([{ transform: 'rotateX(-12deg)' }, { transform: 'rotateX(-12deg)' }], { duration: T0, fill: 'forwards' });
    sfx('coinFlick', T0 / 1000);
    // 솟구쳤다 떨어지기 (위로 갈수록 카메라에 가까워짐)
    fly.animate([
      { transform: 'translateY(260px) scale(.9)', easing: 'cubic-bezier(.2,.75,.4,1)' },
      { transform: 'translateY(-215px) scale(1.2)', offset: UP / (UP + DOWN), easing: 'cubic-bezier(.55,0,.85,.4)' },
      { transform: 'translateY(205px) scale(1)' },
    ], { delay: T0, duration: UP + DOWN, fill: 'forwards' });
    coin.animate([{ transform: 'rotateX(-12deg)' }, { transform: `rotateX(${end - 30}deg)` }], { delay: T0, duration: UP + DOWN, easing: 'cubic-bezier(.25,.6,.6,1)', fill: 'forwards' });
    shadow.animate([{ transform: 'scale(1)', opacity: .9 }, { transform: 'scale(.35)', opacity: .25, offset: UP / (UP + DOWN) }, { transform: 'scale(.95)', opacity: .85 }], { delay: T0, duration: UP + DOWN, fill: 'forwards' });
    // 땡그랑 착지: 살짝 튀고 흔들리다 멈춤
    sfx('coinLand', LAND / 1000);
    fly.animate([{ transform: 'translateY(205px) scale(1)' }, { transform: 'translateY(170px) scale(1)', offset: .25 }, { transform: 'translateY(205px) scale(1)', offset: .5 }, { transform: 'translateY(196px) scale(1)', offset: .7 }, { transform: 'translateY(205px) scale(1)' }], { delay: LAND, duration: 520, fill: 'forwards' });
    coin.animate([-30, 24, -16, 10, -5, 2, 0].map(d => ({ transform: `rotateX(${end + d}deg)` })), { delay: LAND, duration: 700, easing: 'ease-out', fill: 'forwards' });
    // 공개: 동전이 가운데로 떠올라 빛나고 결과 · 승자 표시
    const REV = LAND + 900;
    fly.animate([{ transform: 'translateY(205px) scale(1)' }, { transform: 'translateY(-40px) scale(1.55)' }], { delay: REV, duration: 450, easing: 'cubic-bezier(.2,1.4,.5,1)', fill: 'forwards' });
    shadow.animate([{ opacity: .85 }, { opacity: 0 }], { delay: REV, duration: 300, fill: 'forwards' });
    $('.cf-glow').animate([{ opacity: 0, transform: 'translateY(-40px) scale(.6)' }, { opacity: 1, transform: 'translateY(-40px) scale(1.1)' }, { opacity: .7, transform: 'translateY(-40px) scale(1)' }], { delay: REV, duration: 700, fill: 'forwards' });
    $('.cf-result').animate([{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1.12)', offset: .7 }, { opacity: 1, transform: 'scale(1)' }], { delay: REV + 150, duration: 450, fill: 'forwards' });
    sfx('coinReveal', (REV + 150) / 1000);
    if (winner) $('.cf-win').animate([{ opacity: 0, transform: 'translateY(20px)' }, { opacity: 1, transform: 'none' }], { delay: REV + 700, duration: 400, fill: 'forwards' });
    timer = setTimeout(() => root.classList.remove('on'), REV + 4300);
    return REV + 4300;
  }
  return { play };
})();
