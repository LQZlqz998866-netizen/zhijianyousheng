/**
 * 关卡定义
 *
 * 词序不是拍脑袋排的，来自 CSL-Clinic（厦门大学）公开的 500 条门诊手语测试集统计：
 *   · 500 句、2963 个词次、1136 个不同词 —— 平均一句只有 5.9 个词
 *   · 诉求分布：数字 21%、时间/多久 18%、疼/症状 13%、用药 13%、治疗 12%
 *   · 最高的实词是"手术 / 挂科 / 治疗 / 检查 / 药 / 久 / 几"，病名反而排在后面
 * 结论：真正卡住沟通的是"几楼、几天、多少"，不是"子宫肌瘤"这种术语。
 * 而数字手型在中国手语里就是汉语手指数字，手型即词义、无歧义，
 * 恰好也是这套只认手型的引擎能如实做到的部分。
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
    title: '第一关 · 挂号问楼层',
    scene: '一楼、二楼、三楼 —— 进门第一句就是数字',
    // tip 里的句子直接来自 CSL-Clinic 测试集，不是编的
    tip: '真实语料：「好的，请问在几楼做检查？」',
    gestures: [pick('one', 'L1'), pick('two', 'L1'), pick('three', 'L1')],
  },
  {
    id: 'L2',
    title: '第二关 · 复诊问几天',
    scene: '四天、五天，最后补一句「可以」',
    tip: '「术后恢复正常生活需要多久？」——门诊里最高频的一类问题',
    gestures: [pick('four', 'L2'), pick('five', 'L2'), pick('thumbup', 'L2')],
  },
  {
    id: 'L3',
    title: '第三关 · 综合表达',
    scene: '没有、一个、五个：把数字串成一句话',
    tip: '语料里一句门诊手语平均只有 6 个词，说清数字往往就够了',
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
