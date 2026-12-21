// 체험 모드: config.js의 SCRIPT_URL이 비어 있을 때 쓰는 가짜 서버.
// 실제 Apps Script 코드(scripts/brawl_apps_script.js)를 그대로 불러와, 스프레드시트 대신
// 이 기기의 브라우저 저장소(localStorage)에 기록합니다. 다른 사람과 공유되지 않아요.
(function (root) {
  'use strict';

  function revive(v) { return v && typeof v === 'object' && v.__d ? new Date(v.__d) : v; }
  function freeze(v) { return v instanceof Date ? { __d: v.toISOString() } : v; }

  // Google Apps Script의 SpreadsheetApp 등을 아주 작게 흉내 냄
  function createEnv(storage, key, clock) {
    let db;
    try { db = JSON.parse(storage.getItem(key)) || {}; } catch (e) { db = {}; }
    db.sheets = db.sheets || {};
    db.order = db.order || [];
    const persist = () => {
      const out = { order: db.order, sheets: {} };
      Object.keys(db.sheets).forEach((n) => { out.sheets[n] = db.sheets[n].map((r) => r.map(freeze)); });
      storage.setItem(key, JSON.stringify(out));
    };
    Object.keys(db.sheets).forEach((n) => { db.sheets[n] = db.sheets[n].map((r) => r.map(revive)); });

    function makeSheet(name) {
      const rows = () => db.sheets[name];
      const width = () => rows().reduce((w, r) => Math.max(w, r.length), 0);
      const cellValue = (v) => (typeof v === 'string' && v[0] === "'" ? v.slice(1) : v);
      function range(r, c, nr, nc) {
        nr = nr || 1; nc = nc || 1;
        const self = {
          getValues() {
            const out = [];
            for (let i = 0; i < nr; i++) {
              const row = rows()[r - 1 + i] || [];
              const line = [];
              for (let j = 0; j < nc; j++) { const v = row[c - 1 + j]; line.push(v === undefined || v === null ? '' : v); }
              out.push(line);
            }
            return out;
          },
          getValue() { return self.getValues()[0][0]; },
          setValues(vals) {
            for (let i = 0; i < nr; i++) {
              while (rows().length < r + i) rows().push([]);
              const row = rows()[r - 1 + i];
              for (let j = 0; j < nc; j++) row[c - 1 + j] = cellValue(vals[i][j]);
            }
            return self;
          },
          setValue(v) { return self.setValues([[v]]); },
          setBackground() { return self; }, setFontColor() { return self; }, setFontWeight() { return self; },
        };
        return self;
      }
      return {
        getName: () => name,
        getLastRow: () => rows().length,
        getLastColumn: width,
        appendRow(vals) { rows().push(vals.map(cellValue)); return this; },
        getRange: range,
        deleteRows(start, n) { rows().splice(start - 1, n); return this; },
        setFrozenRows() {}, setColumnWidth() {}, hideColumns() {},
      };
    }

    const ss = {
      getSheetByName: (n) => (db.sheets[n] ? makeSheet(n) : null),
      insertSheet: (n) => { db.sheets[n] = []; db.order.push(n); return makeSheet(n); },
      getUrl: () => '#demo',
    };
    const pad = (n) => (n < 10 ? '0' : '') + n;
    const env = {
      SpreadsheetApp: { getActiveSpreadsheet: () => ss },
      LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
      Utilities: {
        sleep() {},
        formatDate(d, tz, fmt) {
          const k = new Date(d.getTime() + 9 * 3600 * 1000); // Asia/Seoul
          return fmt.replace('yyyy', k.getUTCFullYear()).replace('MM', pad(k.getUTCMonth() + 1)).replace('dd', pad(k.getUTCDate()))
            .replace('M', k.getUTCMonth() + 1).replace('d', k.getUTCDate()).replace('HH', pad(k.getUTCHours())).replace('mm', pad(k.getUTCMinutes()));
        },
      },
      ContentService: {
        MimeType: { JSON: 'json' },
        createTextOutput: (s) => ({ setMimeType() { return this; }, getContent: () => s }),
      },
      console: { error() {}, log() {} },
      __now: () => (clock && clock()) || new Date(),
    };
    return { env, persist, reset() { storage.removeItem(key); } };
  }

  // 실제 Apps Script 코드를 체험용 값으로 바꿔서 실행
  function load(code, env, opts) {
    const o = opts || {};
    const src = code
      .replace(/const ADMIN_PASSWORD = '[^']*';/, `const ADMIN_PASSWORD = ${JSON.stringify(o.password || 'demo')};`)
      .replace(/const QUALIFIED_CODE = '[^']*';/, `const QUALIFIED_CODE = ${JSON.stringify(o.code || 'demo')};`)
      .replace(/function now_\(\) \{[^}]*\}/, 'function now_() { return __now(); }');
    const names = Object.keys(env);
    // eslint-disable-next-line no-new-func
    const fn = new Function(...names, `${src}\n;return { doPost, doGet };`);
    return fn(...names.map((n) => env[n]));
  }

  function createServer(code, storage, opts) {
    const o = opts || {};
    const key = o.key || 'brawl-demo-db';
    // 부를 때마다 저장소를 새로 읽음 (다른 탭에서 바꾼 내용도 보이게)
    const fresh = () => {
      const e = createEnv(storage, key, o.clock);
      return { gas: load(code, e.env, o), persist: e.persist };
    };
    const first = fresh();
    first.gas.doGet();
    first.persist();
    return {
      call(payload) {
        const s = fresh();
        const out = s.gas.doPost({ postData: { contents: JSON.stringify(payload) } });
        s.persist();
        return JSON.parse(out.getContent());
      },
      reset() { storage.removeItem(key); },
    };
  }

  const api = { createEnv, load, createServer };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BrawlDemo = api;
})(typeof window !== 'undefined' ? window : globalThis);
