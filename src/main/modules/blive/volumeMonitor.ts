// 系统音量采集（Windows）
//
// 通过常驻的 PowerShell 进程轮询 Core Audio 的默认扬声器 / 麦克风端点音量，
// 每行输出一次采样值，主进程解析后广播给渲染进程用于「实时音量」功能。
// 之所以用常驻进程而不是每次调用：PowerShell 冷启动约 1~2 秒，
// 常驻后单次读取只需几毫秒，可以稳定按 100ms 采样。
import { spawn, type ChildProcessByStdio } from 'node:child_process'
import type { Readable } from 'node:stream'
import { app } from 'electron'
import { sendEvent } from '@main/modules/winMain'
import { BLIVE_EVENT_NAME } from '@common/ipcNames'
import { log } from '@common/utils'

const isWin = process.platform == 'win32'

// 读取默认扬声器与麦克风音量的 PowerShell 脚本：
// 0 = eRender（扬声器）、1 = eCapture（麦克风），role 1 = eMultimedia
const PS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevel(float fLevel, Guid pguidEventContext);
  int j();
  int GetMasterVolumeLevel(out float pfLevel);
  int k(); int l(); int m(); int n();
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, IntPtr ap, out IAudioEndpointVolume aev); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }
public class LxAudio {
  static IAudioEndpointVolume Endpoint(int flow) {
    var enumerator = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
    IMMDevice dev = null;
    if (enumerator.GetDefaultAudioEndpoint(flow, 1, out dev) != 0 || dev == null) return null;
    IAudioEndpointVolume epv = null;
    var epvid = typeof(IAudioEndpointVolume).GUID;
    Marshal.ThrowExceptionForHR(dev.Activate(ref epvid, 23, IntPtr.Zero, out epv));
    return epv;
  }
  // 返回 -1 表示该端点不可用（例如没有麦克风）
  public static float Speaker() {
    try { var e = Endpoint(0); if (e == null) return -1f; float v; Marshal.ThrowExceptionForHR(e.GetMasterVolumeLevel(out v)); bool m; e.GetMute(out m); return m ? 0f : v; }
    catch { return -1f; }
  }
  public static float Microphone() {
    try { var e = Endpoint(1); if (e == null) return -1f; float v; Marshal.ThrowExceptionForHR(e.GetMasterVolumeLevel(out v)); bool m; e.GetMute(out m); return m ? 0f : v; }
    catch { return -1f; }
  }
}
'@
while ($true) {
  $s = [LxAudio]::Speaker()
  $m = [LxAudio]::Microphone()
  Write-Output ("{0:N3} {1:N3}" -f $s, $m)
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 100
}
`

// stdio 配置为 ['ignore', 'pipe', 'pipe']，因此 stdin 为 null、stdout/stderr 为可读流
type VolumeProcess = ChildProcessByStdio<null, Readable, Readable>

let proc: VolumeProcess | null = null
let running = false
// 最近一次采样值，新接入的渲染进程可以立即取到
let latest = { speaker: 0, microphone: 0, time: 0 }

const handleLine = (line: string) => {
  const parts = line.trim().split(/\s+/)
  if (parts.length < 2) return
  const speaker = parseFloat(parts[0])
  const microphone = parseFloat(parts[1])
  if (Number.isNaN(speaker) || Number.isNaN(microphone)) return
  latest = {
    // -1 表示端点不可用，统一按 0 处理，避免影响计算
    speaker: speaker < 0 ? 0 : Math.min(1, Math.max(0, speaker)),
    microphone: microphone < 0 ? 0 : Math.min(1, Math.max(0, microphone)),
    time: Date.now(),
  }
  sendEvent(BLIVE_EVENT_NAME.volume_sample, latest)
}

export const startMonitor = (): { success: boolean, msg?: string } => {
  if (!isWin) return { success: false, msg: '实时音量目前仅支持 Windows' }
  if (running) return { success: true }

  let child: VolumeProcess
  try {
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_SCRIPT], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (err: any) {
    return { success: false, msg: `无法启动系统音量采集: ${err?.message ?? err}` }
  }

  proc = child
  running = true
  let buffer = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk
    const lines = buffer.split(/\r?\n/)
    // 最后一段可能是不完整的行，留到下次拼接
    buffer = lines.pop() ?? ''
    for (const line of lines) handleLine(line)
  })
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk: string) => {
    const text = chunk.trim()
    if (text) log.warn('[blive] volume monitor stderr:', text)
  })
  child.on('exit', () => {
    running = false
    proc = null
  })
  child.on('error', (err) => {
    log.error('[blive] volume monitor error', err)
    running = false
    proc = null
  })

  return { success: true }
}

export const stopMonitor = () => {
  if (!proc) return
  running = false
  try {
    proc.kill()
  } catch {}
  proc = null
}

export const isMonitorRunning = () => running

export const getLatestSample = () => latest

app.on('before-quit', stopMonitor)
