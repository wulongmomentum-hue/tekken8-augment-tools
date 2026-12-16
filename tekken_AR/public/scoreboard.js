// 게임 중 점수판 (1920×1080 화면 맨 위) — tekken_AR · tekken_AR_party · tekken_AR_stream 공통 파일. 고치면 세 폴더에 똑같이 복사하세요.
// 밴픽 프로그램(tekken8-banpick)의 scoreboard.html 과 같은 디자인 · 같은 스킨 규칙입니다.
//   기본 디자인: 그림 없이 그리는 "사선 패널" (스킨 id: default)
//   내 PNG 스킨: public/skins/<폴더>/ — 넣는 법과 권장 크기는 public/skins/README.md
// 주소 옵션: ?skin=폴더이름 (이 화면만 다른 스킨, 기본 디자인은 ?skin=default)  ?rounds=0 (내 스킨의 라운드 마스크 끄기)
(function () {
  const Q = new URLSearchParams(location.search);
  if (!document.querySelector('link[data-sbfont]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.dataset.sbfont = '1';
    l.href = 'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@700;900&display=swap';
    document.head.appendChild(l);
  }
  const st = document.createElement('style');
  st.textContent = `
  .sbx{font-family:'Noto Sans KR','Malgun Gothic',sans-serif;color:#fff}
  .sbx .board{position:absolute;left:0;top:0;width:1920px;height:80px;display:none}
  .sbx .board.on{display:block}
  .sbx .t{position:absolute;display:flex;align-items:center;justify-content:center;white-space:nowrap;overflow:hidden}
  /* ===== 기본 디자인 (사선 패널) ===== */
  .sbx .def{--c1:#b3122c;--c2:#1446c4;--a1:#e0213f;--a2:#2f6bff}
  .sbx .def .team{top:0;height:46px;width:470px;font-weight:900;font-size:32px;letter-spacing:1px;padding:0 24px;box-sizing:border-box}
  .sbx .def .team.l{left:190px;background:linear-gradient(90deg,transparent 0,var(--c1) 30%,#14070b 100%);clip-path:polygon(4% 0,100% 0,96% 100%,0 100%)}
  .sbx .def .team.r{right:190px;background:linear-gradient(270deg,transparent 0,var(--c2) 30%,#070b14 100%);clip-path:polygon(0 0,96% 0,100% 100%,4% 100%)}
  .sbx .def .score{top:0;width:96px;height:54px;background:#0b0c10;font-weight:900;font-size:40px;z-index:2}
  .sbx .def .score.l{left:630px;clip-path:polygon(12% 0,100% 0,88% 100%,0 100%);box-shadow:inset 0 -4px 0 var(--a1)}
  .sbx .def .score.r{right:630px;clip-path:polygon(0 0,88% 0,100% 100%,12% 100%);box-shadow:inset 0 -4px 0 var(--a2)}
  .sbx .def .title{top:0;left:50%;transform:translateX(-50%);width:420px;height:38px;padding:0 30px;box-sizing:border-box;color:#f2d27a;font-weight:700;font-size:20px;letter-spacing:2px;background:linear-gradient(180deg,#0b0c10,#16181f);clip-path:polygon(0 0,100% 0,94% 100%,6% 100%)}
  /* ===== 내 PNG 스킨 — 자리는 1920×1080 기준 고정, 그림은 칸 크기에 맞춰 늘이거나 줄임 ===== */
  .sbx .png img{position:absolute;top:0}
  .sbx .png img.hide{display:none}
  .sbx .png .tm{width:478px;height:48px}.sbx .png .sc{width:170px;height:70px;z-index:2}.sbx .png .st{left:696px;width:528px;height:70px;z-index:1}
  .sbx .png .t{z-index:3;color:var(--text,#fff);text-shadow:2px 2px 0 #000,-1px -1px 0 #000,2px 2px 6px #000}
  .sbx .png .tn{top:0;width:450px;height:48px;font-weight:900;font-size:34px}
  .sbx .png .sn{top:0;width:170px;height:70px;font-weight:900;font-size:44px;color:var(--score,var(--text,#fff))}
  .sbx .png .ttl{left:760px;top:-4px;width:400px;height:44px;font-weight:900;font-size:21px;color:var(--title,var(--text,#fff))}
  .sbx .png.mask{-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat}`;
  document.head.appendChild(st);

  // 글자가 칸보다 길면 글자 크기를 줄여서 맞춤
  function fit(el, text, px, min) {
    el.textContent = text;
    el.style.fontSize = px + 'px';
    for (let f = px; f > min && el.scrollWidth > el.clientWidth; f -= 2) el.style.fontSize = (f - 2) + 'px';
  }

  function mount(el) {
    el.classList.add('sbx');
    el.innerHTML = `<div class="board def"><div class="t team l" data-k="n1"></div><div class="t score l" data-k="s1"></div><div class="t title" data-k="t"></div><div class="t score r" data-k="s2"></div><div class="t team r" data-k="n2"></div></div>`
      + `<div class="board png"><img class="tm" data-f="BoxTeam1p.png" style="left:189px" alt=""><img class="tm" data-f="BoxTeam2p.png" style="left:1253px" alt=""><img class="st" data-f="BoxStage.png" alt=""><img class="sc" data-f="BoxScore1p.png" style="left:596px" alt=""><img class="sc" data-f="BoxScore2p.png" style="left:1154px" alt="">`
      + `<div class="t tn" data-k="n1" style="left:204px"></div><div class="t tn" data-k="n2" style="left:1266px"></div><div class="t sn" data-k="s1" style="left:596px"></div><div class="t sn" data-k="s2" style="left:1154px"></div><div class="t ttl" data-k="t"></div></div>`;
    el._sb = { loaded: null };
  }

  // 내 PNG 스킨 불러오기: 없는 그림은 숨기고 글자만 표시, skin.json(선택)으로 글자 색 지정
  async function loadPng(el, id) {
    const base = '/skins/' + encodeURIComponent(id) + '/', box = el.querySelector('.png'), v = Date.now();
    box.querySelectorAll('img').forEach(im => { im.classList.remove('hide'); im.onerror = () => im.classList.add('hide'); im.src = base + im.dataset.f + '?v=' + v; });
    box.classList.remove('mask'); box.style.webkitMaskImage = box.style.maskImage = '';
    if (Q.get('rounds') !== '0') {
      const mk = new Image();
      mk.onload = () => { box.classList.add('mask'); box.style.webkitMaskImage = box.style.maskImage = `url(${mk.src})`; };
      mk.src = base + 'mask-rounds.png?v=' + v;
    }
    ['--text', '--score', '--title'].forEach(k => box.style.removeProperty(k));
    try {
      const meta = await fetch(base + 'skin.json', { cache: 'no-store' }).then(r => (r.ok ? r.json() : {}));
      if (meta.textColor) box.style.setProperty('--text', meta.textColor);
      if (meta.scoreColor) box.style.setProperty('--score', meta.scoreColor);
      if (meta.titleColor) box.style.setProperty('--title', meta.titleColor);
    } catch {}
  }

  // d = { n1, n2, s1, s2, title } (왼쪽 = 1, 오른쪽 = 2), skin = 서버에서 고른 스킨 id
  function update(el, d, skin) {
    if (!el._sb) mount(el);
    const id = Q.get('skin') || skin || 'default', usePng = id !== 'default';
    if (usePng && el._sb.loaded !== id) { el._sb.loaded = id; loadPng(el, id); }
    if (!usePng) el._sb.loaded = null;
    const box = el.querySelector(usePng ? '.png' : '.def');
    el.querySelector('.def').classList.toggle('on', !usePng);
    el.querySelector('.png').classList.toggle('on', usePng);
    const q = k => box.querySelector(`[data-k="${k}"]`);
    fit(q('n1'), d.n1 || '', usePng ? 34 : 32, 16); fit(q('n2'), d.n2 || '', usePng ? 34 : 32, 16);
    q('s1').textContent = d.s1 ?? 0; q('s2').textContent = d.s2 ?? 0;
    fit(q('t'), d.title || '', usePng ? 21 : 20, 12);
  }
  window.Scoreboard = { mount, update };
})();
