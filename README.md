# 本地千问 3.5 · 桌面版（qwen35-local-desktop）

> 配套视频：《我用豆包本地部署了一个千问，它还自己搭了个软件》
> 抖音号「一枚鼠包（AI代理）」 / B 站「一枚鼠包_AI代理」

我只对豆包说了一句话，它就把通义千问 Qwen3.5 本地部署在我的笔记本上，还顺手搭了一个能聊天、有历史侧边栏、能「干活」、有紧急停止按钮的蓝色小应用，并且接进了 WorkBuddy 的模型选择器。

这个仓库就是那一整套东西的「说明书 + 源码 + 配置样例」，照着做，你也能在自己电脑上装一套。

![封面](封面.png)

---

## 一、装好之后长什么样

- **两种用法**
  1. 双击桌面「千问·本地版」→ 弹出独立桌面窗口（不是浏览器）→ 等 5～20 秒「已就绪 · 本地运行中」就能聊；
  2. 打开 WorkBuddy → 模型选择器里选「千问 3.5 本地版（Qwen3.5-4B）」→ 直接用。
- **桌面小应用自带的东西**
  - 流式打字回复、Markdown 排版、深度思考开关（默认关）、复制 / 重新生成；
  - **左侧历史对话侧边栏**：自动按首句起标题、切换、重命名、删除，收起 / 展开（`Ctrl+B`）；
  - **历史对话存文件夹**：每段对话一个 JSON，关掉应用、重开都还在，侧边栏底部「打开文件夹」一键直达；
  - **干活模式**：读文件 / 写文件 / 列目录 全部锁在 `D:\豆包产物\千问工作区` 里；跑 PowerShell 命令会先弹一张卡片，你点「允许执行」它才跑；
  - **🛑 紧急停止按钮**（红色，右上角，`Ctrl+Shift+X`）：掐断正在生成的回答，或者连同正在跑的 PowerShell 子进程一起结束；
  - 蓝色 / 浅蓝色配色。
- **完全本地**：服务只监听 `127.0.0.1:11434`，断网也能聊，数据不出本机。

---

## 二、先说清楚：实测环境和边界

免得你装到一半想骂人，先把丑话说前头：

| 项目 | 我这台机器的实际情况 |
|---|---|
| 系统 | Windows x64，**只有 Intel 核显**，没有独立显卡 |
| 内存 | **16 GB**（4B 模型加载后大概占 4.4 GB） |
| 推理引擎 | llama.cpp b10537 的 Vulkan 核显加速版（`llama-server.exe`） |
| 模型 | Qwen3.5-4B，Q4_K_M 量化，约 2.6 GB；另备 2B 轻快版，约 1.2 GB |
| 速度 | 4B 标准版约 **5 字/秒**；2B 轻快版约 **10 字/秒** |
| WorkBuddy 接入 | 第一句话（约 1.2 万 token 的系统提示词）核显要算 **6 分 02 秒**，之后正常打字；同一会话后续有缓存会快些 |

**没验证过的部分（请当「按这套思路可以跑」，不是「官方包」）：**

- 只在我这一台电脑上跑通过，**没有在别的电脑上装过第二遍**；
- 仓库里的脚本路径是按我这台机器写死的（`D:\AI\Qwen` 和 `D:\豆包产物\本地千问`），换路径要自己改，清单见第五节；
- Electron 运行时（约 300 MB）、llama.cpp、模型文件**都不在仓库里**，要自己下载，链接见第三节；
- 4B 模型能力有限：它是「能干小活的打工人，不是架构师」。建个文件、写段代码、查个信息、跑个简单命令没问题；复杂工程还是交给云端大模型。

---

## 三、你需要准备什么（3 个下载）

1. **推理引擎：llama.cpp 的 Windows Vulkan 版**
   去 <https://github.com/ggml-org/llama.cpp/releases> 找最新的 `llama-bXXXXX-bin-win-vulkan-x64.zip`（我这边用的是 b10537），解压后把压缩包里的文件**全部**放进 `D:\AI\Qwen\engine\`，确认里面有 `llama-server.exe` 和一堆 `.dll`。
   > 有 NVIDIA 独显想更快：`llama-server --list-devices` 看一眼；这个包的参数（`-ngl 99`）用 Vulkan 版对 N 卡也有效。

2. **模型文件（GGUF）**
   - 标准版：HuggingFace 上的 `unsloth/Qwen3.5-4B-GGUF`（<https://huggingface.co/unsloth/Qwen3.5-4B-GGUF>）里下载 **`Qwen3.5-4B-Q4_K_M.gguf`**（约 2.6 GB）→ 放到 `D:\AI\Qwen\models\`。
   - 轻快版（可选）：搜 `Qwen3.5-2B-GGUF`，下载 **`Qwen3.5-2B-Q4_K_M.gguf`**（约 1.2 GB）→ 同样放 `D:\AI\Qwen\models\`。没有 2B 也能用 4B，只是没得降级。
   - 国内下载慢：可以试试把链接里的 `huggingface.co` 换成 `hf-mirror.com` 镜像（常见做法，不行就换网络或找别的 GGUF 源）。**文件名要和上面一致**，脚本是按文件名找模型的。

3. **桌面外壳的 Electron 运行时（可选，不装也能用）**
   要让窗口是「自己的窗口、自己的图标、没有地址栏」，并且**干活模式**可用（干活模式依赖桌面外壳提供的本地能力），需要一个 Electron 运行时：
   - 去 <https://github.com/electron/electron/releases> 下载 Windows x64 版 zip（我这边是 Electron 45，约 300 MB，文件名形如 `electron-v45.x.x-win32-x64.zip`）；
   - 解压到 `D:\AI\Qwen\desktop\QwenLocal\`，把里面的 `electron.exe` 改名成 `QwenLocal.exe`；
   - 不装这一步：`start.ps1` 会兜底用 Edge 的「应用模式」打开聊天页面——能聊、有侧边栏和历史，但窗口是 Edge 的，并且「干活模式」用不了。

---

## 四、安装：照着做

### 第 1 步：摆好目录

```
D:\AI\Qwen\
├─ engine\                  ← llama.cpp 解压出来的文件（含 llama-server.exe）
├─ models\
│   ├─ Qwen3.5-4B-Q4_K_M.gguf
│   └─ Qwen3.5-2B-Q4_K_M.gguf   （可选）
├─ logs\                    ← 运行日志，脚本会自动创建
└─ desktop\QwenLocal\       ← Electron 运行时（可选）
```

### 第 2 步：把仓库里的程序文件放到 `D:\豆包产物\本地千问\`

为了让没装 git 的人也能直接在网页上一个个传，**仓库文件全平铺在根目录**，没有子文件夹。下载仓库（绿色 `Code` → `Download ZIP`）解压后，把下面这些文件按对应位置摆好（路径写死在脚本里，别改位置）：

```
D:\豆包产物\本地千问\
├─ 千问聊天.html            ← 聊天界面本体（单文件，无外链，离线可用）
├─ start.ps1                ← 一键启动脚本（4B 标准版；-Model 2b 切轻快版）
├─ 启动千问.vbs              ← 静默启动器（桌面图标指向它）
├─ 启动千问-轻快版.vbs
├─ 停止千问.cmd
├─ 桌面版\                  ← 把仓库里的 main.js、preload.js、package.json 放进这个子文件夹
│   ├─ main.js              ← Electron 主进程：窗口 + 干活模式的本地工具 + 历史文件夹读写
│   ├─ preload.js
│   └─ package.json
└─ 图标\                    ← 把仓库里的 qwen.ico、qwen-256.png 放进这个子文件夹
    └─ qwen.ico
```

（`README.md`、`使用说明.md`、`封面.png`、`qwen3.5-workbuddy-entry.json` 是说明和配置样例，放哪都行。）

> `start.ps1` 里含中文注释，保存时要用 **带 BOM 的 UTF-8**；两个 `.vbs` 是**纯英文 ASCII 文件**（中文路径用 `ChrW()` 拼出来）——Windows 脚本宿主不认 UTF-8 的 `.vbs`，写成中文会弹「缺少对象: 'sh'」（我在视频里翻的这个车就是它）。你下载后别用记事本给它加中文，保持原样即可。

### 第 3 步：启动

- 双击 `D:\豆包产物\本地千问\启动千问.vbs`（想放桌面就右键 → 发送到 → 桌面快捷方式），等 5～20 秒窗口弹出；
- 或者直接跑：`powershell -NoProfile -ExecutionPolicy Bypass -File "D:\豆包产物\本地千问\start.ps1"`；
- 轻快版：`... -File start.ps1 -Model 2b`，或双击 `启动千问-轻快版.vbs`。

### 第 4 步：确认服务活着

浏览器打开 <http://127.0.0.1:11434/health>，看到 `{"status":"ok"}` 就对了；看模型列表：<http://127.0.0.1:11434/v1/models>。出问题先看 `D:\AI\Qwen\logs\server.err.log`。

### 第 5 步：接进 WorkBuddy（见第六节）

---

## 五、不想放 D 盘？改这几处

脚本里写死了路径，换位置时把下面这些一起改：

| 文件 | 要改什么 |
|---|---|
| `start.ps1` | `$root`（`D:\AI\Qwen`）、`$html`（`千问聊天.html`）、`$appExe`（`QwenLocal.exe`）、`$appDir`（`桌面版` 目录），以及弹窗提示里的日志路径文字 |
| `桌面版\main.js` 第 10～15 行 | `HTML_FILE`、`ICON_FILE`、`USER_DATA`、`WORKSPACE`、`HISTORY_DIR` |
| `启动千问.vbs` / `启动千问-轻快版.vbs` | 里面的 `p = "D:\" & ChrW(...) & ... & "\start.ps1"` 一行是用 `ChrW()` 拼出来的路径（`&H8C46 &H5305 &H4EA7 &H7269` = 豆包产物，`&H672C &H5730 &H5343 &H95EE` = 本地千问），对着换码点就行；嫌麻烦也可以把整行改成普通字符串，但要以 UTF-16LE 另存 |
| `千问聊天.html` | 服务地址 `127.0.0.1:11434`；改端口的话这里也要跟着改 |

`D:\豆包产物\千问工作区`（干活模式的工作区）和 `D:\豆包产物\本地千问\历史对话`（历史对话文件夹）不存在时脚本 / 应用会自动创建。

---

## 六、接进 WorkBuddy

1. 先双击启动本地千问（服务开着就行，窗口可以最小化）。
2. 打开 WorkBuddy 的模型配置文件 `C:\Users\<你的用户名>\.workbuddy\models.json`（我这边是 `C:\Users\李\.workbuddy\models.json`；**改之前先把原文件备份一份**），把仓库里 `qwen3.5-workbuddy-entry.json` 里的这一条合并进数组里：

   ```json
   {
     "id": "qwen3.5",
     "name": "千问 3.5 本地版（Qwen3.5-4B）",
     "vendor": "Ollama",
     "url": "http://127.0.0.1:11434/v1/chat/completions",
     "supportsToolCall": true,
     "supportsImages": false,
     "supportsReasoning": false,
     "maxInputTokens": 28672,
     "maxOutputTokens": 4096,
     "tags": ["custom"]
   }
   ```

3. 保存即可，WorkBuddy 会热加载，不用重启。输入框下方的模型选择器里就会出现「千问 3.5 本地版（Qwen3.5-4B）」。
4. 注意：
   - **第一句话要等**：WorkBuddy 每条消息自带约 1.2 万 token 的系统提示词和工具说明，核显算完要 3～5 分钟（实测 6 分 02 秒）才出第一个字，别急着关窗口，也别这时重启服务；
   - 上下文必须给到 **32768**（`--parallel 1`）：8192 装不下，会直接回你「网络连接失败」；
   - `supportsToolCall: true` 只是「能尝试调工具」：WorkBuddy 一次塞给它 20 多个工具，4B 选得准不准另说，**先拿「读个文件、列个目录」这种小任务试水**，别指望它做大工程；
   - **别开「完全访问」权限**：小模型可能把你的话理解歪，而完全访问模式下它动手前不会再问你。

---

## 七、平时怎么用（速查）

| 想干什么 | 怎么做 |
|---|---|
| 启动标准版（4B，聪明点、慢） | 双击 `启动千问.vbs`（桌面「千问·本地版」） |
| 启动轻快版（2B，快一倍、略笨） | 双击 `启动千问-轻快版.vbs` |
| 停止服务、释放内存 | 双击 `停止千问.cmd` |
| 只开服务不弹窗口（给 WorkBuddy 用） | `start.ps1 -NoBrowser` |
| 查服务是否正常 | 浏览器打开 `http://127.0.0.1:11434/health` |
| 急停 | 应用右上角红色「🛑 紧急停止」或 `Ctrl+Shift+X` |
| 让千问动手（读写文件、跑命令） | 输入框上方打开「干活模式」，大白话说需求；文件都在 `D:\豆包产物\千问工作区`；命令要你点「允许执行」 |
| 备份聊天记录 | 整个复制 `D:\豆包产物\本地千问\历史对话\` 文件夹 |
| 看模型自己怎么解释用法 | 看仓库根目录的 [使用说明.md](使用说明.md)（完整版，含目录、接口、FAQ） |

**本地 API（OpenAI 兼容，接任何客户端都行）**

- 地址：`http://127.0.0.1:11434/v1/chat/completions`
- 模型名：`qwen3.5`（4B）/ `qwen3.5-2b`（2B），API Key 随便填或不填
- 上下文：`-c 32768 --parallel 1`
- 默认关深度思考（环境变量 `LLAMA_ARG_CHAT_TEMPLATE_KWARGS={"enable_thinking":false}`）；请求里带 `"chat_template_kwargs":{"enable_thinking":true}` 可以单次打开
- 不用脚本、手动起引擎大概长这样：

  ```powershell
  $env:LLAMA_ARG_CHAT_TEMPLATE_KWARGS = '{"enable_thinking":false}'
  & "D:\AI\Qwen\engine\llama-server.exe" -m "D:\AI\Qwen\models\Qwen3.5-4B-Q4_K_M.gguf" --alias qwen3.5 `
    --host 127.0.0.1 --port 11434 -c 32768 --parallel 1 -ngl 99 --no-webui --reasoning-budget -1
  ```

---

## 八、我是怎么让 AI 搭出来的：全部需求清单（原话）

视频里只挑了重点，这里把我当初对豆包提的**每一条要求**按顺序列全。想自己复现的话，把这些原话依次发给你的 AI 助手（能读写文件、执行命令的那种）就行：

| # | 我的原话 | 最后落地成了什么 |
|---|---|---|
| 1 | 「帮我本地部署一个千问，并且告诉我我该如何最简单的操作。你可以最后整出来一个小软件、小应用，让我直接用它调用，或者是把它直接接你这个豆包里面，接哪都行，我更希望是接 workbuddy 里面。」 | llama.cpp + Qwen3.5-4B 量化模型，服务开在 `127.0.0.1:11434`，软件和模型全放 D 盘；给了独立小应用 + WorkBuddy 自定义模型两条路 + 一份《使用说明》 |
| 2 | 「双击打开的是 Edge 浏览器。」 | 套了一层 Electron 桌面外壳：自己的窗口、自己的图标、没有地址栏；单窗口，再双击是把已有窗口提到前面 |
| 3 | 「能不能给这个建一个侧边栏？显示历史对话？」 | 左侧历史对话侧边栏：自动按首句起标题（标时间、提问条数）、切换、重命名、删除、收起 / 展开 |
| 4 | 「我想让他干活」 | 「干活模式」：列目录 / 读文件 / 写文件锁在 `千问工作区`；`run_powershell` 先弹卡片让你点「允许执行」，最长 30 秒、最多连环 6 步、强制 UTF-8 输出、明显复读自动掐断；WorkBuddy 那边同时打开 `supportsToolCall` |
| 5 | 「再加一个紧急停止的按钮，而且我把这个关掉以后，它之前的对话全清空了，你可以把历史对话保存到一个文件夹中，下次调用的时候还能看到。而且这个颜色太丑了，我喜欢蓝蓝色、浅蓝色。」 | ① 红色急停按钮 `Ctrl+Shift+X`：掐回答、取消待确认的命令卡片、`taskkill /T /F` 连子进程一起结束；② 历史对话改成每段一个 JSON 存 `历史对话\` 文件夹，关掉重开还在，旧的缓存对话也迁进去了；③ 配色从紫改成蓝 / 浅蓝 |
| 6 | 「打不开了」（后来电脑内存被占满，4B 加载失败） | `start.ps1` 升级 v2：单实例锁、加载失败立刻放弃不再空等、自动降级 4B 标准 → 4B 压缩缓存 → 2B 核显 → 2B 纯 CPU，并弹中文说明 |

**顺手填的坑（视频里那两次翻车）：**

- 双击弹 `Windows Script Host：缺少对象 'sh'` → `.vbs` 启动器编码问题（WSH 不认 UTF-8 的 `.vbs`）：改成 UTF-16LE，或者像仓库里这样写成纯 ASCII、用 `ChrW()` 拼中文路径；
- WorkBuddy 里「网络连接失败」→ 上下文 8192 装不下 1.2 万 token 的提示词，`-c` 改成 **32768**、`--parallel 1`。

**给 AI 的复现提示词模板（照抄即可）：**

> 帮我在 Windows 本地部署一个 Qwen3.5（llama.cpp + llama-server，OpenAI 兼容接口 127.0.0.1:11434，模型放 D 盘），然后用 Electron 给它做一个桌面小应用：左侧历史对话侧边栏（自动起标题、切换、重命名、删除），历史对话每段存成一个 JSON 文件保存在文件夹里；加一个「干活模式」，读写文件只允许在指定工作区，执行 PowerShell 前必须先问我同不同意；右上角加一个紧急停止按钮（能连同子进程一起结束）；配色用蓝色 / 浅蓝色。最后把它接进 WorkBuddy 的自定义模型（上下文至少 32768，支持工具调用）。

---

## 九、常见翻车对照表

| 症状 | 原因 / 解决 |
|---|---|
| 双击图标弹「缺少对象: 'sh'」 | `.vbs` 里混进了中文且被存成了 UTF-8。仓库里的 `.vbs` 是纯 ASCII（路径用 `ChrW()` 拼），保持原样别动就行 |
| 双击弹出的是 Edge | Electron 运行时没装好或被删，走了兜底；把 `D:\AI\Qwen\desktop\QwenLocal\` 恢复回来 |
| 一直「连接本地服务中…」/ 空白 | 模型还在加载，等十几秒；或看 `D:\AI\Qwen\logs\server.err.log` |
| 弹窗「模型加载失败，可用内存不够」 | 内存 / 核显共享显存被别的程序占了：关掉几个大户再双击图标；v2 脚本会自动降级到 2B |
| WorkBuddy 回复「网络连接失败」 | 服务没开，或上下文没给够（要 32768）；先双击图标把服务拉起来 |
| WorkBuddy 第一条半天不出字 | 正常，核显算 1.2 万 token 要 3～6 分钟，等着 |
| 干活模式提示「当前不在桌面应用里运行」 | 你是用 Edge 兜底开的页面，没有本地工具接口；用 Electron 桌面图标重开 |
| 回答太慢 | 关掉「深度思考」开关，或换 2B 轻快版 |
| 干活模式答到一半「复读」 | 页面会自动掐断重复内容，点「重新生成」或把问题拆小 |

---

## 十、仓库文件结构

```
qwen35-local-desktop\
├─ README.md                      ← 你正在看的这份（安装 / 配置 / 需求清单）
├─ 使用说明.md                     ← 完整使用说明（界面功能逐项说明 + FAQ + 卸载）
├─ 封面.png                       ← 视频封面
├─ qwen3.5-workbuddy-entry.json   ← WorkBuddy 自定义模型配置条目
├─ 千问聊天.html                   → 放到 D:\豆包产物\本地千问\
├─ start.ps1                      → 放到 D:\豆包产物\本地千问\
├─ 启动千问.vbs                   → 放到 D:\豆包产物\本地千问\
├─ 启动千问-轻快版.vbs             → 放到 D:\豆包产物\本地千问\
├─ 停止千问.cmd                    → 放到 D:\豆包产物\本地千问\
├─ main.js · preload.js · package.json → 放到 D:\豆包产物\本地千问\桌面版\
├─ qwen.ico · qwen-256.png        → 放到 D:\豆包产物\本地千问\图标\
└─ LICENSE                        ← MIT
```

**几个关键实现点（改代码时看这里）**

- `main.js`：`resolveInWorkspace()` 把干活模式的路径限制在工作区里（`..`、绝对路径出界就拒）；`agent:run` 用 `powershell.exe -NoProfile -Command` 执行，超时 30 秒，输出上限 4000 字；`agent:kill` 用 `taskkill /PID <pid> /T /F` 结束整棵进程树；`history:save` 每段对话原子写入一个 JSON（文件名 `日期_标题_编号.json`）+ `_state.json`，并清理已删 / 已改名的旧文件。
- `preload.js`：`contextBridge` 暴露 `window.qwenAgent`（工作区读写 / 跑命令 / 急停）和 `window.qwenHistory`（历史文件夹读写）；窗口开了 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。
- `start.ps1`：单实例 `Mutex` 防连点；`-c 32768 --parallel 1`；`--alias qwen3.5`；4B → 4B(q8_0 KV 缓存) → 2B → 2B CPU 四级降级；失败日志 `server.err.fail-*.log`。

---

## 十一、卸载

删掉 `D:\AI\Qwen`、`D:\豆包产物\本地千问`（先把 `历史对话` 备份走）、`D:\豆包产物\千问工作区`，再把 WorkBuddy 的 `models.json` 里那条 `qwen3.5` 删掉（或恢复备份）。不写注册表，不留后台服务。

---

## 十二、许可与致谢

- 本仓库的页面、脚本、外壳源码按 [MIT](LICENSE) 许可，随便参考、改、用。
- 推理引擎 [llama.cpp](https://github.com/ggml-org/llama.cpp)（MIT）；桌面外壳 [Electron](https://github.com/electron/electron)（MIT）；模型 Qwen3.5 的许可以其官方仓库为准。
- 整套东西是 2026-12-21 晚上一句「帮我本地部署一个千问」聊出来的，视频在抖音 / B 站，有问题评论区见。
