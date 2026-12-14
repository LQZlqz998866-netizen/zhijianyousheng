/**
 * 目标手势库
 *
 * finger 是长度 5 的数组，顺序与 features.js 的输出一致：
 *   [拇指, 食指, 中指, 无名指, 小指]
 * 1 = 伸直，0 = 蜷起。
 *
 * 目前是 6 个测试用手势，将来接关卡时按场景往这里加即可。
 */
export const GESTURES = [
  { id: 'five',    name: '五（五指张开）', finger: [1, 1, 1, 1, 1] },
  { id: 'fist',    name: '拳头',           finger: [0, 0, 0, 0, 0] },
  { id: 'one',     name: '一（伸食指）',   finger: [0, 1, 0, 0, 0] },
  { id: 'two',     name: '二',             finger: [0, 1, 1, 0, 0] },
  { id: 'three',   name: '三',             finger: [0, 1, 1, 1, 0] },
  { id: 'four',    name: '四',             finger: [0, 1, 1, 1, 1] },
  // 竖大拇指：中国手语里表示"好 / 可以 / 行"，同一个手型在门诊里就是"可以"
  { id: 'thumbup', name: '好（竖大拇指）', finger: [1, 0, 0, 0, 0] },
];
