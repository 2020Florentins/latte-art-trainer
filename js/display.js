import { STEAM, ART_TO_STEAM, PITCHER } from "./config.js";
import { LatteSim } from "./sim.js";
import { flowFromTilt } from "./pitcher.js";
import { host, newCode } from "./net.js";
import { toCSV, download, parseCSV, stamp } from "./csv.js";

const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ARTS = [["heart", "ハート"], ["tulip", "チューリップ"], ["rosetta", "ロゼッタ"], ["", "自由に描く"]];
const REC_HEAD = ["t", "x", "y", "touch", "h", "tilt", "Q", "remain", "fill", "float"];

export function startDisplay() {
  $("disp").hidden = false;
  const sim = new LatteSim();
  // 入力の現在値。source: "mouse" | "phone" | "replay"
  const inp = { x: 0, y: 0, touch: false, h: 8, qManual: 0.55, tilt: null, source: "mouse" };
  let art = "heart", steamK = "std", done = false, idle = 0, rec = [], lastRec = [], t0 = 0, replay = null;

  /* ---------- 絵とスチーム ---------- */
  function setSteam(k) {
    const st = STEAM.find((x) => x.k === k);
    steamK = k; sim.steam = { air: st.air, fine: st.fine };
    $("steam").innerHTML = STEAM.map((x) => `<button class="btn${x.k === k ? " pri" : ""}" role="radio" aria-checked="${x.k === k}" data-k="${x.k}">${x.name}<small style="opacity:.75">（${x.forArt}）</small></button>`).join("");
    $("steamNote").textContent = `${st.desc}（体積増加 +${st.air}%）`;
  }
  function setArt(a) {
    art = a;
    $("arts").innerHTML = ARTS.map(([k, n]) => `<button class="btn${k === a ? " pri" : ""}" data-a="${k}">${n}</button>`).join("");
    if (ART_TO_STEAM[a]) setSteam(ART_TO_STEAM[a]);
  }
  $("steam").onclick = (e) => { const b = e.target.closest("button"); if (b) setSteam(b.dataset.k); };
  $("arts").onclick = (e) => { const b = e.target.closest("button"); if (b) setArt(b.dataset.a); };
  setSteam("std"); setArt("heart");

  /* ---------- 操作パネル ---------- */
  const syncOut = () => {
    $("oH").textContent = inp.h.toFixed(1) + "cm"; $("sH").value = inp.h;
    $("oQ").textContent = Math.round(inp.qManual * 100) + "%"; $("sQ").value = Math.round(inp.qManual * 100);
    $("oTilt").textContent = inp.tilt == null ? "センサー未接続" : inp.tilt.toFixed(1) + "°";
    $("src").textContent = { mouse: "PC（マウス）", phone: inp.tilt == null ? "iPhone（流量は手動）" : "iPhone（傾きセンサー）", replay: "CSV再生中" }[inp.source];
  };
  $("sH").oninput = (e) => { inp.h = +e.target.value; syncOut(); };
  $("sQ").oninput = (e) => { inp.qManual = e.target.value / 100; syncOut(); };
  addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT") return;
    const d = { ArrowUp: [0.3, 0], ArrowDown: [-0.3, 0], ArrowRight: [0, 0.05], ArrowLeft: [0, -0.05] }[e.key];
    if (d) { e.preventDefault(); inp.h = clamp(inp.h + d[0], 0, 12); inp.qManual = clamp(inp.qManual + d[1], 0, 1); syncOut(); }
  });
  const newCup = () => { sim.reset(); done = false; rec = []; replay = null; if (inp.source === "replay") inp.source = "mouse"; $("res").hidden = true; };
  $("bNew").onclick = newCup;
  $("bDone").onclick = () => { if (!done) finish(); };

  const cup = $("cup");
  const mp = (e) => {
    const r = cup.getBoundingClientRect(), rad = Math.min(r.width, r.height) * 0.42 * 0.96;
    let x = (e.clientX - r.left - r.width / 2) / rad, y = (e.clientY - r.top - r.height / 2) / rad;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    inp.x = x; inp.y = y;
  };
  cup.addEventListener("pointerdown", (e) => { if (inp.source !== "mouse") return; cup.setPointerCapture(e.pointerId); mp(e); inp.touch = true; });
  cup.addEventListener("pointermove", (e) => { if (inp.source === "mouse") mp(e); });
  addEventListener("pointerup", () => { if (inp.source === "mouse") inp.touch = false; });

  /* ---------- iPhone接続 ---------- */
  let code; try { code = localStorage.getItem("latteCode6"); } catch (e) {}
  if (!code) { code = newCode(); try { localStorage.setItem("latteCode6", code); } catch (e) {} }
  $("code").textContent = code;
  const url = `${location.origin}${location.pathname}?c=${code}`;
  if (window.qrcode) { const q = window.qrcode(0, "M"); q.addData(url); q.make(); $("qr").innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
  let lastRx = 0, net = null;
  if (window.Peer) {
    net = host(code, {
      onStatus: (s, why) => {
        $("dot").classList.toggle("on", s === "connected");
        $("conn").textContent = { waiting: "iPhoneを待っています", connected: "iPhoneと接続中", error: `接続エラー（${why}）` }[s] || s;
      },
      onData: (d) => {
        if (!d || typeof d !== "object" || inp.source === "replay") return;
        lastRx = performance.now(); inp.source = "phone";
        inp.x = clamp(+d.x || 0, -1, 1); inp.y = clamp(+d.y || 0, -1, 1); inp.touch = !!d.touch;
        inp.h = clamp(+d.h || 0, 0, 12);
        inp.tilt = d.tilt == null ? null : clamp(+d.tilt, 0, 180);
        if (d.qm != null) inp.qManual = clamp(+d.qm, 0, 1);
        syncOut();
      },
    });
  } else $("conn").textContent = "通信ライブラリを読み込めませんでした（PCのみで遊べます）";

  /* ---------- CSV ---------- */
  $("bSave").onclick = () => {
    const rows = rec.length ? rec : lastRec;
    if (!rows.length) return toast("まだ記録がありません");
    download(`pour-${stamp()}.csv`, toCSV(REC_HEAD, rows));
  };
  $("fReplay").onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const rows = parseCSV(await file.text()).filter((r) => r.t != null);
    e.target.value = "";
    if (!rows.length) return toast("CSVを読み込めませんでした");
    newCup(); replay = { rows, i: 0, t: 0, recalc: $("cRecalc").checked }; inp.source = "replay"; syncOut();
    toast(`${rows.length}行を再生します`);
  };

  /* ---------- メインループ ---------- */
  function currentQ() {
    if (inp.tilt != null && inp.source !== "mouse") return flowFromTilt(inp.tilt, sim.remain);
    return inp.qManual * PITCHER.maxQ;
  }
  function applyReplay(dt) {
    replay.t += dt;
    while (replay.i < replay.rows.length - 1 && replay.rows[replay.i + 1].t <= replay.t) replay.i++;
    const r = replay.rows[replay.i];
    Object.assign(inp, { x: r.x, y: r.y, touch: !!r.touch, h: r.h, tilt: r.tilt === "" || r.tilt == null ? null : r.tilt });
    if (replay.i >= replay.rows.length - 1) { inp.touch = false; replay.end = true; }
    return replay.recalc && inp.tilt != null ? flowFromTilt(inp.tilt, sim.remain) : r.Q;
  }

  let tp = performance.now(), tAcc = 0;
  function loop(t) {
    const dt = clamp((t - tp) / 1000, 0.001, 0.033); tp = t;
    if (inp.source === "phone" && performance.now() - lastRx > 3000) { inp.source = "mouse"; inp.touch = false; inp.tilt = null; syncOut(); }
    const Q = done ? 0 : replay ? applyReplay(dt) : currentQ();
    const r = done ? { Q: 0, s: 0 } : sim.step(dt, { ...inp, Q });
    if (!done) {
      if (r.Q > 0.05) { idle = 0; if (!rec.length) t0 = t; } else idle += dt;
      tAcc += dt;
      if (rec.length || r.Q > 0.05) if (tAcc >= 1 / 60) { tAcc = 0; rec.push([(t - t0) / 1000, inp.x, inp.y, inp.touch ? 1 : 0, inp.h, inp.tilt ?? "", r.Q, sim.remain, sim.fill, r.s]); }
      if (sim.fill > 1.04 && r.Q > 0) toast("あふれました");
      if (sim.fill > 0.92 && idle > 1.2 && rec.length > 60) finish();
      if (replay && replay.end && idle > 0.5) finish();
    }
    render(); hud(r);
    requestAnimationFrame(loop);
  }

  function hud(r) {
    $("hFill").textContent = Math.round(clamp(sim.fill, 0, 1.1) * 100);
    $("hFloat").textContent = Math.round(r.s * 100);
    $("hRemain").textContent = Math.round(sim.remain);
    // 状態をiPhoneへ返す（毎秒5回）
    const n = performance.now();
    if (net && n - lastSend > 200) { lastSend = n; net.send({ fill: Math.round(clamp(sim.fill, 0, 1.1) * 100), remain: Math.round(sim.remain), s: Math.round(r.s * 100), done }); }
  }
  let lastSend = 0;

  /* ---------- 採点 ---------- */
  function finish() {
    done = true; lastRec = rec;
    const e = sim.evaluate();
    const drawing = rec.filter((r) => r[6] > 0.5 && r[4] < 4);
    const avgS = drawing.length ? drawing.reduce((a, r) => a + r[9], 0) / drawing.length : 0;
    const pct = (v) => Math.round(v * 100) + "%";
    const M = [["スチーム", STEAM.find((x) => x.k === steamK).name], ["左右対称性", pct(e.symmetry)], ["輪郭のはっきり度", pct(e.crispness)],
      ["白の面積", pct(e.area)], ["中心からのずれ", pct(e.offset)], ["最終液面", pct(clamp(e.fill, 0, 1.1))],
      ["浮かせ始めの液面", e.firstFloat == null ? "なし" : pct(e.firstFloat)], ["描画中の平均浮き率", pct(avgS)]];
    $("mets").innerHTML = M.map((m) => `<div class="met"><span>${m[0]}</span><b>${m[1]}</b></div>`).join("");
    const advice = [
      [e.symmetry, "左右対称性が低いです。振る中心がカップの中心線からずれています。ピッチャーは中心線上で左右対称に振ってください。"],
      [e.sCrisp, avgS < 0.7 ? `輪郭がにじんでいます。描くときの高さが高すぎます（描画中の平均浮き率 ${pct(avgS)}、目標は70%以上）。` : `輪郭がにじんでいます。白は十分浮いているので、同じ場所に注ぎ続けて模様が膨らみすぎています。振りを速くするか、別のスチームを試してください。`],
      [e.sArea, e.area < 0.3 ? "白の面積が足りません。描くときは注ぎ口を液面から1〜2cmまで下げ、傾きを増やしてください。" : "白が多すぎます。浮かせ始めるのが早すぎます。液面が55〜65%になるまでは高い位置から注いでください。"],
      [e.sCenter, "模様が中心からずれています。描き始めの位置をカップの中心より少し奥に置いてください。"],
      [e.sFill, "量が足りません。最後の液面を90%以上にしてください。"],
    ].sort((a, b) => a[0] - b[0])[0][1];
    $("sc").textContent = e.score; $("adv").textContent = advice; $("res").hidden = false;
    drawTele(); toast("採点しました");
  }
  function drawTele() {
    const c = $("tc"), d = devicePixelRatio || 1, W = (c.width = c.clientWidth * d), H = (c.height = c.clientHeight * d), g = c.getContext("2d");
    g.fillStyle = "#20150f"; g.fillRect(0, 0, W, H);
    const rows = lastRec; if (rows.length < 2) return;
    const line = (fn, col) => { g.strokeStyle = col; g.lineWidth = 2 * d; g.beginPath(); let started = false;
      rows.forEach((r, i) => { const v = fn(r); if (v == null) return; const x = (i / (rows.length - 1)) * W, y = H - clamp(v, 0, 1) * (H - 8) - 4; started ? g.lineTo(x, y) : g.moveTo(x, y); started = true; }); g.stroke(); };
    line((r) => r[8], "#8a6a55"); line((r) => r[4] / 12, "#f3ebe1"); line((r) => r[6] / PITCHER.maxQ, "#2ec4b6"); line((r) => r[9], "#ff7a59");
    line((r) => (r[5] === "" ? null : r[5] / 120), "#c9a7ff");
  }

  /* ---------- 描画 ---------- */
  const cv = $("cv"), cx = cv.getContext("2d"), N = sim.N, S = sim.S, C = sim.C, R = sim.R;
  const off = document.createElement("canvas"); off.width = off.height = N;
  const ox = off.getContext("2d"), img = ox.createImageData(N, N);
  new ResizeObserver(() => { const d = devicePixelRatio || 1; cv.width = cv.clientWidth * d; cv.height = cv.clientHeight * d; }).observe(cv);
  function render() {
    const W = cv.width, H = cv.height, d = devicePixelRatio || 1;
    const E0 = [58, 30, 14], E1 = [150, 88, 44], LT = [200, 160, 118], MK = [246, 240, 230];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = i + 1 + S * (j + 1), o = 4 * (i + N * j), c = sim.cr[k], a = clamp(sim.lat + sim.m[k], 0, 0.85), w = sim.f[k];
      for (let ch = 0; ch < 3; ch++) { let b = E0[ch] + (E1[ch] - E0[ch]) * c; b += (LT[ch] - b) * a; img.data[o + ch] = b + (MK[ch] - b) * w; }
      img.data[o + 3] = 255;
    }
    ox.putImageData(img, 0, 0);
    cx.clearRect(0, 0, W, H);
    const X = W / 2, Y = H / 2, rad = Math.min(W, H) * 0.42, sc = rad / R;
    cx.save(); cx.fillStyle = "#efe7dc"; cx.shadowColor = "#0008"; cx.shadowBlur = 30 * d; cx.beginPath(); cx.arc(X, Y, rad * 1.13, 0, 7); cx.fill(); cx.restore();
    cx.save(); cx.beginPath(); cx.arc(X, Y, rad, 0, 7); cx.clip();
    cx.drawImage(off, X - (C - 1) * sc, Y - (C - 1) * sc, N * sc, N * sc);
    const gr = cx.createRadialGradient(X, Y, rad * 0.7, X, Y, rad); gr.addColorStop(0, "#0000"); gr.addColorStop(1, "#0005"); cx.fillStyle = gr; cx.fillRect(0, 0, W, H);
    if (art) drawGuide(X, Y, rad);
    cx.restore();
    if (inp.touch && !done) {
      const x = X + inp.x * rad * 0.96, y = Y + inp.y * rad * 0.96, rr = (6 + 28 * clamp(inp.h / 12, 0, 1)) * d;
      cx.strokeStyle = sim.floatRate > 0.4 ? "#2ec4b6" : "#ff7a59"; cx.lineWidth = 2 * d; cx.globalAlpha = 0.8; cx.beginPath(); cx.arc(x, y, rr, 0, 7); cx.stroke(); cx.globalAlpha = 1;
    }
  }
  function drawGuide(x, y, r) {
    cx.save(); cx.strokeStyle = "#ffffff60"; cx.setLineDash([6, 6]); cx.lineWidth = 2 * (devicePixelRatio || 1); cx.beginPath();
    if (art === "heart") { const s = r * 0.42, yy = y + r * 0.05; cx.moveTo(x, yy + s * 0.9); cx.bezierCurveTo(x - s * 1.4, yy + s * 0.1, x - s * 0.9, yy - s, x, yy - s * 0.35); cx.bezierCurveTo(x + s * 0.9, yy - s, x + s * 1.4, yy + s * 0.1, x, yy + s * 0.9); }
    else if (art === "tulip") { for (let n = 0; n < 3; n++) { const s = r * (0.34 - n * 0.07), yy = y + r * (0.42 - n * 0.32); cx.moveTo(x - s, yy); cx.ellipse(x, yy, s, s * 0.6, 0, Math.PI, 0, false); } cx.moveTo(x, y + r * 0.6); cx.lineTo(x, y - r * 0.55); }
    else { cx.moveTo(x, y + r * 0.75); cx.lineTo(x, y - r * 0.7); for (let n = 0; n < 8; n++) { const yy = y + r * (0.55 - n * 0.15), s = r * (0.55 - n * 0.055); cx.moveTo(x - s, yy - r * 0.06); cx.quadraticCurveTo(x, yy + r * 0.1, x + s, yy - r * 0.06); } }
    cx.stroke(); cx.restore();
  }

  let tt; function toast(s) { const e = $("toast"); e.textContent = s; e.style.opacity = 1; clearTimeout(tt); tt = setTimeout(() => (e.style.opacity = 0), 1600); }
  syncOut(); requestAnimationFrame(loop);
}
