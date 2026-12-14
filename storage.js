/**
 * 本地存储的唯一出口
 *
 * 全站只有这个文件碰 localStorage，别处一律调这里的函数。
 * 每个读写都包 try/catch：无痕模式会直接抛错、配额满了会抛错，
 * 存不进去顶多下次重来，绝不能让游戏崩掉。
 *
 * 键名沿用旧版，老用户的进度和静音设置不会丢。
 */

const KEYS = {
  progress: 'zhiyinyousheng.progress',
  profile: 'zhiyinyousheng.profile',
  muted: 'zhiyinyousheng.muted',
};

// ── 三个底层动作：读字符串、写字符串、读 JSON
function readRaw(key) {
  try {
    return localStorage.getItem(key);
  } catch (err) {
    return null;          // 被禁用 / 无痕模式
  }
}

function writeRaw(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    // 配额满或被禁用：这一次照常玩，只是下次打开记不住
  }
}

function readJSON(key) {
  const raw = readRaw(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (err) {
    return null;          // 存档被写坏了，当没存过
  }
}

// ── 学习档案：{ nickname, role }
/**
 * 读档案。没有、坏了、被手改过都返回 null，调用方自己决定用什么默认值。
 * @returns {{nickname: string, role: string} | null}
 */
export function loadProfile() {
  const saved = readJSON(KEYS.profile);
  if (!saved || typeof saved !== 'object') return null;

  const nickname = typeof saved.nickname === 'string' ? saved.nickname.slice(0, 12) : '';
  const role = typeof saved.role === 'string' && saved.role ? saved.role : '学习者';
  return { nickname, role };
}

/**
 * 存档案。昵称再截一次，防止别处塞进来超长字符串。
 * @param {{nickname: string, role: string}} profile
 */
export function saveProfile(profile) {
  const safe = {
    nickname: String((profile && profile.nickname) || '').slice(0, 12),
    role: String((profile && profile.role) || '学习者'),
  };
  writeRaw(KEYS.profile, JSON.stringify(safe));
}

// ── 关卡进度：{ unlocked, cleared }
/**
 * 读进度。
 * @param {number} maxUnlocked 最多几关，用来把越界的存档夹回来（levels.js 传进来）
 * @returns {{unlocked: number, cleared: Object}}
 */
export function loadProgress(maxUnlocked = 99) {
  const saved = readJSON(KEYS.progress);
  if (!saved || typeof saved !== 'object') return { unlocked: 1, cleared: {} };

  const unlocked = Math.min(Math.max(1, Number(saved.unlocked) || 1), maxUnlocked);
  const cleared = saved.cleared && typeof saved.cleared === 'object' ? saved.cleared : {};
  return { unlocked, cleared };
}

/**
 * 写进度。
 * @param {{unlocked: number, cleared: Object}} progress
 */
export function saveProgress(progress) {
  writeRaw(KEYS.progress, JSON.stringify(progress));
}

// ── 静音开关：存 '1' / '0'，比存 JSON 省事也更好手改
export function loadMuted() {
  return readRaw(KEYS.muted) === '1';
}

export function saveMuted(muted) {
  writeRaw(KEYS.muted, muted ? '1' : '0');
}
