// 오버레이 효과음 (전투 스타일) — 소리 파일 없이 Web Audio로 직접 합성 (저작권 걱정 없음)
// OBS 브라우저 소스는 자동 재생이 허용되어 바로 소리가 납니다.
// 일반 브라우저에서 열면 오른쪽 아래 "소리 켜기"를 한 번 눌러야 합니다 (브라우저 자동 재생 정책).
// 주소 뒤에 ?sound=0 을 붙이면 그 화면만 소리를 끕니다.
const SFX = (() => {
  let ctx = null, master = null, verb = null, enabled = true, volume = 0.7, unlockBtn = null;
  const forcedOff = new URLSearchParams(location.search).get('sound') === '0';
  function init() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 6; comp.ratio.value = 6; comp.attack.value = 0.002; comp.release.value = 0.2;
    master = ctx.createGain(); master.gain.value = volume;
    // 경기장 울림 (짧은 리버브)
    verb = ctx.createConvolver(); verb.buffer = impulse(1.6, 2.5);
    const wet = ctx.createGain(); wet.gain.value = 0.22;
    master.connect(comp); master.connect(verb); verb.connect(wet); wet.connect(comp); comp.connect(ctx.destination);
    if (ctx.state === 'suspended') showUnlock();
    return ctx;
  }
  function impulse(sec, decay) {
    const len = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
    return b;
  }
  function showUnlock() {
    if (unlockBtn || forcedOff || window.SFX_LAZY || typeof document === 'undefined' || !document.body) return;
    unlockBtn = document.createElement('button');
    unlockBtn.textContent = '🔇 소리 켜기';
    unlockBtn.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:99;font:14px sans-serif;padding:6px 12px;border-radius:8px;border:1px solid #f2c14e;background:#111;color:#f2c14e;cursor:pointer;opacity:.85';
    unlockBtn.onclick = () => ctx.resume().then(() => { unlockBtn.remove(); unlockBtn = null; play('hit'); });
    document.body.appendChild(unlockBtn);
  }
  // ---------------- 재료 ----------------
  let noiseBuf = null, distCurve = null;
  const noise = () => { if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } const s = ctx.createBufferSource(); s.buffer = noiseBuf; return s; };
  const curve = () => { if (!distCurve) { const n = 1024; distCurve = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / n * 2 - 1; distCurve[i] = Math.tanh(x * 4); } } return distCurve; };
  // 출력 노드: 패닝(-1~1)과 찌그러짐(drive) 선택
  function out(pan = 0, drive = false) {
    let node = master;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(node); node = p; }
    if (drive) { const w = ctx.createWaveShaper(); w.curve = curve(); w.oversample = '2x'; w.connect(node); node = w; }
    return node;
  }
  const env = (g, t, a, peak, d) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
  function osc(type, f0, f1, t, dur, peak, { pan = 0, drive = false, a = 0.005, detune = 0 } = {}) {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.detune.value = detune;
    o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    env(g, t, a, peak, dur); o.connect(g); g.connect(out(pan, drive)); o.start(t); o.stop(t + a + dur + 0.05);
  }
  function nz(t, dur, peak, type, f0, f1, { q = 1, pan = 0, pan1 = null, a = 0.004, drive = false } = {}) {
    const s = noise(), f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    env(g, t, a, peak, dur); s.connect(f); f.connect(g);
    if (pan1 !== null && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.setValueAtTime(pan, t); p.pan.linearRampToValueAtTime(pan1, t + a + dur); g.connect(p); p.connect(out(0, drive)); }
    else g.connect(out(pan, drive));
    s.start(t, Math.random()); s.stop(t + a + dur + 0.05);
  }
  // ---------------- 전투 부품 ----------------
  const boom = (t, f = 95, dur = 0.9, peak = 1) => { osc('sine', f, 28, t, dur, peak, { drive: true }); osc('triangle', f * 2, 40, t, dur * 0.5, peak * 0.35); };
  const punch = (t, peak = 0.9, pan = 0) => { nz(t, 0.06, peak, 'lowpass', 5000, 300, { pan }); osc('sine', 190, 55, t, 0.18, peak, { drive: true, pan }); };
  const clang = (t, f = 420, peak = 0.35, pan = 0) => {
    nz(t, 0.05, peak * 1.4, 'highpass', 3000, 6000, { pan });
    [1, 2.32, 3.87, 5.41, 6.79].forEach((m, i) => osc(i % 2 ? 'square' : 'sine', f * m, f * m * 0.985, t, 1.1 / (i * 0.6 + 1), peak / (i + 1.5), { pan }));
  };
  const swipe = (t, pan0, pan1, dur = 0.22, peak = 0.6) => nz(t, dur, peak, 'bandpass', 900, 5200, { q: 2.5, pan: pan0, pan1, a: dur * 0.6 });
  const crackle = (t, dur, peak = 0.3) => { for (let i = 0; i < dur * 40; i++) nz(t + Math.random() * dur, 0.012, peak * Math.random(), 'highpass', 2500, 4000); };
  const shatter = (t, peak = 0.35) => { for (let i = 0; i < 18; i++) { const tt = t + Math.random() * 0.35; nz(tt, 0.03 + Math.random() * 0.05, peak * (1 - (tt - t) * 2), 'highpass', 4000, 9000); if (i % 3 === 0) osc('sine', 2500 + Math.random() * 3000, 2000, tt, 0.15, peak * 0.15); } };
  const riser = (t, dur = 0.85, peak = 0.2) => {
    osc('sawtooth', 90, 1100, t, dur, peak, { a: dur * 0.9, drive: true, detune: -12 });
    osc('sawtooth', 92, 1120, t, dur, peak, { a: dur * 0.9, detune: 12 });
    nz(t, dur, peak * 1.3, 'bandpass', 400, 7000, { q: 4, a: dur * 0.9 });
  };
  const stab = (t, freqs, peak = 0.12, dur = 0.7) => freqs.forEach((f, i) => { osc('sawtooth', f, f, t, dur, peak, { drive: true, detune: i * 7 - 7 }); osc('square', f / 2, f / 2, t, dur * 0.8, peak * 0.5); });

  // ---------------- 효과음 ----------------
  const sounds = {
    // 원등룰: 등이 하나씩 꺼지는 소리 · 마지막 등
    lampOff: t => { nz(t, 0.03, 0.8, 'bandpass', 1800, 900, { q: 2 }); osc('square', 210, 70, t, 0.08, 0.25); osc('sine', 90, 45, t + 0.02, 0.3, 0.5); },
    lampOne: t => { osc('sawtooth', 110, 110, t, 1.6, 0.07, { drive: true, a: 0.3 }); osc('sine', 55, 55, t, 1.8, 0.6, { a: 0.3 }); osc('sine', 880, 880, t + 0.1, 1.4, 0.06, { a: 0.05 }); },
    // 등장: 묵직하게 휘몰아치는 바람 + 낮은 울림
    whoosh: t => { nz(t, 0.5, 0.7, 'bandpass', 180, 2400, { q: 1.4, a: 0.3, pan: -0.5, pan1: 0.5 }); osc('sine', 60, 40, t + 0.1, 0.5, 0.35); },
    // 퇴장: 거꾸로 빨려 들어가는 소리
    whooshDown: t => { nz(t, 0.55, 0.65, 'bandpass', 2600, 160, { q: 1.4, a: 0.2, pan: 0.5, pan1: -0.5 }); boom(t + 0.45, 70, 0.6, 0.45); },
    // 섬광: 전기가 튀는 소리
    shine: t => { osc('sawtooth', 2200, 180, t, 0.35, 0.12, { drive: true }); crackle(t, 0.4, 0.35); },
    // VS: 쾅! (저음 폭발 + 타격 + 금속 + 지지직)
    slam: t => { boom(t, 100, 1.2, 1); punch(t, 1); clang(t, 310, 0.3); crackle(t + 0.05, 0.6, 0.4); nz(t, 0.6, 0.5, 'lowpass', 3000, 120, { drive: true }); },
    // 화면 흔들림 타격
    hit: t => { punch(t, 0.9); boom(t, 85, 0.55, 0.6); },
    // 빛기둥 충전: 에너지가 차오름
    charge: t => { riser(t, 0.85, 0.2); crackle(t + 0.4, 0.45, 0.25); },
    // 양쪽에서 충돌: 좌우에서 날아오는 칼바람
    clashIn: t => { swipe(t, -1, -0.1, 0.45, 0.7); swipe(t, 1, 0.1, 0.45, 0.7); osc('sawtooth', 120, 600, t, 0.45, 0.08, { a: 0.4, drive: true }); },
    // 충돌 순간: 금속끼리 부딪힘 + 폭발 + 파편
    impact: t => { clang(t, 380, 0.45, -0.3); clang(t + 0.01, 455, 0.45, 0.3); boom(t, 90, 1.1, 1); punch(t, 1); shatter(t + 0.02, 0.4); },
    // 카드 뒤집기: 칼날 스윙 + 카드가 꽂히는 소리
    flip: t => { swipe(t, -0.4, 0.4, 0.16, 0.55); nz(t + 0.16, 0.05, 0.8, 'lowpass', 2500, 400); osc('sine', 240, 70, t + 0.16, 0.14, 0.6, { drive: true }); },
    pop: t => { punch(t, 0.5); osc('square', 900, 1300, t, 0.06, 0.08); },
    popDown: t => { swipe(t, 0, 0, 0.15, 0.3); osc('square', 700, 350, t, 0.08, 0.06); },
    coin: t => { clang(t, 1400, 0.25); clang(t + 0.14, 1750, 0.22); punch(t + 0.5, 0.4); },
    // 운명의 화살 동전: 엄지로 튕기는 "팅~" (돌면서 소리가 떨리며 길게 울림)
    coinFlick: t => {
      nz(t, 0.018, 0.9, 'highpass', 2500, 7000);   // 손톱에 튕기는 딱
      const trem = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.setValueAtTime(26, t); lfo.frequency.exponentialRampToValueAtTime(9, t + 1.3); depth.gain.value = 0.45;
      lfo.connect(depth); depth.connect(trem.gain); trem.gain.value = 0.55; trem.connect(out());
      [[3150, 0.16, 1.4], [5020, 0.09, 1.0], [6870, 0.05, 0.7], [8450, 0.03, 0.45]].forEach(([f, pk, d]) => {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 0.996, t + d);
        env(g, t, 0.003, pk, d); o.connect(g); g.connect(trem); o.start(t); o.stop(t + d + 0.1);
      });
      lfo.start(t); lfo.stop(t + 1.5);
    },
    // 착지: 툭 떨어져 땡그랑 + 점점 빨라지는 달그락 (동전이 눕기 전 흔들림)
    coinLand: t => {
      nz(t, 0.05, 0.7, 'lowpass', 1800, 300); osc('sine', 260, 90, t, 0.12, 0.35);
      [[3600, 0.14, 0.5], [5400, 0.07, 0.35], [7900, 0.04, 0.25]].forEach(([f, pk, d]) => osc('sine', f, f * 0.99, t, d, pk));
      let tt = t + 0.16, gap = 0.12;
      for (let i = 0; i < 11; i++) { const pk = 0.12 * (1 - i / 13); nz(tt, 0.012, pk * 2, 'bandpass', 4200, 3800, { q: 6 }); osc('sine', 3300 + (i % 2) * 450, 3200, tt, 0.06, pk * 0.5); tt += gap; gap *= 0.8; }
      nz(tt + 0.02, 0.04, 0.25, 'lowpass', 2500, 400);
    },
    // 결과 공개: 반짝 + 묵직한 확정음
    coinReveal: t => { punch(t, 0.8); boom(t, 85, 0.8, 0.6); stab(t + 0.02, [262, 330, 392], 0.08, 0.8); shatter(t + 0.03, 0.25); },
    dice: t => { for (let i = 0; i < 8; i++) { const tt = t + i * 0.065 + Math.random() * 0.02; nz(tt, 0.04, 0.5, 'bandpass', 2200, 1500, { q: 3, pan: Math.random() - 0.5 }); osc('sine', 600 + Math.random() * 400, 300, tt, 0.04, 0.1); } punch(t + 0.6, 0.7); },
    // 등급별 공개음
    reveal_silver: t => { punch(t, 0.8); clang(t, 520, 0.3); },
    reveal_gold: t => { punch(t, 0.9); clang(t, 440, 0.32); stab(t + 0.02, [220, 277, 330], 0.09, 0.6); boom(t, 80, 0.6, 0.5); },
    reveal_prism: t => { boom(t, 95, 1.3, 1); punch(t, 1); shatter(t, 0.45); stab(t + 0.03, [196, 247, 294, 392], 0.1, 1.0); clang(t + 0.05, 600, 0.25); crackle(t, 0.8, 0.35); },
    reveal_double: t => { boom(t, 70, 1.2, 0.9); stab(t, [110, 116.5, 164.8], 0.11, 1.1); osc('sawtooth', 55, 40, t, 1.1, 0.2, { drive: true }); crackle(t, 0.6, 0.3); },
    reveal_none: t => { punch(t, 0.4); osc('square', 200, 90, t, 0.35, 0.08); },
  };
  function play(name, delay = 0) {
    if (forcedOff || !enabled) return;
    if (!init() || !sounds[name]) return;
    if (ctx.state === 'suspended') { showUnlock(); return; }
    try { sounds[name](ctx.currentTime + 0.01 + delay); } catch {}
  }
  const tierSound = c => 'reveal_' + (c ? c.tier : 'none');
  function configure(o) {
    if (!o) return;
    enabled = o.sound !== false; volume = o.volume == null ? 0.7 : Math.max(0, Math.min(1, Number(o.volume)));
    if (master) master.gain.value = volume;
    if (enabled && !forcedOff && !window.SFX_LAZY) init();
  }
  const unlock = () => { if (init() && ctx.state === 'suspended') return ctx.resume(); return Promise.resolve(); };
  return { play, tierSound, configure, unlock };
})();
