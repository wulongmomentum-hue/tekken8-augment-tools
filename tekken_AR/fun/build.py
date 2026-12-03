# 즐기기용 페이지 만들기: template.html + 카드 데이터 + 효과음 → 증강-능력-대전.html (한 파일)
# 카드(data/augments.json)나 효과음(public/sfx.js)을 고친 뒤 실행:  python fun/build.py
import json, os
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
t = open(os.path.join(R, 'fun', 'template.html'), encoding='utf-8').read()
deck = json.load(open(os.path.join(R, 'data', 'augments.json'), encoding='utf-8'))
chars = json.load(open(os.path.join(R, 'config', 'characters.json'), encoding='utf-8'))
sfx = open(os.path.join(R, 'public', 'sfx.js'), encoding='utf-8').read()
t = t.replace('__SFX__', 'window.SFX_LAZY = true;\n' + sfx).replace('__DECK__', json.dumps(deck, ensure_ascii=False)).replace('__CHARS__', json.dumps(chars, ensure_ascii=False))
open(os.path.join(R, 'fun', '증강-능력-대전.html'), 'w', encoding='utf-8').write(t)
print('만들었습니다: fun/증강-능력-대전.html')
