# ============================================================
#  本地千问 3.5 一键启动脚本（v2：自动省内存兜底 + 防连点）
#  作用：后台启动 llama-server 推理服务（127.0.0.1:11434），
#        等它准备好后，启动独立桌面应用窗口。
#  用法：powershell -File start.ps1            （默认 4B 标准版）
#        powershell -File start.ps1 -Model 2b  （2B 轻快版）
#  平时不用手动运行，双击桌面“千问·本地版”图标即可。
# ============================================================
param([string]$Model = "4b", [switch]$NoBrowser)

$ErrorActionPreference = 'SilentlyContinue'
$root    = 'D:\AI\Qwen'
$exe     = Join-Path $root 'engine\llama-server.exe'
$modelDir= Join-Path $root 'models'
$logDir  = Join-Path $root 'logs'
$logOut  = Join-Path $logDir 'server.log'
$logErr  = Join-Path $logDir 'server.err.log'
$port    = 11434
$html    = 'D:\豆包产物\本地千问\千问聊天.html'
$base    = "http://127.0.0.1:$port"

# 单实例锁：手抖连点好几下图标时，只让第一个脚本干活，避免多个推理进程抢内存
try {
    $createdNew = $false
    $script:startLock = New-Object System.Threading.Mutex($true, 'Local\QwenLocalStartLock', [ref]$createdNew)
    if (-not $createdNew) { exit }
} catch {}

function Get-RunningAlias {
    try {
        $r = Invoke-WebRequest -Uri "$base/props" -TimeoutSec 1 -UseBasicParsing
        if ($r.StatusCode -eq 200) { return ($r.Content | ConvertFrom-Json).model_alias }
    } catch {}
    return $null
}

function Stop-OwnServer {
    # 只停我们自己目录下的 llama-server
    Get-Process -Name 'llama-server' -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -like "$root*" } | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 600
}

function Start-Server {
    param([string]$ModelFile, [string]$Alias, [string[]]$Extra = @(), [string]$Tag = 'try')
    $mdl = Join-Path $modelDir $ModelFile
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null
    if (Test-Path $logOut) { Move-Item -Force $logOut "$logOut.old" }
    if (Test-Path $logErr) { Move-Item -Force $logErr "$logErr.old" }

    # 默认关闭“深度思考”，回答更快；网页里的开关会按次覆盖这个默认值
    $env:LLAMA_ARG_CHAT_TEMPLATE_KWARGS = '{"enable_thinking":false}'

    $argList = @(
        '-m', "`"$mdl`"",
        '--alias', $Alias,
        '--host', '127.0.0.1',
        '--port', "$port",
        '-c', '32768',         # 上下文长度（约 2.4 万汉字）：WorkBuddy 自带的系统提示词很长，必须给够
        '--parallel', '1',     # 全部上下文都给一个请求用，避免被切成 4 份(每份 8192)
        '-ngl', '99',          # 尽量用显卡（这里是核显 Vulkan）加速
        '--no-webui',          # 关闭自带网页，改用“千问聊天.html”
        '--reasoning-budget', '-1'
    ) + $Extra

    $proc = Start-Process -FilePath $exe -ArgumentList $argList -WorkingDirectory (Join-Path $root 'engine') `
        -WindowStyle Hidden -RedirectStandardOutput $logOut -RedirectStandardError $logErr -PassThru

    # 等模型加载：进程提前退出（多半是内存/显存不够）就立刻放弃，不再傻等两分钟
    $deadline = (Get-Date).AddSeconds(90)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 700
        if (-not (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue)) { break }
        if ((Get-RunningAlias) -eq $Alias) { return $true }
    }
    # 失败时留一份现场日志，方便排查
    if (Test-Path $logErr) { Copy-Item -Force $logErr (Join-Path $logDir "server.err.fail-$Tag.log") }
    Stop-OwnServer
    return $false
}

$targetAlias = if ($Model -eq '2b') { 'qwen3.5-2b' } else { 'qwen3.5' }
$running = Get-RunningAlias
$started = $false
$fellBack2b = $false

if ($running -eq $targetAlias) {
    $started = $true
} else {
    Stop-OwnServer
    if ($Model -eq '2b') {
        if (Start-Server -ModelFile 'Qwen3.5-2B-Q4_K_M.gguf' -Alias 'qwen3.5-2b' -Tag '2b') { $started = $true }
    } else {
        # 1) 标准方案：4B + 正常缓存（最快，内存充足时用）
        if (Start-Server -ModelFile 'Qwen3.5-4B-Q4_K_M.gguf' -Alias 'qwen3.5' -Tag '4b') { $started = $true }
        # 2) 内存紧张：4B + 压缩 KV 缓存（缓存占用减半，速度略慢一点）
        if (-not $started) {
            if (Start-Server -ModelFile 'Qwen3.5-4B-Q4_K_M.gguf' -Alias 'qwen3.5' -Extra @('-fa','on','-ctk','q8_0','-ctv','q8_0') -Tag '4b-q8kv') { $started = $true }
        }
        # 3) 还是不行：自动用 2B 轻快版顶班（更省内存，能正常打开用）
        if (-not $started) {
            if (Start-Server -ModelFile 'Qwen3.5-2B-Q4_K_M.gguf' -Alias 'qwen3.5-2b' -Tag '2b-fallback') { $started = $true; $fellBack2b = $true }
        }
        # 4) 核显共享内存也不够：2B 纯 CPU 跑（慢一些但最稳，不占显存）
        if (-not $started) {
            if (Start-Server -ModelFile 'Qwen3.5-2B-Q4_K_M.gguf' -Alias 'qwen3.5-2b' -Extra @('-ngl','0') -Tag '2b-cpu') { $started = $true; $fellBack2b = $true }
        }
    }
}

if (-not $started) {
    # 实在起不来：别默默没反应，弹个说明
    try {
        $ws = New-Object -ComObject WScript.Shell
        $msg = "本地千问没能启动：模型加载失败，电脑现在的可用内存 / 显卡共享内存不够了。`n`n" +
               "处理方法：先关掉几个占内存的大户（比如没用着的抖音、ChatGPT、Claude、浏览器标签页、多余的 WorkBuddy / 豆包窗口），`n" +
               "然后重新双击桌面上的「千问·本地版」图标就行。`n`n" +
               "失败日志：D:\AI\Qwen\logs\server.err.fail-*.log"
        $ws.Popup($msg, 0, '千问·本地版', 48) | Out-Null
    } catch {}
    exit
}

# 打开聊天窗口：启动独立桌面应用（Electron 外壳，自带窗口和图标，不经过浏览器界面）
$appExe = 'D:\AI\Qwen\desktop\QwenLocal\QwenLocal.exe'
$appDir = 'D:\豆包产物\本地千问\桌面版'
if (-not $NoBrowser -and (Test-Path $html)) {
    if ((Test-Path $appExe) -and (Test-Path $appDir)) {
        Start-Process -FilePath $appExe -ArgumentList "`"$appDir`"" -WorkingDirectory 'D:\AI\Qwen\desktop\QwenLocal'
    } else {
        # 兜底：桌面壳万一被删了，退回 Edge 应用模式（带独立配置目录，不混进日常浏览器）
        $edge = @(
            'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
            'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
        ) | Where-Object { Test-Path $_ } | Select-Object -First 1
        $fileUrl = ([System.Uri]$html).AbsoluteUri
        if ($edge) {
            Start-Process -FilePath $edge -ArgumentList "--app=`"$fileUrl`" --window-size=1000,880 --user-data-dir=`"D:\AI\Qwen\desktop\edge-profile`""
        } else {
            Start-Process -FilePath $html
        }
    }
}

if ($fellBack2b) {
    # 告诉用户这次是轻快版顶班（8 秒后自动消失，不挡事）
    try {
        $ws = New-Object -ComObject WScript.Shell
        $ws.Popup("内存有点紧张，4B 标准版没加载成功，这次先用 2B 轻快版顶上（反应更快、略笨一点）。`n关掉一些占内存的程序后，再双击桌面图标即可切回 4B。", 8, '千问·本地版', 64) | Out-Null
    } catch {}
}