# 즐기기용 페이지 만들기: template.html + 규칙(engine.js · party.js) + VS 화면 + 카드 데이터 + 효과음 → 증강-능력-대전.html (한 파일)
# 규칙과 VS 연출은 프로그램 코드를 그대로 넣습니다 (따로 고칠 필요 없음). 아래 파일을 고친 뒤 다시 실행하세요:
#   engine.js · data/augments.json · config/characters.json · public/sfx.js · public/vs-fx.js · public/scoreboard.js · public/asks-ui.js · public/common.js
#   ../tekken_AR_party/party.js · ../tekken_AR_party/public/overlay-vs.html   (파티 모드 폴더가 옆에 있어야 함)
# 실행:  python fun/build.py
import json, os

R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PARTY = os.path.join(os.path.dirname(R), 'tekken_AR_party')
def rd(*p):
    return open(os.path.join(*p), encoding='utf-8').read()
def js(s):   # <script> 안에 넣어도 안전하게
    return s.replace('</script', '<\\/script')

t = rd(R, 'fun', 'template.html')
deck = json.load(open(os.path.join(R, 'data', 'augments.json'), encoding='utf-8'))
chars = json.load(open(os.path.join(R, 'config', 'characters.json'), encoding='utf-8'))
sfx = rd(R, 'public', 'sfx.js')
engine = rd(R, 'engine.js')
party = rd(PARTY, 'party.js')
mods = {k: rd(PARTY, k + '.js') for k in ('bans', 'fate', 'arrow', 'picks')}

# 즐기기용: 증강 공개는 버튼을 눌렀을 때 (파티 모드는 고르면 바로 공개)
old = 'if (m && E.canReveal(m)) E.reveal(m.id);'
assert old in party, 'party.js 의 자동 공개 줄을 찾지 못했습니다'
party = party.replace(old, 'if (m && E.canReveal(m) && !P.holdReveal) E.reveal(m.id);')

# VS 화면: 파티 모드의 overlay-vs.html 을 그대로 쓰되, 서버 대신 이 페이지에서 경기 정보를 받음
ov = rd(PARTY, 'public', 'overlay-vs.html')
shim = """<style>html{background:#0b0d14}</style><!-- 게임 중 화면일 때 뒤에 게임 대신 어두운 바탕 -->
<script>
// 즐기기용 페이지 안의 VS 화면: 효과음은 바깥 페이지 것을 같이 쓰고, 경기 정보는 바깥 페이지에서 받음
window.SFX = parent.SFX;
(() => { const real = window.fetch.bind(window);
  window.fetch = async (u, o) => { u = String(u);
    if (u.startsWith('/api/party/overlay')) { const rev = Number(new URLSearchParams(u.split('?')[1] || '').get('rev')); const v = await parent.FUN.overlayWait(rev); return new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } }); }
    if (u.startsWith('/')) return new Response('{}', { status: 404 });
    return real(u, o); }; })();
</script>"""
tag = '<script src="/common.js"></script><script src="/scoreboard.js"></script><script src="/sfx.js"></script><script src="/coin-fx.js"></script><script src="/champ-fx.js"></script>'
assert tag in ov, 'overlay-vs.html 의 스크립트 줄을 찾지 못했습니다'
ov = ov.replace(tag, shim + '<script>' + js(rd(R, 'public', 'common.js')) + '</script><script>' + js(rd(R, 'public', 'scoreboard.js')) + '</script><script>' + js(rd(R, 'public', 'coin-fx.js')) + '</script><script>' + js(rd(R, 'public', 'champ-fx.js')) + '</script>')
tag2 = '<script src="/vs-fx.js"></script>'
assert tag2 in ov, 'overlay-vs.html 의 vs-fx.js 줄을 찾지 못했습니다'
ov = ov.replace(tag2, '<script>' + js(rd(R, 'public', 'vs-fx.js')) + '</script>')

t = (t.replace('__SFX__', 'window.SFX_LAZY = true;\n' + js(sfx) + '\nwindow.SFX = SFX;   // VS 화면(iframe)이 같이 씀')
      .replace('__ASKS__', js(rd(R, 'public', 'asks-ui.js')))
      .replace('__ENGINE__', js(engine))
      .replace('__PICKS__', '\n'.join("def('%s', function (module, exports, require) {\n%s\n});" % (k, js(v)) for k, v in mods.items()))
      .replace('__PARTY__', js(party))
      .replace('__DECK__', js(json.dumps(deck, ensure_ascii=False)))
      .replace('__CHARS__', js(json.dumps(chars, ensure_ascii=False)))
      .replace('__OVERLAY__', json.dumps(ov, ensure_ascii=False).replace('</', '<\\/')))
open(os.path.join(R, 'fun', '증강-능력-대전.html'), 'w', encoding='utf-8').write(t)
print('만들었습니다: fun/증강-능력-대전.html')
