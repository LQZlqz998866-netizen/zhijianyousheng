/**
 * 关卡定义 + 进度存档
 *
 * 一关三个词，按 id 从 GESTURES 里取，保证"关卡里的词"和"能识别的手势"
 * 永远是同一份数据，不会出现关卡写了个识别不了的手势。
 */
import { GESTURES } from './gestures.js';

const byId = new Map(GESTURES.map((g) => [g.id, g]));

// 按 id 取手势；取不到就立刻报错，别让它静默变成 undefined 在别处炸
function pick(id, where) {
  const gesture = byId.get(id);
  if (!gesture) {
    throw new Error('levels.js: ' + where + ' 引用了不存在的手势 id "' + id + '"');
  }
  return gesture;
}

export const LEVELS = [
  {
    id: 'L1',
    title: '第一关 · 数字 1~3',
    gestures: [pick('one', 'L1'), pick('two', 'L1'), pick('three', 'L1')],
  },
  {
    id: 'L2',
    title: '第二关 · 数字 4~5',
    gestures: [pick('four', 'L2'), pick('five', 'L2'), pick('thumbup', 'L2')],
  },
  {
    id: 'L3',
    title: '第三关 · 综合',
    gestures: [pick('fist', 'L3'), pick('one', 'L3'), pick('five', 'L3')],
  },
];

// ── 进度存档：{ unlocked: 已解锁到第几关, cleared: { 关卡id: true } }
const KEY = 'zhiyinyousheng.progress';

const defaultProgress = () => ({ unlocked: 1, cleared: {} });

/**
 * 读存档。读不到、解析失败、无痕模式抛错，一律退化成"从第一关开始"。
 * @returns {{unlocked: number, cleared: Object}}
 */
export function loadProgress() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultProgress();

    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return defaultProgress();

    // 存档可能是旧版本或被手改过，越界就夹回合法范围
    const unlocked = Math.min(Math.max(1, Number(saved.unlocked) || 1), LEVELS.length);
    const cleared = saved.cleared && typeof saved.cleared === 'object' ? saved.cleared : {};
    return { unlocked, cleared };
  } catch (err) {
    return defaultProgress();     // 隐私模式禁用 localStorage 就走这里
  }
}

/**
 * 写存档。存不进去也没什么大不了，绝不能让游戏卡死。
 * @param {{unlocked: number, cleared: Object}} progress
 */
export function saveProgress(progress) {
  try {
    localStorage.setItem(KEY, JSON.stringify(progress));
  } catch (err) {
    // 配额满 / 被禁用：本次照常玩，只是下次打开要重新开始
  }
}
