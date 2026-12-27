// 우승 화면: 등장 연출 + 우승자가 지나온 증강이 아래로 천천히 지나감 (대회 · 파티 · 방송 공통 · tekken_AR/docs/adr/0028)
// 기본은 증강 집결 + 블랙한산스. 바꾸려면 아래 DEFAULT 를 고침 (연출: gather · slash · spot · fade, 글씨체: han · gasoek · dokdo · myung · gugi)
//   ChampFX.show(box, { name, title, runnerUp, third, card, used: [{ round, tierName, name, color }] }, { font, intro })
const ChampFX = (() => {
  const DEFAULT = { intro: 'gather', font: 'han' };
  const FONTS = {   // 이름 · 배율 · 굵기
    han: { ko: '블랙한산스', css: "'Black Han Sans'", k: 1 }, gasoek: { ko: '가석원', css: "'Gasoek One'", k: .86 }, dokdo: { ko: '독도 붓글씨', css: "'East Sea Dokdo'", k: 1.5 },
    myung: { ko: '송명', css: "'Song Myung'", k: 1.02 }, gugi: { ko: '구기', css: "'Gugi'", k: .9 },
  };
  const css = `
  .chx{position:absolute;inset:0;overflow:hidden;z-index:60;pointer-events:none;color:#fff;font-family:'Noto Sans KR','Malgun Gothic',sans-serif;--f:'Black Han Sans';--k:1}
  .chx *{box-sizing:border-box}.chx .bg{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 46%,#4a360a 0%,#17120c 42%,#06070b 78%)}
  .chx .rays{position:absolute;left:50%;top:44%;width:2600px;height:2600px;margin:-1300px;background:repeating-conic-gradient(rgba(242,193,78,.10) 0 6deg,transparent 6deg 18deg);-webkit-mask:radial-gradient(circle,#000 10%,transparent 58%);mask:radial-gradient(circle,#000 10%,transparent 58%);animation:chspin 90s linear infinite}
  @keyframes chspin{to{transform:rotate(360deg)}}
  .chx .main{position:absolute;left:0;right:0;top:96px;display:flex;flex-direction:column;align-items:center;text-align:center;z-index:3}
  .chx .tr{font-size:150px;line-height:1;filter:drop-shadow(0 0 40px rgba(242,193,78,.8))}
  .chx .tt{font-family:var(--f),'Malgun Gothic',sans-serif;font-size:calc(44px*var(--k));line-height:1.2;color:#f2c14e;letter-spacing:5px;margin-top:22px;white-space:nowrap}
  .chx .nm{font-family:var(--f),'Malgun Gothic',sans-serif;font-size:calc(170px*var(--k));line-height:1.12;white-space:nowrap;padding:0 40px;filter:drop-shadow(0 0 26px rgba(242,193,78,.55)) drop-shadow(0 8px 14px #000)}
  .chx .nm span{display:inline-block;white-space:pre}
  .chx .cd{margin-top:18px;border:3px solid var(--tc);border-radius:18px;padding:12px 26px;background:rgba(8,10,14,.85);min-width:520px;box-shadow:0 0 30px color-mix(in srgb,var(--tc) 45%,transparent)}
  .chx .cd .t{color:var(--tc);font-weight:900;letter-spacing:3px;font-size:18px}.chx .cd .n{font-size:38px;font-weight:900}
  .chx .ru{margin-top:16px;font-size:30px;color:#cfd5e2}
  .chx .road{position:absolute;left:0;right:0;bottom:46px;height:176px;z-index:2;-webkit-mask:linear-gradient(90deg,transparent,#000 12%,#000 88%,transparent);mask:linear-gradient(90deg,transparent,#000 12%,#000 88%,transparent)}
  .chx .road .lb{position:absolute;left:0;right:0;top:0;text-align:center;font-size:22px;font-weight:700;color:#b9b2a0}
  .chx .uc{position:absolute;left:0;top:44px;width:400px;height:124px;border:2px solid var(--tc);border-radius:14px;padding:14px 20px;background:linear-gradient(135deg,color-mix(in srgb,var(--tc) 22%,#0b0d14),#0b0d14 70%);will-change:transform}
  .chx .uc .t{display:flex;justify-content:space-between;font-size:18px;font-weight:800;color:var(--tc)}.chx .uc .t span{color:#b9bfcc;font-weight:700}
  .chx .uc .n{font-size:31px;font-weight:900;line-height:1.15;margin-top:9px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .chx i{position:absolute;top:-30px;width:14px;height:24px;border-radius:3px;animation:chfall linear infinite;opacity:.9;z-index:1}@keyframes chfall{to{transform:translateY(1150px) rotate(720deg)}}
  .chx .conf{position:absolute;inset:0;opacity:0;transition:opacity 1s}
  .chx .full{position:absolute;inset:0;z-index:6}
  .chx .hl,.chx .hr{position:absolute;top:-10%;bottom:-10%;width:66%;z-index:5}
  .chx .hl{left:-6%;background:radial-gradient(ellipse at 40% 50%,#c3283d,#5a0f1c 60%,#22060b);clip-path:polygon(0 0,100% 0,80.6% 100%,0 100%)}.chx .hr{right:-6%;background:radial-gradient(ellipse at 60% 50%,#2f63d8,#12296b 60%,#060d24);clip-path:polygon(19.4% 0,100% 0,100% 100%,0 100%)}
  .chx .cut{position:absolute;left:50%;top:-12%;height:124%;width:14px;margin-left:-7px;rotate:12deg;z-index:7;background:linear-gradient(#fff0,#ffe6a3 25%,#fff 50%,#ffe6a3 75%,#fff0);box-shadow:0 0 60px 20px rgba(242,193,78,.7)}
  .chx .beam{position:absolute;top:-80px;left:50%;width:760px;height:1500px;margin-left:-380px;transform-origin:50% 0;background:linear-gradient(rgba(255,236,180,.75),rgba(255,226,140,.12) 75%,transparent);clip-path:polygon(46% 0,54% 0,100% 100%,0 100%);mix-blend-mode:screen;z-index:4;filter:blur(3px)}
  .chx .fly{position:absolute;left:50%;top:44%;width:300px;height:180px;margin:-90px 0 0 -150px;border:3px solid var(--tc);border-radius:16px;background:linear-gradient(135deg,color-mix(in srgb,var(--tc) 40%,#0b0d14),#0b0d14);display:flex;align-items:center;justify-content:center;text-align:center;font-size:30px;font-weight:900;padding:14px;z-index:6;box-shadow:0 0 34px var(--tc)}
  .chx .ring{position:absolute;left:50%;top:44%;width:300px;height:300px;margin:-150px;border:10px solid #ffe6a3;border-radius:50%;z-index:6;box-shadow:0 0 50px #f2c14e}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let run = 0, timers = [];
  function hide(box) { run++; timers.forEach(clearTimeout); timers = []; box.replaceChildren(); }
  async function show(box, c, o = {}) {
    o = { ...DEFAULT, ...o }; hide(box); const id = run, F = FONTS[o.font] || FONTS.han;
    if (F !== FONTS.han && !document.getElementById('champFont')) document.head.appendChild(Object.assign(document.createElement('link'), { id: 'champFont', rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Gasoek+One&family=East+Sea+Dokdo&family=Song+Myung&family=Gugi&display=swap' }));
    try { await Promise.race([Promise.all([document.fonts.load(`80px ${F.css}`, c.name + c.title), document.fonts.load(`80px ${F.css}`, '우승')]), new Promise(r => setTimeout(r, 1500))]); } catch {}
    if (id !== run) return;
    const colors = ['#f2c14e', '#ff5a5a', '#5aa9ff', '#7ff0bd', '#ffffff', '#b57cff'], used = c.used || [];
    const root = document.createElement('div'); root.className = 'chx'; root.style.setProperty('--f', F.css); root.style.setProperty('--k', F.k);
    root.innerHTML = `<div class="bg"></div><div class="rays"></div><div class="conf">${Array.from({ length: 46 }, (_, i) => `<i style="left:${Math.random() * 100}%;background:${colors[i % 6]};animation-duration:${3 + Math.random() * 4}s;animation-delay:${-Math.random() * 6}s"></i>`).join('')}</div>
      <div class="main"><div class="tr">🏆</div><div class="tt">${E(c.title)} 우승</div><div class="nm">${[...c.name].map(x => `<span>${E(x)}</span>`).join('')}</div>
      ${c.card ? `<div class="cd" style="--tc:${E(c.card.color)}"><div class="t">우승 증강 · ${E(c.card.tierName)}</div><div class="n">${E(c.card.name)}</div></div>` : ''}<div class="ru">${c.runnerUp ? `준우승 ${E(c.runnerUp)}` : ''}${c.third ? ` · 3위 ${E(c.third)}` : ''}</div></div>
      ${used.length ? `<div class="road"><div class="lb">우승까지 함께한 증강</div>${used.map(u => `<div class="uc" style="--tc:${E(u.color)};transform:translateX(2000px)"><div class="t">${E(u.tierName)}<span>${E(u.round)}</span></div><div class="n">${E(u.name)}</div></div>`).join('')}</div>` : ''}`;
    box.appendChild(root);
    const $ = s => root.querySelector(s), nm = $('.nm');
    for (let f = 170; f > 60 && nm.scrollWidth > 1760; f -= 8) nm.style.fontSize = `calc(${f}px*var(--k))`;
    const at = (ms, fn) => timers.push(setTimeout(() => id === run && fn(), ms)), snd = (n, ms) => at(ms, () => { try { SFX.play(n); } catch {} });
    const an = (el, kf, dur, delay = 0, ease = 'cubic-bezier(.2,.9,.2,1)') => el && el.animate(kf, { duration: dur, delay, easing: ease, fill: 'both' });
    const add = (cls, html = '', style = '') => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; d.style.cssText = style; root.appendChild(d); return d; };
    const flash = (ms, a = .9) => { const f = add('full', '', 'background:#fff;opacity:0;z-index:8'); an(f, [{ opacity: 0 }, { opacity: a, offset: .12 }, { opacity: 0 }], 650, ms, 'linear'); };
    const shake = ms => an($('.main'), [0, -14, 12, -8, 5, 0].map((x, i) => ({ transform: `translate(${x}px,${i % 2 ? 8 : -5}px)` })), 380, ms, 'linear');
    const up = (el, ms) => an(el, [{ opacity: 0, transform: 'translateY(50px)' }, { opacity: 1, transform: 'none' }], 600, ms);
    const letters = [...root.querySelectorAll('.nm span')];
    let end = 0;   // 다 나온 시각
    if (o.intro === 'slash') {   // 가르기: VS 화면이 한 번에 갈라지며 우승자가 드러남
      const L = add('hl'), Rr = add('hr'), cut = add('cut');
      an(L, [{ transform: 'translateX(-115%)' }, { transform: 'none' }], 420); an(Rr, [{ transform: 'translateX(115%)' }, { transform: 'none' }], 420); snd('clashIn', 0); snd('impact', 400);
      an(cut, [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], 260, 800, 'cubic-bezier(.7,0,.3,1)'); snd('slam', 850); flash(1000);
      at(1080, () => { an(L, [{ transform: 'none' }, { transform: 'translate(-118%,14%)' }], 800, 0, 'cubic-bezier(.6,0,.2,1)'); an(Rr, [{ transform: 'none' }, { transform: 'translate(118%,-14%)' }], 800, 0, 'cubic-bezier(.6,0,.2,1)'); }); snd('whoosh', 1080);
      an(cut, [{ opacity: 1 }, { opacity: 0 }], 500, 1200, 'linear');
      an($('.tr'), [{ opacity: 0, transform: 'scale(3)' }, { opacity: 1, transform: 'scale(1)' }], 450, 1500); snd('hit', 1700); up($('.tt'), 1850);
      an(nm, [{ opacity: 0, transform: 'scale(2.6)' }, { opacity: 1, transform: 'scale(1)' }], 380, 2150, 'cubic-bezier(.5,0,.9,.6)'); snd('impact', 2480); shake(2530); flash(2500, .55); end = 2900;
    } else if (o.intro === 'spot') {   // 스포트라이트: 어둠 속 조명이 모이고 이름이 한 글자씩
      const dark = add('full', '', 'background:#030308;z-index:2'), bs = [-1, 1, 0].map(() => add('beam')); $('.main').style.zIndex = 5;
      bs.forEach((b, i) => an(b, i === 2 ? [{ opacity: 0, transform: 'rotate(0)' }, { opacity: 0, offset: .7 }, { opacity: 1, transform: 'rotate(0)' }] : [{ opacity: 0, transform: `rotate(${i ? -46 : 46}deg)` }, { opacity: 1, transform: `rotate(${i ? 34 : -34}deg)`, offset: .3 }, { opacity: 1, transform: `rotate(${i ? -26 : 26}deg)`, offset: .62 }, { opacity: .8, transform: `rotate(${i ? 16 : -16}deg)` }], 2100, 0, 'ease-in-out'));
      snd('charge', 100); snd('charge', 1000); snd('hit', 2050);
      an($('.tr'), [{ opacity: 0, transform: 'translateY(-320px)', filter: 'brightness(0)' }, { opacity: 1, transform: 'none', filter: 'brightness(0)', offset: .6 }, { opacity: 1, transform: 'none', filter: 'brightness(1) drop-shadow(0 0 40px rgba(242,193,78,.8))' }], 1500, 1000); up($('.tt'), 2500);
      const step = Math.min(260, 1500 / letters.length); letters.forEach((l, i) => { an(l, [{ opacity: 0, transform: 'scale(2.2)' }, { opacity: 1, transform: 'none' }], 240, 3000 + i * step); snd('pop', 3060 + i * step); });
      const t = 3150 + letters.length * step; an(dark, [{ opacity: 1 }, { opacity: 0 }], 900, t); bs.forEach(b => an(b, [{ opacity: .9 }, { opacity: 0 }], 900, t).startTime !== undefined); flash(t, .6); snd('impact', t); end = t + 250;
    } else if (o.intro === 'gather') {   // 증강 집결: 지나온 증강이 날아와 하나로 합쳐지며 트로피가 됨
      const list = [...used, c.card].filter(Boolean).slice(-8), n = list.length, dark = add('full', '', 'background:radial-gradient(circle at 50% 44%,#1d1526,#05050a 70%);z-index:4');
      const fs = list.map((u, i) => { const f = add('fly', E(u.name), `--tc:${u.color}`), a = i / n * Math.PI * 2 - Math.PI / 2, P = (r, x, s, ro) => `translate(${Math.cos(a + x) * r}px,${Math.sin(a + x) * r * .56}px) scale(${s}) rotate(${ro}deg)`;
        an(f, [{ opacity: 0, transform: P(1500, 0, 1.3, 40) }, { opacity: 1, transform: P(620, .25, 1, 0), offset: .3 }, { opacity: 1, transform: P(560, 1.5, .92, 0), offset: .72, easing: 'cubic-bezier(.7,0,1,.5)' }, { opacity: 1, transform: P(0, 3.4, .1, 200) }], 2700, i * 90, 'linear'); snd('flip', 250 + i * 90); return f; });
      const t = 2700 + n * 90; snd('charge', t - 900); at(t, () => fs.forEach(f => f.remove())); an(dark, [{ opacity: 1 }, { opacity: 0 }], 350, t, 'linear'); flash(t - 40, 1); snd('reveal_prism', t); snd('impact', t);
      const ring = add('ring'); an(ring, [{ opacity: 0, transform: 'scale(0)' }, { opacity: 1, transform: 'scale(.3)', offset: .05 }, { opacity: 0, transform: 'scale(7)' }], 1000, t);
      an($('.tr'), [{ opacity: 0, transform: 'scale(0) rotate(-30deg)' }, { opacity: 1, transform: 'scale(1.35)', offset: .6 }, { opacity: 1, transform: 'none' }], 650, t + 60); up($('.tt'), t + 500);
      letters.forEach((l, i) => an(l, [{ opacity: 0, transform: 'translateY(120px) scale(.4)' }, { opacity: 1, transform: 'none' }], 450, t + 750 + i * 60, 'cubic-bezier(.2,1.6,.4,1)')); snd('slam', t + 850); end = t + 1200;
    } else { an(root, [{ opacity: 0 }, { opacity: 1 }], 800, 0, 'linear'); an($('.tr'), [{ transform: 'scale(.4)' }, { transform: 'none' }], 900, 0, 'cubic-bezier(.2,1.6,.4,1)'); snd('shine', 0); end = 0; }
    if (end) { an($('.cd'), [{ opacity: 0, transform: 'translateY(60px) scale(.9)' }, { opacity: 1, transform: 'none' }], 550, end); up($('.ru'), end + 250); snd('shine', end + 100); if ($('.road')) an($('.road'), [{ opacity: 0 }, { opacity: 1 }], 900, end + 700, 'linear'); }
    at(Math.max(0, end - 300), () => { $('.conf').style.opacity = 1; });
    // 지나온 증강: 오른쪽에서 왼쪽으로 천천히 (초당 110px), 다 지나가면 처음부터
    const GAP = 440, V = 110, span = Math.max(1920 + 400, used.length * GAP + 160), dur = span / V * 1000;
    root.querySelectorAll('.uc').forEach((u, i) => u.animate([{ transform: 'translateX(1920px)' }, { transform: `translateX(${1920 - span}px)` }], { duration: dur, delay: end + 700 + i * GAP / V * 1000, iterations: Infinity, fill: 'backwards' }));
  }
  return { show, hide, FONTS };
})();
