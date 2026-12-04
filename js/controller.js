import { join } from "./net.js";
import { angleBetween } from "./pitcher.js";
import { MotionTracker } from "./motion.js";
import { toCSV, download, stamp } from "./csv.js";

const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const RAW_HEAD = ["t", "gx", "gy", "gz", "ax", "ay", "az", "rotA", "rotB", "rotG", "oriA", "oriB", "oriG", "tilt", "x", "y", "touch", "h"];
const SETTINGS_KEY = "latteCtlSettings";

export function startController(code) {
  $("ctl").hidden = false;
  const st = { x: 0, y: 0, touch: false, h: 8, tilt: null, qm: 0.55 };
  let set = { mode: "motion", gain: 1, flipX: false, flipY: false };
  try { Object.assign(set, JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}")); } catch (e) {}
  const save = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(set)); } catch (e) {} };
  const tracker = new MotionTracker();
  let g = null, g0 = null, ori = null, raw = null, recording = false, t0 = 0, tPrev = 0, tiltPrev = 0, dTilt = 0;

  /* ---------- 通信 ---------- */
  if (!window.Peer) $("cst").textContent = "通信ライブラリを読み込めませんでした";
  const net = !window.Peer ? { send() {} } : join(code, {
    onStatus: (s, why) => {
      $("cdot").classList.toggle("on", s === "connected");
      $("cst").textContent = { connected: "PCと接続中", retry: "再接続しています", error: `接続エラー（${why}）` }[s] || s;
    },
    onData: (d) => {
      if (!d || typeof d !== "object") return;
      $("cg").style.width = clamp(+d.fill || 0, 0, 100) + "%";
      $("cRemain").textContent = Math.round(+d.remain || 0);
    },
  });
  const send = () => net.send({ x: +st.x.toFixed(3), y: +st.y.toFixed(3), touch: st.touch, h: +st.h.toFixed(2),
    tilt: st.tilt == null ? null : +st.tilt.toFixed(2), qm: st.qm });
  setInterval(send, 1000 / 60);

  /* ---------- センサー ---------- */
  // accelerationIncludingGravity は手の振りも含むので、ローパスフィルタで重力方向だけを取り出します（60Hzで時定数約0.1秒）。
  const LP = 0.15;
  function onOrientation(e) { if (e.alpha != null) ori = { alpha: e.alpha, beta: e.beta, gamma: e.gamma }; }
  function onMotion(e) {
    const a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
    const now = performance.now(), dt = tPrev ? clamp((now - tPrev) / 1000, 0.001, 0.05) : 1 / 60; tPrev = now;
    g = g ? { x: g.x + LP * (a.x - g.x), y: g.y + LP * (a.y - g.y), z: g.z + LP * (a.z - g.z) } : { x: a.x, y: a.y, z: a.z };
    if (g0) {
      st.tilt = angleBetween(g, g0);
      dTilt = dTilt * 0.8 + 0.2 * ((st.tilt - tiltPrev) / dt); tiltPrev = st.tilt;
      $("tiltLab").textContent = `傾き ${st.tilt.toFixed(0)}°`;
    }
    if (set.mode === "motion" && g0) {
      const p = tracker.update(dt, ori, e.acceleration, e.rotationRate, dTilt);
      st.x = p.x; st.y = p.y; st.touch = true; // 注ぐかどうかは傾き（流量）で決まる
      drawFing();
      $("dbg").textContent = `x ${p.x.toFixed(2)} / y ${p.y.toFixed(2)}${p.learned ? "" : "（前後は未学習）"}`;
    }
    if (recording) {
      const u = e.acceleration || {}, r = e.rotationRate || {}, o = ori || {};
      raw.push([(now - t0) / 1000, a.x, a.y, a.z, u.x ?? "", u.y ?? "", u.z ?? "", r.alpha ?? "", r.beta ?? "", r.gamma ?? "",
        o.alpha ?? "", o.beta ?? "", o.gamma ?? "", st.tilt ?? "", st.x, st.y, st.touch ? 1 : 0, st.h]);
    }
  }
  $("bSensor").onclick = async () => {
    try {
      // iOS 13以降は、ボタン操作の中で許可を求める必要があります（HTTPSのページのみ）。動きと向きは別々に許可します。
      if (typeof DeviceMotionEvent !== "undefined" && DeviceMotionEvent.requestPermission) {
        if ((await DeviceMotionEvent.requestPermission()) !== "granted") throw new Error("動きへのアクセスが許可されませんでした");
      }
      if (typeof DeviceOrientationEvent !== "undefined" && DeviceOrientationEvent.requestPermission) {
        if ((await DeviceOrientationEvent.requestPermission()) !== "granted") throw new Error("向きへのアクセスが許可されませんでした");
      }
      addEventListener("devicemotion", onMotion);
      addEventListener("deviceorientation", onOrientation);
      $("bSensor").textContent = "センサー有効"; $("bSensor").disabled = true; $("bZero").disabled = false;
    } catch (err) { $("bSensor").textContent = "センサーを使えません: " + err.message; }
  };
  const zero = () => { if (!g) return; g0 = { ...g }; st.tilt = 0; tiltPrev = 0; tracker.recenter(); $("setup").hidden = true; };
  $("bZero").onclick = zero;
  $("bRezero").onclick = () => { if (g) zero(); else $("setup").hidden = false; };
  $("bSkip").onclick = () => { st.tilt = null; setMode("touch"); $("setup").hidden = true; $("tiltLab").textContent = "流量はPCで手動設定"; };
  $("bCenter").onclick = () => tracker.recenter();

  /* ---------- 位置の入力モードと調整 ---------- */
  function setMode(m) {
    set.mode = m; save();
    $("mMotion").classList.toggle("pri", m === "motion"); $("mTouch").classList.toggle("pri", m === "touch");
    $("cupLab").textContent = m === "motion" ? "iPhoneの動きで位置が変わります" : "指が触れている間だけ注ぎます";
    if (m === "touch") { st.touch = false; st.x = st.y = 0; drawFing(); $("dbg").textContent = ""; }
    else tracker.recenter();
  }
  $("mMotion").onclick = () => setMode("motion");
  $("mTouch").onclick = () => setMode("touch");
  const applyTracker = () => Object.assign(tracker.o, { gain: set.gain, flipX: set.flipX, flipY: set.flipY });
  $("gain").value = set.gain; $("flipX").checked = set.flipX; $("flipY").checked = set.flipY;
  $("gain").oninput = (e) => { set.gain = +e.target.value; applyTracker(); save(); };
  $("flipX").onchange = (e) => { set.flipX = e.target.checked; applyTracker(); save(); };
  $("flipY").onchange = (e) => { set.flipY = e.target.checked; applyTracker(); save(); };
  applyTracker();

  /* ---------- 記録（シェフの動きの収録など） ---------- */
  $("bRec").onclick = () => {
    if (!recording) { raw = []; t0 = performance.now(); recording = true; $("bRec").textContent = "記録停止・保存"; }
    else { recording = false; $("bRec").textContent = "記録開始"; if (raw.length) download(`sensor-${stamp()}.csv`, toCSV(RAW_HEAD, raw)); }
  };

  /* ---------- 高さ（手動） ---------- */
  const hp = $("hPad");
  const drawH = () => { $("hFillBar").style.height = (st.h / 12) * 100 + "%"; $("hVal").textContent = st.h.toFixed(1) + "cm"; };
  const upH = (e) => { const r = hp.getBoundingClientRect(); st.h = clamp((1 - (e.clientY - r.top) / r.height) * 12, 0, 12); drawH(); };
  let hd = false;
  hp.addEventListener("pointerdown", (e) => { hp.setPointerCapture(e.pointerId); hd = true; upH(e); });
  hp.addEventListener("pointermove", (e) => { if (hd) upH(e); });
  hp.addEventListener("pointerup", () => (hd = false));
  drawH();

  /* ---------- カップ（タッチモードでは注ぐ位置の入力、動きモードでは位置の表示） ---------- */
  const ring = $("ring"), fing = $("fing"), pc = $("pCup");
  function drawFing() { fing.style.left = 50 + st.x * 50 + "%"; fing.style.top = 50 + st.y * 50 + "%"; fing.style.opacity = st.touch ? 1 : 0.4; }
  const upCup = (e) => {
    const r = ring.getBoundingClientRect(), rad = r.width / 2;
    let x = (e.clientX - r.left - rad) / rad, y = (e.clientY - r.top - rad) / rad;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    st.x = x; st.y = y; drawFing();
  };
  pc.addEventListener("pointerdown", (e) => { if (set.mode !== "touch") return; pc.setPointerCapture(e.pointerId); st.touch = true; upCup(e); });
  pc.addEventListener("pointermove", (e) => { if (set.mode === "touch" && st.touch) upCup(e); });
  const end = () => { if (set.mode === "touch") { st.touch = false; drawFing(); } };
  pc.addEventListener("pointerup", end); pc.addEventListener("pointercancel", end);
  setMode(set.mode);
}
