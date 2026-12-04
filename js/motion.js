// iPhoneの動きから「注ぐ位置」を推定します（案A: ジャイロ＋加速度）。
//
// 座標の考え方
// - 端末の向き(alpha, beta, gamma)から、端末座標→地球座標の回転行列 R を作ります（W3C DeviceOrientation の定義）。
//   地球座標は z が真上です。
// - 左右 x : 鉛直軸まわりの回転（手首を振る動き）の角速度を積分した角度 ψ に比例させます。
// - 前後 y : 地球座標での水平加速度を「前方向 f」に射影し、2回積分した移動量に比例させます。
//   前方向 f は、ピッチャーを前に傾けたときの回転軸から自動で学習します（f = ω_水平 × 上）。
// - 積分は誤差が溜まるので、ゆっくり中央へ戻す減衰と、静止時に速度を0に戻す処理を入れます。

const D2R = Math.PI / 180;

export const MOTION_DEFAULT = {
  yawFull: 12,        // [deg] この角度だけ振ると x = ±0.33（カップ半径の1/3、注ぎ口の左右振れ約1.5cm相当）
  moveFull: 0.03,     // [m] この距離だけ前後に動かすと y = ±0.67
  tauYaw: 3,          // [s] 振り角度が中央へ戻る時定数
  tauPos: 2.5,        // [s] 前後位置が中央へ戻る時定数
  tauVel: 0.5,        // [s] 速度の減衰（加速度のずれ対策）
  gain: 1,            // 感度（画面のスライダー）
  flipX: false,       // 左右反転
  flipY: false,       // 前後反転
};

export function rotationMatrix(alpha, beta, gamma) {
  const cX = Math.cos(beta * D2R), cY = Math.cos(gamma * D2R), cZ = Math.cos(alpha * D2R);
  const sX = Math.sin(beta * D2R), sY = Math.sin(gamma * D2R), sZ = Math.sin(alpha * D2R);
  return [
    [cZ * cY - sZ * sX * sY, -cX * sZ, cY * sZ * sX + cZ * sY],
    [cY * sZ + cZ * sX * sY, cZ * cX, sZ * sY - cZ * cY * sX],
    [-cX * sY, sX, cX * cY],
  ];
}
const mul = (R, v) => [R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2], R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2], R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2]];

export class MotionTracker {
  constructor(opt = {}) { this.o = { ...MOTION_DEFAULT, ...opt }; this.recenter(); this.f = null; }

  recenter() { this.yaw = 0; this.vel = 0; this.pos = 0; this.still = 0; }

  // dt[s], ori: {alpha,beta,gamma}[deg], acc: 重力を除いた加速度 {x,y,z}[m/s²], rot: 角速度 {alpha,beta,gamma}[deg/s], dTilt: 傾きの変化速度[deg/s]
  update(dt, ori, acc, rot, dTilt) {
    const o = this.o;
    if (!ori || ori.alpha == null || !rot) return this.out();
    const R = rotationMatrix(ori.alpha, ori.beta, ori.gamma);
    const w = mul(R, [rot.beta || 0, rot.gamma || 0, rot.alpha || 0]);  // 地球座標の角速度[deg/s]

    // 前方向の学習: 前に傾けている最中の回転軸（水平成分）から f = ω_h × 上 = (ωy, -ωx)
    const wh = Math.hypot(w[0], w[1]);
    if (dTilt > 8 && wh > 5) {
      const fx = w[1] / wh, fy = -w[0] / wh;
      this.f = this.f ? norm2(this.f[0] + 0.1 * (fx - this.f[0]), this.f[1] + 0.1 * (fy - this.f[1])) : [fx, fy];
    }

    // 左右: 鉛直軸まわりの角度
    this.yaw = this.yaw * Math.exp(-dt / o.tauYaw) + w[2] * dt;

    // 前後: 前方向の加速度を2回積分
    if (acc && acc.x != null && this.f) {
      const a = mul(R, [acc.x, acc.y, acc.z]);
      const af = a[0] * this.f[0] + a[1] * this.f[1];
      const quiet = Math.hypot(a[0], a[1], a[2]) < 0.15 && Math.hypot(w[0], w[1], w[2]) < 10;
      this.still = quiet ? this.still + dt : 0;
      this.vel = this.still > 0.2 ? 0 : (this.vel + af * dt) * Math.exp(-dt / o.tauVel);
      this.pos = this.pos * Math.exp(-dt / o.tauPos) + this.vel * dt;
    }
    return this.out();
  }

  out() {
    const o = this.o;
    // 上から見て反時計回り(ψ>0)に振ると、前にある注ぎ口は左へ動くので x は負
    let x = -(this.yaw / o.yawFull) * 0.33 * o.gain * (o.flipX ? -1 : 1);
    let y = -(this.pos / o.moveFull) * 0.67 * o.gain * (o.flipY ? -1 : 1); // 奥（前）は画面の上 = y負
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    return { x, y, learned: !!this.f };
  }
}
function norm2(x, y) { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; }
