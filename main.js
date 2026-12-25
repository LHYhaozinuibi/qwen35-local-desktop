// 千问 3.5 · 本地版 —— 独立桌面壳（Electron）
// 作用：用一个真正的桌面应用窗口承载“千问聊天.html”，不借助浏览器窗口；
//       同时通过 IPC 给页面里的“干活模式”提供受控的本地工具（工作区读写 + PowerShell）。
const { app, BrowserWindow, Menu, shell, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const APP_TITLE = '千问 3.5 · 本地版';
const HTML_FILE = 'D:\\豆包产物\\本地千问\\千问聊天.html';
const PRELOAD_FILE = path.join(__dirname, 'preload.js');
const ICON_FILE = 'D:\\豆包产物\\本地千问\\图标\\qwen.ico';
const USER_DATA = 'D:\\AI\\Qwen\\desktop\\app-data';   // 历史记录等放在 D 盘，不占 C 盘
const WORKSPACE = 'D:\\豆包产物\\千问工作区';            // 干活模式的文件工作区（只允许在这里读写文件）
const HISTORY_DIR = 'D:\\豆包产物\\本地千问\\历史对话';   // 历史对话文件夹：每段对话一个 JSON 文件，关掉应用也不丢

app.setName(APP_TITLE);
app.setAppUserModelId('com.qwen.local.desktop');
app.setPath('userData', USER_DATA);

/* ---------- 干活模式：本地工具（IPC） ---------- */
function ensureWorkspace() {
  fs.mkdirSync(WORKSPACE, { recursive: true });
  return WORKSPACE;
}
// 把用户/模型给的路径限制在工作区内，防止 ../ 或绝对路径跑到别处
function resolveInWorkspace(p) {
  const root = ensureWorkspace();
  const raw = String(p == null ? '.' : p).trim() || '.';
  const target = path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(root, raw);
  const rel = path.relative(root, target);
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
    throw new Error('路径超出工作区范围，只允许访问 ' + root + ' 里的文件');
  }
  return target;
}
function truncateText(s, max) {
  s = String(s == null ? '' : s);
  return s.length > max ? s.slice(0, max) + '\n…（内容过长，已截断）' : s;
}

ipcMain.handle('agent:workspace', () => ensureWorkspace());

ipcMain.handle('agent:list', (ev, dir) => {
  try {
    const target = resolveInWorkspace(dir || '.');
    const st = fs.statSync(target);
    if (!st.isDirectory()) return { ok: false, error: '不是文件夹：' + dir };
    const entries = fs.readdirSync(target, { withFileTypes: true }).slice(0, 200).map(d => {
      let extra = '';
      try {
        const s = fs.statSync(path.join(target, d.name));
        extra = d.isDirectory() ? '/' : '  (' + (s.size < 1024 ? s.size + ' 字节' : (s.size / 1024).toFixed(1) + ' KB') + ')';
      } catch (e) {}
      return d.name + extra;
    });
    return { ok: true, text: entries.length ? entries.join('\n') : '（空文件夹）' };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('agent:read', (ev, p) => {
  try {
    const target = resolveInWorkspace(p);
    const st = fs.statSync(target);
    if (!st.isFile()) return { ok: false, error: '不是文件：' + p };
    if (st.size > 1024 * 1024) return { ok: false, error: '文件太大（超过 1 MB），暂不读取' };
    return { ok: true, text: truncateText(fs.readFileSync(target, 'utf8'), 12000) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('agent:write', (ev, p, content) => {
  try {
    const target = resolveInWorkspace(p);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, String(content == null ? '' : content), 'utf8');
    const rel = path.relative(ensureWorkspace(), target);
    return { ok: true, text: '已写入 ' + rel + '（' + Buffer.byteLength(String(content), 'utf8') + ' 字节）' };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

/* ---------- 紧急停止：终止正在执行的 PowerShell ---------- */
let runSeq = 0;
const activeRuns = new Map(); // id -> { child, stop }

function killTree(pid) {
  return new Promise(resolve => {
    if (!pid) return resolve();
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve());
  });
}

ipcMain.handle('agent:kill', async () => {
  let killed = 0;
  for (const [, entry] of activeRuns) {
    try {
      entry.stopped = true;
      if (entry.child && entry.child.pid) {
        killed++;
        await killTree(entry.child.pid);
      }
      entry.finish({ ok: false, code: -1, output: '已被紧急停止' });
    } catch (e) {}
  }
  activeRuns.clear();
  return { ok: true, killed };
});

// PowerShell：页面里会先弹卡片让用户点“允许执行”，这里再执行；工作目录固定为工作区
ipcMain.handle('agent:run', (ev, command) => {
  return new Promise(resolve => {
    const cmd = String(command == null ? '' : command);
    if (!cmd.trim()) return resolve({ ok: false, code: -1, output: '命令为空' });
    let cwd = ensureWorkspace();
    // 强制 PowerShell 以 UTF-8 输出，避免中文在 GBK 代码页下变乱码
    const wrapped = '$OutputEncoding = [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)\n' + cmd;
    const id = ++runSeq;
    const entry = { child: null, stopped: false, finish: null };
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      activeRuns.delete(id);
      resolve(result);
    };
    entry.finish = finish;
    activeRuns.set(id, entry);
    let child;
    try {
      child = execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', wrapped], {
        cwd, timeout: 30000, maxBuffer: 2 * 1024 * 1024, windowsHide: true, encoding: 'utf8'
      }, (err, stdout, stderr) => {
        if (entry.stopped) return finish({ ok: false, code: -1, output: '已被紧急停止' });
        let out = String(stdout || '');
        if (stderr && String(stderr).trim()) out += (out ? '\n' : '') + '[stderr]\n' + String(stderr);
        if (err && err.killed) out += '\n[命令超时（30 秒）已被终止]';
        out = out.trim() || '（命令没有输出）';
        finish({ ok: !err, code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, output: truncateText(out, 4000) });
      });
      entry.child = child;
    } catch (e) {
      finish({ ok: false, code: -1, output: '无法启动 PowerShell：' + e.message });
    }
  });
});

/* ---------- 历史对话：存到文件夹（关掉应用、重开都还在） ---------- */
function safeFileNamePart(s, max) {
  let t = String(s == null ? '' : s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '');
  if (!t) t = '新对话';
  if (t.length > max) t = t.slice(0, max);
  return t;
}
function chatDateStr(ts) {
  const d = new Date(+ts || Date.now());
  const p = n => (n < 10 ? '0' : '') + n;
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function chatFileName(chat) {
  const idPart = safeFileNamePart(chat.id, 40).replace(/ /g, '_');
  return chatDateStr(chat.createdAt) + '_' + safeFileNamePart(chat.title, 24) + '_' + idPart + '.json';
}
function writeFileAtomic(file, text) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

ipcMain.handle('history:load', () => {
  try {
    fs.mkdirSync(HISTORY_DIR, { recursive: true });
    const chats = [];
    for (const name of fs.readdirSync(HISTORY_DIR)) {
      if (!name.toLowerCase().endsWith('.json') || name.startsWith('_')) continue;
      try {
        const data = JSON.parse(fs.readFileSync(path.join(HISTORY_DIR, name), 'utf8'));
        if (data && typeof data.id === 'string' && Array.isArray(data.messages)) {
          chats.push({ id: data.id, title: String(data.title || '新对话'), createdAt: +data.createdAt || Date.now(), updatedAt: +data.updatedAt || +data.createdAt || Date.now(), messages: data.messages });
        }
      } catch (e) {}
    }
    let activeId = null;
    try {
      const st = JSON.parse(fs.readFileSync(path.join(HISTORY_DIR, '_state.json'), 'utf8'));
      if (st && typeof st.activeId === 'string') activeId = st.activeId;
    } catch (e) {}
    return { ok: true, chats, activeId };
  } catch (e) {
    return { ok: false, error: e.message, chats: [], activeId: null };
  }
});

ipcMain.handle('history:save', (ev, payload) => {
  try {
    fs.mkdirSync(HISTORY_DIR, { recursive: true });
    const list = payload && Array.isArray(payload.chats) ? payload.chats : [];
    const keep = new Set(['_state.json']);
    for (const c of list) {
      if (!c || typeof c.id !== 'string') continue;
      const name = chatFileName(c);
      keep.add(name);
      const body = { id: c.id, title: c.title || '新对话', createdAt: c.createdAt, updatedAt: c.updatedAt, messages: c.messages || [] };
      writeFileAtomic(path.join(HISTORY_DIR, name), JSON.stringify(body, null, 2));
    }
    writeFileAtomic(path.join(HISTORY_DIR, '_state.json'), JSON.stringify({ activeId: (payload && payload.activeId) || null }, null, 2));
    // 清掉已删除或已改名的旧文件
    for (const name of fs.readdirSync(HISTORY_DIR)) {
      if (!name.toLowerCase().endsWith('.json') || keep.has(name)) continue;
      try { fs.unlinkSync(path.join(HISTORY_DIR, name)); } catch (e) {}
    }
    return { ok: true, count: list.length };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('history:openDir', () => {
  try {
    fs.mkdirSync(HISTORY_DIR, { recursive: true });
    shell.openPath(HISTORY_DIR);
    return { ok: true, dir: HISTORY_DIR };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// 只允许开一个窗口：再次双击时把已有窗口提到前面
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;

  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });

  function createWindow() {
    Menu.setApplicationMenu(null);
    win = new BrowserWindow({
      width: 1240,
      height: 880,
      minWidth: 860,
      minHeight: 600,
      title: APP_TITLE,
      icon: fs.existsSync(ICON_FILE) ? ICON_FILE : undefined,
      backgroundColor: '#eef6ff',
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        preload: PRELOAD_FILE
      }
    });

    win.once('ready-to-show', () => {
      win.setTitle(APP_TITLE);
      win.show();
      // 从桌面双击启动时确保窗口弹到最前面
      win.setAlwaysOnTop(true);
      win.setAlwaysOnTop(false);
      win.focus();
    });

    win.loadFile(HTML_FILE);

    // 页面里的外链一律交给系统默认浏览器，应用窗口只留在聊天页面
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (e, url) => {
      if (!url.startsWith('file://')) {
        e.preventDefault();
        if (/^https?:\/\//i.test(url)) shell.openExternal(url);
      }
    });

    win.on('closed', () => { win = null; });
  }

  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}