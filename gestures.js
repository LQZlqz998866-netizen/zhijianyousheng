/**
 * 目标手势库
 *
 * finger 是长度 5 的数组，顺序与 features.js 的输出一致：
 *   [拇指, 食指, 中指, 无名指, 小指]
 * 1 = 伸直，0 = 蜷起。
 *
 * 目前 11 个：7 个静态手型 + 4 个动作词（motion 字段指向 motion.js 里的判法）。
 * 将来接关卡时按场景往这里加即可。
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

  // ── 动作词：词义在"手怎么动"里，静态手型一个都对不上
  // finger 只是"入场资格"（手型大致对），过不过关看 motion.js 算出来的动作完成度
  {
    id: 'thanks',
    name: '谢谢（拇指点头）',
    finger: [1, 0, 0, 0, 0],
    motion: 'nod',
    how: '拇指竖起、其余四指握拳，拇指上下点两下',
    arrow: '↕',
  },
  {
    id: 'please',
    name: '请（掌心向上托）',
    finger: [1, 1, 1, 1, 1],
    motion: 'up',
    how: '五指并拢、掌心朝上，整只手往上托一下',
    arrow: '↑',
  },
  {
    id: 'slow',
    name: '慢慢（掌心下压）',
    finger: [0, 1, 1, 1, 1],
    motion: 'down',
    how: '四指并拢、掌心朝下，整只手慢慢往下压',
    arrow: '↓',
  },
  {
    id: 'bye',
    name: '再见（挥手）',
    finger: [1, 1, 1, 1, 1],
    motion: 'wave',
    how: '五指张开、手心朝外，左右摆动两下',
    arrow: '↔',
  },
];
