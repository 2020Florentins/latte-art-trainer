import { CUP, FLOAT, GRID, PITCHER } from "./config.js";

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// カップ液面の2次元流体モデル。
// 速度場は「渦を巻く成分(非圧縮, Stam の Stable Fluids)」と
// 「注いだ点から湧き出して広がる成分(点源)」の和として扱います。
// 前者だけだと射影で湧き出しが打ち消され、泡が広がらないためです。
export class LatteSim {
  constructor(n = GRID.N) {
    const N = (this.N = n), S = (this.S = N + 2);
    this.R = N * 0.47;
    this.C = (N + 1) / 2;
    const A = () => new Float32Array(S * S);
    Object.assign(this, { u: A(), v: A(), u0: A(), v0: A(), us: A(), vs: A(),
      f: A(), f0: A(), cr: A(), c0: A(), m: A(), m0: A(), p: A(), dv: A() });
    this.ins = new Uint8Array(S * S);
    for (let j = 1; j <= N; j++)
      for (let i = 1; i <= N; i++) {
        const dx = i - this.C, dy = j - this.C;
        this.ins[i + S * j] = dx * dx + dy * dy < this.R * this.R ? 1 : 0;
      }
    this.steam = { air: 23, fine: 0.15 };
    this.reset();
  }

  reset(seed = Math.random) {
    const { N, S, R, C } = this;
    for (const a of [this.u, this.v, this.f, this.m, this.p]) a.fill(0);
    for (let j = 1; j <= N; j++)
      for (let i = 1; i <= N; i++) {
        const r = Math.hypot((i - C) / R, (j - C) / R);
        this.cr[i + S * j] = clamp(0.55 + 0.35 * Math.sin(i * 0.31 + Math.cos(j * 0.27) * 2) * Math.cos(j * 0.23)
          + 0.25 * (1 - r) + 0.2 * (seed() - 0.5), 0, 1);
      }
    this.fill = CUP.espresso / CUP.volume;   // 液面 0..1
    this.remain = PITCHER.milk;               // ピッチャー残量[mL]
    this.lat = 0;                              // 沈んだミルクによるクレマの明るさ
    this.floatRate = 0;                        // 直近の浮き率 0..1
    this.firstFloat = null;                    // 初めて白が浮いたときの液面
    this.last = null;
    this.pv = { x: 0, y: 0 };
  }

  bil(a, x, y) {
    const S = this.S, i = Math.floor(x), j = Math.floor(y), s = x - i, t = y - j, k = i + S * j;
    return (1 - s) * ((1 - t) * a[k] + t * a[k + S]) + s * ((1 - t) * a[k + 1] + t * a[k + 1 + S]);
  }

  advect(d, d0, uu, vv, dt) {
    const { N, S, R, C, ins } = this, lim = R - 1.5;
    for (let j = 1; j <= N; j++)
      for (let i = 1; i <= N; i++) {
        const k = i + S * j;
        if (!ins[k]) { d[k] = 0; continue; }
        let x = i - dt * uu[k], y = j - dt * vv[k];
        const dx = x - C, dy = y - C, r = Math.hypot(dx, dy);
        if (r > lim) { x = C + (dx * lim) / r; y = C + (dy * lim) / r; }
        d[k] = this.bil(d0, x, y);
      }
  }

  project() {
    const { N, S, ins, u, v, p, dv } = this;
    for (let j = 1; j <= N; j++)
      for (let i = 1; i <= N; i++) {
        const k = i + S * j;
        dv[k] = ins[k] ? -0.5 * (u[k + 1] - u[k - 1] + v[k + S] - v[k - S]) : 0;
        p[k] = 0;
      }
    for (let it = 0; it < 14; it++)
      for (let j = 1; j <= N; j++)
        for (let i = 1; i <= N; i++) {
          const k = i + S * j;
          if (!ins[k]) continue;
          const pc = p[k]; // 壁の外は自分の値で代用（法線方向の圧力勾配ゼロ）
          p[k] = (dv[k] + (ins[k - 1] ? p[k - 1] : pc) + (ins[k + 1] ? p[k + 1] : pc)
            + (ins[k - S] ? p[k - S] : pc) + (ins[k + S] ? p[k + S] : pc)) / 4;
        }
    for (let j = 1; j <= N; j++)
      for (let i = 1; i <= N; i++) {
        const k = i + S * j;
        if (!ins[k]) { u[k] = v[k] = 0; continue; }
        const pc = p[k];
        u[k] -= 0.5 * ((ins[k + 1] ? p[k + 1] : pc) - (ins[k - 1] ? p[k - 1] : pc));
        v[k] -= 0.5 * ((ins[k + S] ? p[k + S] : pc) - (ins[k - S] ? p[k - S] : pc));
      }
  }

  // inp: { x, y: 注ぐ位置(-1..1, カップ半径基準), touch: 注いでいるか, h: 注ぐ高さ[cm], Q: 流量[mL/s] }
  step(dt, inp) {
    const { N, S, R, C, ins } = this;
    const { air, fine } = this.steam;
    const Q = inp.touch && this.fill < 1.04 && this.remain > 0 ? Math.min(inp.Q, this.remain / dt) : 0;
    const qn = clamp(Q / PITCHER.maxQ, 0, 1);
    const pour = Q > 0.05;

    // 注ぎ口から液面までの距離 D と浮き率 s
    const gap = (1 - clamp(this.fill, 0, 1)) * CUP.reachDepth;
    const D = inp.h + gap;
    const Dc = FLOAT.base + FLOAT.perAir * air;
    const white = clamp((air - 4) / 14, 0.25, 1);   // 泡が少ないと白が薄い
    const stiff = clamp((air - 28) / 12, 0, 1);     // 泡が多すぎると固まる
    const s = pour ? clamp((Dc - D) / FLOAT.width + 0.5, 0, 1) * clamp(qn * 2.6, 0, 1) : 0;
    this.floatRate = s;

    const px = C + inp.x * R * 0.96, py = C + inp.y * R * 0.96;
    if (this.last) {
      this.pv.x = this.pv.x * 0.7 + (0.3 * (px - this.last.x)) / dt;
      this.pv.y = this.pv.y * 0.7 + (0.3 * (py - this.last.y)) / dt;
    }
    this.last = inp.touch ? { x: px, y: py } : null;

    this.fill += (Q * dt) / CUP.volume;
    this.remain = Math.max(0, this.remain - Q * dt);
    this.lat = clamp(this.lat + ((Q * (1 - s) * dt) / CUP.volume) * 0.9, 0, 0.75);
    if (s > 0.4 && this.firstFloat === null) this.firstFloat = this.fill;

    const r0 = (1.6 + 2.4 * qn) * (1 + 1.2 * stiff);
    const damp = Math.exp(-(1 + 0.08 * air) * dt);
    const kd = 0.9 * (1 - 0.7 * stiff);
    const Sg = Q * (s + 0.12 * (1 - s)) * 60 * (1 - 0.45 * stiff); // 湧き出し強度[cell^2/s]
    const { u, v, us, vs } = this;
    for (let j = 1; j <= N; j++)
      for (let i = 1; i <= N; i++) {
        const k = i + S * j;
        if (!ins[k]) continue;
        u[k] *= damp; v[k] *= damp;
        const dx = i - px, dy = j - py, r2 = dx * dx + dy * dy;
        if (pour) { // 注ぎ口を動かすと表面が引きずられる（カット・振り）
          const g = Math.exp(-r2 / ((r0 + 2) * (r0 + 2)));
          u[k] += g * this.pv.x * kd * dt * 6;
          v[k] += g * this.pv.y * kd * dt * 6;
        }
        if (Sg > 0) {
          const cx = (i - C) / R, cy = (j - C) / R, w = Math.max(0, 1 - (cx * cx + cy * cy) ** 3);
          const q = (Sg / (6.283 * (r2 + r0 * r0))) * w;
          us[k] = dx * q; vs[k] = dy * q;
        } else us[k] = vs[k] = 0;
      }

    const { u0, v0, f0, c0, m0 } = this;
    u0.set(u); v0.set(v);
    this.advect(u, u0, u0, v0, dt);
    this.advect(v, v0, u0, v0, dt);
    this.project();
    for (let k = 0; k < S * S; k++) { u0[k] = u[k] + us[k]; v0[k] = v[k] + vs[k]; }
    f0.set(this.f); c0.set(this.cr); m0.set(this.m);
    this.advect(this.f, f0, u0, v0, dt);
    this.advect(this.cr, c0, u0, v0, dt);
    this.advect(this.m, m0, u0, v0, dt);

    const f = this.f, out = this.f0, kdif = 0.01 + 0.12 * fine;
    for (let j = 1; j <= N; j++)
      for (let i = 1; i <= N; i++) {
        const k = i + S * j;
        if (!ins[k]) continue;
        const fc = f[k];
        out[k] = fc + kdif * ((ins[k - 1] ? f[k - 1] : fc) + (ins[k + 1] ? f[k + 1] : fc)
          + (ins[k - S] ? f[k - S] : fc) + (ins[k + S] ? f[k + S] : fc) - 4 * fc);
        if (pour) {
          const dx = i - px, dy = j - py, r2 = dx * dx + dy * dy;
          const g = Math.exp(-r2 / (r0 * r0)) * clamp(qn * 3.5, 0, 1) * (0.4 + 0.6 * s);
          const tgt = white * s * (1 + fine * 0.5 * (Math.random() - 0.5));
          out[k] += (tgt - out[k]) * clamp(g * dt * 14, 0, 1); // 高い位置から注ぐと白に穴が開く
          this.m[k] = clamp(this.m[k] + Math.exp(-r2 / 64) * Q * (1 - s) * dt * 0.01, 0, 0.6);
        }
        out[k] = clamp(out[k], 0, 1);
      }
    this.f0 = f; this.f = out;
    return { Q, s };
  }

  // 採点。値はすべて 0..1
  evaluate() {
    const { N, S, C, R, ins, f } = this;
    let n = 0, wh = 0, crisp = 0, sd = 0, ss = 0, mx = 0, my = 0;
    for (let j = 1; j <= N; j++)
      for (let i = 1; i <= N; i++) {
        const k = i + S * j;
        if (!ins[k]) continue;
        n++;
        const a = f[k];
        if (a > 0.5) { wh++; mx += i; my += j; }
        if (a < 0.2 || a > 0.7) crisp++;
        const km = clamp(Math.round(2 * C - i), 1, N) + S * j, b = ins[km] ? f[km] : 0;
        sd += Math.abs(a - b); ss += a + b;
      }
    const area = wh / n, crispness = crisp / n, symmetry = ss > 0 ? 1 - sd / ss : 0;
    const offset = wh ? Math.hypot(mx / wh - C, my / wh - C) / R : 1;
    const sArea = area < 0.05 ? 0 : area < 0.3 ? (area - 0.05) / 0.25 : area <= 0.5 ? 1 : Math.max(0, 1 - (area - 0.5) / 0.3);
    const sCrisp = clamp((crispness - 0.6) / 0.35, 0, 1);
    const sCenter = clamp(1 - offset / 0.5, 0, 1);
    const sFill = clamp((this.fill - 0.8) / 0.12, 0, 1);
    const score = Math.round(100 * (0.3 * symmetry + 0.25 * sCrisp + 0.2 * sArea + 0.15 * sCenter + 0.1 * sFill));
    return { score, area, crispness, symmetry, offset, sArea, sCrisp, sCenter, sFill, fill: this.fill, firstFloat: this.firstFloat };
  }
}
