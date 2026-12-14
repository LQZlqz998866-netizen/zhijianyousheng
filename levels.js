/**
 * 关卡定义：每一关是一段"一问一答"的小对话
 *
 * 为什么不按"一个关三个孤立手势"来排：
 * 使用者练完三个手势，如果不知道它们能拼成什么话，就等于没学会说。
 * 所以每一关的 steps 是有顺序的三轮问答——
 *   护士（或挂号员）问一句，你比一个手势作为回答，
 * 三句连起来就是一段完整的对话，结算页会把这段对话回放出来。
 *
 * 词序不是拍脑袋排的，来自 CSL-Clinic（厦门大学）公开的 500 条门诊手语测试集统计：
 *   · 500 句、2963 个词次、1136 个不同词 —— 平均一句只有 5.9 个词
 *   · 诉求分布：数字 21%、时间/多久 18%、疼/症状 13%、用药 13%、治疗 12%
 *   · 最高的实词是"手术 / 挂科 / 治疗 / 检查 / 药 / 久 / 几"，病名反而排在后面
 * 而数字手型在中国手语里就是汉语手指数字，手型即词义、无歧义，
 * 恰好也是这套只认手型的引擎能如实做到的部分。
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
    title: '第一关 · 挂号窗口',
    scene: '三句问答，三个数字答完',
    // tip 里的句子直接来自 CSL-Clinic 测试集，不是编的
    tip: '真实语料：「好的，请问在几楼做检查？」',
    steps: [
      { gesture: pick('three', 'L1'), ask: '您挂的是几号窗口？', say: '三号窗口' },
      { gesture: pick('one', 'L1'), ask: '不舒服第几天了？', say: '第一天' },
      { gesture: pick('two', 'L1'), ask: '这个药一天吃几次？', say: '一天两次' },
    ],
  },
  {
    id: 'L2',
    title: '第二关 · 复诊与用药',
    scene: '说清天数、药量，再答一句「可以」',
    tip: '「术后恢复正常生活需要多久？」——门诊里最高频的一类问题',
    steps: [
      { gesture: pick('four', 'L2'), ask: '术后第几天了？', say: '第四天' },
      { gesture: pick('five', 'L2'), ask: '一共开了几种药？', say: '五种药' },
      { gesture: pick('thumbup', 'L2'), ask: '明天上午来复查，可以吗？', say: '可以' },
    ],
  },
  {
    id: 'L3',
    title: '第三关 · 完整问答',
    scene: '先否认，再说数字，最后确认',
    tip: '语料里一句门诊手语平均只有 6 个词，说清数字往往就够了',
    steps: [
      { gesture: pick('fist', 'L3'), ask: '以前做过这种检查吗？', say: '没有' },
      { gesture: pick('one', 'L3'), ask: '疼了几天了？', say: '一天' },
      { gesture: pick('five', 'L3'), ask: '今天先去五楼抽血，可以吗？', say: '可以，五楼' },
    ],
  },
  {
    id: 'L4',
    title: '第四关 · 说完再道别',
    scene: '四个动作词：请、慢慢、谢谢、再见',
    // 这一关和前几关不同：词义不在手型里，在"手怎么动"里
    tip: '这一关考动作：手型只要大致对，动作做到位才算过',
    steps: [
      { gesture: pick('please', 'L4'), ask: '下一位，请进——您这边坐。', say: '请' },
      { gesture: pick('slow', 'L4'), ask: '有点疼是吧？慢慢说，不着急。', say: '慢慢来' },
      { gesture: pick('thanks', 'L4'), ask: '药取好了，回去按时吃。', say: '谢谢' },
      { gesture: pick('bye', 'L4'), ask: '有问题随时来复查。', say: '再见' },
    ],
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
