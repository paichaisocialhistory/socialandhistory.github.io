/**
 * 교내 브롤스타즈 대회 - Google Apps Script (기록은 이 스프레드시트에)
 *
 * 하는 일
 *   - '팀' 탭: 본선 진출팀(5팀) 등록, 3학년 예선 신청 (팀마다 한 줄)
 *   - '경기' 탭: 예선·본선 대진과 결과 (관리자 화면에서 만들고 입력)
 *   - '설정' 탭: 예선 방식, 조 편성, 신청 열기/닫기 같은 값 (직접 고치지 마세요)
 *   - 학생 화면(brawl/index.html)은 누구나 보고, 관리자 화면(brawl/admin.html)은 비밀번호로
 *
 * 설치 방법은 BRAWL.md를 보세요.
 *   1. 새 Google 스프레드시트 → 확장 프로그램 > Apps Script
 *   2. 이 코드를 전부 붙여넣고, 바로 아래 ADMIN_PASSWORD와 QUALIFIED_CODE를 정한 뒤 저장
 *   3. 배포 > 새 배포 > 웹 앱 (실행: 나 / 액세스: 모든 사용자)
 *   4. 웹 앱 URL(…/exec)을 brawl/config.js의 SCRIPT_URL에 붙여넣기
 *   ※ 이 위쪽 값을 바꾼 뒤에는 '배포 > 배포 관리 > ✏️ > 버전: 새 버전 > 배포'를 해야 적용됩니다.
 */

// ★ 관리자 화면 비밀번호 (4글자 이상). 학생에게 알려 주지 마세요.
const ADMIN_PASSWORD = '';

// ★ 본선 진출팀 등록 코드 (4글자 이상). 이미 진출한 5팀에게만 알려 주세요.
const QUALIFIED_CODE = '';

// 기간 (한국 시간). 관리자 화면에서 '지금 열기 / 닫기'로 기간과 상관없이 바꿀 수도 있어요.
const QUALIFIER_APPLY = { start: '2026-12-22T00:00:00+09:00', end: '2026-12-24T23:59:59+09:00' }; // 예선 신청
const QUALIFIED_REGISTER = { start: '2026-12-21T00:00:00+09:00', end: '2026-12-27T23:59:59+09:00' }; // 본선 진출팀 등록

const RULES = {
  classCount: 9,        // 반 수 (1~9반)
  grade: '3',           // 예선 신청 학년 (학번 첫 자리)
  minMembers: 3,        // 팀원 수 (브롤스타즈 3:3)
  maxMembers: 4,        // 후보 1명까지
  qualifiedSlots: 5,    // 이미 본선에 진출한 팀 수
  qualifierSlots: 3,    // 예선으로 뽑는 팀 수
  maxTeamsPerClass: 0,  // 반마다 예선 신청할 수 있는 팀 수 (0 = 제한 없음)
};

const TEAM_SHEET = '팀';
const MATCH_SHEET = '경기';
const SETTING_SHEET = '설정';
const MEMBER_COLS = ['학번', '이름', '닉네임', '태그'];
const TEAM_HEADER = ['등록시각', '팀ID', '구분', '상태', '반', '팀명', '팀원수']
  .concat([1, 2, 3, 4].reduce((a, i) => a.concat(MEMBER_COLS.map(c => '팀원' + i + c)), []))
  .concat(['하고싶은말', '수정시각', 'PIN']);
const MATCH_HEADER = ['경기ID', '단계', '조', '라운드', '순서', '라운드이름', 'A', 'B', 'A점수', 'B점수', '날짜', '시간', '메모', '수정시각'];
const SETTING_HEADER = ['키', '값'];
const SETTING_KEYS = ['qualifier', 'main', 'forceQualifier', 'forceQualified'];
const KIND = { qualified: '본선진출', qualifier: '예선' };
const ACTIVE = '신청';
const CANCELED = '취소';

function doPost(e) {
  let data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (error) {
    return json_({ success: false, error: '잘못된 요청입니다.' });
  }
  try {
    if (data.action === 'public') return json_(public_());
    if (data.action === 'lookup') return json_(lookup_(data));
    if (data.action === 'admin_data') return json_(admin_(data, adminData_));

    // 여러 팀이 동시에 신청해도 줄이 섞이지 않도록 한 번에 하나씩
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      if (data.action === 'register') return json_(register_(data));
      if (data.action === 'update') return json_(update_(data));
      if (data.action === 'cancel') return json_(cancel_(data));
      if (data.action === 'admin_team') return json_(admin_(data, adminTeam_));
      if (data.action === 'admin_save') return json_(admin_(data, adminSave_));
      if (data.action === 'admin_result') return json_(admin_(data, adminResult_));
      if (data.action === 'admin_setting') return json_(admin_(data, adminSetting_));
      return json_({ success: false, error: '알 수 없는 요청입니다.' });
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error(error);
    return json_({ success: false, error: String((error && error.message) || error) });
  }
}

// 브라우저에서 웹 앱 URL을 열었을 때 연결 확인용 (처음 한 번 열면 탭이 만들어짐)
function doGet() {
  teamSheet_();
  matchSheet_();
  settingSheet_();
  return json_({ status: 'ok', message: '브롤스타즈 대회 Google Apps Script가 작동 중입니다.' });
}

function now_() { return new Date(); }

// ---------- 누구나 ----------

function public_() {
  const settings = settings_();
  return {
    success: true,
    now: now_().toISOString(),
    rules: rules_(settings),
    teams: teams_().filter(t => t.status === ACTIVE).map(publicTeam_),
    matches: matches_(),
    qualifier: settings.qualifier || null,
    main: settings.main || null,
  };
}

function rules_(settings) {
  const r = JSON.parse(JSON.stringify(RULES));
  r.qualifierApply = { start: QUALIFIER_APPLY.start, end: QUALIFIER_APPLY.end, open: isOpen_('qualifier', settings), force: settings.forceQualifier || 'auto' };
  r.qualifiedRegister = { start: QUALIFIED_REGISTER.start, end: QUALIFIED_REGISTER.end, open: isOpen_('qualified', settings), force: settings.forceQualified || 'auto' };
  return r;
}

function isOpen_(kind, settings) {
  const force = kind === 'qualifier' ? settings.forceQualifier : settings.forceQualified;
  if (force === 'open') return true;
  if (force === 'closed') return false;
  const p = kind === 'qualifier' ? QUALIFIER_APPLY : QUALIFIED_REGISTER;
  const t = now_().getTime();
  return t >= new Date(p.start).getTime() && t <= new Date(p.end).getTime();
}

// 공개 화면에는 이름 가운데를 가림 (홍길동 → 홍*동)
function mask_(name) {
  const s = String(name || '');
  if (s.length <= 1) return s;
  if (s.length === 2) return s[0] + '*';
  return s[0] + '*'.repeat(s.length - 2) + s[s.length - 1];
}

function publicTeam_(t) {
  return {
    id: t.id, kind: t.kind, cls: t.cls, name: t.name, time: t.time,
    members: t.members.map(m => ({ name: mask_(m.name), nick: m.nick })),
  };
}

function privateTeam_(t) {
  return {
    id: t.id, kind: t.kind, cls: t.cls, name: t.name, time: t.time, updated: t.updated, status: t.status,
    message: t.message, members: t.members.map(m => ({ no: m.no, name: m.name, nick: m.nick, tag: m.tag })),
  };
}

// ---------- 팀 신청 ----------

function cleanTeam_(data, kind, selfId) {
  const cls = Number(data.cls);
  if (!(cls >= 1 && cls <= RULES.classCount && Math.floor(cls) === cls)) throw new Error('반을 골라 주세요.');
  const name = String(data.name || '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > 20) throw new Error('팀 이름을 1~20글자로 써 주세요.');
  const list = Array.isArray(data.members) ? data.members : [];
  const members = list.map(m => ({
    no: String((m && m.no) || '').replace(/\D/g, ''),
    name: String((m && m.name) || '').replace(/\s+/g, ' ').trim(),
    nick: String((m && m.nick) || '').replace(/\s+/g, ' ').trim(),
    tag: String((m && m.tag) || '').toUpperCase().replace(/[^0-9A-Z]/g, ''),
  })).filter(m => m.no || m.name || m.nick || m.tag);
  if (members.length < RULES.minMembers || members.length > RULES.maxMembers) {
    throw new Error(`팀원은 ${RULES.minMembers}~${RULES.maxMembers}명이어야 해요.`);
  }
  const pad = ('0' + cls).slice(-2);
  members.forEach((m, i) => {
    const who = `${i + 1}번째 팀원`;
    if (!/^\d{5}$/.test(m.no)) throw new Error(`${who}의 학번을 5자리 숫자로 써 주세요. (예: 30105)`);
    if (!m.name || m.name.length > 10) throw new Error(`${who}의 이름을 써 주세요.`);
    if (!m.nick || m.nick.length > 20) throw new Error(`${who}의 게임 닉네임을 써 주세요.`);
    if (m.tag && (m.tag.length < 3 || m.tag.length > 12)) throw new Error(`${who}의 플레이어 태그를 확인해 주세요.`);
    if (kind === 'qualifier') {
      if (m.no[0] !== RULES.grade) throw new Error(`예선은 ${RULES.grade}학년만 신청할 수 있어요. (${who} 학번 확인)`);
      if (m.no.slice(1, 3) !== pad) throw new Error(`팀원은 모두 같은 반(${cls}반)이어야 해요. (${who} 학번 확인)`);
    }
  });
  const nos = members.map(m => m.no);
  if (new Set(nos).size !== nos.length) throw new Error('같은 학번이 두 번 들어 있어요.');

  const others = teams_().filter(t => t.status === ACTIVE && t.id !== selfId);
  const taken = {};
  others.forEach(t => t.members.forEach(m => { taken[m.no] = t.name; }));
  const dup = members.find(m => taken[m.no]);
  if (dup) throw new Error(`${dup.no} 학생은 이미 '${taken[dup.no]}' 팀에 들어 있어요. 한 사람은 한 팀만 가능해요.`);
  const lower = name.toLowerCase();
  if (others.some(t => String(t.name).toLowerCase() === lower)) throw new Error('같은 이름의 팀이 이미 있어요. 다른 이름을 써 주세요.');

  if (kind === 'qualifier' && RULES.maxTeamsPerClass > 0) {
    const n = others.filter(t => t.kind === 'qualifier' && t.cls === cls).length;
    if (n >= RULES.maxTeamsPerClass) throw new Error(`${cls}반은 이미 ${RULES.maxTeamsPerClass}팀이 신청했어요.`);
  }
  if (kind === 'qualified') {
    const n = others.filter(t => t.kind === 'qualified').length;
    if (n >= RULES.qualifiedSlots) throw new Error(`본선 진출팀 ${RULES.qualifiedSlots}팀이 이미 모두 등록했어요. 선생님께 문의하세요.`);
  }
  return { cls, name, members, message: String(data.message || '').trim().slice(0, 100) };
}

function register_(data) {
  const kind = data.kind === 'qualified' ? 'qualified' : 'qualifier';
  const settings = settings_();
  if (kind === 'qualified') {
    if (!QUALIFIED_CODE || String(QUALIFIED_CODE).length < 4) throw new Error('선생님이 아직 등록 코드를 정하지 않았어요.');
    if (String(data.code || '').trim() !== String(QUALIFIED_CODE)) {
      Utilities.sleep(800);
      throw new Error('등록 코드가 맞지 않아요.');
    }
  }
  if (!isOpen_(kind, settings)) throw new Error(kind === 'qualified' ? '지금은 본선 진출팀 등록 기간이 아니에요.' : '지금은 예선 신청 기간이 아니에요.');
  const pin = String(data.pin || '');
  if (!/^\d{4}$/.test(pin)) throw new Error('비밀번호(PIN)를 숫자 4자리로 정해 주세요.');
  const t = cleanTeam_(data, kind, null);
  const id = 'T' + now_().getTime().toString(36).toUpperCase() + Math.floor(Math.random() * 1296).toString(36).toUpperCase();
  const team = { id, kind, status: ACTIVE, cls: t.cls, name: t.name, members: t.members, message: t.message, pin, created: now_() };
  teamSheet_().appendRow(teamRow_(team));
  return { success: true, team: privateTeam_(readTeam_(id)) };
}

function auth_(data) {
  const no = String(data.captainNo || '').replace(/\D/g, '');
  const pin = String(data.pin || '');
  const team = teams_().find(t => t.status === ACTIVE && (!data.teamId || t.id === data.teamId)
    && t.members[0] && t.members[0].no === no && String(t.pin) === pin);
  if (!team) {
    Utilities.sleep(800); // 비밀번호 맞히기를 느리게
    throw new Error('팀을 찾지 못했어요. 대표(첫 번째 팀원) 학번과 PIN을 확인해 주세요.');
  }
  return team;
}

function lookup_(data) {
  const team = auth_(data);
  const settings = settings_();
  return { success: true, team: privateTeam_(team), editable: isOpen_(team.kind, settings) };
}

function update_(data) {
  const team = auth_(data);
  if (!isOpen_(team.kind, settings_())) throw new Error('신청 기간이 끝나서 고칠 수 없어요. 선생님께 말씀드려 주세요.');
  const t = cleanTeam_(data, team.kind, team.id);
  const newPin = String(data.newPin || '');
  if (newPin && !/^\d{4}$/.test(newPin)) throw new Error('새 PIN은 숫자 4자리로 써 주세요.');
  const next = Object.assign({}, team, { cls: t.cls, name: t.name, members: t.members, message: t.message, pin: newPin || team.pin, updated: now_() });
  teamSheet_().getRange(team.row, 1, 1, TEAM_HEADER.length).setValues([teamRow_(next)]);
  return { success: true, team: privateTeam_(readTeam_(team.id)) };
}

function cancel_(data) {
  const team = auth_(data);
  if (!isOpen_(team.kind, settings_())) throw new Error('신청 기간이 끝나서 취소할 수 없어요. 선생님께 말씀드려 주세요.');
  setTeamStatus_(team, CANCELED);
  return { success: true };
}

// ---------- 관리자 ----------

function admin_(data, fn) {
  if (!ADMIN_PASSWORD || String(ADMIN_PASSWORD).length < 4) {
    return { success: false, error: 'Apps Script 코드 맨 위의 ADMIN_PASSWORD를 4글자 이상으로 정한 뒤, 새 버전으로 다시 배포해 주세요.' };
  }
  if (String(data.password || '') !== String(ADMIN_PASSWORD)) {
    Utilities.sleep(800);
    return { success: false, auth: false, error: '비밀번호가 맞지 않아요.' };
  }
  return fn(data);
}

function adminData_() {
  const settings = settings_();
  return {
    success: true,
    now: now_().toISOString(),
    rules: rules_(settings),
    teams: teams_().map(privateTeam_),
    matches: matches_(),
    qualifier: settings.qualifier || null,
    main: settings.main || null,
    sheetUrl: SpreadsheetApp.getActiveSpreadsheet().getUrl(),
    codeSet: !!QUALIFIED_CODE && String(QUALIFIED_CODE).length >= 4,
  };
}

function adminTeam_(data) {
  const team = teams_().find(t => t.id === data.teamId);
  if (!team) return { success: false, error: '팀을 찾을 수 없어요.' };
  setTeamStatus_(team, data.status === CANCELED ? CANCELED : ACTIVE);
  return { success: true };
}

// 대진 저장: 그 단계(예선 Q / 본선 M)의 경기를 통째로 바꿈
function adminSave_(data) {
  const stage = data.stage === 'M' ? 'M' : 'Q';
  const list = Array.isArray(data.matches) ? data.matches : [];
  const sheet = matchSheet_();
  const keep = matches_().filter(m => m.stage !== stage);
  const fresh = list.map(m => ({
    id: String(m.id || '').slice(0, 40), stage, group: String(m.group || '').slice(0, 10), round: Number(m.round) || 1,
    order: Number(m.order) || 1, roundName: String(m.roundName || '').slice(0, 20), a: String(m.a || '').slice(0, 40),
    b: String(m.b || '').slice(0, 40), scoreA: '', scoreB: '', day: String(m.day || '').slice(0, 10),
    time: String(m.time || '').slice(0, 30), note: '',
  })).filter(m => m.id);
  const all = keep.concat(fresh);
  if (sheet.getLastRow() > 1) sheet.deleteRows(2, sheet.getLastRow() - 1);
  if (all.length) sheet.getRange(2, 1, all.length, MATCH_HEADER.length).setValues(all.map(matchRow_));
  setSetting_(stage === 'M' ? 'main' : 'qualifier', data.settings || null);
  return { success: true };
}

function adminResult_(data) {
  const sheet = matchSheet_();
  const list = matches_();
  const index = list.findIndex(m => m.id === data.id);
  if (index === -1) return { success: false, error: '경기를 찾을 수 없어요.' };
  const score = v => (v === '' || v == null || isNaN(Number(v)) ? '' : Math.max(0, Math.floor(Number(v))));
  const m = Object.assign(list[index], {
    scoreA: score(data.scoreA), scoreB: score(data.scoreB),
    day: String(data.day || '').slice(0, 10), time: String(data.time || '').slice(0, 30), note: String(data.note || '').slice(0, 100),
  });
  sheet.getRange(index + 2, 1, 1, MATCH_HEADER.length).setValues([matchRow_(m)]);
  return { success: true };
}

function adminSetting_(data) {
  if (SETTING_KEYS.indexOf(data.key) === -1) return { success: false, error: '알 수 없는 설정이에요.' };
  setSetting_(data.key, data.value == null ? null : data.value);
  return { success: true };
}

// ---------- 시트 읽고 쓰기 ----------

function teams_() {
  const sheet = teamSheet_();
  return rows_(sheet, TEAM_HEADER).map((r, i) => {
    const members = [];
    for (let k = 1; k <= 4; k++) {
      const no = String(r['팀원' + k + '학번'] || '').replace(/\D/g, '');
      if (!no) continue;
      members.push({ no, name: String(r['팀원' + k + '이름'] || ''), nick: String(r['팀원' + k + '닉네임'] || ''), tag: String(r['팀원' + k + '태그'] || '') });
    }
    return {
      row: i + 2, id: String(r['팀ID']), kind: r['구분'] === KIND.qualified ? 'qualified' : 'qualifier',
      status: r['상태'] === CANCELED ? CANCELED : ACTIVE, cls: Number(r['반']) || 0, name: String(r['팀명']),
      members, message: String(r['하고싶은말'] || ''), pin: String(r['PIN'] || ''),
      created: r['등록시각'], time: time_(r['등록시각']), updated: time_(r['수정시각']),
    };
  }).filter(t => t.id);
}

function readTeam_(id) { return teams_().find(t => t.id === id); }

function teamRow_(t) {
  const row = [t.created || now_(), t.id, KIND[t.kind], t.status, t.cls, safe_(t.name), t.members.length];
  for (let k = 0; k < 4; k++) {
    const m = t.members[k];
    row.push(m ? "'" + m.no : '', m ? safe_(m.name) : '', m ? safe_(m.nick) : '', m && m.tag ? '#' + m.tag : '');
  }
  row.push(safe_(t.message || ''), t.updated instanceof Date ? t.updated : '', "'" + t.pin);
  return row;
}

function setTeamStatus_(team, status) {
  const col = TEAM_HEADER.indexOf('상태') + 1;
  teamSheet_().getRange(team.row, col).setValue(status);
  teamSheet_().getRange(team.row, TEAM_HEADER.indexOf('수정시각') + 1).setValue(now_());
}

function matches_() {
  return rows_(matchSheet_(), MATCH_HEADER).map(r => ({
    id: String(r['경기ID']), stage: String(r['단계']), group: String(r['조']), round: Number(r['라운드']) || 1,
    order: Number(r['순서']) || 1, roundName: String(r['라운드이름']), a: String(r['A']), b: String(r['B']),
    scoreA: r['A점수'] === '' ? '' : Number(r['A점수']), scoreB: r['B점수'] === '' ? '' : Number(r['B점수']),
    day: day_(r['날짜']), time: String(r['시간']), note: String(r['메모']),
  })).filter(m => m.id);
}

function matchRow_(m) {
  return [m.id, m.stage, m.group, m.round, m.order, m.roundName, m.a, m.b, m.scoreA, m.scoreB, m.day ? "'" + m.day : '', safe_(m.time), safe_(m.note), now_()];
}

function settings_() {
  const o = {};
  rows_(settingSheet_(), SETTING_HEADER).forEach(r => {
    if (!r['키']) return;
    try { o[r['키']] = JSON.parse(r['값']); } catch (e) { o[r['키']] = r['값']; }
  });
  return o;
}

function setSetting_(key, value) {
  const sheet = settingSheet_();
  const index = rows_(sheet, SETTING_HEADER).findIndex(r => r['키'] === key);
  const row = [key, JSON.stringify(value)];
  if (index === -1) sheet.appendRow(row);
  else sheet.getRange(index + 2, 1, 1, 2).setValues([row]);
}

function teamSheet_() {
  return sheet_(TEAM_SHEET, TEAM_HEADER, sheet => {
    sheet.hideColumns(TEAM_HEADER.length); // PIN 열은 숨김
  });
}
function matchSheet_() { return sheet_(MATCH_SHEET, MATCH_HEADER); }
function settingSheet_() {
  return sheet_(SETTING_SHEET, SETTING_HEADER, sheet => { sheet.setColumnWidth(2, 600); });
}

function sheet_(name, header, setup) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(header);
    sheet.getRange(1, 1, 1, header.length).setBackground('#1d1a3f').setFontColor('#ffd23f').setFontWeight('bold');
    sheet.setFrozenRows(1);
    if (setup) setup(sheet);
  }
  return sheet;
}

function rows_(sheet, header) {
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, header.length).getValues().map(v => {
    const o = {};
    header.forEach((h, i) => { o[h] = v[i]; });
    return o;
  });
}

// 이름 등이 =, +, -, @로 시작하면 수식으로 바뀌지 않게
function safe_(v) {
  const s = String(v == null ? '' : v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function time_(d) {
  if (!(d instanceof Date)) return String(d || '');
  return Utilities.formatDate(d, 'Asia/Seoul', 'M/d HH:mm');
}

function day_(d) {
  if (d instanceof Date) return Utilities.formatDate(d, 'Asia/Seoul', 'yyyy-MM-dd');
  return String(d || '');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
