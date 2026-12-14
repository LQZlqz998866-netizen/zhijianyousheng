/**
 * 动作词：手型之外再加"手在动"这一维
 *
 * 为什么需要它：像"再见（挥手）""谢谢（拇指点头）""请（手往上抬）"
 * 这些词根本没有独特手型——摊开手掌不动，什么都认不出来。
 * 它们的词义在轨迹里。
 *
 * 做法（不训练模型，纯几何，手机上也跑得动）：
 *   1. 每帧记一个点：掌心中心 (x, y) 和当时的掌宽 s；
 *   2. 只留最近 1.6 秒，形成一条短轨迹；
 *   3. 用掌宽做单位归一化（手离镜头远近、手大手小都不影响）；
 *   4. 两种判法——
 *      · 来回摆动型（挥手、拇指点头）：数"单向挥动"了几次、每次幅度够不够；
 *      · 单向移动型（上抬、下压）：算沿这个方向走了多少个掌宽。
 *
 * 局限（写在这里，也写在页面说明里）：只认"前后左右上下"这种大动作，
 * 认不出手语里靠手腕微转、双手相对位置表达的细节。所以动作词是有限的几个，
 * 不是"任意手语"。
 */

const KEEP_MS = 1600;      // 轨迹窗口：短了数不出两次摆，长了反应迟钝

// 各种动作的判定阈值，单位都是「掌宽」——同一个动作离镜头远近都一样算
// swings 数的是"单向挥动的次数"：左→右算 1 次，右→左又算 1 次。
// 所以"左右摆两下"≈ 3~4 次，门槛定 3 已经能筛掉"手滑了一下"。
const NEED = {
  wave:  { amp: 0.85, swings: 3 },   // 挥手：左右摆，每次幅度 ≥ 0.85 掌宽
  nod:   { amp: 0.22, swings: 3 },   // 拇指点头：拇指上下点，幅度小很多
  down:  { travel: 3.2 },            // 手往下压：净位移 ≥ 3.2 掌宽（约画面高度的 1/5）
  up:    { travel: 3.2 },            // 手往上抬：净位移 ≥ 3.2 掌宽
};

export function createTrace() {
  return [];
}

export function resetTrace(trace) {
  trace.length = 0;
}

// 掌心中心：手腕 + 四个掌指关节的平均。比只取一点稳，手指乱动也不影响。
export function palmCenter(lm) {
  const ids = [0, 5, 9, 13, 17];
  let x = 0;
  let y = 0;
  for (const i of ids) {
    x += lm[i].x;
    y += lm[i].y;
  }
  return { x: x / ids.length, y: y / ids.length, s: Math.hypot(lm[9].x - lm[0].x, lm[9].y - lm[0].y) || 1e-6 };
}

// 底层入队：测试直接喂假数据，不依赖 MediaPipe
export function pushSample(trace, t, sample) {
  trace.push({ t, ...sample });

  const cut = t - KEEP_MS;
  while (trace.length && trace[0].t < cut) trace.shift();
  if (trace.length > 240) trace.shift();     // 兜底，别让异常帧率把数组撑爆
  return trace;
}

// 从一帧关键点入队
export function pushTrace(trace, t, lm) {
  const c = palmCenter(lm);
  return pushSample(trace, t, {
    x: c.x,
    y: c.y,
    s: c.s,
    ty: lm[4].y,        // 拇指尖的 y，拇指点头要用
  });
}

/**
 * 数一条曲线单向挥动了几次（每次幅度必须够）
 * 用"记住最近的高点/低点"的办法，不找极值点，抗抖动。
 * @param {number[]} vals 归一化后的序列
 * @param {number} amp 每次挥动的最小幅度
 */
export function countSwings(vals, amp) {
  if (vals.length < 3) return 0;

  let swings = 0;
  let dir = 0;            // 0 还没定方向，1 往上，-1 往下
  let hi = vals[0];
  let lo = vals[0];

  for (const v of vals) {
    if (v > hi) hi = v;
    if (v < lo) lo = v;

    if (dir === 0) {
      // 先攒出一次足够大的幅度，才知道手往哪边动
      if (hi - lo >= amp) {
        dir = v >= hi - 1e-9 ? 1 : -1;
        swings++;                    // 这次跨越算第一个半摆
        if (dir === 1) lo = v; else hi = v;
      }
    } else if (dir === 1) {
      if (hi - v >= amp) {           // 从高点回落够多 → 换向
        swings++;
        dir = -1;
        lo = v;
        hi = v;
      } else if (v > hi) {
        hi = v;
      }
    } else {
      if (v - lo >= amp) {           // 从低点弹起够多 → 换向
        swings++;
        dir = 1;
        hi = v;
        lo = v;
      } else if (v < lo) {
        lo = v;
      }
    }
  }

  return swings;
}

// 沿某个方向走了多少：只认"起点 → 终点"的净位移，来回抖不算数
// （以前用 max-min 的跨度，手在原地上下抖也会把跨度撑满，太容易误触发）
function travel(vals, kind) {
  if (vals.length < 2) return null;

  let lo = Infinity;
  let hi = -Infinity;
  for (const v of vals) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }

  const first = vals[0];
  const last = vals[vals.length - 1];
  const span = hi - lo;

  // 沿途总路程：用来判断"是不是一路走过去的"
  let path = 0;
  for (let i = 1; i < vals.length; i++) path += Math.abs(vals[i] - vals[i - 1]);

  // 画面 y 向下增大：下压看末位比起点大多少，上抬反之
  const net = kind === 'down' ? last - first : first - last;

  return { net, span, path, last, hi, lo };
}

// 三点平滑：真机关键点每帧都有一点点抖，不平滑的话"路程"会被噪声撑长，
// 真的下压也会因为 straight 不够而被判成"原地抖"。
function smooth3(vals) {
  if (vals.length < 3) return vals;
  const out = new Array(vals.length);
  out[0] = vals[0];
  out[vals.length - 1] = vals[vals.length - 1];
  for (let i = 1; i < vals.length - 1; i++) {
    out[i] = (vals[i - 1] + vals[i] + vals[i + 1]) / 3;
  }
  return out;
}

/**
 * 算当前动作完成到几成
 * @param {Array} trace 轨迹
 * @param {string} kind wave | nod | down | up
 * @returns {{ progress: number, swings: number, detail: number }} progress 0~1
 */
export function motionProgress(trace, kind) {
  const empty = { progress: 0, swings: 0, detail: 0 };
  if (!trace || trace.length < 4) return empty;

  if (kind === 'wave') {
    const xs = trace.map((p) => p.x / p.s);          // 掌宽做单位
    const n = countSwings(xs, NEED.wave.amp);
    return { progress: Math.min(1, n / NEED.wave.swings), swings: n, detail: n };
  }

  if (kind === 'nod') {
    // 拇指尖相对掌心的上下位置：手整体移动会被减掉，只留"拇指在点"
    const ys = trace.map((p) => (p.ty - p.y) / p.s);
    const n = countSwings(ys, NEED.nod.amp);
    return { progress: Math.min(1, n / NEED.nod.swings), swings: n, detail: n };
  }

  if (kind === 'down' || kind === 'up') {
    const ys = smooth3(trace.map((p) => p.y / p.s));
    const t = travel(ys, kind);
    if (!t || t.span < 1e-6 || t.net <= 0) return empty;

    // 末位必须停在终点那一端，防止"压到一半又抬回"被算成压完
    const atEnd = kind === 'down' ? t.hi - t.last : t.last - t.lo;
    const tidy = atEnd <= t.span * 0.3;

    // 还得是"一路压下去"：来回抖的路程很长、净位移却很小，这种不算
    const straight = t.path > 1e-6 ? t.net / t.path : 0;

    const need = NEED[kind].travel;
    const progress = tidy && straight >= 0.55 ? Math.min(1, t.net / need) : 0;
    return { progress, swings: 0, detail: t.net };
  }

  return empty;
}
