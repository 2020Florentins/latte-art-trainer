import { join } from "./net.js";
import { angleBetween } from "./pitcher.js";
import { toCSV, download, stamp } from "./csv.js";

const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const RAW_HEAD = ["t", "gx", "gy", "gz", "ax", "ay", "az", "rotA", "rotB", "rotG", "tilt", "x", "y", "touch", "h"];

export function startController(code) {
  $("ctl").hidden = false;
  const st = { x: 0, y: 0, touch: false, h: 8, tilt: null, qm: 0.55 };
  let g = null, g0 = null, raw = null, recording = false, t0 = 0;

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
  // accelerationIncludingGravity は手の振りも含むので、ローパスフィルタで重力方向だけを取り出します。
  // a = 0.15 は 60Hz で時定数およそ 0.1 秒です。振りが傾きに混ざる場合は小さく、反応が遅い場合は大きくします。
  const LP = 0.15;
  function onMotion(e) {
    const a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
    g = g ? { x: g.x + LP * (a.x - g.x), y: g.y + LP * (a.y - g.y), z: g.z + LP * (a.z - g.z) } : { x: a.x, y: a.y, z: a.z };
    if (g0) { st.tilt = angleBetween(g, g0); $("tiltLab").textContent = `傾き ${st.tilt.toFixed(0)}°`; }
    if (recording) {
      const u = e.acceleration || {}, r = e.rotationRate || {};
      raw.push([(performance.now() - t0) / 1000, a.x, a.y, a.z, u.x ?? "", u.y ?? "", u.z ?? "", r.alpha ?? "", r.beta ?? "", r.gamma ?? "",
        st.tilt ?? "", st.x, st.y, st.touch ? 1 : 0, st.h]);
    }
  }
  $("bSensor").onclick = async () => {
    try {
      // iOS 13以降は、ボタン操作の中で許可を求める必要があります（HTTPSのページのみ）。
      if (typeof DeviceMotionEvent !== "undefined" && DeviceMotionEvent.requestPermission) {
        const r = await DeviceMotionEvent.requestPermission();
        if (r !== "granted") throw new Error("許可されませんでした");
      }
      addEventListener("devicemotion", onMotion);
      $("bSensor").textContent = "センサー有効"; $("bSensor").disabled = true; $("bZero").disabled = false;
    } catch (err) { $("bSensor").textContent = "センサーを使えません: " + err.message; }
  };
  const zero = () => { if (!g) return; g0 = { ...g }; st.tilt = 0; $("setup").hidden = true; };
  $("bZero").onclick = zero;
  $("bRezero").onclick = () => { if (g) zero(); else $("setup").hidden = false; };
  $("bSkip").onclick = () => { st.tilt = null; $("setup").hidden = true; $("tiltLab").textContent = "流量はPCで手動設定"; };

  /* ---------- 記録（シェフの動きの収録など） ---------- */
  $("bRec").onclick = () => {
    if (!recording) { raw = []; t0 = performance.now(); recording = true; $("bRec").textContent = "記録を止めて保存"; }
    else { recording = false; $("bRec").textContent = "センサー記録を開始"; if (raw.length) download(`sensor-${stamp()}.csv`, toCSV(RAW_HEAD, raw)); }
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

  /* ---------- カップ（注ぐ位置） ---------- */
  const ring = $("ring"), fing = $("fing"), pc = $("pCup");
  const upCup = (e) => {
    const r = ring.getBoundingClientRect(), rad = r.width / 2;
    let x = (e.clientX - r.left - rad) / rad, y = (e.clientY - r.top - rad) / rad;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    st.x = x; st.y = y; fing.style.left = 50 + x * 50 + "%"; fing.style.top = 50 + y * 50 + "%";
  };
  pc.addEventListener("pointerdown", (e) => { pc.setPointerCapture(e.pointerId); st.touch = true; fing.style.opacity = 1; upCup(e); });
  pc.addEventListener("pointermove", (e) => { if (st.touch) upCup(e); });
  const end = () => { st.touch = false; fing.style.opacity = 0.4; };
  pc.addEventListener("pointerup", end); pc.addEventListener("pointercancel", end);
}
