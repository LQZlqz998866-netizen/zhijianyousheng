/**
 * 关卡定义
 *
 * 一关三个词，按 id 从 GESTURES 里取，保证"关卡里的词"和"能识别的手势"
 * 永远是同一份数据，不会出现关卡写了个识别不了的手势。
 *
 * 进度读写不在这里实现，全部转调 storage.js，避免两份 localStorage 逻辑打架。
 */
import { GESTURES } from './gestures.js';
import { loadProgress as loadProgressRaw, saveProgress as saveProgressRaw } from './storage.js';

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
    tip: '听障朋友问路时，最先比划的往往是数字',
    gestures: [pick('one', 'L1'), pick('two', 'L1'), pick('three', 'L1')],
  },
  {
    id: 'L2',
    title: '第二关 · 数字 4~5',
    tip: '医院挂号窗口，是手语沟通最紧张的地方',
    gestures: [pick('four', 'L2'), pick('five', 'L2'), pick('thumbup', 'L2')],
  },
  {
    id: 'L3',
    title: '第三关 · 综合',
    tip: '一句简单的手语，能省掉对方十分钟的比划',
    gestures: [pick('fist', 'L3'), pick('one', 'L3'), pick('five', 'L3')],
  },
];

// ── 进度存档：真正读写交给 storage.js，这里只补一个"最多几关"的上限
/**
 * @returns {{unlocked: number, cleared: Object}}
 */
export function loadProgress() {
  return loadProgressRaw(LEVELS.length);
}

/**
 * @param {{unlocked: number, cleared: Object}} progress
 */
export function saveProgress(progress) {
  saveProgressRaw(progress);
}
