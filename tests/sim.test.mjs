// 画面なしでモデルを動かす確認用スクリプトです。実行: node tests/sim.test.mjs
import { LatteSim } from "../js/sim.js";
import { flowFromTilt } from "../js/pitcher.js";
import { PITCHER as P } from "../js/config.js";
// 残量が減るほど深く傾ける（実際の注ぎと同じ）。over: 注ぎ始め角度からの超過[deg]
const tiltFor = (remain, over) => P.theta0Full + (P.theta0Empty - P.theta0Full) * (1 - remain / P.milk) + over;
import assert from "node:assert/strict";

const dt = 1 / 60;
const white = (s) => { let n = 0, w = 0; for (let k = 0; k < s.f.length; k++) if (s.ins[k]) { n++; w += s.f[k] > 0.5; } return w / n; };

// 流量モデル: 注ぎ始め角度より浅ければ0、残量が減ると同じ角度でも減る
assert.equal(flowFromTilt(10, 250), 0);
assert.ok(flowFromTilt(50, 250) > flowFromTilt(50, 120));

const sim = new LatteSim();
// 1) 高い位置から傾き45°で満たす → 白は浮かない
let t = 0;
while (sim.fill < 0.58 && t < 30) { sim.step(dt, { x: 0, y: 0.2, touch: true, h: 9, Q: flowFromTilt(tiltFor(sim.remain, 18), sim.remain) }); t += dt; }
console.log(`満たし: ${t.toFixed(1)}秒, 液面 ${(sim.fill * 100).toFixed(0)}%, 白 ${(white(sim) * 100).toFixed(1)}%`);
assert.ok(white(sim) < 0.02, "高い位置からは白が浮かないはず");

// 2) 低い位置で左右に振りながら奥へ → 白が浮く
for (let i = 0; i < 60 * 15 && sim.fill < 0.95; i++) {
  t += dt;
  sim.step(dt, { x: 0.25 * Math.sin(t * 14), y: 0.3 - (t % 30) * 0.02, touch: true, h: 0.8, Q: flowFromTilt(tiltFor(sim.remain, 14), sim.remain) });
}
const e = sim.evaluate();
console.log(`描画後: 液面 ${(e.fill * 100).toFixed(0)}%, 白 ${(e.area * 100).toFixed(1)}%, 対称 ${(e.symmetry * 100).toFixed(0)}%, 点数 ${e.score}, 残量 ${sim.remain.toFixed(0)}mL`);
assert.ok(e.area > 0.1 && e.area < 0.8, "白の面積が極端でないこと");
assert.ok(!sim.f.some(Number.isNaN), "NaNが出ないこと");
console.log("OK");
