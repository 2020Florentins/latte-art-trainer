// 動きからの位置推定を、作り物のセンサー値で確認します。実行: node tests/motion.test.mjs
import { MotionTracker } from "../js/motion.js";
import assert from "node:assert/strict";

const dt = 1 / 60, flat = { alpha: 0, beta: 0, gamma: 0 }; // 端末座標 = 地球座標になる向き
const zero = { x: 0, y: 0, z: 0 }, noRot = { alpha: 0, beta: 0, gamma: 0 };

// 1) 前に傾ける（x軸まわりに +30°/s、0.5秒）→ 前方向を学習する。真上が -y 側へ倒れるので前は -y
const m = new MotionTracker();
for (let i = 0; i < 30; i++) m.update(dt, flat, zero, { alpha: 0, beta: 30, gamma: 0 }, 30);
assert.ok(m.f && Math.abs(m.f[0]) < 1e-6 && m.f[1] < -0.99, `前方向 ${m.f}`);
m.recenter();

// 2) 前（-y）へ 0.25秒加速 → 0.25秒減速 → 前に約1.5cm 動く。y は負（画面の奥）になるはず
for (let i = 0; i < 15; i++) m.update(dt, flat, { x: 0, y: -1, z: 0 }, noRot, 0);
for (let i = 0; i < 15; i++) m.update(dt, flat, { x: 0, y: 1, z: 0 }, noRot, 0);
const pf = m.out();
console.log(`前へ動かした後: y=${pf.y.toFixed(2)}`);
assert.ok(pf.y < -0.15, "前に動かすと y が負になること");

// 3) 静止を2秒続ける → 中央へ戻る（ずれが溜まらない）
for (let i = 0; i < 120; i++) m.update(dt, flat, zero, noRot, 0);
console.log(`2秒静止後: y=${m.out().y.toFixed(2)}`);
assert.ok(Math.abs(m.out().y) < Math.abs(pf.y) * 0.6, "静止すると中央へ戻ること");

// 4) 上から見て反時計回りに 10° 振る → 注ぎ口は左へ（x 負）
m.recenter();
for (let i = 0; i < 10; i++) m.update(dt, flat, zero, { alpha: 60, beta: 0, gamma: 0 }, 0);
const px = m.out();
console.log(`左へ10°振った後: x=${px.x.toFixed(2)}`);
assert.ok(px.x < -0.2 && px.x > -0.35, "左へ振ると x が負になること");
console.log("OK");
