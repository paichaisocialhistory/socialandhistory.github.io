// 교내 브롤스타즈 대회 - 관리자 화면
(() => {
  'use strict';

  const CFG = window.BRAWL_CONFIG || {};
  const API = window.BrawlAPI;
  const B = window.Bracket;
  const V = window.BrawlView;
  const esc = V.esc;
  const app = document.getElementById('app');
  const PW_KEY = 'brawl-admin-pw';

  let pw = sessionStorage.getItem(PW_KEY) || '';
  let data = null;
  let tab = 'teams';
  let qBuilder = null;   // { format, built }
  let mBuilder = null;   // { thirdPlace, built }

  // ---------- 공통 ----------
  let toastTimer;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3000);
  }
  const call = (action, payload) => API.call(action, Object.assign({ password: pw }, payload || {}));

  async function load() {
    data = await call('admin_data');
  }
  const teamsById = () => { const o = {}; data.teams.forEach((t) => { o[t.id] = t; }); return o; };
  const active = (kind) => data.teams.filter((t) => t.status === '신청' && t.kind === kind);
  const stageMatches = (s) => data.matches.filter((m) => m.stage === s);
  const nowIso = () => data.now;

  async function refresh(msg) {
    try { await load(); render(); if (msg) toast(msg); } catch (e) { toast(e.message); }
  }

  // ---------- 로그인 ----------
  function renderLogin(message) {
    document.getElementById('logout').hidden = true;
    app.innerHTML = `
      <section class="card narrow">
        <h1 class="h2">🔐 관리자 로그인</h1>
        <p class="muted">Apps Script 코드 맨 위에 정한 <b>ADMIN_PASSWORD</b>를 넣으세요.${API.demo ? ' (체험 모드: <code>demo</code>)' : ''}</p>
        <form id="loginForm" class="form" novalidate>
          <label>비밀번호 <input name="pw" type="password" autocomplete="current-password"></label>
          <p class="error" id="loginError" ${message ? '' : 'hidden'}>${esc(message || '')}</p>
          <button class="btn primary big" type="submit">들어가기</button>
        </form>
      </section>`;
    document.getElementById('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      pw = e.target.pw.value;
      const btn = e.target.querySelector('button');
      btn.disabled = true;
      try {
        await load();
        sessionStorage.setItem(PW_KEY, pw);
        render();
      } catch (ex) {
        renderLogin(ex.message);
      }
    });
  }

  function render() {
    if (!data) return renderLogin();
    document.getElementById('logout').hidden = false;
    const nQ = active('qualifier').length, nR = active('qualified').length;
    const tabs = [
      ['teams', `팀 (${nR}+${nQ})`], ['qualifier', '예선 대진·결과'], ['main', '본선 대진·결과'], ['settings', '신청 열기/닫기'],
    ];
    app.innerHTML = `
      <div class="page-head"><h1 class="h1">대회 관리</h1>
        <div class="actions" style="margin:0">
          ${data.sheetUrl && data.sheetUrl !== '#demo' ? `<a class="btn small" href="${esc(data.sheetUrl)}" target="_blank" rel="noopener">📊 스프레드시트</a>` : ''}
          <button class="btn small" id="reload" type="button">↻ 새로고침</button>
        </div>
      </div>
      <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" data-tab="${k}" class="${tab === k ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
      <div id="tabBody"></div>`;
    app.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; render(); }; });
    document.getElementById('reload').onclick = () => refresh('새로 불러왔어요.');
    const body = document.getElementById('tabBody');
    if (tab === 'teams') renderTeams(body);
    else if (tab === 'qualifier') renderQualifier(body);
    else if (tab === 'main') renderMain(body);
    else renderSettings(body);
  }

  // ---------- 팀 ----------
  function teamTable(list) {
    if (!list.length) return '<p class="muted">아직 없어요.</p>';
    return `<div class="table-wrap"><table class="admin-table">
      <thead><tr><th>반</th><th>팀명</th><th>팀원 (학번 · 이름 · 닉네임 · 태그)</th><th>하고 싶은 말</th><th>등록 / 수정</th><th></th></tr></thead>
      <tbody>${list.map((t) => `
        <tr class="${t.status === '취소' ? 'canceled' : ''}">
          <td>${esc(t.cls)}반</td>
          <td><b>${esc(t.name)}</b></td>
          <td>${t.members.map((m, i) => `${esc(m.no)} ${esc(m.name)} · ${esc(m.nick)}${m.tag ? ' · ' + esc(m.tag) : ''}${i === 0 ? ' <small>(대표)</small>' : ''}`).join('<br>')}</td>
          <td>${esc(t.message || '')}</td>
          <td><small>${esc(t.time)}${t.updated ? '<br>' + esc(t.updated) : ''}</small></td>
          <td>${t.status === '취소'
            ? `<button class="btn small" data-status="신청" data-id="${esc(t.id)}">복구</button>`
            : `<button class="btn small danger" data-status="취소" data-id="${esc(t.id)}">취소</button>`}</td>
        </tr>`).join('')}</tbody>
    </table></div>`;
  }

  function renderTeams(el) {
    const sort = (list) => list.slice().sort((a, b) => (a.status === b.status ? a.cls - b.cls : a.status === '취소' ? 1 : -1));
    const all = (kind) => sort(data.teams.filter((t) => t.kind === kind));
    const byClass = {};
    active('qualifier').forEach((t) => { byClass[t.cls] = (byClass[t.cls] || 0) + 1; });
    el.innerHTML = `
      <section class="card">
        <div class="group-head"><h2 class="h2">🎟️ 본선 진출팀</h2><span class="muted">${active('qualified').length}/${data.rules.qualifiedSlots}</span></div>
        ${teamTable(all('qualified'))}
      </section>
      <section class="card">
        <div class="group-head"><h2 class="h2">📝 예선 신청팀</h2><span class="muted">${active('qualifier').length}팀</span></div>
        <div class="class-chips">${Array.from({ length: data.rules.classCount }, (_, i) => `<span class="cchip ${byClass[i + 1] ? 'on' : ''}">${i + 1}반 <b>${byClass[i + 1] || 0}</b></span>`).join('')}</div>
        ${teamTable(all('qualifier'))}
        <p class="muted small">팀 정보를 직접 고칠 때는 스프레드시트 '팀' 탭에서 고치세요 ('팀ID'·'구분'·'상태' 열은 그대로 두세요). PIN은 맨 오른쪽 숨긴 열에 있어요.</p>
      </section>`;
    el.querySelectorAll('[data-status]').forEach((b) => {
      b.onclick = async () => {
        const t = teamsById()[b.dataset.id];
        if (b.dataset.status === '취소' && !confirm(`'${t.name}' 팀을 취소할까요? (나중에 복구할 수 있어요)`)) return;
        b.disabled = true;
        try { await call('admin_team', { teamId: b.dataset.id, status: b.dataset.status }); await refresh('바꿨어요.'); } catch (e) { toast(e.message); b.disabled = false; }
      };
    });
  }

  // ---------- 예선 ----------
  function buildQ(format) {
    const teams = active('qualifier');
    return B.buildQualifier(teams, format, { days: CFG.QUALIFIER_DAYS || [], now: nowIso() });
  }

  function teamSetWarning() {
    const q = data.qualifier;
    if (!q) return '';
    const inQ = new Set([].concat(...q.groups.map((g) => g.teamIds)));
    const now = active('qualifier');
    const added = now.filter((t) => !inQ.has(t.id));
    const gone = [...inQ].filter((id) => !now.some((t) => t.id === id)).map((id) => teamsById()[id]).filter(Boolean);
    if (!added.length && !gone.length) return '';
    return `<div class="notice warn">⚠️ 대진을 만든 뒤 팀이 바뀌었어요.
      ${added.length ? `새로 들어온 팀: <b>${added.map((t) => esc(t.name)).join(', ')}</b>. ` : ''}
      ${gone.length ? `취소된 팀: <b>${gone.map((t) => esc(t.name)).join(', ')}</b> (경기는 기권 처리하거나 대진을 다시 만드세요). ` : ''}</div>`;
  }

  function renderQualifier(el) {
    const teams = active('qualifier');
    const n = teams.length;
    const q = data.qualifier;
    if (!q || qBuilder) {
      if (!qBuilder) qBuilder = { format: B.recommend(n), built: null };
      if (B.validFormats(n).indexOf(qBuilder.format) === -1) qBuilder.format = B.recommend(n);
      if (!qBuilder.built) qBuilder.built = buildQ(qBuilder.format);
      const pv = qBuilder.built;
      const applyOpen = data.rules.qualifierApply.open;
      el.innerHTML = `
        <section class="card">
          <h2 class="h2">🎲 예선 대진 만들기</h2>
          <p class="muted">지금 예선 신청팀 <b>${n}팀</b>. 신청 팀 수에 맞는 방식을 고르고, 미리 본 뒤 <b>확정</b>하면 학생 화면에 발표돼요.
            같은 반 팀은 되도록 다른 조로 나눠요. 라운드는 ${esc(V.daysText(CFG.QUALIFIER_DAYS))}에 고르게 나눠지고, 날짜·시간은 경기마다 나중에 바꿀 수 있어요.</p>
          ${applyOpen ? '<div class="notice warn">⚠️ 아직 예선 신청 기간이에요. 신청이 끝난 뒤에 만드는 것이 좋아요.</div>' : ''}
          ${n === 0 ? '<div class="notice warn">예선 신청팀이 없어요.</div>' : ''}
          <div class="fmt-options">
            ${B.validFormats(n).map((f) => {
              const p = B.plan(n, f);
              return `<label class="fmt-option ${qBuilder.format === f ? 'on' : ''}">
                <input type="radio" name="fmt" value="${f}" ${qBuilder.format === f ? 'checked' : ''}>
                <span><b>${esc(B.FORMATS[f].name)}</b> ${f === B.recommend(n) ? '<span class="badge gold">추천</span>' : ''}<br>
                <small>${esc(B.FORMATS[f].desc)}</small><br>
                <small>${f === 'direct' ? '경기 없음' : `${p.groups.length > 1 ? `조 인원 ${p.groups.join('·')}팀 · ` : ''}모두 <b>${p.matches}경기</b> · ${esc(p.perTeam)} · ${p.rounds}라운드`}</small></span>
              </label>`;
            }).join('')}
          </div>
          <div class="actions">
            <button class="btn" id="shuffle" type="button">🔀 다시 섞기</button>
            <button class="btn primary" id="saveQ" type="button" ${n === 0 ? 'disabled' : ''}>✅ 이 대진으로 확정</button>
            ${q ? '<button class="btn" id="cancelBuild" type="button">그만두기</button>' : ''}
          </div>
        </section>
        <div class="preview-box">
          <p class="kicker">미리 보기 (아직 저장 안 됨)</p>
          ${V.qualifier({ teams: teamsById(), q: pv.settings, matches: pv.matches })}
        </div>`;
      el.querySelectorAll('input[name=fmt]').forEach((r) => {
        r.onchange = () => { qBuilder = { format: r.value, built: null }; render(); };
      });
      document.getElementById('shuffle').onclick = () => { qBuilder.built = null; render(); };
      const cancel = document.getElementById('cancelBuild');
      if (cancel) cancel.onclick = () => { qBuilder = null; render(); };
      document.getElementById('saveQ').onclick = async (e) => {
        const hasResults = stageMatches('Q').some((m) => B.isNum(m.scoreA) || B.isNum(m.scoreB));
        if (q && !confirm(hasResults ? '이미 입력한 예선 결과가 모두 지워져요. 새 대진으로 바꿀까요?' : '지금 대진을 새 대진으로 바꿀까요?')) return;
        if (data.main && !confirm('본선 대진은 "예선 통과 자리"로 연결되어 있어요. 예선 방식이 바뀌면 본선 자리 이름도 바뀌어요. 계속할까요?')) return;
        e.target.disabled = true;
        try {
          await call('admin_save', { stage: 'Q', settings: pv.settings, matches: pv.matches });
          qBuilder = null;
          await refresh('예선 대진을 확정했어요. 학생 화면에 보여요.');
        } catch (ex) { toast(ex.message); e.target.disabled = false; }
      };
      return;
    }
    // 확정된 대진: 결과 입력
    el.innerHTML = `
      ${teamSetWarning()}
      <div class="notice">경기 카드를 누르면 <b>점수·날짜·시간·메모</b>를 넣을 수 있어요. 점수는 이긴 판 수 (예: 2 : 1). 기권은 2 : 0으로 넣고 메모에 '기권'이라고 쓰세요.</div>
      ${V.qualifier({ teams: teamsById(), q, matches: data.matches, editable: true, tieSlot: tiePicker })}
      <section class="card soft">
        <h3 class="h3">대진 다시 만들기</h3>
        <p class="muted">팀이 바뀌었거나 방식을 바꾸고 싶을 때. 입력한 예선 결과는 지워져요.</p>
        <button class="btn danger" id="rebuild" type="button">🎲 대진 다시 만들기</button>
      </section>`;
    document.getElementById('rebuild').onclick = () => { qBuilder = { format: q.format, built: null }; render(); };
    bindMatches(el, 'Q');
    bindTies(el);
  }

  function tiePicker(g) {
    const t = teamsById();
    return `<div class="tie-pick" data-group="${esc(g.key)}" data-need="${g.tie.need}">
      <span>추가 경기 결과로 올라갈 ${g.tie.need}팀을 고르세요:</span>
      ${g.tie.candidates.map((id) => `<label><input type="checkbox" value="${esc(id)}"> ${esc(t[id] ? t[id].name : id)}</label>`).join('')}
      <button class="btn small primary" type="button" data-tie-save>진출 확정</button>
    </div>`;
  }

  function bindTies(el) {
    el.querySelectorAll('.tie-pick').forEach((box) => {
      box.querySelector('[data-tie-save]').onclick = async (e) => {
        const ids = [...box.querySelectorAll('input:checked')].map((i) => i.value);
        const need = Number(box.dataset.need);
        if (ids.length !== need) { toast(`${need}팀을 골라 주세요.`); return; }
        const q = JSON.parse(JSON.stringify(data.qualifier));
        q.manual = q.manual || {};
        q.manual[box.dataset.group] = (q.manual[box.dataset.group] || []).concat(ids);
        e.target.disabled = true;
        try { await call('admin_setting', { key: 'qualifier', value: q }); await refresh('진출 팀을 정했어요.'); } catch (ex) { toast(ex.message); e.target.disabled = false; }
      };
    });
  }

  // ---------- 본선 ----------
  function renderMain(el) {
    const q = data.qualifier;
    const qualified = active('qualified');
    const slots = data.rules.qualifiedSlots;
    if (!q) {
      el.innerHTML = '<section class="card"><h2 class="h2">🏆 본선 대진</h2><p class="muted">예선 대진을 먼저 확정해 주세요. 본선 대진은 "예선 통과 자리"를 넣어서 만들어요.</p></section>';
      return;
    }
    if (!data.main || mBuilder) {
      if (!mBuilder) mBuilder = { thirdPlace: !!CFG.THIRD_PLACE, built: null };
      if (!mBuilder.built) mBuilder.built = B.buildMain(qualified, { thirdPlace: mBuilder.thirdPlace, days: CFG.MAIN_DAYS || [], now: nowIso() });
      const pv = mBuilder.built;
      el.innerHTML = `
        <section class="card">
          <h2 class="h2">🎲 본선 8강 추첨</h2>
          <p class="muted">본선 진출팀 <b>${qualified.length}/${slots}</b> + 예선 통과 자리 ${B.SLOTS}개. 예선이 끝나기 전에 추첨해도 돼요 — 예선 결과가 나오면 자리에 팀이 자동으로 들어가요.
            첫 경기에서 같은 반 진출팀끼리는 되도록 만나지 않게 섞어요.</p>
          ${qualified.length < slots ? `<div class="notice warn">⚠️ 본선 진출팀이 아직 ${qualified.length}팀만 등록했어요. 빈자리는 부전승이 돼요. 모두 등록한 뒤 추첨하는 것이 좋아요.</div>` : ''}
          <label class="check"><input type="checkbox" id="third" ${mBuilder.thirdPlace ? 'checked' : ''}> <span>3·4위전도 하기</span></label>
          <div class="actions">
            <button class="btn" id="shuffleM" type="button">🔀 다시 섞기</button>
            <button class="btn primary" id="saveM" type="button">✅ 이 대진으로 확정</button>
            ${data.main ? '<button class="btn" id="cancelM" type="button">그만두기</button>' : ''}
          </div>
        </section>
        <div class="preview-box">
          <p class="kicker">미리 보기 (아직 저장 안 됨)</p>
          ${V.main({ teams: teamsById(), q, matches: stageMatches('Q').concat(pv.matches) })}
        </div>`;
      document.getElementById('third').onchange = (e) => { mBuilder = { thirdPlace: e.target.checked, built: null }; render(); };
      document.getElementById('shuffleM').onclick = () => { mBuilder.built = null; render(); };
      const cancel = document.getElementById('cancelM');
      if (cancel) cancel.onclick = () => { mBuilder = null; render(); };
      document.getElementById('saveM').onclick = async (e) => {
        const hasResults = stageMatches('M').some((m) => B.isNum(m.scoreA) || B.isNum(m.scoreB));
        if (data.main && !confirm(hasResults ? '이미 입력한 본선 결과가 모두 지워져요. 새 대진으로 바꿀까요?' : '지금 본선 대진을 새 대진으로 바꿀까요?')) return;
        e.target.disabled = true;
        try {
          await call('admin_save', { stage: 'M', settings: pv.settings, matches: pv.matches });
          mBuilder = null;
          await refresh('본선 대진을 확정했어요.');
        } catch (ex) { toast(ex.message); e.target.disabled = false; }
      };
      return;
    }
    el.innerHTML = `
      <div class="notice">경기 카드를 누르면 점수·날짜·시간·메모를 넣을 수 있어요. 이긴 팀은 다음 경기로 자동으로 올라가요.</div>
      <section class="card">${V.main({ teams: teamsById(), q, matches: data.matches, editable: true })}</section>
      <section class="card soft">
        <h3 class="h3">본선 다시 추첨</h3>
        <p class="muted">입력한 본선 결과는 지워져요.</p>
        <button class="btn danger" id="redrawM" type="button">🎲 다시 추첨</button>
      </section>`;
    document.getElementById('redrawM').onclick = () => { mBuilder = { thirdPlace: !!(data.main && data.main.thirdPlace), built: null }; render(); };
    bindMatches(el, 'M');
  }

  // ---------- 경기 결과 입력 ----------
  function bindMatches(el, stage) {
    el.querySelectorAll('.match.clickable').forEach((card) => {
      const open = () => openMatch(card.dataset.id, stage);
      card.addEventListener('click', open);
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    });
  }

  function openMatch(id, stage) {
    const m = data.matches.find((x) => x.id === id);
    if (!m) return;
    const qr = data.qualifier ? B.qualifierResult(data.qualifier, data.matches) : null;
    const slot = (i) => (qr ? qr.slots[i - 1] : '');
    const r = B.resolve(stageMatches(stage), slot)[id];
    const t = teamsById();
    const ready = r.a && r.b && r.a !== 'BYE' && r.b !== 'BYE';
    const name = (x) => (t[x] ? `${t[x].name} (${t[x].cls}반)` : '미정');
    const box = document.getElementById('modal');
    box.innerHTML = `
      <div class="modal-back" id="modalBack">
        <form class="modal form" id="matchForm" novalidate>
          <div><p class="kicker">${esc(m.group && m.group !== 'M' && m.group !== 'L' ? m.group + '조 · ' : '')}${esc(m.roundName)}</p>
          <h2 class="h2">경기 결과</h2></div>
          ${ready ? `
            <div>
              <div class="score-row"><b>${esc(name(r.a))}</b><input name="a" type="number" min="0" max="9" inputmode="numeric" value="${esc(m.scoreA)}" aria-label="위 팀 점수"></div>
              <div class="score-row"><b>${esc(name(r.b))}</b><input name="b" type="number" min="0" max="9" inputmode="numeric" value="${esc(m.scoreB)}" aria-label="아래 팀 점수"></div>
              <small>이긴 판 수를 넣으세요. 비기면 저장할 수 없어요.</small>
            </div>` : '<p class="notice warn">아직 두 팀이 정해지지 않았어요. 날짜·시간만 넣을 수 있어요.</p>'}
          <div class="row2">
            <label>날짜 <input name="day" type="date" value="${esc(m.day)}"></label>
            <label>시간 <input name="time" maxlength="30" placeholder="예: 16:30 / 점심시간" value="${esc(m.time)}"></label>
          </div>
          <label>메모 <small>(학생 화면에 보임)</small><input name="note" maxlength="100" placeholder="예: B팀 기권" value="${esc(m.note)}"></label>
          <p class="error" id="matchError" hidden></p>
          <div class="actions">
            <button class="btn primary" type="submit">저장</button>
            ${ready && (B.isNum(m.scoreA) || B.isNum(m.scoreB)) ? '<button class="btn danger" type="button" id="clearScore">점수 지우기</button>' : ''}
            <button class="btn" type="button" id="closeModal">닫기</button>
          </div>
        </form>
      </div>`;
    const close = () => { box.innerHTML = ''; };
    document.getElementById('closeModal').onclick = close;
    document.getElementById('modalBack').addEventListener('click', (e) => { if (e.target.id === 'modalBack') close(); });
    const form = document.getElementById('matchForm');
    const first = form.querySelector('input');
    if (first) first.focus();
    const send = async (scoreA, scoreB) => {
      const err = document.getElementById('matchError');
      try {
        await call('admin_result', { id, scoreA, scoreB, day: form.day.value, time: form.time.value.trim(), note: form.note.value.trim() });
        close();
        await refresh('저장했어요.');
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    };
    const clear = document.getElementById('clearScore');
    if (clear) clear.onclick = () => send('', '');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const err = document.getElementById('matchError');
      let a = '', b = '';
      if (ready) {
        a = form.a.value; b = form.b.value;
        if ((a === '') !== (b === '')) { err.textContent = '두 팀 점수를 모두 넣어 주세요.'; err.hidden = false; return; }
        if (a !== '' && Number(a) === Number(b)) { err.textContent = '비긴 경기는 저장할 수 없어요. 추가 판을 해서 승자를 정해 주세요.'; err.hidden = false; return; }
      }
      send(a, b);
    });
  }

  // ---------- 설정 ----------
  function renderSettings(el) {
    const r = data.rules;
    const row = (key, title, p) => `
      <div class="setting-row">
        <div><b>${esc(title)}</b> ${p.open ? '<span class="badge go">지금 열림</span>' : '<span class="badge">닫힘</span>'}<br>
          <small class="muted">정해진 기간: ${esc(V.periodText(p))}</small></div>
        <div class="seg" data-key="${key}">
          ${[['auto', '기간대로'], ['open', '지금 열기'], ['closed', '닫기']].map(([v, l]) => `<button type="button" data-v="${v}" class="${(p.force || 'auto') === v ? 'on' : ''}">${l}</button>`).join('')}
        </div>
      </div>`;
    el.innerHTML = `
      <section class="card">
        <h2 class="h2">신청 열기 / 닫기</h2>
        <p class="muted">보통은 <b>기간대로</b> 두세요. 늦게 신청하는 팀을 받거나, 일찍 마감할 때만 바꿔요.</p>
        ${row('forceQualified', '본선 진출팀 등록', r.qualifiedRegister)}
        ${row('forceQualifier', `예선 신청 (${r.grade}학년)`, r.qualifierApply)}
      </section>
      <section class="card">
        <h2 class="h2">규칙 (Apps Script 코드 맨 위에서 바꿔요)</h2>
        <ul class="list">
          <li>본선 진출팀 등록 코드: ${data.codeSet ? '✅ 정해져 있음' : '⚠️ <b>아직 안 정함</b> — QUALIFIED_CODE를 정하고 새 버전으로 배포하세요'}</li>
          <li>반: 1~${r.classCount}반 · 예선은 ${esc(r.grade)}학년만, 팀원 모두 같은 반 (학번으로 확인)</li>
          <li>팀원 ${r.minMembers}~${r.maxMembers}명 · 반마다 예선 팀 수 제한: ${r.maxTeamsPerClass > 0 ? r.maxTeamsPerClass + '팀' : '없음'}</li>
          <li>본선 8자리 = 진출팀 ${r.qualifiedSlots} + 예선 통과 ${r.qualifierSlots}</li>
        </ul>
      </section>`;
    el.querySelectorAll('.seg').forEach((seg) => {
      seg.querySelectorAll('button').forEach((b) => {
        b.onclick = async () => {
          try { await call('admin_setting', { key: seg.dataset.key, value: b.dataset.v }); await refresh('바꿨어요.'); } catch (e) { toast(e.message); }
        };
      });
    });
  }

  // ---------- 시작 ----------
  document.getElementById('logout').onclick = (e) => {
    e.preventDefault();
    sessionStorage.removeItem(PW_KEY); pw = ''; data = null; render();
  };
  document.getElementById('demo').innerHTML = V.demoBar();
  V.bindDemoBar(() => { qBuilder = null; mBuilder = null; if (pw) refresh(); });
  if (pw) load().then(render).catch((e) => { pw = ''; sessionStorage.removeItem(PW_KEY); renderLogin(e.auth === false ? '' : e.message); });
  else renderLogin();
})();
