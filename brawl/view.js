// 대진표·순위표 그리기 (학생 화면과 관리자 화면이 함께 씀)
window.BrawlView = (function () {
  'use strict';
  const B = window.Bracket;
  const CFG = window.BRAWL_CONFIG || {};
  const DOW = '일월화수목금토';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 한국 시간으로 바꿈
  function kst(d) {
    const t = new Date(new Date(d).getTime() + 9 * 3600 * 1000);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), dow: DOW[t.getUTCDay()], h: t.getUTCHours(), min: t.getUTCMinutes() };
  }
  function dayLabel(day) {
    if (!day) return '';
    const [y, m, d] = day.split('-').map(Number);
    return `${m}/${d}(${DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
  }
  function dateText(iso) { const k = kst(iso); return `${k.m}월 ${k.d}일(${k.dow})`; }
  function periodText(p) {
    if (!p) return '';
    const a = kst(p.start), b = kst(p.end);
    return a.m === b.m ? `${a.m}월 ${a.d}일(${a.dow}) ~ ${b.d}일(${b.dow})` : `${dateText(p.start)} ~ ${dateText(p.end)}`;
  }
  function daysText(days) {
    if (!days || !days.length) return '';
    if (days.length === 1) return dayLabel(days[0]);
    const a = days[0].split('-').map(Number), b = days[days.length - 1].split('-').map(Number);
    return `${a[1]}월 ${a[2]}일 ~ ${a[1] === b[1] ? '' : b[1] + '월 '}${b[2]}일`;
  }

  // ---------- 팀 이름 ----------
  function teamChip(t, opts) {
    if (!t) return '<span class="tbd">미정</span>';
    return `<span class="tname">${esc(t.name)}</span>${opts && opts.noClass ? '' : ` <span class="cls">${esc(t.cls)}반</span>`}`;
  }

  function sideLabel(raw, id, ctx) {
    if (id && id !== 'BYE' && ctx.teams[id]) return teamChip(ctx.teams[id]);
    if (raw === 'BYE' || id === 'BYE') return '<span class="tbd">부전승</span>';
    if (!raw) return '<span class="tbd">미정</span>';
    const p = raw.indexOf(':');
    const kind = raw.slice(0, p), ref = raw.slice(p + 1);
    if (kind === 'QS') return `<span class="tbd">${esc(B.slotLabel(ctx.q, Number(ref)))}</span>`;
    const src = ctx.byId[ref];
    if (src) return `<span class="tbd">${esc(src.roundName)}${src.order ? ' ' + src.order + '경기' : ''} ${kind === 'W' ? '승자' : '패자'}</span>`;
    return '<span class="tbd">미정</span>';
  }

  function matchCard(m, ctx) {
    const r = ctx.res[m.id] || {};
    const played = r.played;
    const when = [dayLabel(m.day), m.time].filter(Boolean).join(' ');
    const side = (raw, id, score) => {
      const cls = played ? (r.winner === id ? 'win' : 'lose') : r.bye && r.winner === id ? 'win' : '';
      return `<div class="m-side ${cls}"><span class="m-team">${sideLabel(raw, id, ctx)}</span><span class="m-score">${played ? esc(score) : ''}</span></div>`;
    };
    const clickable = ctx.editable && !r.bye;
    return `
      <div class="match ${played ? 'done' : ''} ${r.bye ? 'bye' : ''} ${clickable ? 'clickable' : ''}" data-id="${esc(m.id)}" ${clickable ? 'tabindex="0" role="button"' : ''}>
        <div class="m-meta"><span>${esc(m.roundName)}</span><span>${r.bye ? '부전승' : esc(when || '시간 미정')}</span></div>
        ${side(m.a, r.a, m.scoreA)}
        ${side(m.b, r.b, m.scoreB)}
        ${m.note ? `<div class="m-note">${esc(m.note)}</div>` : ''}
      </div>`;
  }

  function context(state, matches, slot) {
    const byId = {};
    matches.forEach((m) => { byId[m.id] = m; });
    return { teams: state.teams, q: state.q, byId, res: B.resolve(matches, slot), editable: !!state.editable };
  }

  // 토너먼트: 라운드를 세로줄로
  function koBracket(matches, ctx) {
    const rounds = {};
    matches.forEach((m) => { (rounds[m.round] = rounds[m.round] || []).push(m); });
    const keys = Object.keys(rounds).map(Number).sort((a, b) => a - b);
    return `<div class="bracket" style="--cols:${keys.length}">
      ${keys.map((k) => {
        const list = rounds[k].sort((a, b) => a.order - b.order);
        const main = list.filter((m) => m.roundName !== '3·4위전');
        const extra = list.filter((m) => m.roundName === '3·4위전');
        return `<div class="b-col">
          <div class="b-head">${esc(main[0] ? main[0].roundName : '')}</div>
          <div class="b-list">${main.map((m) => matchCard(m, ctx)).join('')}</div>
          ${extra.length ? `<div class="b-head small">3·4위전</div><div class="b-extra">${extra.map((m) => matchCard(m, ctx)).join('')}</div>` : ''}
        </div>`;
      }).join('')}
    </div>`;
  }

  function standingsTable(g, ctx, need) {
    const adv = new Set(g.advancing);
    const tieSet = new Set(g.tie ? g.tie.candidates : []);
    return `<div class="table-wrap"><table class="standings">
      <thead><tr><th>순위</th><th class="left">팀</th><th>경기</th><th>승</th><th>패</th><th title="이긴 판 - 진 판">세트 득실</th></tr></thead>
      <tbody>${g.rows.map((r) => `
        <tr class="${adv.has(r.id) ? 'adv' : ''} ${tieSet.has(r.id) ? 'tie' : ''}">
          <td>${r.rank}${r.tied ? '<small>=</small>' : ''}</td>
          <td class="left">${teamChip(ctx.teams[r.id])}${adv.has(r.id) ? ' <span class="badge go">진출</span>' : ''}${r.h2h === 'win' ? ' <small class="muted">맞대결 승</small>' : ''}</td>
          <td>${r.played}</td><td><b>${r.w}</b></td><td>${r.l}</td><td>${r.sf - r.sa > 0 ? '+' : ''}${r.sf - r.sa}</td>
        </tr>`).join('')}</tbody>
    </table></div>
    ${g.rows.length && !g.complete && !g.tie ? `<p class="muted small">상위 ${need}팀이 본선에 올라가요. 순위: 승 → 세트 득실 → 이긴 판 수 → 맞대결</p>` : ''}`;
  }

  function leagueMatches(matches, ctx) {
    const rounds = {};
    matches.forEach((m) => { (rounds[m.round] = rounds[m.round] || []).push(m); });
    return `<div class="rounds">${Object.keys(rounds).map(Number).sort((a, b) => a - b).map((k) => `
      <div class="round"><div class="b-head">${k}라운드 <small>${esc(dayLabel(rounds[k][0].day))}</small></div>
      <div class="round-list">${rounds[k].sort((a, b) => a.order - b.order).map((m) => matchCard(m, ctx)).join('')}</div></div>`).join('')}
    </div>`;
  }

  // 예선 전체
  function qualifier(state) {
    const q = state.q;
    if (!q) return '';
    const qm = state.matches.filter((m) => m.stage === 'Q');
    const qr = B.qualifierResult(q, state.matches);
    const ctx = context(state, qm);
    const fmt = B.FORMATS[q.format] || {};
    const need = q.format === 'league' ? B.SLOTS : 1;
    const adv = qr.slots.map((id, i) => `<li>${id ? teamChip(state.teams[id]) : `<span class="tbd">${esc(B.slotLabel(q, i + 1))}</span>`}</li>`).join('');
    let html = `
      <section class="card">
        <p class="kicker">예선 방식 · ${esc(q.teamCount || 0)}팀 신청</p>
        <h2 class="h2">${esc(fmt.name || '')}</h2>
        <p class="muted">${esc(fmt.desc || '')}</p>
        <div class="advance-box ${qr.complete ? 'done' : ''}">
          <b>${qr.complete ? '🎉 본선 진출 확정' : '본선 진출 3자리'}</b>
          <ol class="adv-list">${adv || '<li><span class="tbd">신청 팀 없음</span></li>'}</ol>
        </div>
      </section>`;
    if (q.format === 'direct') return html;
    qr.groups.forEach((g) => {
      const gm = qm.filter((m) => m.group === g.key);
      html += `
        <section class="card group" id="group-${esc(g.key)}">
          <div class="group-head">
            <h3 class="h3">${esc(g.name)}</h3>
            <span class="muted small">${g.progress ? `${g.progress.done}/${g.progress.total}경기 끝남` : ''}</span>
          </div>
          ${g.tie ? `<div class="notice warn">⚖️ ${g.tie.rank}위가 동률이에요. 운영진이 추가 경기(1판)로 ${g.tie.need}팀을 정해요.${state.tieSlot ? state.tieSlot(g) : ''}</div>` : ''}
          ${g.rows ? standingsTable(g, ctx, need) : ''}
          ${q.format === 'gko' ? koBracket(gm, ctx) : leagueMatches(gm, ctx)}
        </section>`;
    });
    return html;
  }

  // 본선
  function main(state) {
    const qr = state.q ? B.qualifierResult(state.q, state.matches) : null;
    const slot = (i) => (qr ? qr.slots[i - 1] : '');
    const mm = state.matches.filter((m) => m.stage === 'M');
    const ctx = context(state, mm, slot);
    const final = mm.find((m) => m.roundName === '결승');
    const champ = final && ctx.res[final.id] && ctx.res[final.id].played ? state.teams[ctx.res[final.id].winner] : null;
    return `
      ${champ ? `<div class="champ">🏆 우승 <b>${esc(champ.name)}</b> <span class="cls">${esc(champ.cls)}반</span></div>` : ''}
      ${koBracket(mm, ctx)}`;
  }

  // 신청 팀 수에 따른 예선 방식 안내표
  function formatGuide(n) {
    const rows = [
      { range: '0~3팀', f: 'direct', test: (k) => k <= 3 },
      { range: '4~6팀', f: 'league', test: (k) => k >= 4 && k <= 6 },
      { range: '7~12팀', f: 'gleague', test: (k) => k >= 7 && k <= 12 },
      { range: '13팀 이상', f: 'gko', test: (k) => k >= 13 },
    ];
    const ex = { direct: '-', league: '4팀: 팀당 3경기 · 6팀: 팀당 5경기', gleague: '9팀: 3팀씩 3개 조, 팀당 2경기', gko: '15팀: 5팀씩 3개 조, 최대 3경기' };
    return `<div class="table-wrap"><table class="guide-table">
      <thead><tr><th>신청 팀 수</th><th class="left">예선 방식</th><th class="left">예시</th></tr></thead>
      <tbody>${rows.map((r) => `<tr class="${n != null && r.test(n) ? 'now' : ''}">
        <td>${r.range}${n != null && r.test(n) ? ' <span class="badge">지금</span>' : ''}</td>
        <td class="left"><b>${esc(B.FORMATS[r.f].name)}</b><br><small>${esc(B.FORMATS[r.f].desc)}</small></td>
        <td class="left"><small>${esc(ex[r.f])}</small></td></tr>`).join('')}</tbody>
    </table></div>`;
  }

  // 체험 모드 날짜 바꾸기 줄
  function demoBar() {
    const api = window.BrawlAPI;
    if (!api.demo) return '';
    return `<div class="demo-bar">
      <span><b>체험 모드</b> · 이 기기에만 저장돼요 (관리자 비밀번호·등록 코드: <code>demo</code>)</span>
      <label>오늘이라고 치기 <input type="datetime-local" id="demoNow" value="${esc(api.getDemoNow())}"></label>
      <button class="btn small" type="button" id="demoNowClear">실제 시각</button>
      <button class="btn small danger" type="button" id="demoReset">체험 기록 지우기</button>
    </div>`;
  }
  function bindDemoBar(onChange) {
    const api = window.BrawlAPI;
    const now = document.getElementById('demoNow');
    if (!now) return;
    now.addEventListener('change', () => { api.setDemoNow(now.value); onChange(); });
    document.getElementById('demoNowClear').addEventListener('click', () => { api.setDemoNow(''); now.value = ''; onChange(); });
    document.getElementById('demoReset').addEventListener('click', () => {
      if (!confirm('체험 모드에서 넣은 팀과 경기 기록을 모두 지울까요?')) return;
      api.resetDemo(); onChange();
    });
  }

  return { esc, kst, dayLabel, dateText, periodText, daysText, teamChip, matchCard, koBracket, qualifier, main, formatGuide, demoBar, bindDemoBar, context, CFG };
})();
