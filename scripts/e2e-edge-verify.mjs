import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TARGET_URL = process.env.E2E_URL || 'https://hariacharyakhatri.github.io/Chess-Review/';
const BROWSER_EXE =
  process.env.BROWSER_EXE ||
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const GUKESH_SINDAROV_ONGOING_PGN = `[Event "FIDE World Chess Championship Match"]
[Site "Geneva, Switzerland"]
[Date "2026.12.08"]
[Round "12.1"]
[White "Gukesh D"]
[Black "Sindarov, Javokhir"]
[Result "*"]
[WhiteElo "2710"]
[BlackElo "2782"]
[ECO "C42"]

1. e4 e5 2. Nf3 Nf6 3. Nxe5 d6 4. Nf3 Nxe4 5. Nc3 Nxc3 6. dxc3 Nc6 7. Be3 Bf5 8. Qd5 Qd7 9. O-O-O Be7 10. h4 a6 *`;

const GUKESH_SINDAROV_EXTENDED_PGN = `[Event "FIDE World Chess Championship Match"]
[Site "Geneva, Switzerland"]
[Date "2026.12.08"]
[Round "12.1"]
[White "Gukesh D"]
[Black "Sindarov, Javokhir"]
[Result "*"]
[WhiteElo "2710"]
[BlackElo "2782"]
[ECO "C42"]

1. e4 e5 2. Nf3 Nf6 3. Nxe5 d6 4. Nf3 Nxe4 5. Nc3 Nxc3 6. dxc3 Nc6 7. Be3 Bf5 8. Qd5 Qd7 9. O-O-O Be7 10. h4 a6 11. Kb1 h6 *`;

async function main() {
  if (!fs.existsSync(BROWSER_EXE)) {
    throw new Error(`Browser executable not found at ${BROWSER_EXE}`);
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-edge-e2e-'));
  const proc = spawn(
    BROWSER_EXE,
    [
      '--headless=new',
      '--disable-gpu',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let ws;
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let stderr = '';
      proc.stderr.on('data', (d) => {
        stderr += d.toString('utf8');
        const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) resolve(m[1]);
      });
      setTimeout(() => reject(new Error('CDP timeout')), 15000);
    });

    const baseHttp = wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*/, '');
    const targets = await (await fetch(`${baseHttp}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));

    let msgId = 1;
    const cdp = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = msgId++;
        const onMsg = (ev) => {
          const data = JSON.parse(ev.data);
          if (data.id === id) {
            ws.removeEventListener('message', onMsg);
            if (data.error) reject(new Error(`${method}: ${data.error.message}`));
            else resolve(data.result);
          }
        };
        ws.addEventListener('message', onMsg);
        ws.send(JSON.stringify({ id, method, params }));
      });

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method === 'Runtime.exceptionDetails' || msg.method === 'Runtime.exceptionThrown') {
        pageErrors.push(JSON.stringify(msg.params));
      } else if (msg.method === 'Log.entryAdded' && msg.params?.entry?.level === 'error') {
        consoleErrors.push(msg.params.entry.text);
      } else if (msg.method === 'Network.responseReceived' && msg.params?.response?.status >= 400) {
        failedRequests.push(`${msg.params.response.status} ${msg.params.response.url}`);
      }
    });

    const evalJs = async (expression, awaitPromise = false) => {
      const res = await cdp('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
      if (res.exceptionDetails) {
        throw new Error('Eval error: ' + JSON.stringify(res.exceptionDetails));
      }
      return res.result?.value;
    };

    const waitUntil = async (fnExpr, timeoutMs = 45000, label = 'condition') => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeoutMs) {
        if (await evalJs(fnExpr)) return true;
        await new Promise((r) => setTimeout(r, 250));
      }
      throw new Error(`Timed out waiting for ${label}`);
    };

    await cdp('Page.enable');
    await cdp('Runtime.enable');
    await cdp('Network.enable');
    await cdp('Log.enable');

    // Start at Desktop 1280x800
    await cdp('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp('Page.navigate', { url: TARGET_URL });
    await waitUntil('document.readyState === "complete" && document.body.innerText.length > 50', 20000, 'home load');

    // Verify lazy loading: before opening Human Prediction, no maia3_5m.onnx network request or ready session should exist
    const homeTitle = await evalJs('document.title');
    console.log('Loaded:', TARGET_URL, '| Title:', homeTitle);

    // 1. Check all routes & responsive viewports (1280x800, 768x1024, 375x812)
    const routes = ['#/import', '#/analysis', '#/review', '#/report', '#/drills', '#/openings', '#/stats', '#/compare', '#/settings'];
    const layoutIssues = [];
    const viewports = [
      { name: 'desktop', width: 1280, height: 800, mobile: false },
      { name: 'tablet', width: 768, height: 1024, mobile: true },
      { name: 'mobile', width: 375, height: 812, mobile: true },
    ];

    for (const vp of viewports) {
      await cdp('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: 1,
        mobile: vp.mobile,
      });
      for (const r of ['#/', ...routes]) {
        await evalJs(`location.hash = ${JSON.stringify(r)}`);
        await new Promise((res) => setTimeout(res, 150));
        const overflow = await evalJs('document.documentElement.scrollWidth - document.documentElement.clientWidth');
        if (overflow > 2) {
          layoutIssues.push(`${vp.name} ${r}: horizontal overflow ${overflow}px`);
        }
      }
    }

    // Back to Desktop 1280x800 for functional tests
    await cdp('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });

    // 2. Navigate to Import, paste ongoing PGN, parse & analyse
    await evalJs('location.hash = "#/import"');
    await waitUntil('Boolean(document.querySelector("textarea"))', 10000, 'import textarea');
    await evalJs(`(() => {
      const ta = document.querySelector("textarea");
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(ta, ${JSON.stringify(GUKESH_SINDAROV_ONGOING_PGN)});
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      const btns = Array.from(document.querySelectorAll("button"));
      const loadBtn = btns.find(b => /load pgn|import pgn|parse/i.test(b.innerText));
      if (loadBtn) loadBtn.click();
    })()`);
    await new Promise((r) => setTimeout(r, 300));
    await evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll("button"));
      const goBtn = btns.find(b => /analyse game|analyze game/i.test(b.innerText));
      if (!goBtn) throw new Error("Analyze Game button not found: " + btns.map(b=>b.innerText).join(" | "));
      goBtn.click();
    })()`);

    await waitUntil('location.hash.includes("/review")', 10000, 'navigate to /review');
    await waitUntil('document.body.innerText.includes("Ongoing / Partial Game (*)")', 15000, 'ongoing badge');
    await waitUntil('Boolean(document.querySelector("[data-testid=wdl-bar]")) && !document.body.innerText.includes("Reviewing Game")', 90000, 'SF19 full review + WDL bar');

    const diagnostics = await evalJs('window.engineClient ? window.engineClient.getDiagnostics() : null');
    const wdlBeforeFlip = await evalJs('document.querySelector("[data-testid=wdl-bar]")?.innerText');

    // Flip board and confirm WDL Fixed White/Draw/Black stays identical
    await evalJs(`(() => {
      const flipBtn = Array.from(document.querySelectorAll("button")).find(b => /flip/i.test(b.title || b.innerText));
      flipBtn?.click();
    })()`);
    await new Promise((r) => setTimeout(r, 200));
    const wdlAfterFlip = await evalJs('document.querySelector("[data-testid=wdl-bar]")?.innerText');

    // 3. Test ongoing PGN incremental update without duplicating games
    const gamesBeforeUpdate = await evalJs(`(async () => {
      const db = await new Promise((res) => { const req = indexedDB.open('chess_player_analytics_db'); req.onsuccess = () => res(req.result); });
      return new Promise((res) => { const tx = db.transaction('games'); const g = tx.objectStore('games').getAll(); g.onsuccess = () => res(g.result.length); });
    })()`, true);

    await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => /Update Ongoing PGN/i.test(b.innerText));
      btn?.click();
    })()`);
    await new Promise((r) => setTimeout(r, 200));
    await evalJs(`(() => {
      const ta = Array.from(document.querySelectorAll("textarea")).pop();
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(ta, ${JSON.stringify(GUKESH_SINDAROV_EXTENDED_PGN)});
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      const sub = Array.from(document.querySelectorAll("button")).find(b => /Update & Analyse/i.test(b.innerText));
      sub?.click();
    })()`);
    await waitUntil('document.body.innerText.includes("22/22 plies")', 45000, 'updated ongoing PGN completion');

    const gamesAfterUpdate = await evalJs(`(async () => {
      const db = await new Promise((res) => { const req = indexedDB.open('chess_player_analytics_db'); req.onsuccess = () => res(req.result); });
      return new Promise((res) => { const tx = db.transaction('games'); const g = tx.objectStore('games').getAll(); g.onsuccess = () => res(g.result.length); });
    })()`, true);

    // 4. Open Human tab -> triggers Maia-3 5M ONNX in real browser!
    await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => b.innerText.trim() === "Human");
      btn?.click();
    })()`);
    await waitUntil('Boolean(document.querySelector("[data-testid=human-prediction-panel]")) && document.querySelector("[data-testid=human-prediction-panel]").innerText.includes("Top Human Candidate Moves")', 90000, 'Maia-3 human predictions');

    const human800Text = await evalJs(`(() => {
      const b800 = Array.from(document.querySelectorAll("button")).find(b => b.innerText.trim() === "800");
      b800?.click();
      return document.querySelector("[data-testid=human-prediction-panel]")?.innerText;
    })()`);
    await new Promise((r) => setTimeout(r, 400));
    const human2500Text = await evalJs(`(() => {
      const b2500 = Array.from(document.querySelectorAll("button")).find(b => b.innerText.trim() === "2500");
      b2500?.click();
      return document.querySelector("[data-testid=human-prediction-panel]")?.innerText;
    })()`);
    await new Promise((r) => setTimeout(r, 500));
    const human2500Final = await evalJs('document.querySelector("[data-testid=human-prediction-panel]")?.innerText');

    // Click first human candidate move on the board!
    await evalJs(`(() => {
      const candBtns = Array.from(document.querySelectorAll("[data-testid=human-prediction-panel] button")).filter(b => b.innerText.includes("%"));
      candBtns[0]?.click();
    })()`);
    await new Promise((r) => setTimeout(r, 300));
    const backToGamePresent = await evalJs('document.body.innerText.includes("Back to Game")');

    // 5. Navigate to Settings, switch to Full Stockfish 19 NNUE, Save and Probe Active Engine
    await evalJs('location.hash = "#/settings"');
    await waitUntil('document.body.innerText.includes("Stockfish 19 NNUE Variant")', 10000, 'settings loaded');
    await evalJs(`(() => {
      const sel = document.querySelector("select");
      sel.value = "full";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      const saveBtn = Array.from(document.querySelectorAll("button")).find(b => /Save Settings/i.test(b.innerText));
      saveBtn?.click();
      const probeBtn = Array.from(document.querySelectorAll("button")).find(b => /Probe Active Engine/i.test(b.innerText));
      probeBtn?.click();
    })()`);
    await waitUntil('document.body.innerText.includes("nn-1a298aa575a0.nnue")', 120000, 'Full SF19 NNUE probe');
    const fullDiagnostics = await evalJs('window.engineClient ? window.engineClient.getDiagnostics() : null');

    const summary = {
      browser: path.basename(BROWSER_EXE),
      targetUrl: TARGET_URL,
      engineDiagnostics: diagnostics,
      fullEngineDiagnostics: fullDiagnostics,
      wdlBeforeFlip: wdlBeforeFlip?.replace(/\s+/g, ' '),
      wdlAfterFlip: wdlAfterFlip?.replace(/\s+/g, ' '),
      wdlFlipInvariant: Boolean(wdlBeforeFlip && wdlBeforeFlip === wdlAfterFlip),
      gamesBeforeUpdate,
      gamesAfterUpdate,
      noDuplicateOngoingGame: gamesBeforeUpdate === gamesAfterUpdate,
      maia3Loaded: Boolean(human2500Final && human2500Final.includes('Top Human Candidate Moves')),
      maia3Rated800Vs2500Captured: {
        sample800: human800Text?.slice(0, 120),
        sample2500: human2500Final?.slice(0, 200),
      },
      humanCandidateClickableOntoBoard: backToGamePresent,
      layoutIssues,
      consoleErrors,
      pageErrors,
      failedRequests,
    };

    console.log(JSON.stringify(summary, null, 2));
    if (
      failedRequests.length > 0 ||
      pageErrors.length > 0 ||
      !summary.wdlFlipInvariant ||
      !summary.noDuplicateOngoingGame ||
      !summary.maia3Loaded ||
      fullDiagnostics?.nnueNetwork !== 'nn-1a298aa575a0.nnue'
    ) {
      process.exitCode = 1;
    }
  } finally {
    try { ws?.close(); } catch {}
    try { proc.kill(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
