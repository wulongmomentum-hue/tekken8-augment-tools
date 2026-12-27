// 게임 중 점수판 스킨 (ADR: 경기 중 점수판 스킨) — tekken_AR · tekken_AR_party · tekken_AR_stream 공통 파일. 고치면 세 폴더에 똑같이 복사하세요.
// 밴픽 프로그램(tekken8-banpick)의 점수판과 같은 규칙:
//   - 기본 디자인 "사선 패널"은 그림 없이 public/scoreboard.js 가 그림 (id: default)
//   - public/skins/<폴더>/ 에 BoxTeam1p/2p.png · BoxScore1p/2p.png · BoxStage.png (+ 선택 mask-rounds.png, skin.json)를 넣으면 스킨으로 인식
//   - 고른 스킨과 등장 애니메이션은 scoreboard.json 에 저장 (실행 중 생기는 파일)
'use strict';
const fs = require('fs');
const path = require('path');

const BOX = { 'BoxTeam1p.png': [478, 48], 'BoxTeam2p.png': [478, 48], 'BoxScore1p.png': [170, 70], 'BoxScore2p.png': [170, 70], 'BoxStage.png': [528, 70], 'mask-rounds.png': [1920, 80] };
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const FILE_RE = /^\/skins\/[A-Za-z0-9_-]{1,40}\/(BoxTeam1p|BoxTeam2p|BoxScore1p|BoxScore2p|BoxStage|mask-rounds)\.png$|^\/skins\/[A-Za-z0-9_-]{1,40}\/skin\.json$/;

// PNG 머리에서 가로·세로 읽기
function pngSize(file) {
  try {
    const fd = fs.openSync(file, 'r'), b = Buffer.alloc(24);
    fs.readSync(fd, b, 0, 24, 0); fs.closeSync(fd);
    if (b.readUInt32BE(0) !== 0x89504e47) return null;
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  } catch { return null; }
}

module.exports = function createSkins(root) {
  const DIR = path.join(root, 'public', 'skins');
  const SAVE = path.join(root, 'scoreboard.json');
  let cur = 'default', anim = 'slide', replay = 0;   // anim: 등장 애니메이션, replay: 조작 화면 [▶ 미리보기]를 누른 횟수 (저장 안 함)
  const ANIMS = ['slide', 'drop', 'none'];
  const save = () => { try { fs.writeFileSync(SAVE, JSON.stringify({ skin: cur, anim }, null, 2)); } catch {} };
  try { const j = JSON.parse(fs.readFileSync(SAVE, 'utf8')), s = j.skin; if (ANIMS.includes(j.anim)) anim = j.anim; if (typeof s === 'string' && (s === 'default' || ID_RE.test(s))) cur = s; } catch {}

  // 스킨 목록: 기본 디자인 + 그림이 하나라도 있는 폴더
  function list() {
    const out = [{ id: 'default', name: '기본 디자인 (사선 패널)', files: [] }];
    let dirs = [];
    try { dirs = fs.readdirSync(DIR, { withFileTypes: true }).filter(d => d.isDirectory() && ID_RE.test(d.name)).map(d => d.name).sort(); } catch {}
    for (const id of dirs) {
      const files = [];
      for (const [f, want] of Object.entries(BOX)) {
        const sz = pngSize(path.join(DIR, id, f));
        if (!sz) { if (f !== 'mask-rounds.png') files.push({ f, missing: true, want }); continue; }
        const ratio = (sz[0] / sz[1]) / (want[0] / want[1]);
        files.push({ f, w: sz[0], h: sz[1], want, warn: ratio > 1.25 || ratio < 0.8 });   // 비율이 25% 넘게 다르면 늘어나 보임
      }
      if (files.every(x => x.missing)) continue;
      let name = id;
      try { const m = JSON.parse(fs.readFileSync(path.join(DIR, id, 'skin.json'), 'utf8')); if (m && typeof m.name === 'string' && m.name.trim()) name = m.name.trim().slice(0, 40); } catch {}
      out.push({ id, name, files });
    }
    return out;
  }
  const exists = id => id === 'default' || (ID_RE.test(id) && fs.existsSync(path.join(DIR, id)));
  return {
    // 지금 쓰는 스킨 (폴더가 없어졌으면 기본 디자인)
    current: () => (exists(cur) ? cur : 'default'),
    list,
    select(id) {
      id = String(id || 'default');
      if (!exists(id)) throw new Error('없는 스킨입니다: ' + id);
      cur = id;
      save();
    },
    anim: () => anim,
    setAnim(a) { if (!ANIMS.includes(a)) throw new Error('없는 애니메이션입니다: ' + a); anim = a; save(); },
    replay() { replay++; },
    // 오버레이에 보내는 값
    view() { return { boardSkin: this.current(), boardFx: { anim, replay } }; },
    // 터널·LAN 으로 열어 줘도 되는 스킨 파일인지 (점수판 그림 · skin.json 만)
    isSkinFile: p => FILE_RE.test(p),
  };
};
