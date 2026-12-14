/**
 * 21 个手部关键点 → 5 个数字
 * 每根手指一个数：1 = 完全伸直，0 = 完全蜷起
 *
 * 原理（不比角度，只比距离）：
 *   以手腕(0)为原点，比较「指尖到手腕」和「中间关节到手腕」的远近。
 *   伸直时指尖离手腕更远 → 差值为正；蜷起时指尖被拉回 → 差值为负。
 *   差值再除以掌宽 d(0→9)，消掉手大手小、离镜头远近的影响。
 *   逐帧算出来的数跟帧率、画面缩放都无关，可以直接跟模板比。
 *
 * 用法：
 *   const { values } = handFeatures(landmarks);
 *   values[1] // 食指 0~1
 */

// 每根手指：[mcp 根, pip 中间关节, tip 指尖] + 标定值
// up/down 是「差值达到多少算完全伸直/完全蜷起」，单位是掌宽。
// 起始值按人手比例估的，真机录几次再微调；手指越长这个值越大。
export const FINGERS = [
  { key: 'thumb', label: '拇指', mcp: 2, pip: 3, tip: 4, up: 0.25, down: 0.20 },
  { key: 'index', label: '食指', mcp: 5, pip: 6, tip: 8, up: 0.44, down: 0.34 },
  { key: 'middle', label: '中指', mcp: 9, pip: 10, tip: 12, up: 0.49, down: 0.38 },
  { key: 'ring', label: '无名', mcp: 13, pip: 14, tip: 16, up: 0.47, down: 0.37 },
  { key: 'pinky', label: '小指', mcp: 17, pip: 18, tip: 20, up: 0.37, down: 0.29 },
];

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// 复用缓冲：每帧只算不 new，避免 60fps 下狂甩垃圾。
// 注意：返回的是同一份对象，不要存起来留到下一帧再读。
const values = new Float32Array(5);
const raw = new Float32Array(5);

export function handFeatures(lm) {
  if (!lm || lm.length < 21) {
    values.fill(0);
    raw.fill(0);
    return { values, raw };
  }

  const wx = lm[0].x;
  const wy = lm[0].y;

  // 掌宽：手腕 → 中指根。手大、离得近，这个值就大，正好当尺子。
  const palm = Math.hypot(lm[9].x - wx, lm[9].y - wy) || 1e-6;

  for (let i = 0; i < 5; i++) {
    const f = FINGERS[i];
    const tip = lm[f.tip];
    const pip = lm[f.pip];

    const dTip = Math.hypot(tip.x - wx, tip.y - wy) / palm;
    const dPip = Math.hypot(pip.x - wx, pip.y - wy) / palm;

    const diff = dTip - dPip;
    raw[i] = diff;

    // 伸直和蜷起的幅度不对称，所以正负分开标定
    const span = diff >= 0 ? f.up : f.down;
    values[i] = clamp01(0.5 + (0.5 * diff) / span);
  }

  return { values, raw };
}
