// 比较原始资源长度，而不是写入封面、歌词后的成品长度。
export interface AudioSize {
  size?: string | null
  sizeBytes?: number
}
export type AudioSizes = Partial<Record<LX.Quality, AudioSize>>
export const grades: LX.Quality[] = ['master', 'atmos_plus', 'atmos', 'hires', 'flac', 'wav', 'ape', '320k', '192k', '128k']
export const normalizeGrade = (grade: LX.Quality) => grade == 'flac24bit' ? 'hires' : grade
export const rankOf = (grade: LX.Quality) => grades.indexOf(normalizeGrade(grade))

// 旧歌单可能只有两位小数的显示值；单位不明或值缺失时不能据此拒绝。
const matches = (entry: AudioSize, bytes: number): boolean | null => {
  if (Number.isSafeInteger(entry.sizeBytes) && entry.sizeBytes! > 0) return entry.sizeBytes == bytes
  if (typeof entry.size != 'string') return null
  const text = entry.size.trim().match(/^(\d+(?:\.(\d{1,6}))?)\s*(B|[KMGT]I?B?)$/i)
  if (!text || Number(text[1]) <= 0) return null
  const unit = text[3].toUpperCase()
  const power = 'BKMGT'.indexOf(unit[0])
  const same = (base: number) => Number((bytes / base ** power).toFixed(text[2]?.length ?? 0)) == Number(text[1])
  // M/MB 等旧写法未注明进位制；只有两种解释都不符才可拒绝。
  return same(1024) || (!unit.includes('I') && same(1000))
}

export interface SizeResult {
  kind: 'match' | 'unverified' | 'lower' | 'route' | 'other'
  observed?: LX.Quality
}
export const compareSize = (sizes: AudioSizes, quality: LX.Quality, bytes?: number): SizeResult => {
  if (!Number.isSafeInteger(bytes) || !bytes || bytes < 0) return { kind: 'unverified' }
  const target = normalizeGrade(quality)
  const matched = new Set<LX.Quality>()
  let checked = false
  for (const [key, entry] of Object.entries(sizes)) {
    const grade = normalizeGrade(key as LX.Quality)
    if (!entry || !grades.includes(grade)) continue
    const result = matches(entry, bytes)
    if (result != null && grade == target) checked = true
    if (result) matched.add(grade)
  }
  if (!checked) return { kind: 'unverified' }
  if (matched.has(target)) return { kind: 'match', observed: target }
  if (!matched.size) return { kind: 'route' }
  const lower = [...matched].filter(grade => rankOf(grade) > rankOf(target))
  // 多个低档恰好同大小时，能判断发生了降级，不能捏造具体档位。
  if (lower.length) return lower.length == 1 ? { kind: 'lower', observed: lower[0] } : { kind: 'lower' }
  return matched.size == 1 ? { kind: 'other', observed: [...matched][0] } : { kind: 'other' }
}
export const sizeRejected = ({ kind }: SizeResult) => kind != 'unverified' && kind != 'match'

// 在脚本 IPC 边界复制，覆盖 types、_types 及嵌套对象，绝不改变本地的校验依据。
export const forUserApi = (value: any): any => {
  if (!value || typeof value != 'object') return value
  if (Array.isArray(value)) return value.map(forUserApi)
  return Object.fromEntries(Object.entries(value).filter(([key]) => key != 'sizeBytes').map(([key, data]) => [key, forUserApi(data)]))
}
