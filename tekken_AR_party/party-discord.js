// 파티 모드 — 디스코드 버튼 화면 (A)
// 채널에는 "파티 게시판" 메시지 하나만 두고 계속 고쳐 씁니다.
// 개인 카드와 선택은 모두 "나만 보기" 메시지로 보여 줍니다 (선수별 비공개 채널 없음).
// 버튼 ID: ap:join · ap:leave · ap:me · ap:refresh · ap:pick:<카드> · ap:win:<keep|loot|new> · ap:adopt:<카드> · ap:dice · ap:stand:<사용자>
const hex = c => parseInt(String(c || '#888888').replace('#', ''), 16);
const btn = (label, id, style = 1, disabled = false) => ({ type: 2, style, label: String(label).slice(0, 78), custom_id: id, disabled });
const row = (...b) => ({ type: 1, components: b.slice(0, 5) });
const WIN_KO = { keep: '✋ 내 카드 유지', loot: '🏴‍☠️ 상대 카드 약탈', new: '🎁 새 카드 받기' };
const STATUS_KO = { waiting: '선택 기다리는 중', preparing: '너 입양 선택 중', revealed: '증강 공개 · 경기 중', done: '끝남' };

function createPartyDiscord({ party }) {
  const cardEmbed = (c, title) => {
    if (!c) return { title: `${title ? title + ' · ' : ''}증강 없음`, description: '이번 경기에는 증강이 없습니다.', color: 0x555555 };
    return { title: `${title ? title + ' · ' : ''}[${c.tierName}] ${c.name}`, color: hex(c.color), description: `**효과** ${c.effect}\n**시점** ${c.timing}${c.memo ? `\n\n📝 ${c.memo}` : ''}` };
  };
  const uidOfName = name => { const P = party.raw(); const m = P && P.members.find(x => x.name === name); return m ? m.uid : null; };
  function extrasLines(extras, names) {
    const x = extras || {}, out = [];
    for (const s of ['p1', 'p2']) if (x[`dice_${s}`]) out.push(`🎲 ${names[s === 'p1' ? 'p2' : 'p1']} → **${x[`dice_${s}`].label}** 버튼 봉인`);
    for (const s of ['p1', 'p2']) if (x[`stand_${s}`] && x[`stand_${s}`].name) out.push(`🧍 스탠드 술사: **${names[s]}** 대신 **${x[`stand_${s}`].name}** 플레이`);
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
          const ex = extrasLines(c.extras, { p1: c.p1.name, p2: c.p2.name }); if (ex.length) e.description += '\n' + ex.join('\n');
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
      const x = m.extras[`stand_${d.side}`] || {}, holder = E.S.players[m[d.side]].name;
      return { content: `🧍 **${m.round}** · ${holder} 대신 ${x.uid ? `<@${x.uid}>` : `**${x.name}**`} 플레이!`, allowed_mentions: { users: x.uid ? [x.uid] : [] } };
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
    if (pd && pd.type === 'stand') {
      const rows = []; for (let i = 0; i < pd.options.length && rows.length < 4; i += 5) rows.push(row(...pd.options.slice(i, i + 5).map(o => btn(o.name, `ap:stand:${o.uid}`, 1))));
      out.embeds = [cardEmbed(v.match && v.match.mine, '이번 경기에 쓰는 증강')];
      out.components = [...rows, refresh];
      return say(`🧍 **스탠드 술사** — 이번 경기(vs ${v.match ? v.match.opponent : '?'})를 나 대신 플레이할 사람을 지목해 주세요.`);
    }
    out.embeds.push(cardEmbed(v.card, '내 증강'));
    let text;
    if (v.phase === 'done') text = v.isChampion ? `🏆 **우승했어요! 축하합니다!**` : `게임이 끝났어요. 우승: **${v.champion}**`;
    else if (v.status === 'eliminated') text = '탈락했어요. 수고했어요! 남은 경기를 같이 구경해요 🙌';
    else if (v.match) {
      const mt = v.match;
      if (mt.status === 'revealed') {
        out.embeds.push(cardEmbed(mt.theirs, `상대 ${mt.opponent}의 증강`));
        const ex = extrasLines(mt.extras, mt.side === 'p1' ? { p1: v.name, p2: mt.opponent } : { p1: mt.opponent, p2: v.name });
        text = `⚔️ **${mt.round}** vs **${mt.opponent}** — 증강 공개! 경기 시작${mt.notes.length ? '\n📣 ' + mt.notes.join(' / ') : ''}${ex.length ? '\n' + ex.join('\n') : ''}`;
        if (mt.mine && v.card && mt.mine.id !== v.card.id) out.embeds[0] = cardEmbed(mt.mine, '이번 경기에 쓰는 증강');
        if (mt.canDice) out.components.push(row(btn('🎲 잡기 면역 라운드 굴리기 (1~5)', 'ap:dice', 1)));
      } else text = `⚔️ 다음 상대: **${mt.opponent}** (${mt.round})\n${mt.current ? '곧 증강이 공개됩니다.' : '앞 경기가 끝나면 차례가 와요.'}`;
    } else text = v.waitingFor ? `⏳ ${v.waitingFor}` : '다음 경기를 기다리는 중이에요.';
    out.components.push(refresh);
    return say(text);
  }

  // ---------------- 버튼 처리 ----------------
  function onButton(id, user) {
    const [, action, ...rest] = id.split(':'); const arg = rest.join(':');
    const neu = body => ({ mode: 'new', body }), upd = body => ({ mode: 'update', body });
    const inPanel = ['refresh', 'pick', 'win', 'adopt', 'dice', 'stand', 'loser'].includes(action);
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
      if (action === 'stand') { party.act(user.id, 'stand', arg); return upd(renderPanel(user.id, `✅ 지목 완료: **${party.nameOf(arg)}** 님이 대신 플레이합니다.`)); }
      if (action === 'dice') { const v = party.act(user.id, 'dice'); const d = v.match && v.match.extras.lastDice; return upd(renderPanel(user.id, `🎲 잡기 면역 라운드: **${d ? d.value : '?'}라운드**`)); }
      return neu({ content: '알 수 없는 버튼입니다.' });
    } catch (e) {
      return inPanel ? upd(renderPanel(user.id, '⚠ ' + e.message)) : neu({ content: '⚠ ' + e.message });
    }
  }

  return { renderBoard, renderClosed, renderFeed, renderPanel, onButton };
}

module.exports = { createPartyDiscord };
