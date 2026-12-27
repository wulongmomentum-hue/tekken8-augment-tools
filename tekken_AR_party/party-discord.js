// 파티 모드 — 디스코드 버튼 화면 (A)
// 채널에는 "파티 게시판" 메시지 하나만 두고 계속 고쳐 씁니다.
// 개인 카드와 선택은 모두 "나만 보기" 메시지로 보여 줍니다 (선수별 비공개 채널 없음).
// 버튼 ID: ap:join · ap:leave · ap:me · ap:refresh · ap:pick:<카드> · ap:win:<keep|loot|new> · ap:adopt:<카드> · ap:dice · ap:ask:<입력>:<선택>
// 공개 후 입력(밴 · 봉인술 · 거울 · 스핑크스 등): 버튼 · 캐릭터 목록(ap:chars) · 입력 창(ap:form → ap:modal)으로 참가자가 직접 (docs/adr/0014)
const hex = c => parseInt(String(c || '#888888').replace('#', ''), 16);
const btn = (label, id, style = 1, disabled = false) => ({ type: 2, style, label: String(label).slice(0, 78), custom_id: id, disabled });
const row = (...b) => ({ type: 1, components: b.slice(0, 5) });
const WIN_KO = { keep: '✋ 내 카드 유지', loot: '🏴‍☠️ 상대 카드 약탈', new: '🎁 새 카드 받기' };
const STATUS_KO = { waiting: '선택 기다리는 중', preparing: '너 입양 선택 중', revealed: '증강 공개 · 경기 중', done: '끝남' };

const enc = id => String(id).replace(/:/g, '~'), dec = id => String(id).replace(/~/g, ':');   // 입력 id 의 ':' 는 버튼 ID 구분자와 겹쳐서 바꿔 씀
const field = (id, label, o = {}) => row({ type: 4, custom_id: id, label: label.slice(0, 45), style: o.long ? 2 : 1, required: true, min_length: o.min || 1, max_length: o.max || 40, placeholder: (o.ph || '').slice(0, 100) });

function createPartyDiscord({ party }) {
  const drafts = {};   // 캐릭터 목록에서 고르는 중인 것: '사용자:입력id' → { 목록 번호: [캐릭터 id] }
  const cardEmbed = (c, title) => {
    if (!c) return { title: `${title ? title + ' · ' : ''}증강 없음`, description: '이번 경기에는 증강이 없습니다.', color: 0x555555 };
    return { title: `${title ? title + ' · ' : ''}[${c.tierName}] ${c.name}`, color: hex(c.color), description: `**효과** ${c.effect}\n**시점** ${c.timing}${c.memo ? `\n\n📝 ${c.memo}` : ''}` };
  };
  const uidOfName = name => { const P = party.raw(); const m = P && P.members.find(x => x.name === name); return m ? m.uid : null; };
  function extrasLines(extras, names, dlc) {
    const x = extras || {}, out = (dlc || []).map(t => `⚠ ${t}`);
    for (const s of ['p1', 'p2']) if (x[`dice_${s}`]) out.push(`🎲 ${names[s === 'p1' ? 'p2' : 'p1']} → **${x[`dice_${s}`].label}** 버튼 봉인`);
    for (const s of ['p1', 'p2']) if (x[`stand_${s}`] && x[`stand_${s}`].name) out.push(`🧍 스탠드 술사: **${names[s]}** 대신 **${x[`stand_${s}`].name}** 플레이`);
    for (const s of ['p1', 'p2']) {
      const o = names[s === 'p1' ? 'p2' : 'p1'], b = x[`ban_${s}`], f = x[`fate_${s}`], sl = x[`seal_${s}`], mr = x[`mirror_${s}`], r = x[`rand_${s}`];
      if (b && b.chars && b.chars.length) out.push(`🚫 ${o} 사용 금지: **${b.chars.map(c => c.ko).join(' · ')}**`);
      if (f && f.chosen) out.push(`🎯 ${o} 캐릭터 고정: **${f.chosen.ko}**`);
      if (sl && sl.moves && sl.moves.length) out.push(`🔒 ${o} 봉인: **${sl.moves.join(' · ')}**`);
      if (mr) out.push(`🪞 거울: **${mr.char.name}** 미러전`);
      if (r && !r.blocked) out.push(`🎲 ${names[s]} ${r.cardName}: 이번 게임 **${r.name}**`);
    }
    if (x.mirrorChar) out.push(`🪞 랜덤 미러전 캐릭터: **${x.mirrorChar.name}**`);
    if (x.coin) out.push(`🪙 동전 결과: **${x.coin.result}**${x.coin.winner ? ` → ${names[x.coin.winner]} 승리` : ''}`);
    if (x.randomChar) out.push(`🎰 랜덤 캐릭터: **${x.randomChar.name}**`);
    if (x.lastDice) out.push(`🎲 주사위(1~${x.lastDice.sides}): **${x.lastDice.value}**`);
    return out;
  }

  // ---------------- 게시판 ----------------
  function renderBoard() {
    const v = party.view(); if (!v.open) return null;
    const e = { title: `🎮 ${v.title}`, color: 0xf2c14e, fields: [], footer: { text: '개인 카드와 선택은 🎴 버튼을 누르면 나만 보이게 나옵니다.' } };
    let comps = [];
    if (v.status === 'lobby') {
      e.description = `**참가 모집 중!** (${v.members.length}/${v.maxPlayers}명)\n✋ **참가하기**를 누르고 기다려 주세요. 방장이 시작하면 🎴 버튼으로 첫 증강을 고릅니다.`;
      e.fields.push({ name: '참가자', value: v.members.length ? v.members.map((m, i) => `${i + 1}. ${m.name}`).join('\n').slice(0, 1020) : '아직 아무도 없어요' });
      comps = [row(btn('✋ 참가하기', 'ap:join', 3, v.members.length >= v.maxPlayers), btn('나가기', 'ap:leave', 2), btn('🎴 내 상태', 'ap:me', 1))];
    } else {
      if (v.status === 'done' && v.champion) e.description = `🏆 **우승: ${v.champion.name}**${v.champion.card ? ` — 마지막 증강 [${v.champion.card.tierName}] ${v.champion.card.name}` : ''}${v.third ? `\n🥉 3위: **${v.third}**` : ''}\n함께해 주셔서 감사합니다!`;
      else if (v.current) {
        const c = v.current;
        const wait = c.blockers.length ? `\n⏳ 고르는 중: ${c.blockers.join(', ')}` : '';
        e.description = `**지금 경기 · ${c.round}**\n⚔️ **${c.p1.name}** vs **${c.p2.name}** — ${STATUS_KO[c.status] || c.status}${wait}`;
        if (c.status === 'revealed') {
          e.description += `\n> ${c.p1.name}: ${c.p1.card ? c.p1.card.name : '증강 없음'}\n> ${c.p2.name}: ${c.p2.card ? c.p2.card.name : '증강 없음'}`;
          const ex = extrasLines(c.extras, { p1: c.p1.name, p2: c.p2.name }, c.dlc); if (ex.length) e.description += '\n' + ex.join('\n');
        }
      }
      const picking = v.members.filter(m => m.pending === 'initialPick').map(m => m.name);
      if (picking.length && v.status === 'playing') e.fields.push({ name: '🎴 첫 증강 고르는 중', value: picking.join(', ').slice(0, 1020) });
      if (v.bracket) for (const rd of v.bracket) {
        const lines = rd.slots.filter(s => s.a || s.b).map(s => {
          if (s.bye) return `${s.w} (부전승)`;
          const nm = n => n ? (s.w === n ? `**${n}** 🏆` : s.w ? `~~${n}~~` : n) : '?';
          return `${s.now ? '▶ ' : ''}${nm(s.a)} vs ${nm(s.b)}`;
        });
        if (lines.length) e.fields.push({ name: rd.name, value: lines.join('\n').slice(0, 1020), inline: rd.slots.length <= 2 });
      }
      comps = v.status === 'done' ? [row(btn('🎴 내 기록', 'ap:me', 2))] : [row(btn('🎴 내 카드 · 선택하기', 'ap:me', 1))];
    }
    return { content: '', embeds: [e], components: comps };
  }
  function renderClosed(last) {
    return { content: '', embeds: [{ title: `🎮 ${last.title}`, color: 0x555555, description: `파티가 종료되었습니다.${last.champion ? `\n🏆 우승: **${last.champion}**` : ''}` }], components: [] };
  }

  // ---------------- 채널 알림 (간소하게 · 대회 프로그램과 같은 모양) ----------------
  // 채널에는 게임 시작 · 경기 시작(두 사람 부르기) · 스탠드 지목(대신할 사람 부르기) · 판에서 진 사람 부르기 · 결과 한 줄 · 우승만 올림.
  // 카드 내용과 효과는 VS 화면과 각자의 "🎴 내 상태", 진행 상황은 게시판에서 봄.
  function renderFeed(f) {
    const P = party.raw(), E = party.engine(); if (!P || !E) return null;
    const d = f.data || {}, m = d.matchId && E.S.matches[d.matchId];
    if (f.type === 'start') return { content: `🎮 **게임 시작!** ${d.count}명 참가 — 🎴 버튼으로 첫 증강을 골라 주세요` };
    if (f.type === 'reveal' && m) {
      const v = E.matchView(m), ids = [uidOfName(v.p1.name), uidOfName(v.p2.name)];
      const who = i => ids[i] ? `<@${ids[i]}>` : `**${[v.p1, v.p2][i].name}**`;
      return { content: `⚔️ **${m.round}** · ${who(0)} vs ${who(1)} — 경기 시작!`, allowed_mentions: { users: ids.filter(Boolean) } };
    }
    if (f.type === 'stand' && m) {
      const x = m.extras[`stand_${d.side}`] || {}, holder = E.S.players[m[d.side]].name, uid = x.name && uidOfName(x.name);
      return x.name ? { content: `🧍 **${m.round}** · ${holder} 대신 ${uid ? `<@${uid}>` : `**${x.name}**`} 플레이!`, allowed_mentions: { users: uid ? [uid] : [] } } : null;
    }
    if (f.type === 'ask' && m) {   // 공개 후 입력할 사람 부르기
      const nm = E.S.players[m[d.side]].name, uid = uidOfName(nm);
      return { content: `✍ ${uid ? `<@${uid}>` : `**${nm}**`} 입력할 차례예요: **${d.title}** — 🎴 버튼을 눌러 주세요`, allowed_mentions: { users: uid ? [uid] : [] } };
    }
    if (f.type === 'loserPick' && m) {   // 판에서 진 사람 부르기 (안 부르면 본인이 모름)
      const nm = E.S.players[m[d.side]].name, uid = uidOfName(nm);
      return { content: `😤 ${uid ? `<@${uid}>` : `**${nm}**`} 다음 판 전에 🎴 버튼에서 카드 유지 / 바꾸기를 골라 주세요`, allowed_mentions: { users: uid ? [uid] : [] } };
    }
    if (f.type === 'result' && m && !m.winner) return null;   // 올리기 전에 결과가 취소됨
    if (f.type === 'result' && m) {   // 예) 🏁 1라운드 #1 · [샹크스!! 팔이!!!] 레우기 vs [원등룰] 철권고수 · 2 : 1 · 🏆 레우기 승리!
      const v = E.matchView(m), who = side => `${m.eff && m.eff[side] ? `[${E.cardName(m.eff[side])}] ` : ''}**${v[side].name}**`;
      const sc = d.score ? ` · **${d.score.p1} : ${d.score.p2}**` : '';
      return { content: `🏁 **${d.final ? '결승' : m.round}** · ${who('p1')} vs ${who('p2')}${sc} · 🏆 **${v[m.winner].name}** 승리!` };
    }
    if (f.type === 'champion') { const v = party.view(); return { content: `🏆 **우승: ${v.champion.name}!**${v.third ? ` · 🥉 3위: **${v.third}**` : ''} 축하합니다 🎉` }; }
    return null;   // update(경기 정보 바뀜) 등은 채널에 안 올림 — 게시판과 VS 화면에 나옴
  }

  // ---------------- 공개 후 입력 (나만 보기 패널 안) ----------------
  const ASK_HELP = {
    ban: '상대가 이번 대진에서 쓸 수 없는 캐릭터예요. 정하면 바로 공개돼요.',
    fateSubmit: '이번 대진에서 내가 쓸 후보예요. 다 내면 상대가 그중 1개를 고르고, 나는 그 캐릭터를 써야 해요.',
    fatePick: '상대가 낸 후보예요. 상대는 이번 대진 내내 이 캐릭터를 써야 해요.',
    mirror: '이번에 쓸 내 캐릭터예요. 상대는 이 캐릭터로 미러전을 해야 해요.\n⚠ 유료(DLC) 캐릭터는 상대에게 없을 수 있어요. 없으면 그 게임은 상대 패배로 처리돼요.',
    seal: '상대가 이번 대진에서 쓸 수 없는 기술이에요. 바로 공개돼요.',
    sphinxQ: '철권에 관한 O/X 문제를 내 주세요. 상대가 틀리면 상대 증강이 제거돼요. (정답은 상대에게 안 보여요)',
    sphinxA: '틀리면 내 증강이 제거돼요!',
    release: '지금 내게 걸린 제약 중 하나를 풀 수 있어요.',
    arrow: '고르는 즉시 동전을 던져요. 고른 면이 나오면 이 대진을 이기고, 아니면 져요.',
    stand: '이번 대진을 나 대신 플레이할 사람이에요. 주최자도 괜찮아요. 목록에 없으면 방장에게 말해 주세요.',
  };
  const LISTS = 25;   // 디스코드 목록 하나에 넣을 수 있는 개수
  const askN = a => (a.kind === 'mirror' ? 1 : a.n);
  const picked = (uid, a) => Object.values(drafts[`${uid}:${a.id}`] || {}).flat();
  function askPanel(uid, v, a, out, say, refresh) {
    out.embeds = [cardEmbed(v.match.mine, '내 증강'), cardEmbed(v.match.theirs, `상대 ${v.match.opponent}의 증강`)];
    const id = enc(a.id), q = a.question ? `\n\n❓ **${a.question}**` : '';
    if (a.chars) {   // 캐릭터 고르기: 한 목록이 25개까지라 나눠서 보여 줌
      const n = askN(a), d = drafts[`${uid}:${a.id}`] || {}, on = picked(uid, a), rows = [];
      for (let i = 0; i * LISTS < a.chars.length; i++) {
        const part = a.chars.slice(i * LISTS, (i + 1) * LISTS), sel = d[i] || [];
        rows.push({ type: 1, components: [{ type: 3, custom_id: `ap:chars:${id}:${i}`, min_values: 0, max_values: Math.min(n, part.length), placeholder: `${part[0].ko} ~ ${part[part.length - 1].ko}`, options: part.map(c => ({ label: c.ko + (c.dlc ? ' (유료 DLC)' : ''), value: c.id, default: sel.includes(c.id) })) }] });
      }
      const ko = on.map(x => (a.chars.find(c => c.id === x) || {}).ko).join(' · ');
      out.components = [...rows, row(btn(`✅ 이대로 정하기 (${on.length}/${n})`, `ap:charsok:${id}`, 3, on.length !== n), btn('🔄 새로 고침', 'ap:refresh', 2))];
      return say(`✍ **${a.title}**\n${ASK_HELP[a.kind] || ''}\n\n고른 캐릭터: ${ko ? `**${ko}**` : '아직 없음'} (${on.length}/${n})${on.length > n ? ` — ${on.length - n}개를 빼 주세요` : ''}`);
    }
    if (a.kind === 'seal' || a.kind === 'sphinxQ') {
      out.components = [row(btn(a.kind === 'seal' ? '✍ 기술명 적기' : '✍ 문제 내기', `ap:form:${id}`, 1)), refresh];
      return say(`✍ **${a.title}**\n${ASK_HELP[a.kind]}`);
    }
    const bs = (a.options || []).slice(0, 20).map(o => btn(o.label, `ap:ask:${id}:${o.k}`, 1)), rows = [];
    for (let i = 0; i < bs.length; i += 5) rows.push(row(...bs.slice(i, i + 5)));
    out.components = [...rows, refresh];
    return say(`✍ **${a.title}**\n${ASK_HELP[a.kind] || ''}${q}`);
  }
  const myAsk = (uid, id) => { const v = party.me(uid), a = v.pending && v.pending.type === 'ask' && v.pending.ask; if (!a || a.id !== id) throw new Error('이미 정해졌거나 지금 입력할 차례가 아니에요.'); return a; };
  function askForm(a) {
    const comps = a.kind === 'seal' ? Array.from({ length: a.n }, (_, i) => field(`m${i}`, `금지할 기술명${a.n > 1 ? ` ${i + 1}` : ''}`, { ph: '예: 나락 떨구기, 초풍' }))
      : [field('q', '참/거짓 문제', { long: true, min: 4, max: 200, ph: '예: 카즈야는 미시마 헤이하치의 아들이다' }), field('a', '정답 (O 또는 X)', { max: 2, ph: 'O' })];
    return { custom_id: `ap:modal:${enc(a.id)}`, title: a.title.slice(0, 45), components: comps };
  }
  const ox = t => ({ O: 'O', o: 'O', '0': 'O', 'ㅇ': 'O', X: 'X', x: 'X', 'ㅌ': 'X' }[String(t || '').trim()] || '');

  // ---------------- 나만 보기 개인 패널 ----------------
  function renderPanel(uid, head) {
    const v = party.me(uid);
    const out = { content: '', embeds: [], components: [] };
    const say = t => { out.content = (head ? head + '\n\n' : '') + t; return out; };
    const refresh = row(btn('🔄 새로 고침', 'ap:refresh', 2));
    if (v.phase === 'none') return say('지금 열린 파티가 없어요.');
    if (!v.joined) return say(v.phase === 'lobby' ? '아직 참가하지 않았어요. 게시판의 **✋ 참가하기**를 눌러 주세요.' : '이번 판은 이미 시작했어요. 구경하면서 다음 판을 기다려 주세요!');
    if (v.phase === 'lobby') { out.components = [refresh]; return say(`✅ **${v.name}** 님 참가 완료 (${v.count}/${v.max}명)\n방장이 시작하면 이 버튼을 다시 눌러 첫 증강을 고르세요.`); }
    const pd = v.pending;
    if (pd && pd.type === 'initialPick') {
      out.embeds = pd.options.map((c, i) => cardEmbed(c, `후보 ${i + 1}`));
      out.components = [row(...pd.options.map((c, i) => btn(`${i + 1}. ${c.name}`, `ap:pick:${c.id}`, 1))), refresh];
      return say(`🎴 **첫 증강을 골라 주세요!** 아래 ${pd.options.length}장 중 하나를 고르면 이 판 동안 내 증강이 됩니다. (되돌릴 수 없어요)`);
    }
    if (pd && pd.type === 'afterWin') {
      out.embeds = [cardEmbed(pd.current, '✋ 지금 내 카드'), ...(pd.loot ? [cardEmbed(pd.loot, `🏴‍☠️ ${pd.from}의 카드 (약탈)`)] : []), ...(pd.newCard ? [cardEmbed(pd.newCard, '🎁 새로 받을 카드')] : [])];
      out.components = [row(...pd.options.map(o => btn(WIN_KO[o], `ap:win:${o}`, o === 'keep' ? 3 : o === 'loot' ? 4 : 1))), refresh];
      return say('🏆 **승리 축하해요!** 다음 경기 전에 하나를 골라 주세요. (되돌릴 수 없어요)');
    }
    if (pd && pd.type === 'loserPick') {
      out.embeds = pd.options.map(c => cardEmbed(c, c.id === pd.keep ? '✋ 지금 내 카드 (유지)' : '🎁 새 카드'));
      out.components = [row(...pd.options.map(c => btn(c.id === pd.keep ? `✋ 유지 — ${c.name}` : `🎁 ${c.name}`, `ap:loser:${c.id}`, c.id === pd.keep ? 3 : 1))), refresh];
      return say('😤 **이번 판은 졌어요.** 다음 판 전에 지금 카드를 유지할지, 새 카드로 바꿀지 골라 주세요. 바꾸면 증강이 다시 공개돼요.');
    }
    if (pd && pd.type === 'adopt') {
      out.embeds = pd.options.map(c => cardEmbed(c));
      out.components = [row(...pd.options.map(c => btn(c.name, `ap:adopt:${c.id}`, 1))), refresh];
      return say('🐶 **너 입양** — 버림 더미에서 나온 카드 중 하나를 골라 주세요.');
    }
    if (pd && pd.type === 'ask') return askPanel(uid, v, pd.ask, out, say, refresh);
    out.embeds.push(cardEmbed(v.card, '내 증강'));
    let text;
    if (v.phase === 'done') text = v.isChampion ? `🏆 **우승했어요! 축하합니다!**` : `게임이 끝났어요. 우승: **${v.champion}**`;
    else if (v.status === 'eliminated') text = '탈락했어요. 수고했어요! 남은 경기를 같이 구경해요 🙌';
    else if (v.match) {
      const mt = v.match;
      if (mt.status === 'revealed') {
        out.embeds.push(cardEmbed(mt.theirs, `상대 ${mt.opponent}의 증강`));
        const ex = extrasLines(mt.extras, mt.side === 'p1' ? { p1: v.name, p2: mt.opponent } : { p1: mt.opponent, p2: v.name }, mt.dlc);
        text = `⚔️ **${mt.round}** vs **${mt.opponent}** — 증강 공개! 경기 시작${mt.notes.length ? '\n📣 ' + mt.notes.join(' / ') : ''}${ex.length ? '\n' + ex.join('\n') : ''}`;
        if (mt.mine && v.card && mt.mine.id !== v.card.id) out.embeds[0] = cardEmbed(mt.mine, '이번 경기에 쓰는 증강');
        if (mt.canDice) out.components.push(row(btn('🎲 잡기 면역 라운드 굴리기 (1~5)', 'ap:dice', 1)));
      } else text = `⚔️ 다음 상대: **${mt.opponent}** (${mt.round})\n${mt.current ? '곧 증강이 공개됩니다.' : '앞 경기가 끝나면 차례가 와요.'}`;
    } else text = v.waitingFor ? `⏳ ${v.waitingFor}` : '다음 경기를 기다리는 중이에요.';
    out.components.push(refresh);
    return say(text);
  }

  // ---------------- 버튼 처리 ----------------
  // x.values: 목록에서 고른 값들, x.fields: 입력 창에 적은 글
  function onButton(id, user, x = {}) {
    const [, action, ...rest] = id.split(':'); const arg = rest.join(':');
    const neu = body => ({ mode: 'new', body }), upd = body => ({ mode: 'update', body });
    const inPanel = ['refresh', 'pick', 'win', 'adopt', 'dice', 'loser', 'ask', 'chars', 'charsok', 'form', 'modal'].includes(action);
    try {
      if (action === 'join') {
        const r = party.join(user.id, user.name);
        return neu({ content: r.already ? '이미 참가했어요. 시작을 기다려 주세요!' : `✅ **${r.name}** 님 참가 완료! 방장이 시작하면 🎴 버튼으로 첫 증강을 고르세요.` });
      }
      if (action === 'leave') { party.leave(user.id); return neu({ content: '나갔어요. 다시 하고 싶으면 ✋ 참가하기를 눌러 주세요.' }); }
      if (action === 'me') return neu(renderPanel(user.id));
      if (action === 'refresh') return upd(renderPanel(user.id));
      if (action === 'pick') { const v = party.act(user.id, 'pick', arg); return upd(renderPanel(user.id, `✅ 선택 완료! 내 증강: **${v.card ? v.card.name : '없음'}**`)); }
      if (action === 'win') { const v = party.act(user.id, 'win', arg); return upd(renderPanel(user.id, `✅ ${WIN_KO[arg]} → 내 증강: **${v.card ? v.card.name : '없음'}**`)); }
      if (action === 'loser') { const v = party.act(user.id, 'loser', arg); return upd(renderPanel(user.id, `✅ 다음 판 내 증강: **${v.card ? v.card.name : '없음'}**`)); }
      if (action === 'adopt') { const v = party.act(user.id, 'adopt', arg); return upd(renderPanel(user.id, `✅ 입양 완료: **${v.card ? v.card.name : '없음'}**`)); }
      if (['ask', 'chars', 'charsok', 'form', 'modal'].includes(action)) {
        const aid = dec(rest[0]), a = myAsk(user.id, aid), key = `${user.id}:${aid}`;
        if (action === 'form') return { mode: 'modal', body: askForm(a) };
        if (action === 'chars') { drafts[key] = { ...drafts[key], [rest[1]]: x.values || [] }; return upd(renderPanel(user.id)); }
        let value;
        if (action === 'ask') value = rest.slice(1).join(':');
        else if (action === 'charsok') { const on = picked(user.id, a); if (on.length !== askN(a)) throw new Error(`캐릭터를 ${askN(a)}개 골라 주세요.`); value = a.kind === 'mirror' ? on[0] : on; }
        else { const f = x.fields || {}; value = a.kind === 'seal' ? Array.from({ length: a.n }, (_, i) => String(f[`m${i}`] || '').trim()) : { q: String(f.q || '').trim(), a: ox(f.a) }; if (value.a === '') throw new Error('정답은 O 또는 X로 적어 주세요.'); }
        const v = party.act(user.id, 'ask', { id: aid, value }); delete drafts[key];
        const c = a.kind === 'arrow' && v.match && v.match.extras.coin;
        return upd(renderPanel(user.id, c ? `🪙 **${value}** 선택 → 동전 결과 **${c.result}** ${c.winner === v.match.side ? '— 🎉 승리!' : '— 아쉽게 졌어요'}` : '✅ 입력했어요!'));
      }
      if (action === 'dice') { const v = party.act(user.id, 'dice'); const d = v.match && v.match.extras.lastDice; return upd(renderPanel(user.id, `🎲 잡기 면역 라운드: **${d ? d.value : '?'}라운드**`)); }
      return neu({ content: '알 수 없는 버튼입니다.' });
    } catch (e) {
      return inPanel ? upd(renderPanel(user.id, '⚠ ' + e.message)) : neu({ content: '⚠ ' + e.message });
    }
  }

  return { renderBoard, renderClosed, renderFeed, renderPanel, onButton };
}

module.exports = { createPartyDiscord };
