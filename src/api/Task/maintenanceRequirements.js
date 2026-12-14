import requirements from '../../data/maintenanceRequirements.json'

// 系统、设备和检查项独立匹配；相同设备出现在多个系统且无系统信息时不猜测。
const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase()
  .replace(/[\s，。；;、:：()（）【】\[\]_.。－—–/\\]+/g, '')

const systemAliases = {
  '消火栓灭火系统': ['消火栓(自动寻的灭火装置)灭火系统:临时高压系统', '消火栓灭火系统:临时高压系统']
}
const deviceAliases = {
  '消防水泵及控制柜': ['消防水泵(消防泵，喷淋泵，等所有消防专门用途的泵)及控制柜'],
  '消防水泵接合器': ['水泵接合器'],
  '系统联锁试验（新规范）': ['联动控制功能(新规范)'],
  '管道及阀门': ['管道及阀门标识']
}
const checkAliases = {
  '试验消火栓出水压力、静压及水质': ['试验屋顶消火栓出水压力.静压及水质(如有分区应对每分区最不利点处消火栓做测试)']
}
const labels = (value, aliases) => [value, ...(aliases[value] || [])]
const variants = (value, aliases) => labels(value, aliases).map(normalize)
const normalizePath = value => normalize(String(value ?? '').replace(/[－–—]/g, '-'))

// 任务表把系统、子类型和设施放在同一列。精确识别完整路径，
// 不必放宽「阀门」「喷头」等短名称的模糊匹配，也能保留原始空值。
const exactDevicePaths = new Map()
for (const [systemName, devices] of Object.entries(requirements)) {
  for (const systemLabel of labels(systemName, systemAliases)) {
    const [name, subtype] = systemLabel.split(':')
    for (const [deviceName, checks] of Object.entries(devices)) {
      for (const deviceLabel of labels(deviceName, deviceAliases)) {
        for (const path of [systemLabel + '-' + deviceLabel, [name, subtype || '无分类', deviceLabel].join('-')]) {
          const key = normalizePath(path)
          if (!exactDevicePaths.has(key)) exactDevicePaths.set(key, new Set())
          exactDevicePaths.get(key).add(checks)
        }
      }
    }
  }
}
const entries = Object.entries(requirements).flatMap(([systemName, devices]) =>
  Object.entries(devices).flatMap(([deviceName, checks]) =>
    Object.entries(checks).filter(([, detail]) => typeof detail?.['测试方法和要求'] === 'string' && detail['测试方法和要求'].trim())
      .map(([itemName, detail]) => ({
        systemName, deviceName,
        systemVariants: variants(systemName, systemAliases),
        deviceVariants: variants(deviceName, deviceAliases),
        checkVariants: variants(itemName, checkAliases),
        requirement: detail['测试方法和要求'],
        methodSource: detail['方法来源'] || null
      }))
  )
)
// 这里必须包含方法为 null 的系统，防止预作用系统误取湿式系统的测试方法。
const allSystems = Object.keys(requirements)
const allDeviceEntries = Object.entries(requirements).flatMap(([systemName, devices]) =>
  Object.keys(devices).map(deviceName => ({ systemName, deviceVariants: variants(deviceName, deviceAliases) }))
)
const containsVariant = (input, values) => values.some(value => value.length >= 3 && input.includes(value))
function matchScore(input, values) {
  if (values.some(value => input === value)) return 5
  if (containsVariant(input, values)) return 4
  if (input.length >= 4 && values.some(value => value.includes(input))) return 2
  return 0
}
function sourceLabel(source) {
  if (!source) return ''
  const type = String(source['类型'] || '')
  if (type.includes('报告PDF') && source['报告ID'])
    return '报告 ' + source['报告ID'] + (source['PDF页码'] ? ' · PDF第' + source['PDF页码'] + '页' : '')
  return type
}
export function findMaintenanceRequirementDetail(system, item) {
  const s = normalize(system), i = normalize(item)
  if (!s || !i) return null
  const exact = exactDevicePaths.get(normalizePath(system))
  if (exact) {
    if (exact.size !== 1) return null
    const checks = exact.values().next().value
    const itemName = normalize(String(item).normalize('NFKC').replace(/^\s*[a-z][.、)]\s*/i, ''))
    let best = null, bestScore = 3, tied = false
    for (const [name, detail] of Object.entries(checks)) {
      const score = matchScore(itemName, variants(name, checkAliases))
      if (score < 4 || score < bestScore) continue
      if (score === bestScore) {
        tied = true
      } else {
        best = detail
        bestScore = score
        tied = false
      }
    }
    const text = best?.['测试方法和要求']
    if (tied || typeof text !== 'string' || !text.trim()) return null
    return { text, source: sourceLabel(best['方法来源']) }
  }
  const explicit = allSystems.filter(name => containsVariant(s, variants(name, systemAliases)))
  if (!explicit.length) {
    const deviceSystems = new Set(allDeviceEntries.filter(x => matchScore(s, x.deviceVariants) > 0).map(x => x.systemName))
    if (deviceSystems.size > 1) return null
  }
  const candidates = entries.flatMap(entry => {
    if (explicit.length && !explicit.includes(entry.systemName)) return []
    const deviceScore = matchScore(s, entry.deviceVariants)
    const itemScore = matchScore(i, entry.checkVariants)
    if (!deviceScore || itemScore < 4) return []
    return [{ entry, score: matchScore(s, entry.systemVariants) * 10 + deviceScore * 3 + itemScore }]
  }).sort((a, b) => b.score - a.score)
  if (!candidates.length) return null
  const best = candidates[0]
  if (candidates.length > 1 && candidates[1].score === best.score &&
      candidates[1].entry.requirement !== best.entry.requirement) return null
  return { text: best.entry.requirement, source: sourceLabel(best.entry.methodSource) }
}
export function findMaintenanceRequirement(system, item) {
  return findMaintenanceRequirementDetail(system, item)?.text || ''
}
