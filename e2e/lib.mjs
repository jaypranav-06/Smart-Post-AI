// Dependency-free browser driver: launches headless Chrome and talks to it over the DevTools protocol
// using Node's built-in WebSocket (Node 22+). No Playwright/Puppeteer install needed.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CLIENT = process.env.E2E_CLIENT_URL || 'http://localhost:5173';
export const API = process.env.E2E_API_URL || 'http://localhost:4000/api';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

export function findChrome() {
  const found = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!found) throw new Error('Chrome not found. Install Google Chrome or set CHROME_PATH.');
  return found;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function openPage({ width = 1440, height = 900, mobile = false, token = null } = {}) {
  const port = 9300 + Math.floor(Math.random() * 600);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'smartpost-e2e-'));
  const proc = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank',
  ], { stdio: 'ignore' });

  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break; } catch { /* still starting */ }
    await sleep(200);
  }
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    } else listeners.forEach((l) => l(m));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });

  // What the page did wrong while we were driving it.
  const log = { console: [], exceptions: [], http: [] };
  listeners.push((m) => {
    if (m.method === 'Runtime.exceptionThrown') log.exceptions.push(m.params.exceptionDetails.exception?.description?.split('\n')[0] || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
      log.console.push(`${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 700)}`);
    }
    if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) {
      log.http.push(`${m.params.response.status} ${m.params.response.url.replace(/https?:\/\/localhost:\d+/, '')}`);
    }
  });

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  if (token) await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('smartpost_token', ${JSON.stringify(token)})` });

  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };

  const mocks = [];
  const page = {
    log, sleep, ev, send,
    goto: async (p) => { await send('Page.navigate', { url: CLIENT + p }); await sleep(1500); },
    path: () => ev('location.pathname + location.search'),
    text: () => ev('document.body.innerText'),
    has: async (t) => (await page.text()).includes(t),
    waitFor: async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(200); } return false; },
    // Click the first visible element whose text contains `t`.
    click: (t, sel = 'button,a,[role=tab],[role=button]') => ev(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(sel)})].filter(e => e.offsetParent !== null && e.innerText && e.innerText.toLowerCase().includes(${JSON.stringify(t.toLowerCase())})); if (!els.length) return false; els[0].scrollIntoView({ block: 'center' }); els[0].click(); return true; })()`),
    // Click the last visible button matching a regex (e.g. a modal's submit sitting above a same-named page button).
    clickLast: (re) => ev(`(() => { const b = [...document.querySelectorAll('button')].filter(b => b.offsetParent !== null && ${re}.test(b.innerText.trim())); if (!b.length) return false; b[b.length - 1].click(); return true; })()`),
    // Replace an input's value through the native setter so React's onChange fires (key events don't edit text headless).
    type: async (selector, value, idx = 0) => {
      // The page may still be mounting (route transitions, lazy chunks), so wait for the field first.
      await page.waitFor(() => ev(`[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e => e.offsetParent !== null).length > ${idx}`), 4000);
      const ok = await ev(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(e => e.offsetParent !== null)[${idx}]; if (!e) return false; e.focus(); const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, ''); e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      if (ok && value) await send('Input.insertText', { text: value });
      return ok;
    },
    // Answer matching requests with a canned JSON body instead of letting them reach the server (e.g. AI calls).
    // Can be called more than once; `urlPattern` uses the DevTools wildcard syntax (* matches anything).
    mock: async (urlPattern, json, status = 200) => {
      if (!mocks.length) {
        listeners.push((m) => {
          if (m.method !== 'Fetch.requestPaused') return;
          const hit = mocks.find((x) => x.re.test(m.params.request.url));
          const reply = hit
            ? send('Fetch.fulfillRequest', {
                requestId: m.params.requestId,
                responseCode: hit.status,
                responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
                body: Buffer.from(JSON.stringify(hit.json)).toString('base64'),
              })
            : send('Fetch.continueRequest', { requestId: m.params.requestId });
          reply.catch(() => { /* page closed */ });
        });
      }
      const re = new RegExp(`^${urlPattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
      mocks.push({ urlPattern, re, json, status });
      await send('Fetch.enable', { patterns: mocks.map((x) => ({ urlPattern: x.urlPattern, requestStage: 'Request' })) });
    },
    shot: async (file) => { const s = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }); fs.writeFileSync(file, Buffer.from(s.data, 'base64')); },
    // Never throws: waits for Chrome to exit (it is still writing to the profile when killed), then deletes it.
    close: async () => {
      try { ws.close(); } catch { /* already closed */ }
      await new Promise((resolve) => { proc.once('exit', resolve); proc.kill(); setTimeout(resolve, 3000); });
      try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* temp dir, best effort */ }
    },
  };
  return page;
}

// ── tiny assertion recorder ────────────────────────────────────────────────
export const results = [];
export function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  — ${detail}` : ''}`);
}
export const summary = () => ({ passed: results.filter((r) => r.ok).length, total: results.length });
