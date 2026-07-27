// OBS 挂件推送服务（移植自 LX-BLive OBSServer，使用 node:http 实现）
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import { type Socket } from 'node:net'
import path from 'node:path'
import fs from 'node:fs'
import { app } from 'electron'
import { buildObsThemeCss, type BliveObsTheme } from '@common/bliveObsThemes'

// 🌟 模板版本号：升级此值会自动重新释放最新模板（旧文件备份为 .bak）
const TPL_VERSION = 'lxb-tpl v3.0'

// 🌟 /theme.css：按设置中选中的样式（内置或自定义）动态生成，样式切换时挂件收到 themeUpdate 事件自动刷新
const handleThemeCss = (res: ServerResponse) => {
  let customThemes: BliveObsTheme[] = []
  try {
    customThemes = JSON.parse(global.lx.appSetting['blive.obsCustomThemes'] || '[]')
  } catch {}
  let css = ''
  try {
    css = buildObsThemeCss(global.lx.appSetting['blive.obsTheme'] || 'modern', customThemes)
  } catch {}
  res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-cache' })
  res.end(css)
}

export interface OBSState {
  nowPlaying: any
  queue: any[]
  progress: { progress: number, duration: number }
  lyricData: any
  playState: { playing: boolean }
}

let server: http.Server | null = null
const clients = new Set<ServerResponse>()
const sockets = new Set<Socket>()
export const lastState: OBSState = { nowPlaying: null, queue: [], progress: { progress: 0, duration: 0 }, lyricData: null, playState: { playing: false } }
let httpPort = 0

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
}

const getObsDir = () => {
  const obsDir = path.join(app.getPath('userData'), 'obs-templates')
  if (!fs.existsSync(obsDir)) fs.mkdirSync(obsDir, { recursive: true })
  return obsDir
}

export const broadcast = (type: string, data: any) => {
  // queueUpdate 兼容直接传数组或 { queue } 两种载荷，统一为 { queue }
  if (type == 'queueUpdate') {
    const queue = Array.isArray(data) ? data : (data?.queue ?? [])
    lastState.queue = queue
    data = { queue }
  } else if (type == 'nowPlaying') lastState.nowPlaying = data
  else if (type == 'progress') lastState.progress = data
  else if (type == 'lyricData') lastState.lyricData = data
  else if (type == 'playState') lastState.playState = { playing: !!data?.playing }
  if (!clients.size) return
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`
  for (const client of clients) {
    try {
      client.write(msg)
    } catch {}
  }
}

const handleIndex = (res: ServerResponse, obsDir: string) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(`
    <meta charset="utf-8">
    <div style="font-family: sans-serif; padding: 40px; background: #11111b; color: #cdd6f4; height: 100vh;">
        <h2 style="color: #a6e3a1;">✅ OBS 推送服务运行正常！</h2>
        <p>OBS 模板目录：<b style="color: #f9e2af;">${obsDir}</b>（可自行修改 HTML/CSS，刷新 OBS 生效；模板升级时旧文件会备份为 .bak）</p>
        <p>请在 OBS 的【浏览器源】中填写以下链接（建议勾选"控制音频通过OBS"，宽高按需设置）：</p>
        <ul style="line-height: 2.5; background: #1e1e2e; padding: 20px 40px; border-radius: 8px;">
            <li>【正在播放卡片】: <b style="color: #89b4fa;">http://127.0.0.1:${httpPort}/player.html</b>（建议 480×140）</li>
            <li>【待播队列列表】: <b style="color: #89b4fa;">http://127.0.0.1:${httpPort}/queue.html</b>（建议 340×400）</li>
            <li>【点歌事件通知】: <b style="color: #89b4fa;">http://127.0.0.1:${httpPort}/alert.html</b>（建议 400×300）</li>
            <li>【同步滚动歌词】: <b style="color: #89b4fa;">http://127.0.0.1:${httpPort}/lyric.html</b>（建议 560×160）</li>
            <li>【融合紧凑挂件（四合一）】: <b style="color: #89b4fa;">http://127.0.0.1:${httpPort}/combo.html</b>（建议 440×320，正在播放+歌词+队列+通知合并显示）</li>
        </ul>
        <p>挂件外观样式可在 设置 → 直播间点歌 → OBS 挂件 中切换（内置多种风格：玻璃卡片 / 无框全透明 / 融合紧凑 / 极简纯文字 / 紧凑小字条 / 暗黑 / 霓虹 / 终端 / 水墨等，支持自定义样式与样式包导入），切换后挂件自动刷新。</p>
    </div>
  `)
}

const handleEvents = (req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'Access-Control-Allow-Origin': '*',
  })
  clients.add(res)
  // 🌟 新客户端接入（OBS 刷新/迟连）时立即补发当前状态，避免空白等待
  try {
    res.write(`event: nowPlaying\ndata: ${JSON.stringify(lastState.nowPlaying)}\n\n`)
    res.write(`event: queueUpdate\ndata: ${JSON.stringify({ queue: lastState.queue })}\n\n`)
    res.write(`event: progress\ndata: ${JSON.stringify(lastState.progress)}\n\n`)
    res.write(`event: lyricData\ndata: ${JSON.stringify(lastState.lyricData)}\n\n`)
    res.write(`event: playState\ndata: ${JSON.stringify(lastState.playState)}\n\n`)
  } catch {}
  req.on('close', () => clients.delete(res))
}

const handleStatic = (res: ServerResponse, obsDir: string, pathname: string) => {
  const filePath = path.join(obsDir, path.normalize(pathname).replace(/^([\\/.])+/, ''))
  if (!filePath.startsWith(obsDir) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Not Found')
    return
  }
  res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream' })
  res.end(fs.readFileSync(filePath))
}

export const startServer = async(port: number): Promise<string> => {
  await stopServer()
  const obsDir = getObsDir()
  generateModernTemplates(obsDir)
  httpPort = port

  return new Promise((resolve, reject) => {
    server = http.createServer((req, res) => {
      const pathname = (req.url ?? '/').split('?')[0]
      if (pathname == '/') handleIndex(res, obsDir)
      else if (pathname == '/events') handleEvents(req, res)
      else if (pathname == '/theme.css') handleThemeCss(res)
      else handleStatic(res, obsDir, pathname)
    })
    server.on('connection', (socket) => {
      sockets.add(socket)
      socket.once('close', () => sockets.delete(socket))
    })
    server.on('error', (error) => {
      server = null
      reject(error)
    })
    server.listen(port, '127.0.0.1', () => {
      resolve(`http://127.0.0.1:${port}`)
    })
  })
}

export const stopServer = async(): Promise<void> => {
  const currentServer = server
  if (!currentServer) return
  server = null
  for (const client of clients) {
    try {
      client.end()
    } catch {}
  }
  clients.clear()
  await new Promise<void>((resolve) => {
    currentServer.close(() => {
      resolve()
    })
    for (const socket of sockets) socket.destroy()
    sockets.clear()
  })
}

export const getStatus = () => {
  return {
    running: !!server,
    address: server ? `http://127.0.0.1:${httpPort}` : '',
  }
}

const generateModernTemplates = (dir: string) => {
  const files: Record<string, string> = {
    'modern.css': `/* ${TPL_VERSION} */
:root {
    --bg: rgba(17, 17, 27, 0.82);
    --surface: rgba(49, 50, 68, 0.55);
    --border: rgba(255, 255, 255, 0.09);
    --text: #cdd6f4;
    --muted: #9399b2;
    --accent: #89b4fa;
    --accent2: #cba6f7;
    --green: #a6e3a1;
    --red: #f38ba8;
    --yellow: #f9e2af;
    --radius: 16px;
    --blur: 16px;
}
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: 'Microsoft YaHei', 'PingFang SC', sans-serif; overflow: hidden; background: transparent; color: var(--text); }
.glass-card {
    background: var(--bg);
    backdrop-filter: blur(var(--blur)) saturate(140%);
    -webkit-backdrop-filter: blur(var(--blur)) saturate(140%);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: 0 12px 40px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.06);
}
.text-accent { color: var(--accent); }
.text-muted { color: var(--muted); }
@keyframes fadeSlideIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
`,

    'player.html': `<!-- ${TPL_VERSION} -->
<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="modern.css"><link rel="stylesheet" href="theme.css">
<style>
    body { padding: 12px; }
    .player { display: flex; align-items: center; gap: 16px; padding: 14px 18px; max-width: 460px; opacity: 0; transform: translateY(16px); transition: all .5s cubic-bezier(.2,.8,.2,1); }
    .player.show { opacity: 1; transform: translateY(0); }
    .cover-wrap { position: relative; width: 72px; height: 72px; flex-shrink: 0; }
    .cover {
        width: 100%; height: 100%; border-radius: 50%; object-fit: cover;
        background: conic-gradient(from 120deg, #89b4fa, #cba6f7, #f5c2e7, #89b4fa);
        animation: spin 12s linear infinite; border: 3px solid rgba(255,255,255,0.12);
        display: flex; align-items: center; justify-content: center; font-size: 26px;
    }
    .cover-hole { position: absolute; top: 50%; left: 50%; width: 18px; height: 18px; background: #11111b; border: 2px solid rgba(255,255,255,0.25); border-radius: 50%; transform: translate(-50%,-50%); }
    @keyframes spin { to { transform: rotate(360deg); } }
    /* 暂停：移除旋转动画使 CD 复位归中，均衡条同步停止跳动 */
    .paused .cover { animation: none; }
    .paused .eq span { animation-play-state: paused; }
    .info { flex: 1; min-width: 0; }
    .title { font-size: 17px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .singer { font-size: 13px; color: var(--muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .meta-row { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
    .chip { font-size: 11px; padding: 2px 10px; border-radius: 999px; background: rgba(137, 180, 250, 0.18); color: var(--accent); border: 1px solid rgba(137, 180, 250, 0.3); white-space: nowrap; }
    .chip.fallback { background: rgba(249, 226, 175, 0.15); color: var(--yellow); border-color: rgba(249, 226, 175, 0.3); }
    .eq { display: flex; align-items: flex-end; gap: 2px; height: 14px; }
    .eq span { width: 3px; background: linear-gradient(to top, var(--accent), var(--accent2)); border-radius: 2px; animation: eq 1s ease-in-out infinite; }
    .eq span:nth-child(1) { animation-delay: 0s; } .eq span:nth-child(2) { animation-delay: .25s; }
    .eq span:nth-child(3) { animation-delay: .1s; } .eq span:nth-child(4) { animation-delay: .35s; }
    @keyframes eq { 0%,100% { height: 30%; } 50% { height: 100%; } }
    .progress-row { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
    .progress-bar { flex: 1; height: 5px; background: rgba(255,255,255,0.1); border-radius: 3px; overflow: hidden; }
    .progress-fill { height: 100%; width: 0%; background: linear-gradient(90deg, var(--accent), var(--accent2)); border-radius: 3px; transition: width .4s linear; }
    .time { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
</style></head><body>
<div class="glass-card player" id="widget">
    <div class="cover-wrap">
        <img class="cover" id="cover" src="" onerror="this.removeAttribute('src')">
        <div class="cover-hole"></div>
    </div>
    <div class="info">
        <div class="title" id="song-name">等待播放</div>
        <div class="singer" id="song-singer">-</div>
        <div class="meta-row">
            <div class="eq"><span></span><span></span><span></span><span></span></div>
            <span class="chip" id="req-chip">点歌人: -</span>
        </div>
        <div class="progress-row">
            <span class="time" id="t-cur">00:00</span>
            <div class="progress-bar"><div class="progress-fill" id="progress"></div></div>
            <span class="time" id="t-dur">00:00</span>
        </div>
    </div>
</div>
<script>
    const $ = id => document.getElementById(id);
    const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return String(Math.floor(s/60)).padStart(2,'0') + ':' + String(s%60).padStart(2,'0'); };
    const evtSource = new EventSource('/events');
    evtSource.addEventListener('themeUpdate', () => location.reload());
    evtSource.addEventListener('nowPlaying', (e) => {
        const data = JSON.parse(e.data);
        const w = $('widget');
        if (!data) { w.classList.remove('show'); return; }
        w.classList.add('show');
        $('song-name').textContent = data.name || data.song || '未知歌曲';
        $('song-singer').textContent = data.singer || '';
        const chip = $('req-chip');
        if (data.isFallback) { chip.textContent = '♪ 默认歌单'; chip.className = 'chip fallback'; }
        else { chip.textContent = '点歌人: ' + (data.user || data.requester || '-'); chip.className = 'chip'; }
        const cover = $('cover');
        if (data.img || data.cover) cover.src = data.img || data.cover; else cover.removeAttribute('src');
        $('progress').style.width = '0%'; $('t-cur').textContent = '00:00'; $('t-dur').textContent = '00:00';
    });
    evtSource.addEventListener('progress', (e) => {
        const d = JSON.parse(e.data);
        if (d && d.duration > 0) {
            $('progress').style.width = ((d.progress / d.duration) * 100) + '%';
            $('t-cur').textContent = fmt(d.progress);
            $('t-dur').textContent = fmt(d.duration);
        }
    });
    evtSource.addEventListener('playState', (e) => {
        const d = JSON.parse(e.data);
        $('widget').classList.toggle('paused', !(d && d.playing));
    });
</script></body></html>
`,

    'queue.html': `<!-- ${TPL_VERSION} -->
<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="modern.css"><link rel="stylesheet" href="theme.css">
<style>
    body { padding: 12px; }
    .panel { max-width: 320px; padding: 16px; }
    .head { display: flex; align-items: center; justify-content: space-between; padding-bottom: 10px; border-bottom: 1px solid var(--border); margin-bottom: 10px; }
    .head h3 { font-size: 15px; background: linear-gradient(90deg, var(--accent), var(--accent2)); -webkit-background-clip: text; background-clip: text; color: transparent; }
    .count { font-size: 12px; background: rgba(203, 166, 247, 0.18); color: var(--accent2); padding: 2px 10px; border-radius: 999px; border: 1px solid rgba(203, 166, 247, 0.3); }
    ul { list-style: none; }
    li { display: flex; align-items: center; gap: 10px; padding: 8px 10px; margin-bottom: 6px; background: var(--surface); border-radius: 10px; border: 1px solid var(--border); animation: fadeSlideIn .4s ease both; }
    .num { width: 22px; height: 22px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; border-radius: 7px; background: linear-gradient(135deg, var(--accent), var(--accent2)); color: #11111b; }
    .s-name { flex: 1; min-width: 0; font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .s-user { font-size: 11px; color: var(--muted); white-space: nowrap; max-width: 80px; overflow: hidden; text-overflow: ellipsis; }
    .empty { text-align: center; color: var(--muted); font-size: 12px; padding: 14px 0; }
</style></head><body>
<div class="glass-card panel">
    <div class="head"><h3>♪ 点歌队列</h3><span class="count" id="q-count">0</span></div>
    <ul id="q-list"><div class="empty">队列空空如也~ 快来点歌吧</div></ul>
</div>
<script>
    const evtSource = new EventSource('/events');
    evtSource.addEventListener('themeUpdate', () => location.reload());
    evtSource.addEventListener('queueUpdate', (e) => {
        const data = JSON.parse(e.data);
        const q = (data && data.queue) || [];
        document.getElementById('q-count').textContent = q.length;
        const list = document.getElementById('q-list');
        if (q.length === 0) { list.innerHTML = '<div class="empty">队列空空如也~ 快来点歌吧</div>'; return; }
        const esc = s => String(s || '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
        list.innerHTML = q.slice(0, 8).map((s, i) =>
            '<li style="animation-delay:' + (i * 0.05) + 's"><span class="num">' + (i + 1) + '</span><span class="s-name">' + esc(s.name) + '</span><span class="s-user">' + esc(s.user) + '</span></li>'
        ).join('') + (q.length > 8 ? '<div class="empty">…还有 ' + (q.length - 8) + ' 首</div>' : '');
    });
</script></body></html>
`,

    'alert.html': `<!-- ${TPL_VERSION} -->
<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="modern.css"><link rel="stylesheet" href="theme.css">
<style>
    .toast-container { position: fixed; top: 16px; right: 16px; display: flex; flex-direction: column; gap: 10px; width: 360px; }
    .toast {
        display: flex; align-items: center; gap: 12px; padding: 12px 16px;
        border-radius: 12px; font-size: 14px; font-weight: 600;
        background: var(--bg); backdrop-filter: blur(16px); border: 1px solid var(--border);
        box-shadow: 0 8px 30px rgba(0,0,0,0.4);
        transform: translateX(120%); transition: transform .45s cubic-bezier(.2,.8,.2,1), opacity .3s;
    }
    .toast.show { transform: translateX(0); }
    .toast .icon { width: 34px; height: 34px; flex-shrink: 0; border-radius: 10px; display: flex; align-items: center; justify-content: center; font-size: 17px; }
    .toast .body { flex: 1; min-width: 0; }
    .toast .t1 { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .toast .t2 { font-size: 12px; color: var(--muted); font-weight: 400; margin-top: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .add .icon { background: rgba(166, 227, 161, 0.2); } .add { border-left: 3px solid var(--green); }
    .notthis .icon { background: rgba(137, 180, 250, 0.2); } .notthis { border-left: 3px solid var(--accent); }
    .skip .icon, .reject .icon, .fail .icon, .notthis-limit .icon, .danmu-skip .icon,
    .req-cd .icon, .req-limit .icon, .skip-denied .icon, .withdraw-fail .icon { background: rgba(243, 139, 168, 0.2); }
    .skip, .reject, .fail, .notthis-limit, .danmu-skip,
    .req-cd, .req-limit, .skip-denied, .withdraw-fail { border-left: 3px solid var(--red); }
    .withdraw .icon { background: rgba(249, 226, 175, 0.2); } .withdraw { border-left: 3px solid var(--yellow); }
</style></head><body>
<div class="toast-container" id="toast-box"></div>
<script>
    const TYPES = {
        'add':           { icon: '🎵', text: (d) => d.user + ' 点了一首歌', sub: (d) => d.song },
        'notthis':       { icon: '🔄', text: (d) => d.user + ' 觉得不是这首，已切换', sub: (d) => '→ ' + d.song },
        'notthis-limit': { icon: '🚫', text: (d) => '换歌次数已用完', sub: (d) => d.song },
        'reject':        { icon: '⛔', text: (d) => '点歌被过滤规则拦截', sub: (d) => d.song + ' (' + d.user + ')' },
        'fail':          { icon: '❓', text: (d) => '没有搜到这首歌', sub: (d) => d.song + ' (' + d.user + ')' },
        'skip':          { icon: '⏭️', text: (d) => '超过单曲时长限制，自动切歌', sub: (d) => d.song },
        'danmu-skip':    { icon: '⏭️', text: (d) => d.user + ' 切歌', sub: (d) => d.song },
        'req-cd':        { icon: '⏳', text: (d) => d.user + ' 点歌失败：' + (d.reason || '冷却中'), sub: (d) => d.song },
        'req-limit':     { icon: '📛', text: (d) => d.user + ' 点歌失败：' + (d.reason || '已达上限'), sub: (d) => d.song },
        'skip-denied':   { icon: '🔒', text: (d) => d.user + ' 切歌失败：' + (d.reason || '权限不足'), sub: (d) => d.song || '' },
        'withdraw':      { icon: '↩️', text: (d) => d.user + ' 撤回了点歌', sub: (d) => d.song },
        'withdraw-fail': { icon: '❌', text: (d) => d.user + ' 撤回失败：' + (d.reason || '没有找到你点的歌'), sub: (d) => d.song || '' }
    };
    const evtSource = new EventSource('/events');
    evtSource.addEventListener('themeUpdate', () => location.reload());
    evtSource.addEventListener('alert', (e) => {
        const data = JSON.parse(e.data);
        const t = TYPES[data.type] || TYPES['add'];
        const toast = document.createElement('div');
        toast.className = 'toast ' + (data.type || 'add');
        const esc = s => String(s || '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
        toast.innerHTML = '<div class="icon">' + t.icon + '</div><div class="body"><div class="t1">' + esc(t.text(data)) + '</div><div class="t2">' + esc(t.sub(data)) + '</div></div>';
        document.getElementById('toast-box').appendChild(toast);
        requestAnimationFrame(() => requestAnimationFrame(() => toast.classList.add('show')));
        setTimeout(() => { toast.classList.remove('show'); toast.style.opacity = 0; setTimeout(() => toast.remove(), 500); }, 5000);
    });
</script></body></html>
`,

    'lyric.html': `<!-- ${TPL_VERSION} -->
<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="modern.css"><link rel="stylesheet" href="theme.css">
<style>
    body { display: flex; justify-content: center; padding: 10px; }
    .lyric-box {
        width: 540px; padding: 14px 24px; text-align: center;
        opacity: 0; transform: translateY(12px); transition: all .5s cubic-bezier(.2,.8,.2,1);
    }
    .lyric-box.show { opacity: 1; transform: translateY(0); }
    .roma { font-size: 13px; color: var(--muted); min-height: 18px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .roma:empty { min-height: 0; }
    .cur {
        font-size: 22px; font-weight: 700; line-height: 1.5; min-height: 33px;
        background: linear-gradient(90deg, var(--accent), var(--accent2));
        -webkit-background-clip: text; background-clip: text; color: transparent;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        transition: opacity .25s;
    }
    /* 逐字模式：整行取消渐变，由每个字的高亮接管 */
    .cur.wmode { background: none; -webkit-text-fill-color: initial; color: var(--text); }
    .cur .w { color: rgba(205, 214, 244, 0.32); transition: color .1s linear; }
    .cur .w.on { color: var(--accent); text-shadow: 0 0 14px rgba(137, 180, 250, 0.45); }
    .cur.fading { opacity: 0; }
    .trans { font-size: 14px; color: var(--text); opacity: .85; margin-top: 4px; min-height: 21px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .trans:empty { min-height: 0; }
    .next { font-size: 13px; color: var(--muted); margin-top: 8px; min-height: 20px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style></head><body>
<div class="glass-card lyric-box" id="box">
    <div class="roma" id="roma"></div>
    <div class="cur" id="cur"></div>
    <div class="trans" id="trans"></div>
    <div class="next" id="next"></div>
</div>
<script>
    var $ = function(id) { return document.getElementById(id); };
    // lines: 结构化歌词行 [{t, d, text, words, tl, rl}]
    var lines = [], curIdx = -9;
    var cfg = { enabled: true, wordByWord: true, showTranslation: true, showRoma: false };
    // 本地时钟外推：progress 事件间隔可能长达 1 秒，逐字渲染需要更细的粒度
    var baseT = 0, baseAt = 0;
    function clock() { return baseAt ? baseT + Math.min((performance.now() - baseAt) / 1000, 1.5) : baseT; }

    function renderLine(idx) {
        curIdx = idx;
        var cur = idx >= 0 ? lines[idx] : null;
        var nxt = lines[idx + 1];
        var el = $('cur');
        var wmode = !!(cur && cfg.wordByWord && cur.words && cur.words.length);
        el.classList.add('fading');
        setTimeout(function() {
            el.textContent = '';
            el.classList.toggle('wmode', wmode);
            if (wmode) {
                cur.words.forEach(function(w) {
                    var sp = document.createElement('span');
                    sp.className = 'w';
                    sp.textContent = w.text;
                    sp.dataset.t = w.t;
                    el.appendChild(sp);
                });
            } else {
                el.textContent = cur ? cur.text : '';
            }
            $('roma').textContent = (cur && cfg.showRoma && cur.rl) ? cur.rl : '';
            $('trans').textContent = (cur && cfg.showTranslation !== false && cur.tl) ? cur.tl : '';
            $('next').textContent = nxt ? nxt.text : '';
            el.classList.remove('fading');
        }, 180);
    }

    function tick() {
        requestAnimationFrame(tick);
        if (!lines.length) return;
        var t = clock() + 0.2, idx = -1;
        for (var i = 0; i < lines.length; i++) { if (lines[i].t <= t) idx = i; else break; }
        if (idx !== curIdx) renderLine(idx);
        var ws = $('cur').querySelectorAll('.w');
        for (var j = 0; j < ws.length; j++) ws[j].classList.toggle('on', t >= parseFloat(ws[j].dataset.t));
    }

    var evtSource = new EventSource('/events');
    evtSource.addEventListener('themeUpdate', function() { location.reload(); });
    evtSource.addEventListener('lyricData', function(e) {
        var data = JSON.parse(e.data);
        curIdx = -9;
        if (data && data.settings) {
            var s = data.settings;
            cfg = {
                enabled: (s.enable !== undefined ? s.enable : s.enabled) !== false,
                wordByWord: s.wordByWord !== false,
                showTranslation: (s.translation !== undefined ? s.translation : s.showTranslation) !== false,
                showRoma: !!(s.roma !== undefined ? s.roma : s.showRoma)
            };
        }
        lines = (data && cfg.enabled !== false && data.lines) ? data.lines : [];
        $('box').classList.toggle('show', lines.length > 0);
        renderLine(-1);
    });
    evtSource.addEventListener('progress', function(e) {
        var d = JSON.parse(e.data);
        if (d) { baseT = d.progress || 0; baseAt = performance.now(); }
    });
    evtSource.addEventListener('nowPlaying', function(e) {
        var data = JSON.parse(e.data);
        if (!data) { lines = []; curIdx = -9; baseT = 0; baseAt = 0; $('box').classList.remove('show'); }
    });
    tick();
</script></body></html>
`,

    'combo.html': `<!-- ${TPL_VERSION} -->
<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="modern.css"><link rel="stylesheet" href="theme.css">
<style>
    body { padding: 12px; }
    .combo { max-width: 420px; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
    .top { display: flex; align-items: center; gap: 12px; }
    .cover { width: 52px; height: 52px; flex-shrink: 0; border-radius: 50%; object-fit: cover; border: 2px solid rgba(255,255,255,0.15); background: conic-gradient(from 120deg, var(--accent), var(--accent2), var(--accent)); animation: spin 12s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .paused .cover { animation-play-state: paused; }
    .meta { flex: 1; min-width: 0; }
    .title { font-size: 15px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sub { font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .chip { font-size: 11px; padding: 1px 8px; border-radius: 999px; background: var(--surface); color: var(--accent); border: 1px solid var(--border); white-space: nowrap; flex-shrink: 0; }
    .progress-bar { height: 4px; background: rgba(127,127,127,0.25); border-radius: 2px; overflow: hidden; }
    .progress-fill { height: 100%; width: 0%; background: linear-gradient(90deg, var(--accent), var(--accent2)); transition: width .4s linear; }
    .lrc { font-size: 14px; font-weight: 600; min-height: 21px; color: var(--accent); overflow: hidden; position: relative; }
    .lrc-inner { display: inline-block; white-space: nowrap; transition: transform 0.3s linear; }
    .w { color: rgba(205, 214, 244, 0.32); transition: color .1s linear; }
    .w.on { color: var(--accent); text-shadow: 0 0 10px rgba(137,180,250,0.4); }
    .queue { border-top: 1px solid var(--border); padding-top: 8px; display: flex; flex-direction: column; gap: 4px; }
    .q-item { display: flex; gap: 8px; font-size: 12px; align-items: center; }
    .q-num { color: var(--accent2); font-weight: 700; flex-shrink: 0; }
    .q-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .q-user { color: var(--muted); max-width: 90px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .q-empty { color: var(--muted); font-size: 12px; text-align: center; }
    .alert-bar { font-size: 12px; text-align: center; color: var(--yellow); min-height: 0; max-height: 0; overflow: hidden; transition: max-height .3s; white-space: nowrap; text-overflow: ellipsis; }
    .alert-bar.show { max-height: 20px; }
</style></head><body>
<div class="glass-card combo" id="widget">
    <div class="alert-bar" id="alert-bar"></div>
    <div class="top">
        <img class="cover" id="cover" src="" onerror="this.removeAttribute('src')">
        <div class="meta">
            <div class="title" id="song-name">等待播放</div>
            <div class="sub" id="song-singer">-</div>
        </div>
        <span class="chip" id="req-chip">-</span>
    </div>
    <div class="progress-bar"><div class="progress-fill" id="progress"></div></div>
    <div class="lrc" id="lrc"><span class="lrc-inner" id="lrc-inner"></span></div>
    <div class="queue" id="queue"><div class="q-empty">队列空空如也~</div></div>
</div>
<script>
    var $ = function(id) { return document.getElementById(id); };
    var esc = function(s) { return String(s || '').replace(/[&<>"]/g, function(c) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]; }); };
    var lines = [], baseT = 0, baseAt = 0, alertTimer = null, wordByWord = false, curIdx = -1;
    var evtSource = new EventSource('/events');
    evtSource.addEventListener('themeUpdate', function() { location.reload(); });
    evtSource.addEventListener('nowPlaying', function(e) {
        var d = JSON.parse(e.data);
        lines = []; baseT = 0; baseAt = 0; curIdx = -1;
        $('lrc-inner').innerHTML = ''; $('lrc-inner').style.transform = '';
        $('song-name').textContent = d ? (d.name || '未知歌曲') : '等待播放';
        $('song-singer').textContent = d ? (d.singer || '') : '-';
        $('req-chip').textContent = d ? (d.isFallback ? '默认歌单' : '点歌: ' + (d.user || '-')) : '-';
        var cover = $('cover');
        if (d && d.img) cover.src = d.img; else cover.removeAttribute('src');
        $('progress').style.width = '0%';
    });
    evtSource.addEventListener('progress', function(e) {
        var d = JSON.parse(e.data);
        if (d && d.duration > 0) $('progress').style.width = ((d.progress / d.duration) * 100) + '%';
        if (d) { baseT = d.progress || 0; baseAt = performance.now(); }
    });
    evtSource.addEventListener('playState', function(e) {
        var d = JSON.parse(e.data);
        $('widget').classList.toggle('paused', !(d && d.playing));
    });
    evtSource.addEventListener('lyricData', function(e) {
        var d = JSON.parse(e.data);
        lines = (d && d.lines) ? d.lines : [];
        wordByWord = !!(d && d.settings && d.settings.wordByWord);
        curIdx = -1;
    });
    evtSource.addEventListener('queueUpdate', function(e) {
        var d = JSON.parse(e.data);
        var q = (d && d.queue) || [];
        if (!q.length) { $('queue').innerHTML = '<div class="q-empty">队列空空如也~</div>'; return; }
        $('queue').innerHTML = q.slice(0, 3).map(function(s, i) {
            return '<div class="q-item"><span class="q-num">' + (i + 1) + '</span><span class="q-name">' + esc(s.name) + '</span><span class="q-user">' + esc(s.user) + '</span></div>';
        }).join('') + (q.length > 3 ? '<div class="q-empty">…还有 ' + (q.length - 3) + ' 首</div>' : '');
    });
    evtSource.addEventListener('alert', function(e) {
        var d = JSON.parse(e.data);
        var bar = $('alert-bar');
        var map = { 'add': ' 点了一首歌: ', 'withdraw': ' 撤回了点歌: ', 'danmu-skip': ' 切歌: ', 'notthis': ' 换了一首: ' };
        var text = d.user + (map[d.type] !== undefined ? map[d.type] + (d.song || '') : (d.reason ? ' ' + (d.reason) : ' ' + (d.song || '')));
        if (['req-cd', 'req-limit'].indexOf(d.type) >= 0) text = d.user + ' 点歌失败: ' + (d.reason || '');
        else if (d.type == 'skip-denied') text = d.user + ' 切歌失败: ' + (d.reason || '权限不足');
        else if (d.type == 'withdraw-fail') text = d.user + ' 撤回失败: ' + (d.reason || '');
        else if (d.type == 'fail') text = d.user + ' 点歌失败: 没有搜到 ' + (d.song || '');
        else if (d.type == 'reject') text = d.user + ' 点歌失败: 被过滤规则拦截';
        bar.textContent = text;
        bar.classList.add('show');
        if (alertTimer) clearTimeout(alertTimer);
        alertTimer = setTimeout(function() { bar.classList.remove('show'); }, 5000);
    });
    function renderLrc(line) {
        var inner = $('lrc-inner');
        if (wordByWord && line && line.words && line.words.length) {
            inner.innerHTML = line.words.map(function(w) {
                return '<span class="w" data-t="' + w.t + '">' + esc(w.text) + '</span>';
            }).join('');
        } else {
            inner.innerHTML = esc(line ? line.text : '');
        }
        inner.style.transform = '';
    }
    function updateScroll(t) {
        var inner = $('lrc-inner'), box = $('lrc');
        if (!inner || !box) return;
        var boxW = box.clientWidth, innerW = inner.scrollWidth;
        if (innerW <= boxW) { inner.style.transform = ''; return; }
        if (!lines.length || curIdx < 0) return;
        var line = lines[curIdx];
        var dur = (curIdx + 1 < lines.length ? lines[curIdx + 1].t : line.t + (line.d || 3)) - line.t;
        var elapsed = t - line.t;
        var ratio = dur > 0 ? Math.min(elapsed / dur, 1) : 0;
        var maxShift = innerW - boxW;
        inner.style.transform = 'translateX(' + (-maxShift * ratio) + 'px)';
    }
    (function tick() {
        requestAnimationFrame(tick);
        if (!lines.length) return;
        var t = (baseAt ? baseT + Math.min((performance.now() - baseAt) / 1000, 1.5) : baseT) + 0.2;
        var idx = -1;
        for (var i = 0; i < lines.length; i++) { if (lines[i].t <= t) idx = i; else break; }
        if (idx !== curIdx) { curIdx = idx; renderLrc(idx >= 0 ? lines[idx] : null); }
        if (wordByWord && idx >= 0 && lines[idx].words) {
            var spans = $('lrc-inner').querySelectorAll('.w');
            var ws = lines[idx].words;
            for (var j = 0; j < spans.length; j++) {
                spans[j].classList.toggle('on', t >= ws[j].t);
            }
        }
        updateScroll(t);
    })();
</script></body></html>
`,
  }

  for (const [filename, content] of Object.entries(files)) {
    const filepath = path.join(dir, filename)
    try {
      if (fs.existsSync(filepath)) {
        const existing = fs.readFileSync(filepath, 'utf8')
        // 已是当前版本（含用户在此版本上的自定义修改）则不覆盖
        if (existing.includes(TPL_VERSION)) continue
        // 旧版本模板：备份后升级
        fs.writeFileSync(filepath + '.bak', existing, 'utf8')
      }
      fs.writeFileSync(filepath, content, 'utf8')
    } catch {}
  }
}
