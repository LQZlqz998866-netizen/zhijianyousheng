/**
 * 摄像头共享单例
 *
 * 档案页的"开始前检查"和游戏页的画面必须是同一条流。
 * 浏览器同一时间只允许一个页面上下文占用摄像头，各处各申请一次的话，
 * 第二次大概率直接 NotReadableError（手机上尤其明显，而且用户会以为是自己手机坏了）。
 * 所以全站只在这里申请一次，别处一律拿现成的。
 */

let stream = null;
let pending = null;          // 正在申请中的那一次，避免连点两下申请两次

/**
 * 拿一条活着的流；没有就申请一条。
 * 失败时把浏览器原始错误原样抛出去，errorView 里那套中文翻译才认得出来。
 * @returns {Promise<MediaStream>}
 */
export async function ensureStream() {
  if (stream && isLive(stream)) return stream;
  if (pending) return pending;

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const err = new Error('当前环境不支持 getUserMedia');
    err.name = 'InsecureContext';
    throw err;
  }

  pending = navigator.mediaDevices.getUserMedia({
    video: { width: 640, height: 480, facingMode: 'user' },
    audio: false,
  })
    .then((s) => {
      stream = s;
      pending = null;
      return s;
    })
    .catch((err) => {
      pending = null;
      throw err;
    });

  return pending;
}

/**
 * 把共享的那条流挂到某个 video 上并播放。
 * 同一条 MediaStream 可以同时挂在多个 video 上，这是安全的。
 * @param {HTMLVideoElement} videoEl
 */
export async function attachTo(videoEl) {
  const s = await ensureStream();
  if (videoEl.srcObject !== s) videoEl.srcObject = s;
  if (videoEl.paused) {
    try {
      await videoEl.play();
    } catch (err) {
      // 自动播放被策略挡一下不致命：muted + playsinline 已经尽力了，
      // 页面一有用户点击就会被放行
    }
  }
  return s;
}

export function hasStream() {
  return !!stream && isLive(stream);
}

/** 彻底关掉摄像头（目前没地方调用，留着给"结束学习"这类入口用） */
export function stopStream() {
  if (!stream) return;
  stream.getTracks().forEach((t) => t.stop());
  stream = null;
}

function isLive(s) {
  return s.getTracks().some((t) => t.readyState === 'live');
}
