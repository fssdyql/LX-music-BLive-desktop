// 同时限制全局、单实例及大流量任务；队列中取消的作业不会触发脚本。
interface Entry {
  owner: string
  full: boolean
  signal: AbortSignal
  run: () => void
  cancel: () => void
}
export class TestQueue {
  private readonly waiting: Entry[] = []
  private readonly active = new Map<string, number>()
  private running = 0
  private streams = 0
  private readonly serial: () => boolean

  constructor(serial: () => boolean) {
    this.serial = serial
  }

  private pump() {
    while (this.running < (this.serial() ? 2 : 8)) {
      const idx = this.waiting.findIndex(item => (!item.full || this.streams < 2) && (this.active.get(item.owner) ?? 0) < 4)
      if (idx == -1) return
      const [job] = this.waiting.splice(idx, 1)
      job.signal.removeEventListener('abort', job.cancel)
      this.running++
      if (job.full) this.streams++
      this.active.set(job.owner, (this.active.get(job.owner) ?? 0) + 1)
      job.run()
    }
  }

  async add<T>(owner: string, signal: AbortSignal, task: () => Promise<T>, full = false, front = false): Promise<T> {
    signal.throwIfAborted()
    return new Promise<T>((resolve, reject) => {
      const job: Entry = {
        owner,
        full,
        signal,
        cancel: () => {
          const idx = this.waiting.indexOf(job)
          if (idx != -1) this.waiting.splice(idx, 1)
          reject(signal.reason)
        },
        run: () => {
          void Promise.resolve().then(async() => {
            signal.throwIfAborted()
            return task()
          }).then(resolve, reject).finally(() => {
            this.running--
            if (full) this.streams--
            const count = this.active.get(owner)! - 1
            if (count) this.active.set(owner, count)
            else this.active.delete(owner)
            this.pump()
          })
        },
      }
      signal.addEventListener('abort', job.cancel, { once: true })
      if (front) this.waiting.unshift(job)
      else this.waiting.push(job)
      this.pump()
    })
  }
}
