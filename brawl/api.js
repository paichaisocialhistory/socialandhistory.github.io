// 서버(Google Apps Script)와 주고받기. SCRIPT_URL이 비어 있으면 체험 모드(demo.js)로.
window.BrawlAPI = (function () {
  'use strict';
  const CFG = window.BRAWL_CONFIG || {};
  const URL = String(CFG.SCRIPT_URL || '').trim();
  const NOW_KEY = 'brawl-demo-now';
  const DB_KEY = 'brawl-demo-db';
  let server = null;

  function demoNow() {
    const v = localStorage.getItem(NOW_KEY);
    return v ? new Date(v + ':00+09:00') : null;
  }

  async function demoServer() {
    if (server) return server;
    const res = await fetch('../scripts/brawl_apps_script.js', { cache: 'no-store' });
    if (!res.ok) throw new Error('체험 모드 코드를 불러오지 못했어요.');
    server = window.BrawlDemo.createServer(await res.text(), localStorage, { key: DB_KEY, clock: demoNow });
    return server;
  }

  async function call(action, payload) {
    const body = Object.assign({ action }, payload || {});
    let json;
    if (URL) {
      const res = await fetch(URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // 단순 요청이어야 Apps Script가 받음
        body: JSON.stringify(body),
      });
      json = await res.json();
    } else {
      json = (await demoServer()).call(body);
    }
    if (!json.success) {
      const e = new Error(json.error || '서버 오류');
      e.auth = json.auth;
      throw e;
    }
    return json;
  }

  return {
    call,
    demo: !URL,
    getDemoNow: () => localStorage.getItem(NOW_KEY) || '',
    setDemoNow(v) { if (v) localStorage.setItem(NOW_KEY, v); else localStorage.removeItem(NOW_KEY); },
    resetDemo() { localStorage.removeItem(DB_KEY); server = null; },
  };
})();
