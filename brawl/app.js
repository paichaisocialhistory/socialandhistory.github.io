// 교내 브롤스타즈 대회 - 학생 화면
(() => {
  'use strict';

  const CFG = window.BRAWL_CONFIG || {};
  const API = window.BrawlAPI;
  const B = window.Bracket;
  const V = window.BrawlView;
  const esc = V.esc;
  const app = document.getElementById('app');

  let data = null;      // 서버의 공개 정보
  let loadedAt = 0;
  let loadError = '';
  let auth = null;      // 내 팀 확인: { captainNo, pin, teamId }
  let myTeam = null;
  let myEditable = false;
  let lastDone = null;  // 방금 신청한 팀

  document.title = CFG.TITLE || document.title;
  document.getElementById('brandText').textContent = CFG.TITLE || '교내 브롤스타즈 대회';

  // ---------- 불러오기 ----------
  async function load() {
    try {
      data = await API.call('public');
      loadError = '';
      loadedAt = Date.now();
    } catch (e) {
      loadError = e.message || '불러오지 못했어요.';
    }
  }
  const teamsById = () => {
    const o = {};
    (data ? data.teams : []).forEach((t) => { o[t.id] = t; });
    return o;
  };
  const qualifiedTeams = () => data.teams.filter((t) => t.kind === 'qualified');
  const qualifierTeams = () => data.teams.filter((t) => t.kind === 'qualifier');
  const todayKst = () => { const k = V.kst(data.now); return `${k.y}-${String(k.m).padStart(2, '0')}-${String(k.d).padStart(2, '0')}`; };
  const pad2 = (n) => String(n).padStart(2, '0');

  // ---------- 공통 ----------
  let toastTimer;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }
  function route() {
    const [page, sub] = location.hash.replace(/^#\/?/, '').split('/');
    return { page: page || 'home', sub: sub || '' };
  }
  const go = (hash) => { if (location.hash !== hash) location.hash = hash; else render(); };

  function renderDemo() {
    const el = document.getElementById('demo');
    el.innerHTML = V.demoBar();
    V.bindDemoBar(async () => { auth = null; myTeam = null; await load(); render(); });
  }

  function render() {
    const r = route();
    document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.page === r.page || (r.page === 'apply' && a.dataset.page === 'home')));
    if (!data) {
      app.innerHTML = `<section class="card narrow"><h1 class="h2">연결하지 못했어요</h1><p class="muted">${esc(loadError)}</p>
        <button class="btn primary" id="retry" type="button">다시 시도</button></section>`;
      document.getElementById('retry').onclick = async () => { app.innerHTML = '<p class="loading">불러오는 중…</p>'; await load(); render(); };
      return;
    }
    if (r.page === 'apply') return renderApply('qualifier');
    if (r.page === 'register') return renderApply('qualified');
    if (r.page === 'done' && lastDone) return renderDone();
    if (r.page === 'teams') return renderTeams();
    if (r.page === 'qualifier') return renderQualifier();
    if (r.page === 'main') return renderMain();
    if (r.page === 'my') return r.sub === 'edit' && myTeam ? renderEdit() : renderMy();
    return renderHome();
  }

  // ---------- 일정 ----------
  function steps() {
    const rules = data.rules;
    const now = new Date(data.now).getTime();
    const t = (s) => new Date(s).getTime();
    const today = todayKst();
    const days = CFG.QUALIFIER_DAYS || [];
    const reg = rules.qualifiedRegister, ap = rules.qualifierApply;
    const state = (p) => (p.open ? 'now' : now > t(p.end) ? 'done' : 'next');
    const playing = days.length && today >= days[0] && today <= days[days.length - 1];
    const played = days.length && today > days[days.length - 1];
    return [
      { key: 'reg', icon: '🎟️', title: '본선 진출팀 등록', when: V.periodText(reg), desc: `이미 본선에 오른 ${rules.qualifiedSlots}팀이 팀 정보를 등록해요.`, state: state(reg) },
      { key: 'apply', icon: '📝', title: `예선 신청 (${rules.grade}학년)`, when: V.periodText(ap), desc: '반별로 팀을 꾸려 신청해요.', state: state(ap) },
      { key: 'draw', icon: '🎲', title: '예선 대진 발표', when: CFG.DRAW_TEXT || '', desc: '신청 팀 수에 맞춰 예선 방식을 정하고 대진을 발표해요.', state: data.qualifier ? 'done' : now > t(ap.end) && !ap.open ? 'now' : 'next' },
      { key: 'qual', icon: '⚔️', title: '예선', when: V.daysText(days), desc: `본선에 오를 ${rules.qualifierSlots}팀을 뽑아요.`, state: playing ? 'now' : played ? 'done' : 'next' },
      { key: 'main', icon: '🏆', title: '본선 8강', when: CFG.MAIN_DATE_TEXT || '추후 공지', desc: `진출팀 ${rules.qualifiedSlots} + 예선 통과 ${rules.qualifierSlots} = 8팀 토너먼트`, state: played ? 'now' : 'next' },
    ];
  }

  // ---------- 홈 ----------
  function renderHome() {
    const rules = data.rules;
    const st = steps();
    const nQ = qualifierTeams().length, nR = qualifiedTeams().length;
    const applyOpen = rules.qualifierApply.open, regOpen = rules.qualifiedRegister.open;
    const fmt = B.FORMATS[data.qualifier ? data.qualifier.format : B.recommend(nQ)];
    app.innerHTML = `
      <section class="hero">
        <p class="hero-kicker">${esc(V.periodText(rules.qualifierApply))} 예선 신청</p>
        <h1 class="hero-title">${esc(CFG.TITLE || '교내 브롤스타즈 대회')}</h1>
        <p class="hero-sub">${esc(CFG.SUBTITLE || '')}</p>
        <div class="slots" aria-label="본선 8자리">
          ${Array.from({ length: rules.qualifiedSlots }, (_, i) => `<span class="slot ${i < nR ? 'on' : ''}" title="본선 진출팀">${i < nR ? '★' : ''}</span>`).join('')}
          ${Array.from({ length: rules.qualifierSlots }, () => '<span class="slot open" title="예선 통과 자리">?</span>').join('')}
        </div>
        <p class="hero-note">본선 8자리 = 진출팀 <b>${rules.qualifiedSlots}</b> + 예선 통과 <b>${rules.qualifierSlots}</b></p>
        <div class="hero-cta">
          ${applyOpen ? '<a class="btn primary big" href="#/apply">📝 예선 신청하기</a>' : ''}
          ${regOpen ? `<a class="btn ${applyOpen ? '' : 'primary'} big" href="#/register">🎟️ 본선 진출팀 등록</a>` : ''}
          ${!applyOpen && !regOpen ? `<a class="btn primary big" href="#/${data.qualifier ? 'qualifier' : 'teams'}">${data.qualifier ? '⚔️ 예선 대진 보기' : '👀 참가 팀 보기'}</a>` : ''}
        </div>
        ${!applyOpen && new Date(data.now) < new Date(rules.qualifierApply.start)
          ? `<p class="hero-note">예선 신청은 <b>${esc(V.dateText(rules.qualifierApply.start))}</b>부터 열려요.</p>` : ''}
      </section>

      <section class="stats">
        <a class="stat" href="#/teams"><span class="stat-num">${nR}<small>/${rules.qualifiedSlots}</small></span><span class="stat-label">본선 진출팀 등록</span></a>
        <a class="stat" href="#/teams"><span class="stat-num">${nQ}<small>팀</small></span><span class="stat-label">예선 신청</span></a>
        <a class="stat" href="#/qualifier"><span class="stat-num small">${esc(fmt ? fmt.name : '')}</span><span class="stat-label">${data.qualifier ? '예선 방식 (확정)' : '지금 신청 수라면'}</span></a>
      </section>

      <section class="card">
        <h2 class="h2">📅 대회 일정</h2>
        <ol class="timeline">
          ${st.map((s) => `
            <li class="step ${s.state}">
              <span class="step-icon">${s.state === 'done' ? '✔' : s.icon}</span>
              <div class="step-body">
                <div class="step-title">${esc(s.title)} ${s.state === 'now' ? '<span class="badge hot">진행 중</span>' : ''}</div>
                <div class="step-when">${esc(s.when)}</div>
                <div class="step-desc">${esc(s.desc)}</div>
              </div>
            </li>`).join('')}
        </ol>
      </section>

      <section class="card">
        <h2 class="h2">📝 예선 신청 안내</h2>
        <ul class="list">
          <li><b>${esc(rules.grade)}학년</b>만 신청할 수 있어요. 팀은 <b>반별</b>로 꾸려요 (1~${rules.classCount}반, 팀원 모두 같은 반).</li>
          <li>팀원 <b>${rules.minMembers}명</b> + 후보 ${rules.maxMembers - rules.minMembers}명까지. 한 사람은 한 팀에만 들어갈 수 있어요.</li>
          ${rules.maxTeamsPerClass > 0 ? `<li>반마다 최대 <b>${rules.maxTeamsPerClass}팀</b>까지 신청할 수 있어요.</li>` : ''}
          <li>대표(첫 번째 팀원) 학번과 직접 정한 <b>PIN 4자리</b>로, 신청 기간 안에는 언제든 고치거나 취소할 수 있어요.</li>
          <li>예선 방식은 <b>신청 팀 수</b>에 따라 정해져요. <a href="#/qualifier">자세히 보기</a></li>
        </ul>
      </section>

      <section class="card">
        <h2 class="h2">🎮 경기 규칙</h2>
        <ul class="list">${(CFG.RULES_TEXT || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        ${CFG.CONTACT ? `<p class="muted">${esc(CFG.CONTACT)}</p>` : ''}
      </section>`;
  }

  // ---------- 신청 폼 ----------
  function teamForm(kind, team, mode) {
    const rules = data.rules;
    const m = (team && team.members) || [];
    const cls = team ? team.cls : '';
    const rows = Array.from({ length: rules.maxMembers }, (_, i) => {
      const x = m[i] || {};
      const optional = i >= rules.minMembers;
      return `
        <div class="member ${optional ? 'optional' : ''}">
          <div class="member-head">${i === 0 ? '① 대표' : optional ? `${'①②③④⑤'[i]} 후보 <small>(선택)</small>` : `${'①②③④⑤'[i]} 팀원`}</div>
          <div class="member-grid">
            <input name="no${i}" inputmode="numeric" maxlength="5" placeholder="학번" aria-label="${i + 1}번째 학번" value="${esc(x.no || '')}">
            <input name="nm${i}" maxlength="10" placeholder="이름" aria-label="${i + 1}번째 이름" value="${esc(x.name || '')}">
            <input name="nick${i}" maxlength="20" placeholder="게임 닉네임" aria-label="${i + 1}번째 게임 닉네임" value="${esc(x.nick || '')}">
            <input name="tag${i}" maxlength="14" placeholder="#태그 (선택)" aria-label="${i + 1}번째 플레이어 태그" value="${esc(x.tag || '')}">
          </div>
        </div>`;
    }).join('');
    return `
      <form id="teamForm" class="form" novalidate autocomplete="off">
        ${kind === 'qualified' && mode !== 'edit' ? `
          <label>등록 코드
            <input name="code" maxlength="30" placeholder="선생님께 받은 코드" required>
            <small>이미 본선에 진출한 팀만 받은 코드예요.</small>
          </label>` : ''}
        <div class="row2">
          <label>${kind === 'qualified' ? '대표 반' : '반'}
            <select name="cls" required>
              <option value="">반 고르기</option>
              ${Array.from({ length: rules.classCount }, (_, i) => `<option value="${i + 1}" ${Number(cls) === i + 1 ? 'selected' : ''}>${i + 1}반</option>`).join('')}
            </select>
          </label>
          <label>팀 이름
            <input name="name" maxlength="20" placeholder="예: 3반 젬도둑" value="${esc(team ? team.name : '')}" required>
          </label>
        </div>
        <fieldset class="members">
          <legend>팀원 <small>${rules.minMembers}명 + 후보 ${rules.maxMembers - rules.minMembers}명까지${kind === 'qualifier' ? ` · 모두 ${esc(rules.grade)}학년 같은 반` : ''}</small></legend>
          <p class="muted small" id="noHint">학번 5자리 예: ${esc(rules.grade)}학년 ${cls || 1}반 5번 → ${esc(rules.grade)}${pad2(cls || 1)}05</p>
          ${rows}
          <p class="muted small">플레이어 태그는 게임 프로필의 #으로 시작하는 코드예요. 몰라도 신청할 수 있어요.</p>
        </fieldset>
        <label>하고 싶은 말 <small>(선택)</small>
          <input name="message" maxlength="100" placeholder="예: 저녁 7시 이후에 경기 가능해요" value="${esc(team ? team.message : '')}">
        </label>
        ${mode === 'edit' ? `
          <label>새 PIN <small>(바꿀 때만, 숫자 4자리)</small>
            <input name="newPin" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password">
          </label>` : `
          <div class="row2">
            <label>PIN 정하기 <small>숫자 4자리</small>
              <input name="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" required>
            </label>
            <label>PIN 한 번 더
              <input name="pin2" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" required>
            </label>
          </div>
          <p class="muted small">PIN은 나중에 신청 내용을 고치거나 취소할 때 써요. 팀원끼리만 알고 있으세요.</p>`}
        <label class="check"><input type="checkbox" name="agree" ${mode === 'edit' ? 'checked' : ''}>
          <span>팀원 모두 대회 일정에 참여할 수 있고, <a href="#/" target="_blank">경기 규칙</a>을 지킬게요.</span></label>
        <p id="formError" class="error" role="alert" hidden></p>
        <button class="btn primary big" type="submit">${mode === 'edit' ? '고친 내용 저장' : kind === 'qualified' ? '본선 진출팀 등록하기' : '예선 신청하기'}</button>
      </form>`;
  }

  function collect(form) {
    const rules = data.rules;
    const members = [];
    for (let i = 0; i < rules.maxMembers; i++) {
      const m = {
        no: form['no' + i].value.replace(/\D/g, ''),
        name: form['nm' + i].value.replace(/\s+/g, ' ').trim(),
        nick: form['nick' + i].value.replace(/\s+/g, ' ').trim(),
        tag: form['tag' + i].value.trim(),
      };
      if (m.no || m.name || m.nick || m.tag) members.push(m);
    }
    return {
      cls: Number(form.cls.value) || 0,
      name: form.name.value.replace(/\s+/g, ' ').trim(),
      members,
      message: form.message.value.trim(),
    };
  }

  function check(kind, p, form, mode) {
    const rules = data.rules;
    if (kind === 'qualified' && mode !== 'edit' && !form.code.value.trim()) return '등록 코드를 써 주세요.';
    if (!p.cls) return '반을 골라 주세요.';
    if (!p.name) return '팀 이름을 써 주세요.';
    if (p.members.length < rules.minMembers) return `팀원을 ${rules.minMembers}명 이상 써 주세요.`;
    const pad = pad2(p.cls);
    for (let i = 0; i < p.members.length; i++) {
      const m = p.members[i], who = `${i + 1}번째 팀원`;
      if (!/^\d{5}$/.test(m.no)) return `${who}의 학번을 5자리 숫자로 써 주세요.`;
      if (!m.name) return `${who}의 이름을 써 주세요.`;
      if (!m.nick) return `${who}의 게임 닉네임을 써 주세요.`;
      if (kind === 'qualifier' && m.no[0] !== rules.grade) return `예선은 ${rules.grade}학년만 신청할 수 있어요. (${who}: ${m.no})`;
      if (kind === 'qualifier' && m.no.slice(1, 3) !== pad) return `팀원은 모두 ${p.cls}반이어야 해요. (${who}: ${m.no})`;
    }
    if (new Set(p.members.map((m) => m.no)).size !== p.members.length) return '같은 학번이 두 번 들어 있어요.';
    if (mode === 'edit') {
      if (form.newPin.value && !/^\d{4}$/.test(form.newPin.value)) return '새 PIN은 숫자 4자리로 써 주세요.';
    } else {
      if (!/^\d{4}$/.test(form.pin.value)) return 'PIN을 숫자 4자리로 정해 주세요.';
      if (form.pin.value !== form.pin2.value) return 'PIN 두 개가 서로 달라요.';
    }
    if (!form.agree.checked) return '맨 아래 확인란에 체크해 주세요.';
    return '';
  }

  function bindForm(kind, mode, onSubmit) {
    const form = document.getElementById('teamForm');
    const err = document.getElementById('formError');
    const hint = document.getElementById('noHint');
    form.cls.addEventListener('change', () => {
      const c = form.cls.value || 1;
      hint.textContent = `학번 5자리 예: ${data.rules.grade}학년 ${c}반 5번 → ${data.rules.grade}${pad2(c)}05`;
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const p = collect(form);
      const msg = check(kind, p, form, mode);
      err.hidden = !msg;
      err.textContent = msg;
      if (msg) return;
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      const label = btn.textContent;
      btn.textContent = '보내는 중…';
      try {
        await onSubmit(p, form);
      } catch (ex) {
        err.textContent = ex.message || '보내지 못했어요. 다시 시도해 주세요.';
        err.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = label;
      }
    });
  }

  function renderApply(kind) {
    const rules = data.rules;
    const p = kind === 'qualified' ? rules.qualifiedRegister : rules.qualifierApply;
    const title = kind === 'qualified' ? '🎟️ 본선 진출팀 등록' : `📝 예선 신청 (${rules.grade}학년)`;
    const full = kind === 'qualified' && qualifiedTeams().length >= rules.qualifiedSlots;
    if (!p.open || full) {
      const before = new Date(data.now) < new Date(p.start);
      app.innerHTML = `
        <section class="card narrow center">
          <h1 class="h2">${title}</h1>
          <p class="big-emoji">${full ? '✅' : before ? '⏰' : '🔒'}</p>
          <p>${full ? `본선 진출팀 ${rules.qualifiedSlots}팀이 모두 등록했어요.`
            : before ? `<b>${esc(V.dateText(p.start))}</b>부터 열려요.` : '신청 기간이 끝났어요.'}</p>
          <p class="muted">기간: ${esc(V.periodText(p))}</p>
          <a class="btn" href="#/teams">참가 팀 보기</a>
        </section>`;
      return;
    }
    app.innerHTML = `
      <section class="card narrow wide-form">
        <p class="kicker">기간 ${esc(V.periodText(p))}${p.force === 'open' ? ' · 지금 특별히 열려 있음' : ''}</p>
        <h1 class="h2">${title}</h1>
        ${kind === 'qualified'
          ? `<p class="muted">이미 본선에 오른 팀만 등록해요. 선생님께 받은 <b>등록 코드</b>가 필요해요. (${qualifiedTeams().length}/${rules.qualifiedSlots}팀 등록됨)</p>`
          : `<p class="muted">같은 반 친구들과 팀을 꾸려 신청하세요. 지금까지 <b>${qualifierTeams().length}팀</b>이 신청했어요.</p>`}
        ${teamForm(kind, null, 'new')}
      </section>`;
    bindForm(kind, 'new', async (payload, form) => {
      const body = Object.assign({ kind, pin: form.pin.value }, payload);
      if (kind === 'qualified') body.code = form.code.value.trim();
      const res = await API.call('register', body);
      lastDone = res.team;
      auth = { captainNo: res.team.members[0].no, pin: form.pin.value, teamId: res.team.id };
      myTeam = res.team;
      myEditable = true;
      await load();
      go('#/done');
    });
  }

  function teamDetail(t, full) {
    return `
      <div class="team-detail">
        <div class="team-title"><span class="cls big">${esc(t.cls)}반</span> <b>${esc(t.name)}</b>
          <span class="badge ${t.kind === 'qualified' ? 'gold' : ''}">${t.kind === 'qualified' ? '본선 진출팀' : '예선'}</span></div>
        <table class="mini">
          <thead><tr>${full ? '<th>학번</th>' : ''}<th>이름</th><th>닉네임</th>${full ? '<th>태그</th>' : ''}</tr></thead>
          <tbody>${t.members.map((m, i) => `<tr>${full ? `<td>${esc(m.no)}</td>` : ''}<td>${esc(m.name)}${i === 0 ? ' <small class="muted">대표</small>' : ''}</td><td>${esc(m.nick)}</td>${full ? `<td>${esc(m.tag || '')}</td>` : ''}</tr>`).join('')}</tbody>
        </table>
        ${full && t.message ? `<p class="muted small">💬 ${esc(t.message)}</p>` : ''}
      </div>`;
  }

  function renderDone() {
    const t = lastDone;
    app.innerHTML = `
      <section class="card narrow center">
        <p class="big-emoji">🎉</p>
        <h1 class="h2">${t.kind === 'qualified' ? '등록 완료!' : '예선 신청 완료!'}</h1>
        <p class="muted">대표 학번 <b>${esc(t.members[0].no)}</b>과 정한 <b>PIN</b>을 꼭 기억하세요. '내 팀'에서 고치거나 취소할 수 있어요.</p>
      </section>
      <section class="card narrow">${teamDetail(t, true)}</section>
      <div class="narrow-actions">
        <a class="btn" href="#/teams">참가 팀 보기</a>
        <a class="btn primary" href="#/qualifier">예선 방식 보기</a>
      </div>`;
  }

  // ---------- 참가 팀 ----------
  function teamCard(t) {
    return `
      <li class="team ${t.kind}">
        <span class="cls big">${esc(t.cls)}반</span>
        <div class="team-body">
          <b class="team-name">${esc(t.name)}</b>
          <span class="team-members">${t.members.map((m) => `<span title="${esc(m.name)}">${esc(m.nick)}</span>`).join('')}</span>
        </div>
      </li>`;
  }

  function renderTeams() {
    const rules = data.rules;
    const qd = qualifiedTeams(), qr = qualifierTeams();
    const byClass = {};
    qr.forEach((t) => { byClass[t.cls] = (byClass[t.cls] || 0) + 1; });
    const empty = Math.max(0, rules.qualifiedSlots - qd.length);
    app.innerHTML = `
      <section class="card">
        <div class="group-head"><h2 class="h2">🎟️ 본선 진출팀</h2><span class="muted">${qd.length}/${rules.qualifiedSlots} 등록</span></div>
        <ul class="teams">
          ${qd.map(teamCard).join('')}
          ${Array.from({ length: empty }, () => '<li class="team empty"><span class="cls big">?</span><div class="team-body"><b class="team-name">등록 기다리는 중</b></div></li>').join('')}
        </ul>
      </section>
      <section class="card">
        <div class="group-head"><h2 class="h2">📝 예선 신청팀</h2><span class="muted">${qr.length}팀</span></div>
        <div class="class-chips">
          ${Array.from({ length: rules.classCount }, (_, i) => `<span class="cchip ${byClass[i + 1] ? 'on' : ''}">${i + 1}반${byClass[i + 1] ? ` <b>${byClass[i + 1]}</b>` : ''}</span>`).join('')}
        </div>
        ${qr.length ? `<ul class="teams">${qr.slice().sort((a, b) => a.cls - b.cls).map(teamCard).join('')}</ul>`
          : `<p class="muted">아직 신청한 팀이 없어요.${rules.qualifierApply.open ? ' <a href="#/apply">첫 번째로 신청하기</a>' : ''}</p>`}
        <p class="muted small">이름은 가운데 글자를 가리고, 게임 닉네임만 보여 줘요.</p>
      </section>`;
  }

  // ---------- 예선 ----------
  function renderQualifier() {
    const n = qualifierTeams().length;
    const state = { teams: teamsById(), q: data.qualifier, matches: data.matches };
    if (data.qualifier) {
      app.innerHTML = `<div class="page-head"><h1 class="h1">⚔️ 예선</h1>${refreshBtn()}</div>
        ${V.qualifier(state)}
        <section class="card soft"><h3 class="h3">예선 방식은 이렇게 정했어요</h3>${V.formatGuide(data.qualifier.teamCount)}</section>`;
      bindRefresh();
      return;
    }
    const rec = B.recommend(n);
    const p = B.plan(n, rec);
    app.innerHTML = `
      <div class="page-head"><h1 class="h1">⚔️ 예선</h1></div>
      <section class="card">
        <p class="kicker">예선 ${esc(V.daysText(CFG.QUALIFIER_DAYS))} · 대진 발표 ${esc(CFG.DRAW_TEXT || '')}</p>
        <h2 class="h2">신청 팀 수에 따라 방식이 바뀌어요</h2>
        <p class="muted">본선 남은 자리는 <b>${data.rules.qualifierSlots}자리</b>. 신청이 끝나면 선생님이 팀 수에 맞는 방식으로 대진을 만들어요.
          같은 반 팀은 되도록 다른 조에 들어가요.</p>
        <div class="now-box">
          <div><span class="muted">지금 신청</span><b class="now-num">${n}팀</b></div>
          <div><span class="muted">이대로라면</span><b>${esc(B.FORMATS[rec].name)}</b>
            <small>${rec === 'direct' ? '예선 없이 진출' : `${p.groups.length > 1 ? `${p.groups.join('·')}팀씩 3개 조 · ` : ''}모두 ${p.matches}경기 · ${esc(p.perTeam)}`}</small></div>
        </div>
        ${V.formatGuide(n)}
        <p class="muted small">팀 수와 일정에 따라 선생님이 다른 방식을 고를 수도 있어요. 풀리그에서 동률이면 추가 경기로 정해요.</p>
      </section>`;
  }

  // ---------- 본선 ----------
  function renderMain() {
    const rules = data.rules;
    const teams = teamsById();
    const state = { teams, q: data.qualifier, matches: data.matches };
    const qr = data.qualifier ? B.qualifierResult(data.qualifier, data.matches) : null;
    const qd = qualifiedTeams();
    const slots = [];
    for (let i = 0; i < rules.qualifiedSlots; i++) slots.push(qd[i] ? V.teamChip(qd[i]) : '<span class="tbd">본선 진출팀 (등록 전)</span>');
    for (let i = 1; i <= rules.qualifierSlots; i++) {
      const id = qr && qr.slots[i - 1];
      slots.push(id && teams[id] ? V.teamChip(teams[id]) : `<span class="tbd">${esc(B.slotLabel(data.qualifier, i))}</span>`);
    }
    app.innerHTML = `
      <div class="page-head"><h1 class="h1">🏆 본선 8강</h1>${data.main ? refreshBtn() : ''}</div>
      <p class="muted">${esc(CFG.MAIN_DATE_TEXT || '')}</p>
      ${data.main ? `<section class="card">${V.main(state)}</section>` : `
        <section class="card">
          <h2 class="h2">본선에 오르는 8팀</h2>
          <ol class="eight">${slots.map((s, i) => `<li class="${i < rules.qualifiedSlots ? 'q' : 'w'}">${s}</li>`).join('')}</ol>
          <p class="muted small">8팀이 모이면 대진을 추첨해요. 첫 경기에서는 되도록 같은 반끼리 만나지 않게 해요.</p>
        </section>`}`;
    bindRefresh();
  }

  function refreshBtn() { return '<button class="btn small" id="refresh" type="button">↻ 새로고침</button>'; }
  function bindRefresh() {
    const b = document.getElementById('refresh');
    if (b) b.onclick = async () => { b.disabled = true; await load(); render(); toast('최신 결과를 불러왔어요.'); };
  }

  // ---------- 내 팀 ----------
  function renderMy() {
    if (myTeam && auth) {
      app.innerHTML = `
        <section class="card narrow">
          <p class="kicker">내 팀</p>
          ${teamDetail(myTeam, true)}
          ${myEditable ? `
            <div class="actions">
              <a class="btn primary" href="#/my/edit">✏️ 고치기</a>
              <button class="btn danger" id="cancelTeam" type="button">신청 취소</button>
            </div>` : '<p class="notice">신청 기간이 끝나서 고칠 수 없어요. 바꿀 것이 있으면 선생님께 말씀드려 주세요.</p>'}
          <button class="btn-link" id="logout" type="button">다른 팀 확인하기</button>
        </section>`;
      document.getElementById('logout').onclick = () => { auth = null; myTeam = null; render(); };
      const c = document.getElementById('cancelTeam');
      if (c) c.onclick = async () => {
        if (!confirm(`'${myTeam.name}' 팀 신청을 취소할까요? 취소하면 다시 신청해야 해요.`)) return;
        c.disabled = true;
        try {
          await API.call('cancel', auth);
          auth = null; myTeam = null;
          await load();
          toast('신청을 취소했어요.');
          go('#/teams');
        } catch (e) { toast(e.message); c.disabled = false; }
      };
      return;
    }
    app.innerHTML = `
      <section class="card narrow">
        <h1 class="h2">🔎 내 팀 확인·고치기</h1>
        <p class="muted">신청할 때 쓴 <b>대표(첫 번째 팀원) 학번</b>과 <b>PIN</b>을 넣으세요.</p>
        <form id="lookupForm" class="form" novalidate autocomplete="off">
          <label>대표 학번 <input name="no" inputmode="numeric" maxlength="5" placeholder="30105"></label>
          <label>PIN <input name="pin" type="password" inputmode="numeric" maxlength="4"></label>
          <p id="lookupError" class="error" role="alert" hidden></p>
          <button class="btn primary big" type="submit">확인</button>
        </form>
        <p class="muted small">PIN을 잊었으면 선생님께 말씀드려 주세요.</p>
      </section>`;
    document.getElementById('lookupForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const err = document.getElementById('lookupError');
      const a = { captainNo: f.no.value.replace(/\D/g, ''), pin: f.pin.value };
      if (!/^\d{5}$/.test(a.captainNo) || !/^\d{4}$/.test(a.pin)) { err.textContent = '학번 5자리와 PIN 4자리를 써 주세요.'; err.hidden = false; return; }
      const btn = f.querySelector('button');
      btn.disabled = true;
      try {
        const res = await API.call('lookup', a);
        auth = Object.assign(a, { teamId: res.team.id });
        myTeam = res.team;
        myEditable = res.editable;
        render();
      } catch (ex) {
        err.textContent = ex.message; err.hidden = false;
      } finally { btn.disabled = false; }
    });
  }

  function renderEdit() {
    if (!myEditable) return go('#/my');
    app.innerHTML = `
      <section class="card narrow wide-form">
        <a class="back" href="#/my">← 내 팀</a>
        <h1 class="h2">✏️ 신청 내용 고치기</h1>
        ${teamForm(myTeam.kind, myTeam, 'edit')}
      </section>`;
    bindForm(myTeam.kind, 'edit', async (payload, form) => {
      const body = Object.assign({}, auth, payload, { newPin: form.newPin.value });
      const res = await API.call('update', body);
      myTeam = res.team;
      auth = { captainNo: res.team.members[0].no, pin: form.newPin.value || auth.pin, teamId: res.team.id };
      await load();
      toast('저장했어요.');
      go('#/my');
    });
  }

  // ---------- 시작 ----------
  window.addEventListener('hashchange', async () => {
    window.scrollTo(0, 0);
    render();
    if (Date.now() - loadedAt > 30000) { await load(); if (!document.querySelector('#teamForm')) render(); }
  });
  renderDemo();
  load().then(render);
})();
