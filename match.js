/**
 * 匹配度打分
 * 把实时算出的 5 个手指值跟目标手势比，得出 0~100 的百分比。
 *
 * 算法：逐根手指取 |当前 - 目标|，加权平均后取反。
 * 全是 1 的差异（某根手指完全该伸却完全蜷）扣得最狠，
 * 只差一点点的（0.9 对 1.0）几乎不扣分，所以真手也能上 90 分。
 */

// 每根手指的权重，顺序 [拇指, 食指, 中指, 无名指, 小指]
// 拇指的特征信号天生偏弱（见 features.js 里的说明），压低权重，免得它拖累判定
export const WEIGHTS = [0.6, 1, 1, 1, 1];

/**
 * @param {ArrayLike<number>} current 实时算出的 5 个值，0=蜷起 1=伸直
 * @param {number[]} target 目标手势的 5 个值
 * @returns {number} 0~100，越高越像
 */
export function scoreOf(current, target) {
  if (!current || !target) return 0;

  let weighted = 0;   // 加权后的差异累计
  let total = 0;      // 权重总和，用来归一化

  for (let i = 0; i < 5; i++) {
    const w = WEIGHTS[i];
    weighted += w * Math.abs(current[i] - target[i]);
    total += w;
  }

  const avgDiff = weighted / total;
  return Math.max(0, (1 - avgDiff) * 100);
}

/**
 * 单指容差：允许每根手指偏多少，顺序同 current
 * 拇指放宽——它本身读数就被压缩在 0.36~1.0，按其他手指的标准卡会误杀。
 * 小指放得更宽——无名指和小指共用一套伸肌腱，比"三"（无名指要伸直）时
 * 小指几乎不可能完全弯下去，硬卡 0.35 会让人永远过不了这一关。
 * 注意 0.55 仍然卡得住"小指真的伸直了"（那时读数 0.8 以上），只是容得下"半弯"。
 */
export const TOLERANCE = [0.5, 0.35, 0.35, 0.35, 0.55];

/**
 * 是否算"做到位"：总分够 + 每根手指都不能差太远。
 * 光看总分太宽容（握拳比"点赞"能拿 92 分），必须逐指卡一遍。
 *
 * minScore 定为 75，不是 85：
 *   拇指蜷起时读数也只有 0.36，这一项天生白扣 5 分左右，再叠上真手的
 *   正常抖动，一个完全正确的"三"也就 80 出头。门槛卡 85 等于要人做满分，
 *   谁都过不去。真正防漏的是下面的逐指容差，总分只兜"五根手指都半吊子"。
 *
 * @param {ArrayLike<number>} current 实时算出的 5 个值
 * @param {number[]} target 目标手势的 5 个值
 * @param {number} minScore 总分下限
 * @returns {boolean}
 */
export function isMatch(current, target, minScore = 75) {
  if (scoreOf(current, target) < minScore) return false;

  for (let i = 0; i < 5; i++) {
    if (Math.abs(current[i] - target[i]) > TOLERANCE[i]) return false;
  }
  return true;
}
