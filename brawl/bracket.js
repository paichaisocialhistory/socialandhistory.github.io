// 대진 만들기와 순위 계산 (학생 화면과 관리자 화면이 함께 씀)
//
// 경기 하나 = { id, stage:'Q'|'M', group, round, order, roundName, a, b, scoreA, scoreB, day, time, note }
// a, b에는 팀ID, 'BYE'(부전승), 'W:경기ID'(그 경기 승자), 'L:경기ID'(패자), 'QS:1'(예선 통과 1번 자리)가 들어감
(function (root) {
  'use strict';

  const SLOTS = 3; // 예선으로 뽑는 팀 수
  const GROUP_KEYS = ['A', 'B', 'C'];

  const FORMATS = {
    direct: {
      name: '예선 없이 진출',
      desc: '신청 팀이 3팀 이하라 예선 없이 모두 본선에 올라가요.',
    },
    league: {
      name: '풀리그',
      desc: '신청한 모든 팀이 서로 한 번씩 경기해요. 승리가 많은 상위 3팀이 본선에 올라가요.',
    },
    gleague: {
      name: '3개 조 풀리그',
      desc: '3개 조로 나누고, 같은 조 팀끼리 서로 한 번씩 경기해요. 각 조 1위(모두 3팀)가 본선에 올라가요.',
    },
    gko: {
      name: '3개 조 토너먼트',
      desc: '3개 조로 나눠 조마다 토너먼트(지면 탈락)를 해요. 각 조 우승팀(모두 3팀)이 본선에 올라가요.',
    },
  };

  // 신청 팀 수에 따라 추천하는 방식
  function recommend(n) {
    if (n <= SLOTS) return 'direct';
    if (n <= 6) return 'league';
    if (n <= 12) return 'gleague';
    return 'gko';
  }
  function validFormats(n) {
    if (n <= SLOTS) return ['direct'];
    const f = [];
    if (n <= 8) f.push('league');
    if (n >= 6) f.push('gleague', 'gko');
    return f;
  }

  function groupSizes(n, g) {
    const base = Math.floor(n / g), extra = n % g;
    return Array.from({ length: g }, (_, i) => base + (i < extra ? 1 : 0));
  }
  const rrRounds = (n) => (n < 2 ? 0 : n % 2 ? n : n - 1);
  const koRounds = (n) => (n < 2 ? 0 : Math.ceil(Math.log2(n)));

  // 경기 수 등 미리보기
  function plan(n, format) {
    const f = format || recommend(n);
    if (f === 'direct') return { format: f, groups: [n], matches: 0, rounds: 0, perTeam: '0경기' };
    if (f === 'league') {
      return { format: f, groups: [n], matches: (n * (n - 1)) / 2, rounds: rrRounds(n), perTeam: `팀당 ${n - 1}경기` };
    }
    const sizes = groupSizes(n, GROUP_KEYS.length);
    if (f === 'gleague') {
      const lo = Math.min(...sizes) - 1, hi = Math.max(...sizes) - 1;
      return {
        format: f, groups: sizes, matches: sizes.reduce((s, k) => s + (k * (k - 1)) / 2, 0),
        rounds: Math.max(...sizes.map(rrRounds)), perTeam: lo === hi ? `팀당 ${hi}경기` : `팀당 ${lo}~${hi}경기`,
      };
    }
    const r = Math.max(...sizes.map(koRounds));
    return { format: f, groups: sizes, matches: sizes.reduce((s, k) => s + k - 1, 0), rounds: r, perTeam: `최대 ${r}경기 (지면 탈락)` };
  }

  // ---------- 무작위 ----------
  function shuffle(list, rng) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // 같은 반 팀이 같은 조에 몰리지 않게 나눔
  function distribute(teams, count, rng) {
    const sizes = groupSizes(teams.length, count);
    const groups = sizes.map((size) => ({ size, teams: [] }));
    const perClass = {};
    teams.forEach((t) => { perClass[t.cls] = (perClass[t.cls] || 0) + 1; });
    const order = shuffle(teams, rng).sort((a, b) => perClass[b.cls] - perClass[a.cls]);
    order.forEach((t) => {
      const open = groups.filter((g) => g.teams.length < g.size);
      const score = (g) => g.teams.filter((x) => x.cls === t.cls).length * 100 - (g.size - g.teams.length) + rng() * 0.5;
      open.sort((x, y) => score(x) - score(y))[0].teams.push(t);
    });
    return groups.map((g) => shuffle(g.teams, rng));
  }

  // ---------- 경기 만들기 ----------
  // 풀리그: 원형 방식으로 라운드마다 한 팀이 한 경기씩
  function roundRobin(stage, group, ids) {
    const arr = ids.slice();
    if (arr.length % 2) arr.push(null);
    const n = arr.length;
    const out = [];
    for (let r = 0; r < n - 1; r++) {
      let order = 0;
      for (let i = 0; i < n / 2; i++) {
        const a = arr[i], b = arr[n - 1 - i];
        if (a && b) {
          order += 1;
          out.push(match(stage, group, r + 1, order, `${r + 1}라운드`, r % 2 ? b : a, r % 2 ? a : b));
        }
      }
      arr.splice(1, 0, arr.pop());
    }
    return out;
  }

  function seedOrder(size) {
    let o = [1];
    while (o.length < size) {
      const m = o.length * 2;
      o = o.reduce((acc, s) => acc.concat([s, m + 1 - s]), []);
    }
    return o;
  }

  function koName(teamsInRound, isGroup) {
    if (teamsInRound === 2) return isGroup ? '조 결승' : '결승';
    return `${teamsInRound}강`;
  }

  // 토너먼트: entries는 대진표 위에서부터의 자리 순서 (2의 거듭제곱 개, 빈자리는 'BYE')
  function knockout(stage, group, entries, isGroup) {
    const out = [];
    let prev = [];
    let size = entries.length;
    let round = 1;
    for (let i = 0; i < size / 2; i++) {
      const m = match(stage, group, round, i + 1, koName(size, isGroup), entries[2 * i], entries[2 * i + 1]);
      out.push(m); prev.push(m);
    }
    while (prev.length > 1) {
      round += 1; size /= 2;
      const next = [];
      for (let i = 0; i < prev.length / 2; i++) {
        const m = match(stage, group, round, i + 1, koName(size, isGroup), 'W:' + prev[2 * i].id, 'W:' + prev[2 * i + 1].id);
        out.push(m); next.push(m);
      }
      prev = next;
    }
    return out;
  }

  function seeded(ids) {
    const size = Math.pow(2, koRounds(ids.length));
    return seedOrder(size).map((s) => (s <= ids.length ? ids[s - 1] : 'BYE'));
  }

  function match(stage, group, round, order, roundName, a, b) {
    return {
      id: `${stage}-${group || 'X'}-${round}-${order}`, stage, group: group || '', round, order, roundName,
      a: a || '', b: b || '', scoreA: '', scoreB: '', day: '', time: '', note: '',
    };
  }

  // 라운드를 날짜에 고르게 나눔 (부전승 경기는 날짜 없음)
  function assignDays(matches, days) {
    if (!days || !days.length) return matches;
    const maxRound = {};
    matches.forEach((m) => { maxRound[m.group] = Math.max(maxRound[m.group] || 0, m.round); });
    matches.forEach((m) => {
      if (m.a === 'BYE' || m.b === 'BYE') return;
      const R = maxRound[m.group];
      m.day = days[Math.min(days.length - 1, Math.floor(((m.round - 1) * days.length) / R))];
    });
    return matches;
  }

  // teams: [{id, cls, name}] (예선 신청 팀만)
  function buildQualifier(teams, format, opts) {
    const o = opts || {};
    const rng = o.rng || Math.random;
    const f = validFormats(teams.length).indexOf(format) === -1 ? recommend(teams.length) : format;
    const ids = (list) => list.map((t) => t.id);
    let groups, matches = [];
    if (f === 'direct') {
      groups = [{ key: 'D', name: '예선 없이 진출', teamIds: ids(teams) }];
    } else if (f === 'league') {
      const order = ids(shuffle(teams, rng));
      groups = [{ key: 'L', name: '풀리그', teamIds: order }];
      matches = roundRobin('Q', 'L', order);
    } else {
      groups = distribute(teams, GROUP_KEYS.length, rng).map((list, i) => ({ key: GROUP_KEYS[i], name: `${GROUP_KEYS[i]}조`, teamIds: ids(list) }));
      groups.forEach((g) => {
        matches = matches.concat(f === 'gleague' ? roundRobin('Q', g.key, g.teamIds) : knockout('Q', g.key, seeded(g.teamIds), true));
      });
    }
    assignDays(matches, o.days);
    return { settings: { format: f, groups, manual: {}, teamCount: teams.length, createdAt: o.now || '' }, matches };
  }

  // 본선 8강: 본선 진출팀 + 예선 통과 자리 3개. 첫 경기에서 같은 반끼리 만나지 않게 여러 번 섞어 봄
  function buildMain(qualified, opts) {
    const o = opts || {};
    const rng = o.rng || Math.random;
    const entries = qualified.map((t) => t.id);
    for (let i = 1; i <= SLOTS; i++) entries.push('QS:' + i);
    while (entries.length < 8) entries.push('BYE');
    const cls = {};
    qualified.forEach((t) => { cls[t.id] = t.cls; });
    const clash = (e) => {
      let n = 0;
      for (let i = 0; i < e.length; i += 2) if (cls[e[i]] && cls[e[i]] === cls[e[i + 1]]) n += 1;
      return n;
    };
    let best = shuffle(entries, rng);
    for (let k = 0; k < 300 && clash(best) > 0; k++) {
      const next = shuffle(entries, rng);
      if (clash(next) < clash(best)) best = next;
    }
    const matches = knockout('M', 'M', best.slice(0, 8), false);
    if (o.thirdPlace) {
      const semis = matches.filter((m) => m.round === 2);
      const final = matches.find((m) => m.round === 3);
      const third = match('M', 'M', 3, 2, '3·4위전', 'L:' + semis[0].id, 'L:' + semis[1].id);
      third.id = 'M-M-3rd';
      matches.splice(matches.indexOf(final), 0, third);
    }
    if (o.days && o.days.length) assignDays(matches, o.days);
    return { settings: { format: 'ko8', thirdPlace: !!o.thirdPlace, createdAt: o.now || '' }, matches };
  }

  // ---------- 결과 계산 ----------
  const isNum = (v) => v !== '' && v != null && !isNaN(Number(v));

  // 경기마다 실제 두 팀, 승자, 패자를 구함
  function resolve(matches, slot) {
    const byId = {};
    matches.forEach((m) => { byId[m.id] = m; });
    const memo = {};
    function side(v) {
      if (!v) return '';
      if (v === 'BYE') return 'BYE';
      const p = v.indexOf(':');
      if (p === -1) return v;
      const kind = v.slice(0, p), ref = v.slice(p + 1);
      if (kind === 'W' || kind === 'L') {
        const r = get(ref);
        return r ? (kind === 'W' ? r.winner : r.loser) : '';
      }
      if (kind === 'QS') return (slot && slot(Number(ref))) || '';
      return '';
    }
    function get(id) {
      if (memo[id]) return memo[id];
      const m = byId[id];
      if (!m) return null;
      memo[id] = { a: '', b: '', winner: '', loser: '', done: false, bye: false }; // 순환 참조 막기
      const a = side(m.a), b = side(m.b);
      const r = { a, b, winner: '', loser: '', done: false, bye: false, played: false };
      if (a === 'BYE' && b === 'BYE') Object.assign(r, { winner: 'BYE', loser: 'BYE', done: true, bye: true });
      else if (a === 'BYE' && b) Object.assign(r, { winner: b, loser: 'BYE', done: true, bye: true });
      else if (b === 'BYE' && a) Object.assign(r, { winner: a, loser: 'BYE', done: true, bye: true });
      else if (a && b && isNum(m.scoreA) && isNum(m.scoreB) && Number(m.scoreA) !== Number(m.scoreB)) {
        const aWin = Number(m.scoreA) > Number(m.scoreB);
        Object.assign(r, { winner: aWin ? a : b, loser: aWin ? b : a, done: true, played: true });
      }
      memo[id] = r;
      return r;
    }
    const out = {};
    matches.forEach((m) => { out[m.id] = get(m.id); });
    return out;
  }

  // 풀리그 순위: 승 → 세트 득실 → 세트 득 → (두 팀만 같으면) 맞대결
  function standings(teamIds, matches, res) {
    const rows = {};
    teamIds.forEach((id) => { rows[id] = { id, played: 0, w: 0, l: 0, sf: 0, sa: 0 }; });
    matches.forEach((m) => {
      const r = res[m.id];
      if (!r || !r.played || !rows[r.a] || !rows[r.b]) return;
      const A = rows[r.a], B = rows[r.b];
      A.played += 1; B.played += 1;
      A.sf += Number(m.scoreA); A.sa += Number(m.scoreB);
      B.sf += Number(m.scoreB); B.sa += Number(m.scoreA);
      if (r.winner === r.a) { A.w += 1; B.l += 1; } else { B.w += 1; A.l += 1; }
    });
    const list = teamIds.map((id) => rows[id]);
    const key = (x) => [x.w, x.sf - x.sa, x.sf];
    const cmp = (x, y) => { const a = key(x), b = key(y); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i]; return 0; };
    list.sort(cmp);
    // 같은 성적끼리 묶음
    const blocks = [];
    list.forEach((x) => {
      const last = blocks[blocks.length - 1];
      if (last && cmp(last[0], x) === 0) last.push(x); else blocks.push([x]);
    });
    const out = [];
    blocks.forEach((block) => {
      if (block.length === 2) {
        const h2h = matches.find((m) => {
          const r = res[m.id];
          return r && r.played && ((r.a === block[0].id && r.b === block[1].id) || (r.a === block[1].id && r.b === block[0].id));
        });
        if (h2h) {
          const w = res[h2h.id].winner;
          const pair = w === block[0].id ? block : [block[1], block[0]];
          pair.forEach((x, i) => out.push(Object.assign(x, { rank: out.length + 1, tied: false, h2h: i === 0 ? 'win' : 'lose' })));
          return;
        }
      }
      const rank = out.length + 1;
      block.forEach((x) => out.push(Object.assign(x, { rank, tied: block.length > 1, size: block.length })));
    });
    return out;
  }

  // 예선 결과: 조마다 진출팀, 동률 문제, 본선 자리(slots)
  function qualifierResult(q, allMatches) {
    if (!q || !q.groups) return null;
    const qm = (allMatches || []).filter((m) => m.stage === 'Q');
    const res = resolve(qm);
    const manual = q.manual || {};
    const groups = q.groups.map((g) => {
      const gm = qm.filter((m) => m.group === g.key);
      const base = { key: g.key, name: g.name, teamIds: g.teamIds, matches: gm, rows: null, advancing: [], complete: false, tie: null };
      if (q.format === 'direct') return Object.assign(base, { advancing: g.teamIds.slice(0, SLOTS), complete: true });
      const total = gm.length;
      const doneCount = gm.filter((m) => res[m.id] && res[m.id].done).length;
      base.progress = { done: gm.filter((m) => res[m.id] && res[m.id].played).length, total: gm.filter((m) => !(res[m.id] && res[m.id].bye)).length };
      if (q.format === 'gko') {
        const final = gm.reduce((a, m) => (!a || m.round > a.round ? m : a), null);
        const r = final && res[final.id];
        if (r && r.done) Object.assign(base, { advancing: [r.winner], complete: true });
        return base;
      }
      const need = q.format === 'league' ? SLOTS : 1;
      base.rows = standings(g.teamIds, gm, res);
      if (doneCount < total) return base;
      const taken = [];
      let i = 0;
      while (i < base.rows.length && taken.length < need) {
        const rank = base.rows[i].rank;
        const block = base.rows.filter((x) => x.rank === rank);
        if (taken.length + block.length <= need) {
          block.forEach((x) => taken.push(x.id));
          i += block.length;
        } else {
          const want = need - taken.length;
          const ids = block.map((x) => x.id);
          const pick = (manual[g.key] || []).filter((id) => ids.indexOf(id) !== -1);
          if (pick.length === want) {
            pick.forEach((id) => taken.push(id));
          } else {
            base.tie = { candidates: ids, need: want, rank };
            base.advancing = taken.slice();
            return base;
          }
          break;
        }
      }
      return Object.assign(base, { advancing: taken, complete: true });
    });
    let slots;
    if (q.format === 'league' || q.format === 'direct') slots = groups[0].complete ? groups[0].advancing.slice(0, SLOTS) : [];
    else slots = groups.map((g) => (g.complete ? g.advancing[0] : ''));
    const filled = slots.filter(Boolean);
    return { format: q.format, groups, slots, res, complete: groups.every((g) => g.complete), advancing: filled };
  }

  // 본선 자리 이름 (예선 통과팀이 아직 정해지지 않았을 때)
  function slotLabel(q, i) {
    if (!q) return `예선 통과 ${i}`;
    if (q.format === 'league') return `예선 풀리그 ${i}위`;
    if (q.format === 'direct') return `예선 통과 ${i}`;
    const g = q.groups && q.groups[i - 1];
    return g ? `예선 ${g.name} ${q.format === 'gko' ? '우승' : '1위'}` : `예선 통과 ${i}`;
  }

  const api = {
    SLOTS, FORMATS, recommend, validFormats, plan, groupSizes, buildQualifier, buildMain,
    resolve, standings, qualifierResult, slotLabel, shuffle, seedOrder, isNum,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Bracket = api;
})(typeof window !== 'undefined' ? window : globalThis);
