import { PITCHER } from "./config.js";

// 傾き[deg]とピッチャー残量[mL]から流量[mL/s]を返します。
export function flowFromTilt(thetaDeg, remain, p = PITCHER) {
  if (remain <= 0) return 0;
  const frac = Math.min(1, remain / p.milk);           // 残量の割合
  const theta0 = p.theta0Full + (p.theta0Empty - p.theta0Full) * (1 - frac);
  const over = thetaDeg - theta0;
  if (over <= 0) return 0;
  return Math.min(p.maxQ, p.k * over ** 1.5);
}

// 重力ベクトル同士のなす角[deg]。基準姿勢（ピッチャーを水平に持った状態）からの傾きを、
// スマホの取り付け向きに関係なく求めるために使います。
export function angleBetween(a, b) {
  const dot = a.x * b.x + a.y * b.y + a.z * b.z;
  const na = Math.hypot(a.x, a.y, a.z), nb = Math.hypot(b.x, b.y, b.z);
  if (!na || !nb) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, dot / (na * nb)))) * 180) / Math.PI;
}
