import { FilesetResolver, HandLandmarker } from "https://fastly.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
import { handFeatures, FINGERS } from './features.js';
import { scoreOf, isMatch, TOLERANCE } from './match.js';
import { LEVELS, loadProgress, saveProgress } from './levels.js';
import { loadProfile, saveProfile, loadMuted, saveMuted } from './storage.js';
import { attachTo } from './camera.js';
import { createTrace, resetTrace, pushTrace, motionProgress } from './motion.js';

const video = document.getElementById('video');
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

// 21 个关键点之间要连的线
const CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4],
  [0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],
  [13,17],[17,18],[18,19],[19,20],
  [0,17]
];

let landmarker = null;

// ── 关卡与目标：按"第几关 → 第几个词"两级推进
let progress = loadProgress();
let levelIndex = Math.min(Math.max(progress.unlocked - 1, 0), LEVELS.length - 1);
let wordIndex = 0;
let currentGesture = null;     // 当前要比的手势对象，直接从 GESTURES 里来
let scoreSmooth = 0;           // 平滑后的分数，避免逐帧数字乱跳

const scoreEl = document.getElementById('score');
const taskNameEl = document.getElementById('task-name');
const levelTitleEl = document.getElementById('level-title');
const levelDotsEl = document.getElementById('level-dots');
const dlgAskEl = document.getElementById('dlg-ask');
const sentLineEl = document.getElementById('sent-line');

// 这一关的问答步骤（每关三轮）
function stepsOf(index) {
  return LEVELS[index].steps;
}

// ── 过关判定：手势要稳住 1 秒才算过
const HOLD_MS = 1000;                   // 需要稳定保持多久
const BAR_EL = document.querySelector('#holdbar em');
const FLASH_EL = document.getElementById('flash');

let holdMs = 0;          // 已稳定保持的毫秒
let lastFrameTs = 0;     // 上一帧时间戳，用来算帧间隔
let passing = false;     // 已经过关，防止重复触发
let switching = false;   // 正在切关的短暂锁定
let transcript = [];     // 本次进游戏后说过的问答，结算页原样回放

// ── 动作词专用：一条最长的掌心轨迹 + 平滑后的动作完成度
const trace = createTrace();
let motionPct = 0;
window.__trace = trace;      // 控制台可实时看轨迹，调阈值时用

// 到位后要保持多久才算"真的做出来了"（只按一帧算，手一动就过）
const DWELL_MS = 300;
let motionHold = 0;

// 网址带 ?debug=1 时，游戏页会实时显示动作判定的中间量，方便按实测数字调阈值
const DEBUG = /[?&]debug=1/.test(location.search);
const debugEl = document.getElementById('trace-debug');

// 进度和过关标记一起清掉
function resetHold() {
  holdMs = 0;
  motionPct = 0;
  motionHold = 0;
  resetTrace(trace);
  BAR_EL.style.width = '0%';
  passing = false;
}

// 顶部提示条：ok 决定颜色（浅底上要用深色，不然看不清）
function showFlash(text, ok) {
  FLASH_EL.textContent = text;
  FLASH_EL.style.color = ok ? '#1F7A55' : '#B4453C';
}

// ── 静音开关：状态经 storage.js 存本地，播放前先看它
const muteBtn = document.getElementById('btn-mute');
let muted = loadMuted();

function paintMute() {
  // 图标由 CSS 按 aria-pressed 切，不再往按钮里写 emoji
  muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
  muteBtn.setAttribute('aria-label', muted ? '已静音，点击开启声音' : '声音已开启，点击静音');
}

paintMute();

muteBtn.addEventListener('click', () => {
  muted = !muted;
  saveMuted(muted);
  paintMute();
  if (!muted) playPassSound();   // 开回来时给一声，顺便借这次点击解锁音频
});

// 通过音：Web Audio 现场合成两声上行短音，不依赖任何音频文件
let audioCtx = null;

function playPassSound() {
  if (muted) return;           // 静音时连 AudioContext 都不碰

  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!audioCtx) audioCtx = new AC();      // 懒创建，全站复用这一个实例
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const t0 = audioCtx.currentTime;
    [660, 990].forEach((freq, i) => {        // 两声，第二个高五度
      const at = t0 + i * 0.11;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, at);
      gain.gain.setValueAtTime(0.0001, at);                    // 指数曲线不能从 0 开始
      gain.gain.exponentialRampToValueAtTime(0.18, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.1);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(at);
      osc.stop(at + 0.12);
    });
  } catch (err) {
    // 音频被浏览器策略挡着就静音过关，不该让游戏挂掉
  }
}

// 顶部关卡条：关名 + 本关每轮一个小圆点
function refreshLevelUI() {
  const level = LEVELS[levelIndex];
  levelTitleEl.textContent = level.title;

  levelDotsEl.innerHTML = '';                 // 每关轮数可能不同，整体重建最省事
  stepsOf(levelIndex).forEach((step, i) => {
    const dot = document.createElement('span');
    const done = i < wordIndex;               // 这一关里已经答完的
    if (done) {
      dot.classList.add('done');
      dot.textContent = '✓';                  // 不只靠颜色区分，给个符号
    }
    if (i === wordIndex) dot.classList.add('now');   // 正在答的那一轮
    levelDotsEl.appendChild(dot);
  });
}

// 整句进度条：三个回答依次点亮，比完就是一段完整的话
function paintSentence() {
  sentLineEl.innerHTML = '';
  stepsOf(levelIndex).forEach((step, i) => {
    const cell = document.createElement('span');
    cell.className = 'sent';
    if (i < wordIndex) cell.classList.add('done');
    if (i === wordIndex) cell.classList.add('now');
    // 没答出来的先显示问号，别提前把答案念给用户
    cell.textContent = i <= wordIndex ? step.say : '？';
    sentLineEl.appendChild(cell);
  });
}

// 切到第 level 关的第 wordIdx 轮：刷新显示，分数/进度/提示一起归零
function setTarget(level, wordIdx) {
  levelIndex = level;
  wordIndex = wordIdx;

  const step = stepsOf(levelIndex)[wordIndex];
  currentGesture = step.gesture;

  dlgAskEl.textContent = step.ask;
  taskNameEl.textContent = '比出：' + currentGesture.name;
  refreshLevelUI();
  paintSentence();
  paintMotionHint();

  scoreSmooth = 0;
  scoreEl.textContent = '0%';
  resetHold();
  FLASH_EL.textContent = '';
}

// 动作词要额外告诉用户"怎么动"：手型图能画出来，动作画不出来，只能写 + 一个动箭头
function paintMotionHint() {
  const box = document.getElementById('motion-hint');
  if (!currentGesture || !currentGesture.motion) {
    box.hidden = true;
    return;
  }

  box.dataset.motion = currentGesture.motion;                     // CSS 按它选箭头动画方向
  document.getElementById('mh-arrow').textContent = currentGesture.arrow || '↔';
  document.getElementById('mh-text').textContent = currentGesture.how || '';
  box.hidden = false;
}

// 本关的词全过了：记进度，然后交给结算页展示
function finishLevel() {
  const level = LEVELS[levelIndex];
  progress.cleared[level.id] = true;
  progress.unlocked = Math.max(progress.unlocked, Math.min(levelIndex + 2, LEVELS.length));
  saveProgress(progress);
  refreshLevelUI();                           // 让这一关的圆点全部变绿
  location.hash = '#/finish';                 // 文案由 renderFinish 统一写
}

setTarget(levelIndex, 0);

// 结算页按钮：有下一关就进下一关，最后一关点"再练一遍"回第一关
document.getElementById('btn-restart').addEventListener('click', () => {
  const next = levelIndex + 1 < LEVELS.length ? levelIndex + 1 : 0;
  progress = loadProgress();                  // 以存档为准，别把内存里的旧状态带进来
  skipLevelSync = true;                       // 这一关是手动指定的，别被"跳到已解锁关"覆盖
  setTarget(next, 0);
  location.hash = '#/game';
});

// 按空格在当前关内循环试下一个词
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space') return;
  if (currentView() !== 'game') return;          // 只有游戏页响应空格
  if (e.target.closest('button, a, input')) return;  // 焦点在按钮上时，空格该点按钮
  e.preventDefault();            // 空格默认会滚页面，拦掉
  if (switching) return;         // 过关过场中不响应，否则会一下子跳过两关
  // 借这次用户动作把音频解锁，否则第一次通过可能没声音
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  const count = stepsOf(levelIndex).length;
  setTarget(levelIndex, (wordIndex + 1) % count);
});

// ── 四屏路由：靠 location.hash 切显示，不刷新页面
const VIEWS = ['welcome', 'profile', 'game', 'finish'];
const viewEls = {};
document.querySelectorAll('.view').forEach((el) => { viewEls[el.dataset.view] = el; });

const greetingEl = document.getElementById('greeting');
const nicknameEl = document.getElementById('nickname');
const rolePillsEl = document.getElementById('role-pills');
const tipEl = document.getElementById('tip');
const tipTextEl = document.getElementById('tip-text');

// 当前 hash 对应哪一屏；认不出来就返回空串
function currentView() {
  const name = location.hash.replace(/^#\/?/, '');
  return VIEWS.includes(name) ? name : '';
}

// 只切 class，四屏里同一时间只有一屏 active
function showView(name) {
  VIEWS.forEach((key) => {
    const el = viewEls[key];
    if (el) el.classList.toggle('active', key === name);
  });
  window.scrollTo(0, 0);

  // 离开档案页就停掉环境检查，别让预览窗在后台空转
  if (name !== 'profile') stopCheck();

  if (name === 'game') enterGame();
  else if (name === 'profile') enterProfile();
  else if (name === 'finish') renderFinish();
}

// 没有 hash 或写错了，统一补成欢迎页
function router() {
  const name = currentView();

  // #why 是首屏里的站内锚点，不是一屏路由：
  // 只保证欢迎页可见，不补 hash、不重置滚动，交给浏览器滚到目标
  if (location.hash === '#why') {
    VIEWS.forEach((key) => {
      const el = viewEls[key];
      if (el) el.classList.toggle('active', key === 'welcome');
    });
    requestAnimationFrame(() => {
      const target = document.getElementById('why');
      if (target) target.scrollIntoView({ block: 'start' });
    });
    return;
  }

  if (!name) {
    location.replace('#/welcome');   // 补上 hash，历史记录里不留一条空地址
    showView('welcome');             // 先渲染出来，别闪一下白屏
    return;
  }
  showView(name);
}

window.addEventListener('hashchange', router);

// ── 学习档案：昵称 + 身份，只存在本机
let chosenRole = '学习者';

const startBtn = document.getElementById('btn-start');
const resumeEl = document.getElementById('resume-line');
const roleNoteEl = document.getElementById('role-note');
const lvListEl = document.getElementById('lv-list');

// 选完身份给一句话，让这个选择有后果；空着就不占位
const ROLE_NOTES = {
  '学习者': '先跟着比，不考核、不计时，错了不会扣分。',
  '听障朋友': '可以只看示范、不用跟读，节奏完全由你掌握。',
  '志愿者': '你会学到在窗口、路口帮人指路最常用的几个手势。',
  '老师': '适合课堂投屏演示，一关大约 2 分钟。',
};

function paintPills() {
  rolePillsEl.querySelectorAll('.pill').forEach((btn) => {
    btn.setAttribute('aria-pressed', btn.dataset.role === chosenRole ? 'true' : 'false');
  });
  roleNoteEl.textContent = ROLE_NOTES[chosenRole] || '';
}

// 进档案页时把上次填的回填进去
function fillProfileForm() {
  const saved = loadProfile();
  nicknameEl.value = saved && saved.nickname ? saved.nickname : '';
  chosenRole = saved && saved.role ? saved.role : '学习者';
  paintPills();
}

rolePillsEl.addEventListener('click', (e) => {
  const btn = e.target.closest('.pill');
  if (!btn) return;
  chosenRole = btn.dataset.role;
  paintPills();
});

// ── 关卡预览：让用户进游戏前就知道"今天要学什么"
function renderLevels() {
  const p = loadProgress();
  lvListEl.innerHTML = '';

  LEVELS.forEach((level, i) => {
    const cleared = !!p.cleared[level.id];
    const current = !cleared && i + 1 === p.unlocked;    // 最新解锁的那一关

    const li = document.createElement('li');
    li.className = 'lv' + (cleared ? ' lv--done' : current ? ' lv--now' : '');

    const no = document.createElement('p');
    no.className = 'lv__no';
    no.textContent = level.title.split(' · ')[0];        // "第一关"

    const scene = document.createElement('p');
    scene.className = 'lv__scene';
    scene.textContent = level.scene || '';

    const words = document.createElement('p');
    words.className = 'lv__words';
    level.steps.forEach((step) => {
      const chip = document.createElement('span');
      chip.textContent = step.say;           // 直接显示"三号窗口"，比显示"三"更像在说话
      words.appendChild(chip);
    });

    const state = document.createElement('p');
    state.className = 'lv__state';
    state.textContent = cleared ? '已通过' : current ? '正在学' : '还没解锁';

    li.append(no, scene, words, state);
    lvListEl.appendChild(li);
  });
}

// ── 「继续上次」：有存档才出现，别给新用户看一条空提醒
function enterProfile() {
  fillProfileForm();
  renderLevels();
  paintResume();
  startCheck();
}

function paintResume() {
  const p = loadProgress();
  const learned = countLearned(p);
  const sentences = countSentences(p);
  const allDone = LEVELS.every((level) => p.cleared[level.id]);
  const currentLevel = Math.min(p.unlocked, LEVELS.length);

  if (learned > 0 || p.unlocked > 1) {
    resumeEl.hidden = false;
    resumeEl.textContent = '你上次停在第 ' + currentLevel + ' 关 · 已学会 ' + learned + ' 个手势'
      + (sentences ? '，能说完 ' + sentences + ' 段对话' : '');
  } else {
    resumeEl.hidden = true;
  }

  startBtn.textContent = allDone
    ? '再练一遍'
    : p.unlocked > 1
      ? '继续第 ' + currentLevel + ' 关'
      : '进入第一关';
}

// 主按钮：存档案再进游戏
startBtn.addEventListener('click', () => {
  const nickname = nicknameEl.value.trim().slice(0, 12) || '学习者';
  saveProfile({ nickname, role: chosenRole });
  location.hash = '#/game';
});

// 次按钮：不存档案，直接开
document.getElementById('btn-skip').addEventListener('click', () => {
  location.hash = '#/game';
});

// ── 开始前检查：摄像头 / 亮度 / 画面里有没有手
// 目的很实在——别让人进了游戏才发现黑屏、太暗、手出框。
const previewEl = document.getElementById('preview');
const checkNoteEl = document.getElementById('check-note');
const recheckBtn = document.getElementById('btn-recheck');
const checkEls = {};
document.querySelectorAll('#check-list li').forEach((li) => {
  checkEls[li.dataset.check] = li;
});

const FRAME_W = 64;
const FRAME_H = 48;
const sampleCanvas = document.createElement('canvas');
const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

let checkRaf = 0;
let checkAt = 0;
let checkBusy = false;        // 正在申请摄像头，别重复进
let lastDetectTs = 0;         // 手部检测的时间戳必须严格递增

function setCheck(key, state, text) {
  const li = checkEls[key];
  if (!li) return;
  li.dataset.state = state;   // wait | ok | fail，样式全在 CSS 里
  li.querySelector('em').textContent = text;
}

function stopCheck() {
  if (checkRaf) cancelAnimationFrame(checkRaf);
  checkRaf = 0;
  if (previewEl.srcObject && !previewEl.paused) previewEl.pause();
}

// 说明文字 + 重试入口：写 textContent 会把按钮一起清掉，所以每次都补回去
function setNote(text, showRecheck) {
  checkNoteEl.textContent = text;
  checkNoteEl.appendChild(recheckBtn);
  recheckBtn.hidden = !showRecheck;
}

async function startCheck() {
  if (checkRaf || checkBusy) return;      // 已经在跑

  ['cam', 'light', 'hand'].forEach((key) => setCheck(key, 'wait', '正在检查…'));
  setNote('正在打开摄像头，请在浏览器弹窗里点「允许」。', false);

  // 用户把授权弹窗晾在那儿不管时 getUserMedia 会一直挂着，
  // 不设超时的话这一页就永远是"正在检查…"
  const timeout = new Promise((_, reject) => {
    setTimeout(() => {
      const err = new Error('等待摄像头授权超时');
      err.name = 'Timeout';
      reject(err);
    }, 12000);
  });

  checkBusy = true;
  try {
    // 走 camera.js 的共享流：游戏页拿到的会是同一条，不会二次申请
    await Promise.race([attachTo(previewEl), timeout]);
  } catch (err) {
    const view = err && err.name === 'Timeout'
      ? {
        title: '没等到授权',
        hint: '浏览器可能有个被挡住的摄像头提示，或者你已经点了拒绝。' +
              '点地址栏左侧图标 → 网站设置 → 摄像头改为允许，再点「重新检查」。',
      }
      : errorView(err);

    setCheck('cam', 'fail', view.title);
    setCheck('light', 'fail', '未检查');
    setCheck('hand', 'fail', '未检查');
    setNote(view.hint.replace(/\n/g, ' '), true);
    checkBusy = false;
    return;
  }
  checkBusy = false;

  setCheck('cam', 'ok', '已就绪');
  setNote('把一只手放进虚线框里试试。检查没过也可以直接开始。', false);

  // 手部检测要模型：先异步拉，失败只影响这一项，不挡着开始
  ensureModel().catch((err) => {
    console.error('[指尖有声] 预加载模型失败：', err);
    setCheck('hand', 'fail', '模型没加载上');
  });

  checkRaf = requestAnimationFrame(checkLoop);
}

// 检查失败后的重试入口
recheckBtn.addEventListener('click', () => {
  stopCheck();
  startCheck();
});

function checkLoop(ts) {
  if (currentView() !== 'profile') { checkRaf = 0; return; }   // 已经离开这页

  // 250ms 一次就够：亮度要稳，手检测也别每帧都跑
  if (ts - checkAt > 250) {
    checkAt = ts;
    if (previewEl.readyState >= 2) {
      checkLight();
      checkHand(ts);
    }
  }
  checkRaf = requestAnimationFrame(checkLoop);
}

// 亮度：缩到 64×48 再采中央区域，比一帧 640×480 便宜太多
function checkLight() {
  if (sampleCanvas.width !== FRAME_W) {
    sampleCanvas.width = FRAME_W;
    sampleCanvas.height = FRAME_H;
  }
  sampleCtx.drawImage(previewEl, 0, 0, FRAME_W, FRAME_H);

  const x = Math.round(FRAME_W * 0.18);
  const y = Math.round(FRAME_H * 0.16);
  const w = Math.round(FRAME_W * 0.64);
  const h = Math.round(FRAME_H * 0.68);
  const data = sampleCtx.getImageData(x, y, w, h).data;

  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  const avg = sum / (data.length / 4);      // 0~255

  if (avg >= 70) setCheck('light', 'ok', '亮度 ' + Math.round(avg));
  else setCheck('light', 'fail', avg < 35 ? '太暗了，开个灯' : '有点暗');
}

// 画面里有没有手：直接借游戏用的那个 landmarker
function checkHand(ts) {
  if (!landmarker) return;                  // 模型还没好，这一项先挂着

  const now = Math.max(ts, lastDetectTs + 1);   // 不能和上一帧同时间戳
  lastDetectTs = now;

  try {
    const res = landmarker.detectForVideo(previewEl, now);
    const found = !!(res.landmarks && res.landmarks.length);
    setCheck('hand', found ? 'ok' : 'fail', found ? '看得到' : '没看到手');
  } catch (err) {
    setCheck('hand', 'fail', '检测出错');
  }
}

// ── 每关开头弹一条"你知道吗"，3 秒后淡出
let tipLevel = -1;
let tipTimer = 0;

function showTip() {
  const level = LEVELS[levelIndex];
  if (!level.tip) { tipEl.hidden = true; return; }

  tipTextEl.textContent = level.tip;
  tipEl.hidden = false;
  void tipEl.offsetWidth;          // 强制回流，让淡入重新播一次
  tipEl.classList.add('in');

  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => {
    tipEl.classList.remove('in');  // 先淡出，再撤掉，别留空白条
    tipTimer = setTimeout(() => { tipEl.hidden = true; }, 400);
  }, 3000);
}

// 同一关只弹一次，且只在游戏页弹
function maybeTip() {
  if (tipLevel === levelIndex) return;
  tipLevel = levelIndex;
  if (currentView() !== 'game') return;
  showTip();
}

// ── 进入游戏页：摄像头和模型只初始化一次，欢迎页绝不弹权限
let gameBooted = false;
let skipLevelSync = false;     // 手动指定过关卡时，别再自动跳到"最新解锁"那一关

function enterGame() {
  const saved = loadProfile();
  greetingEl.textContent = '你好，' + (saved && saved.nickname ? saved.nickname : '学习者');

  transcript = [];                 // 每次进游戏重新记这一次说了什么

  if (skipLevelSync) {
    skipLevelSync = false;       // 手动指定的关卡，照它显示
  } else if (progress.cleared[LEVELS[levelIndex].id]) {
    // 从结算页按浏览器后退回来时，当前关可能已经结算过了，落到最新解锁的那一关
    const fresh = loadProgress();
    setTarget(Math.min(Math.max(fresh.unlocked - 1, 0), LEVELS.length - 1), 0);
  }

  tipLevel = -1;                   // 每次进游戏页都重新弹一次本关提示
  maybeTip();

  if (gameBooted) return;          // 摄像头已经开过，别重复申请
  gameBooted = true;
  init().catch(onInitError);
}

// ── 结算页：数一数已经通过了几个手势
// 纯函数版，档案页的"继续上次"也用它，两处口径必须一致
function countLearned(p) {
  const seen = new Set();
  LEVELS.forEach((level) => {
    if (p.cleared[level.id]) level.steps.forEach((s) => seen.add(s.gesture.id));
  });
  return seen.size;
}

// 已通关几关 = 已经能完整说出几段对话
function countSentences(p) {
  return LEVELS.filter((level) => p.cleared[level.id]).length;
}

function learnedCount() {
  const n = countLearned(progress);
  if (n) return n;

  // 直接打开 #/finish 时没存档，就按当前关卡算
  const seen = new Set();
  LEVELS.slice(0, levelIndex + 1).forEach((level) => {
    level.steps.forEach((s) => seen.add(s.gesture.id));
  });
  return seen.size;
}

function renderFinish() {
  const isLast = levelIndex === LEVELS.length - 1;

  document.getElementById('finish-title').textContent = '你已学会 ' + learnedCount() + ' 个手势';
  document.getElementById('finish-sub').textContent = '这足够完成一次挂号、问路这样的简单对话。';
  document.getElementById('finish-extra').textContent = isLast
    ? '四关全部通过。可以挑一关再练一遍，也可以去了解一下身边的聋人协会。'
    : '已解锁下一关：' + LEVELS[levelIndex + 1].title;
  document.getElementById('btn-restart').textContent = isLast ? '再练一遍' : '进入下一关';

  renderTranscript();
}

// 把这几个手势拼成的话念回来：一问一答才是"说了一段话"
function renderTranscript() {
  const box = document.getElementById('finish-replay');
  box.innerHTML = '';

  if (!transcript.length) {        // 直接打开 #/finish，没有可回放的内容
    box.hidden = true;
    return;
  }

  const cap = document.createElement('p');
  cap.className = 'replay__cap';
  cap.textContent = '这一关你说出来的话';
  box.appendChild(cap);

  transcript.forEach((line) => {
    const row = document.createElement('p');
    row.className = 'replay__row';

    const ask = document.createElement('span');
    ask.className = 'replay__ask';
    ask.textContent = line.ask;

    const say = document.createElement('span');
    say.className = 'replay__say';
    say.textContent = line.say;

    row.append(ask, say);
    box.appendChild(row);
  });

  box.hidden = false;
}

// 欢迎页"为什么做这个"用的是原生锚点 <a href="#why">，
// 路由那边已经放行 #why，滚动交给浏览器 + CSS scroll-behavior

// 结算页的"聋人协会"是占位链接，别让 # 把 hash 冲掉
document.getElementById('link-assoc').addEventListener('click', (e) => {
  e.preventDefault();
});

// ── 特征仪表盘：5 根手指的伸直程度 0~1，边比边看
const hudRows = FINGERS.map((f) => {
  const row = document.createElement('div');
  row.className = 'hud-row';
  row.innerHTML =
    '<span class="hud-k">' + f.label + '</span>' +
    '<b class="hud-v">–</b>' +
    '<i class="hud-bar"><em></em></i>';
  document.getElementById('hud').appendChild(row);
  return { row, v: row.querySelector('.hud-v'), bar: row.querySelector('em') };
});

// 每根手指单独平滑：0.7 旧 + 0.3 新
// 真手一直抖，直接拿单帧判"过没过"会一帧过一帧不过，进度条涨上去又被打回来
const smoothFeat = new Float32Array(5);
let smoothReady = false;

function smoothFeatures(v) {
  if (!smoothReady) {
    smoothFeat.set(v);
    smoothReady = true;
    return smoothFeat;
  }
  for (let i = 0; i < 5; i++) smoothFeat[i] = smoothFeat[i] * 0.7 + v[i] * 0.3;
  return smoothFeat;
}

function showFeatures(values) {
  const target = currentGesture.finger;

  for (let i = 0; i < 5; i++) {
    const v = values[i];
    const off = Math.abs(v - target[i]) > TOLERANCE[i];   // 这根手指还没做到位

    // 没到位的标红并带箭头：↑ 还要伸直，↓ 还要弯下去
    hudRows[i].v.textContent = off ? v.toFixed(2) + (v < target[i] ? '↑' : '↓') : v.toFixed(2);
    hudRows[i].bar.style.width = Math.round(v * 100) + '%';
    hudRows[i].row.classList.toggle('off', off);
    hudRows[i].v.classList.toggle('on', !off && v >= 0.6);
  }
}

function clearFeatures() {
  for (const row of hudRows) {
    row.v.textContent = '–';
    row.bar.style.width = '0%';
    row.v.classList.remove('on');
    row.row.classList.remove('off');   // 手走了就别留着红条
  }
}

// ── 加载 / 报错遮罩：三段文字推进，出错也走这里，不弹 alert
const overlayEl = document.getElementById('overlay');
const overlayTextEl = document.getElementById('overlay-text');
const overlayHintEl = document.getElementById('overlay-hint');
let slowTimer = 0;
let phase = 'camera';        // camera → model → ready，用来区分是哪一步出的错

// 写文字并确保遮罩露出（顺手清掉"报错/淡出"两个状态）
function setOverlay(title, hint) {
  overlayTextEl.textContent = title;
  overlayHintEl.textContent = hint || '';
  overlayEl.classList.remove('error', 'hide');
  overlayEl.hidden = false;
}

// 15 秒还没好就说话，别让人对着转圈干等。
// 注意区分卡在哪一步：等权限不是网络慢，给错提示会让人白折腾
function startSlowTimer() {
  slowTimer = setTimeout(() => {
    if (overlayEl.hidden) return;

    if (phase === 'camera') {
      setOverlay(
        '正在等待摄像头权限…',
        '请在浏览器弹窗里选择「允许」\n没有看到弹窗，就点地址栏左侧图标手动打开摄像头'
      );
    } else {
      setOverlay('加载较慢，请检查网络后刷新', '首次需要下载约 7MB 模型，网络恢复后刷新即可');
    }
  }, 15000);
}

function clearSlowTimer() {
  if (slowTimer) clearTimeout(slowTimer);
  slowTimer = 0;
}

// 淡出后再撤掉，别留一层半透明挡着画面
function hideOverlay() {
  overlayEl.classList.add('hide');
  setTimeout(() => { overlayEl.hidden = true; }, 300);
}

function showErrorOverlay(title, hint) {
  setOverlay(title, hint);
  overlayEl.classList.add('error');
}

// 把浏览器的错误名翻译成用户能照着做的话
function errorView(err) {
  const name = err && err.name;

  if (name === 'InsecureContext') {
    return {
      title: '当前地址不能调用摄像头',
      hint: '浏览器只允许在 https 或 localhost 下开摄像头。\n手机请用 https 访问，或改在电脑本机打开。',
    };
  }
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return {
      title: '摄像头权限被拒绝',
      hint: '点地址栏左侧图标 → 网站设置 → 摄像头改为允许\n改完刷新本页即可。',
    };
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return { title: '没有检测到摄像头', hint: '请确认设备已连接，或换一个摄像头试试。' };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return { title: '摄像头被其他程序占用', hint: '请先关闭会议 / 直播类软件，再刷新本页。' };
  }
  return { title: '摄像头打开失败', hint: '请刷新重试；一直失败的话换 Chrome 打开。' };
}

// ── 识别模型：档案页的环境检查也要用它，所以抽成一次性加载
const WASM_DIR = 'https://fastly.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
let modelPromise = null;

/**
 * 加载（或复用）手部识别模型。
 * 档案页先加载过一次的话，进游戏页就是秒开，不会让用户对着"加载 7MB"干等。
 */
function ensureModel() {
  if (landmarker) return Promise.resolve(landmarker);

  if (!modelPromise) {
    modelPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks(WASM_DIR);
      landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: './assets/hand_landmarker.task',
          delegate: 'GPU'
        },
        runningMode: 'VIDEO',
        numHands: 1
      });
      return landmarker;
    })().catch((err) => {
      modelPromise = null;          // 失败别缓存成永久失败，下次还能重试
      landmarker = null;
      throw err;
    });
  }

  return modelPromise;
}

async function init() {
  startSlowTimer();

  // 摄像头统一从 camera.js 拿：档案页的检查若已经开过，这里就是同一条流，
  // 不会再弹一次权限，也不会撞上"设备被占用"
  setOverlay('正在打开摄像头…');
  await attachTo(video);

  // 等第一帧真正出来，否则 canvas 会拿到 0 宽度
  if (video.readyState < 2) {
    await new Promise((resolve) => {
      const done = () => { video.removeEventListener('loadeddata', done); resolve(); };
      video.addEventListener('loadeddata', done);
      setTimeout(done, 3000);       // 兜底，别卡死在这里
    });
  }

  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;

  phase = 'model';
  statusEl.textContent = '正在加载手部识别模型…';
  setOverlay('正在加载识别模型（首次约 7MB）…');

  await ensureModel();

  phase = 'ready';
  clearSlowTimer();
  statusEl.textContent = '模型已就绪，把手举到镜头前';
  setOverlay('准备就绪');
  setTimeout(hideOverlay, 420);     // 让"准备就绪"露一下再淡出

  requestAnimationFrame(loop);
}

let lastTs = -1;
let hudAt = 0;
let hadHand = false;

function loop() {
  const now = performance.now();

  // 帧间隔：每帧都更新，切后台或手离开再回来不会攒出一个巨大的 dt 直接判过
  const dt = Math.min(now - lastFrameTs, 100);
  lastFrameTs = now;

  // 不在游戏页就只空转时钟，别在欢迎页偷偷占着摄像头算力
  if (currentView() !== 'game') {
    requestAnimationFrame(loop);
    return;
  }

  // now 必须严格递增：同一毫秒送两帧给 MediaPipe 会报 timestamp mismatch
  if (video.readyState >= 2 && now > lastTs) {
    lastTs = now;

    const res = landmarker.detectForVideo(video, now);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const hand = res.landmarks && res.landmarks[0];
    if (hand) {
      drawHand(hand);
      pushTrace(trace, now, hand);   // 动作词要用：这一帧的掌心位置入轨迹

      const features = handFeatures(hand);
      const current = Array.from(features.values);   // 拷一份，values 是复用缓冲
      window.__features = current;                   // 控制台可实时看这 5 个数

      const feat = smoothFeatures(current);          // 平滑后的值，判定都拿它算

      // 跟当前目标比对打分：0.8 旧 + 0.2 新，把抖动抹平
      const instant = scoreOf(feat, currentGesture.finger);
      scoreSmooth = scoreSmooth * 0.8 + instant * 0.2;
      scoreEl.textContent = Math.round(scoreSmooth) + '%';

      if (currentGesture.motion) {
        judgeMotion(feat, dt);  // 动作词：手型只当入场资格，过不过关看动作
      } else {
        judgeStatic(feat, dt);  // 静态词：稳住 1 秒才算过
      }

      if (now - hudAt > 50) {          // 20fps 刷新即可，省得每帧都动 DOM
        showFeatures(feat);
        hudAt = now;
      }
      hadHand = true;
    } else if (hadHand) {
      clearFeatures();
      scoreSmooth = 0;
      scoreEl.textContent = '0%';   // 手走了就不该还挂着一个高分
      resetHold();                  // 进度立刻归零，不残留
      FLASH_EL.textContent = '';
      smoothReady = false;          // 下次手回来重新起算平滑，别带着旧值
      hadHand = false;
    }
  }

  requestAnimationFrame(loop);
}

// ── 静态手势：保持 1 秒
function judgeStatic(feat, dt) {
  if (switching) return;    // 过关过场的那 900ms 里冻结进度，别让进度条抽一下

  if (isMatch(feat, currentGesture.finger)) {
    holdMs += dt;
    BAR_EL.style.width = Math.min(holdMs / HOLD_MS, 1) * 100 + '%';
    if (holdMs >= HOLD_MS && !passing) passStep();
  } else {
    // 手势不对：回落速度是上涨的两倍，做错了马上看得见
    holdMs = Math.max(0, holdMs - dt * 2);
    BAR_EL.style.width = Math.min(holdMs / HOLD_MS, 1) * 100 + '%';
    if (holdMs === 0 && FLASH_EL.textContent) showFlash('', true);
  }
}

// ── 动作词：把最近一两秒的轨迹交给 motion.js 算"做到几成"
// 挥手、拇指点头这两种，手型本身就是词的一部分（五指张开 / 只竖拇指），
// 所以要求手型大致对；上抬、下压这两种词义全在移动上，手怎么摆都行，
// 不再卡手型——不然"掌心朝下压"时手指一蜷就被判成没做。
//
// 另外要求"到位以后保持 300ms"（DWELL_MS）：
// 只按某一帧算，手一动就过；保持一下才像"真的把这个动作做出来了"。
function judgeMotion(feat, dt) {
  if (switching) return;

  const shapeMatters = currentGesture.motion === 'wave' || currentGesture.motion === 'nod';
  const shapeScore = scoreOf(feat, currentGesture.finger);
  const gateOk = !shapeMatters || shapeScore >= 55;

  const m = motionProgress(trace, currentGesture.motion);
  const reached = gateOk ? m.progress : 0;

  // 动作是连续做出来的，跟得太慢会来不及点亮，所以新值权重给到 0.4
  motionPct = motionPct * 0.6 + reached * 0.4;
  BAR_EL.style.width = Math.round(motionPct * 100) + '%';

  // 到位了才开始计"保持时间"，一掉下来就按 3 倍速扣回去
  if (reached >= 0.92) motionHold += dt;
  else motionHold = Math.max(0, motionHold - dt * 3);

  if (DEBUG) {
    debugEl.hidden = false;
    debugEl.textContent = '动作 ' + currentGesture.motion
      + ' · 完成度 ' + Math.round(m.progress * 100) + '%'
      + ' · 平滑后 ' + Math.round(motionPct * 100) + '%'
      + ' · 净位移 ' + (m.detail || 0).toFixed(2) + ' 掌宽'
      + (m.straight === undefined ? '' : ' · 直线 ' + m.straight.toFixed(2))
      + ' · 保持 ' + Math.round(motionHold) + 'ms'
      + (shapeMatters ? ' · 手型 ' + Math.round(shapeScore) : '');
  }

  if (motionHold >= DWELL_MS && !passing) passStep();
}

// 一轮过掉：亮提示、记对话、900ms 后切下一轮或结算
function passStep() {
  passing = true;
  showFlash('通过 ✓ ' + currentGesture.name, true);
  playPassSound();
  BAR_EL.style.width = '100%';     // 定格在满格上给人一点反馈

  // 记下这一轮问答，结算页要把整段对话回放出来
  const step = stepsOf(levelIndex)[wordIndex];
  transcript.push({ ask: step.ask, say: step.say });

  switching = true;                // 锁住，这 900ms 内不许再触发
  setTimeout(() => {
    switching = false;
    // 这一关还有问答就切下一轮，没有就结算这一关
    if (wordIndex + 1 < stepsOf(levelIndex).length) {
      setTarget(levelIndex, wordIndex + 1);
    } else {
      finishLevel();
    }
  }, 900);
}

function drawHand(points) {
  const W = canvas.width;
  const H = canvas.height;
  const px = p => (1 - p.x) * W;   // 左右翻转，跟镜像画面一致
  const py = p => p.y * H;

  ctx.lineWidth = 4;
  ctx.strokeStyle = '#7FE3B4';    // 跟 HUD 的绿保持一致
  ctx.beginPath();
  for (const [a, b] of CONNECTIONS) {
    ctx.moveTo(px(points[a]), py(points[a]));
    ctx.lineTo(px(points[b]), py(points[b]));
  }
  ctx.stroke();

  ctx.fillStyle = '#fff';
  for (const p of points) {
    ctx.beginPath();
    ctx.arc(px(p), py(p), 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

// 初始化失败统一走这里：文案都在 errorView 里翻译过
function onInitError(err) {
  clearSlowTimer();

  // 摄像头已经通了、挂在模型上，就别再让人去查摄像头
  const view = phase === 'model'
    ? { title: '识别模型加载失败', hint: '模型约 7MB，请检查网络后刷新本页。' }
    : errorView(err);

  statusEl.textContent = view.title;
  showErrorOverlay(view.title, view.hint);
  console.error('[指尖有声] 初始化失败：', err);   // 原始错误留在控制台，方便定位
}

// 起手先按 hash 决定显示哪一屏（没有 hash 会自动补成 #/welcome）
router();
window.addEventListener('load', router);
