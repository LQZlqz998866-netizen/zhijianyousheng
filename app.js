import { FilesetResolver, HandLandmarker } from "https://fastly.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
import { handFeatures, FINGERS } from './features.js';
import { scoreOf, isMatch, TOLERANCE } from './match.js';
import { LEVELS, loadProgress, saveProgress } from './levels.js';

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
const finishEl = document.getElementById('finish');

// ── 过关判定：手势要稳住 1 秒才算过
const HOLD_MS = 1000;                   // 需要稳定保持多久
const BAR_EL = document.querySelector('#holdbar em');
const FLASH_EL = document.getElementById('flash');

let holdMs = 0;          // 已稳定保持的毫秒
let lastFrameTs = 0;     // 上一帧时间戳，用来算帧间隔
let passing = false;     // 已经过关，防止重复触发
let switching = false;   // 正在切关的短暂锁定

// 进度和过关标记一起清掉
function resetHold() {
  holdMs = 0;
  BAR_EL.style.width = '0%';
  passing = false;
}

// 顶部提示条：ok 决定颜色
function showFlash(text, ok) {
  FLASH_EL.textContent = text;
  FLASH_EL.style.color = ok ? '#9fe6b8' : '#ff8a8a';
}

// ── 静音开关：状态存在本地，播放前先看它
const MUTE_KEY = 'zhiyinyousheng.muted';
const muteBtn = document.getElementById('btn-mute');
let muted = readMuted();

function readMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch (err) {
    return false;        // 无痕模式读不了，就默认开着声音
  }
}

function writeMuted(value) {
  try {
    localStorage.setItem(MUTE_KEY, value ? '1' : '0');
  } catch (err) {
    // 存不了也没关系，这一次页面内照样生效
  }
}

function paintMute() {
  muteBtn.textContent = muted ? '🔇' : '🔊';
  muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
}

paintMute();

muteBtn.addEventListener('click', () => {
  muted = !muted;
  writeMuted(muted);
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

// 顶部关卡条：关名 + 本关每个词一个小圆点
function refreshLevelUI() {
  const level = LEVELS[levelIndex];
  levelTitleEl.textContent = level.title;

  levelDotsEl.innerHTML = '';                 // 每关词数不同，整体重建最省事
  level.gestures.forEach((g, i) => {
    const dot = document.createElement('span');
    if (i < wordIndex) dot.classList.add('done');   // 这一关里已经过的词
    if (i === wordIndex) dot.classList.add('now');  // 正在比的那个
    levelDotsEl.appendChild(dot);
  });
}

// 切到第 level 关的第 wordIdx 个词：刷新显示，分数/进度/提示一起归零
function setTarget(level, wordIdx) {
  levelIndex = level;
  wordIndex = wordIdx;
  currentGesture = LEVELS[levelIndex].gestures[wordIndex];

  taskNameEl.textContent = '比出：' + currentGesture.name;
  refreshLevelUI();

  scoreSmooth = 0;
  scoreEl.textContent = '0%';
  resetHold();
  FLASH_EL.textContent = '';
}

// 本关的词全过了：记进度、弹浮层
function finishLevel() {
  const level = LEVELS[levelIndex];
  progress.cleared[level.id] = true;
  progress.unlocked = Math.max(progress.unlocked, Math.min(levelIndex + 2, LEVELS.length));
  saveProgress(progress);
  refreshLevelUI();                           // 让这一关的圆点全部变绿

  const isLast = levelIndex === LEVELS.length - 1;
  document.getElementById('finish-title').textContent = isLast ? '全部通关' : '本关通过';
  document.getElementById('finish-sub').textContent = isLast
    ? '三关全部通过，可以去练更接近真实手语的表达了'
    : '已解锁下一关：' + LEVELS[levelIndex + 1].title;
  document.getElementById('btn-restart').textContent = isLast ? '再来一次' : '进入下一关';
  finishEl.hidden = false;
}

setTarget(levelIndex, 0);

// 浮层按钮：有下一关就进下一关，最后一关点"再来一次"回第一关
document.getElementById('btn-restart').addEventListener('click', () => {
  finishEl.hidden = true;
  levelIndex = levelIndex + 1 < LEVELS.length ? levelIndex + 1 : 0;
  wordIndex = 0;
  progress = loadProgress();                  // 以存档为准，别把内存里的旧状态带进来
  setTarget(levelIndex, 0);
});

// 按空格在当前关内循环试下一个词
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space') return;
  e.preventDefault();            // 空格默认会滚页面，拦掉
  if (switching) return;         // 过关过场中不响应，否则会一下子跳过两关
  if (!finishEl.hidden) return;  // 浮层开着的时候，别在背后偷偷换词
  // 借这次用户动作把音频解锁，否则第一次通过可能没声音
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  const count = LEVELS[levelIndex].gestures.length;
  setTarget(levelIndex, (wordIndex + 1) % count);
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

async function init() {
  startSlowTimer();

  // 非安全上下文（比如手机用 http 访问电脑 IP）根本没有 mediaDevices
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const err = new Error('当前环境不支持 getUserMedia');
    err.name = 'InsecureContext';
    throw err;
  }

  setOverlay('正在打开摄像头…');
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: 640, height: 480, facingMode: 'user' },
    audio: false
  });
  video.srcObject = stream;
  await video.play();

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;

  phase = 'model';
  statusEl.textContent = '正在加载手部识别模型…';
  setOverlay('正在加载识别模型（首次约 7MB）…');

  const vision = await FilesetResolver.forVisionTasks(
    'https://fastly.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
  );

  landmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: './assets/hand_landmarker.task',
      delegate: 'GPU'
    },
    runningMode: 'VIDEO',
    numHands: 1
  });

  phase = 'ready';
  clearSlowTimer();
  statusEl.textContent = '模型已就绪，把手举到镜头前 ✅';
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

  // now 必须严格递增：同一毫秒送两帧给 MediaPipe 会报 timestamp mismatch
  if (video.readyState >= 2 && now > lastTs) {
    lastTs = now;

    const res = landmarker.detectForVideo(video, now);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const hand = res.landmarks && res.landmarks[0];
    if (hand) {
      drawHand(hand);

      const features = handFeatures(hand);
      const current = Array.from(features.values);   // 拷一份，values 是复用缓冲
      window.__features = current;                   // 控制台可实时看这 5 个数

      const feat = smoothFeatures(current);          // 平滑后的值，判定都拿它算

      // 跟当前目标比对打分：0.8 旧 + 0.2 新，把抖动抹平
      const instant = scoreOf(feat, currentGesture.finger);
      scoreSmooth = scoreSmooth * 0.8 + instant * 0.2;
      scoreEl.textContent = Math.round(scoreSmooth) + '%';

      // ── 稳住 1 秒才算过
      if (switching) {
        // 过关过场的那 900ms 里冻结进度，别让进度条抽一下
      } else if (isMatch(feat, currentGesture.finger)) {
        holdMs += dt;
        BAR_EL.style.width = Math.min(holdMs / HOLD_MS, 1) * 100 + '%';

        if (holdMs >= HOLD_MS && !passing) {
          passing = true;
          showFlash('通过 ✅ ' + currentGesture.name, true);
          playPassSound();
          BAR_EL.style.width = '100%';     // 定格在满格上给人一点反馈
          switching = true;                // 锁住，这 900ms 内不许再触发
          setTimeout(() => {
            switching = false;
            // 本关还有词就切下一个，没有就结算这一关
            if (wordIndex + 1 < LEVELS[levelIndex].gestures.length) {
              setTarget(levelIndex, wordIndex + 1);
            } else {
              finishLevel();
            }
          }, 900);
        }
      } else {
        // 手势不对：回落速度是上涨的两倍，做错了马上看得见
        holdMs = Math.max(0, holdMs - dt * 2);
        BAR_EL.style.width = Math.min(holdMs / HOLD_MS, 1) * 100 + '%';
        if (holdMs === 0 && FLASH_EL.textContent) showFlash('', true);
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

function drawHand(points) {
  const W = canvas.width;
  const H = canvas.height;
  const px = p => (1 - p.x) * W;   // 左右翻转，跟镜像画面一致
  const py = p => p.y * H;

  ctx.lineWidth = 4;
  ctx.strokeStyle = '#4be1a0';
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

init().catch((err) => {
  clearSlowTimer();

  // 摄像头已经通了、挂在模型上，就别再让人去查摄像头
  const view = phase === 'model'
    ? { title: '识别模型加载失败', hint: '模型约 7MB，请检查网络后刷新本页。' }
    : errorView(err);

  statusEl.textContent = view.title;
  showErrorOverlay(view.title, view.hint);
  console.error('[指尖有声] 初始化失败：', err);   // 原始错误留在控制台，方便定位
});
