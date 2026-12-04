// 調整用パラメータを1か所に集めたファイルです。
// 実測（シェフの動き・スケールでの流量校正）が取れたら、まずここを書き換えます。

// スチーム3種。air: 体積増加率[%]、fine: 泡の粗さ(0=細かい〜1=粗い)
// 値はゲームモデル上の暫定値であり、実物のミルクの推奨値ではありません。
export const STEAM = [
  { k: "loose", name: "ゆるめ", air: 18, fine: 0.12, forArt: "ロゼッタ",
    desc: "泡が薄く流れやすいミルクです。細い線と細かい葉脈が出せます。" },
  { k: "std", name: "標準", air: 23, fine: 0.15, forArt: "ハート",
    desc: "浮きやすさと線の細さのバランスを取ったミルクです。" },
  { k: "firm", name: "かため", air: 29, fine: 0.2, forArt: "チューリップ",
    desc: "泡が多く、押し出した形が崩れにくいミルクです。" },
];
export const ART_TO_STEAM = { rosetta: "loose", heart: "std", tulip: "firm" };

// カップ
export const CUP = {
  volume: 240,        // [mL] 満杯容量
  espresso: 30,       // [mL] 最初に入っているエスプレッソ
  reachDepth: 2.5,    // [cm] 液面が空のとき、注ぎ口がカップの縁から液面まで届かない距離（カップを傾けて近づける前提）
};

// ピッチャーの流量モデル（傾き→流量）。
// 注ぎ口からの流出を「せき(堰)の式」Q = k·(θ - θ0)^1.5 で近似します。
// θ0 は注ぎ始める角度で、ピッチャー内の残量が減るほど大きくなります。
// docs/calibration.md の手順でスケール実測を行い、k・theta0Full・theta0Empty を当てはめてください。
export const PITCHER = {
  milk: 250,          // [mL] 注ぎ始めのミルク量
  theta0Full: 22,     // [deg] 満量時に注ぎ始める角度
  theta0Empty: 78,    // [deg] ほぼ空のときに注ぎ始める角度
  k: 0.16,            // [mL/s/deg^1.5] 流出係数
  maxQ: 24,           // [mL/s] 上限
};

// 白が浮くかどうかの判定
export const FLOAT = {
  base: 0.6,          // [cm] 浮く限界距離の基準
  perAir: 0.09,       // [cm/%] 泡量1%あたりの限界距離の増分
  width: 1.4,         // [cm] 浮く/沈むが切り替わる幅
};

// シミュレーション格子
export const GRID = { N: 112 };
