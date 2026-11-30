import axios from 'axios'
import { BASE_URL } from '../constants'

const HEADERS = { 'X-Requested-With': 'XMLHttpRequest' }
const PROVINCE_CODE = '410000'
const PAGE_SIZE = 10
const DB_NAME = 'workeasy-project-task-stats'
const DB_VERSION = 3
const STORE_NAME = 'monthly-cache'
const CACHE_REVISION = '3.2.3'

function monthRange(date = new Date()) {
  const year = date.getFullYear(), month = date.getMonth()
  const key = `${year}-${String(month + 1).padStart(2, '0')}`
  return { start: `${key}-01`, end: `${key}-${new Date(year, month + 1, 0).getDate()}`, key }
}
const cacheKey = month => `${month}:${CACHE_REVISION}`

function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('当前浏览器不支持 IndexedDB'))
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (db.objectStoreNames.contains(STORE_NAME)) db.deleteObjectStore(STORE_NAME)
      db.createObjectStore(STORE_NAME, { keyPath: 'cacheKey' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('打开本地缓存失败'))
    req.onblocked = () => reject(new Error('缓存升级被阻塞，请关闭其他 WorkEasy 页面后重试'))
  })
}
async function readCache(month) {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const store = tx.objectStore(STORE_NAME)
      const req = store.get(cacheKey(month))
      req.onsuccess = () => {
        if (req.result) return resolve(req.result)
      }
      req.onerror = () => reject(req.error || new Error('读取缓存失败'))
      tx.onabort = () => reject(tx.error || new Error('读取缓存失败'))
    })
  } finally { db.close() }
}
async function writeCache(record) {
  const db = await openDb()
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put({ ...record, cacheKey: cacheKey(record.month), cacheRevision: CACHE_REVISION })
      tx.oncomplete = resolve
      tx.onerror = () => reject(tx.error || new Error('写入缓存失败'))
      tx.onabort = () => reject(tx.error || new Error('写入缓存失败'))
    })
  } finally { db.close() }
}
function listOf(data) {
  if (Array.isArray(data?.list)) return data.list
  if (Array.isArray(data?.data?.list)) return data.data.list
  if (Array.isArray(data?.data)) return data.data
  throw new Error('列表接口返回格式异常，请检查登录状态')
}
function pagesOf(data) {
  const direct = Number(data?.allpage ?? data?.all_page ?? data?.total_page ?? data?.data?.allpage ?? data?.data?.all_page)
  if (Number.isFinite(direct) && direct > 0) return direct
  const total = Number(data?.total ?? data?.data?.total)
  return Number.isFinite(total) && total > 0 ? Math.ceil(total / PAGE_SIZE) : 1
}
async function fetchPages(urlForPage) {
  const first = await axios.get(urlForPage(1), { headers: HEADERS, withCredentials: true })
  const all = [...listOf(first.data)], totalPages = pagesOf(first.data)
  for (let page = 2; page <= totalPages; page += 2) {
    const batch = [page, page + 1].filter(p => p <= totalPages)
    const rows = await Promise.all(batch.map(async p => listOf((await axios.get(urlForPage(p), { headers: HEADERS, withCredentials: true })).data)))
    rows.forEach(rowsForPage => all.push(...rowsForPage))
  }
  return all
}
function query(values) {
  const params = new URLSearchParams()
  Object.entries(values).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') params.append(k, String(v)) })
  return params.toString()
}
const clean = value => String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim()
const projectKey = value => clean(value).replace(/[\u3000\s]+/g, '')
const getContractName = row => clean(row?.name ?? row?.contract_name ?? row?.project_name)
function getRegion(row) {
  const county = clean(row?.key10 ?? row?.county_name ?? row?.district_name ?? row?.area_name ?? row?.county ?? row?.district ?? row?.fire_county_name ?? row?.region_name)
  if (county) return county
  const city = clean(row?.city_str ?? row?.city_name)
  if (city) return city
  const code = clean(row?.key8 ?? row?.city_code ?? row?.city_id ?? row?.city_uuid ?? row?.city)
  return code ? `城市编码 ${code}` : '地区未填写'
}
function getTaskStatus(task) {
  const code = task?.task_status_int
  if (code !== undefined && code !== null && code !== '') {
    if (Number(code) === 5) return 'pending'
    if (Number(code) === 6) return 'approved'
    if (Number(code) === 4) return 'executing'
    return 'other'
  }
  const label = clean(task?.task_status)
  if (label === '待审核') return 'pending'
  if (label === '审核通过') return 'approved'
  if (label === '执行中') return 'executing'
  return 'other'
}
function isTestTask(task) {
  if (task?.type_int !== undefined && task?.type_int !== null && task?.type_int !== '') return Number(task.type_int) === 5
  return clean(task?.type) === '测试'
}
function getSubmissionDate(task) {
  const value = clean(task?.commit_time)
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : ''
}
function isWithinMonth(task, start, end) {
  const date = getSubmissionDate(task)
  return Boolean(date && date >= start && date <= end)
}

async function fetchContracts() {
  const contracts = await fetchPages(page => `${BASE_URL}/admin/contract/index.html?${query({
    page, key: '', key2: '', key3: 0, key5: '', key6: 1, key7: PROVINCE_CODE,
    key8: '', key9: '', key10: '', project_leader: '', expireC: '', unexpireC: '',
    id: '', uuid: '', start: '', end: '', contract_type: '', contract_wb_name: '',
    sign_end_start: '', sign_end_end: '', project_leader_name: '', get_contract_id: ''
  })}`)
  return contracts.filter(c => getContractName(c)).map(contract => ({
    id: clean(contract?.id ?? contract?.contract_id ?? contract?.uuid) || getContractName(contract),
    name: getContractName(contract),
    leader: clean(contract?.project_leader_name) || '负责人未填写',
    region: getRegion(contract),
    fireAgency: clean(contract?.fire_agency),
    contractNumber: clean(contract?.contract_no ?? contract?.contract_number ?? contract?.contract_sn) || '—'
  }))
}
async function fetchFresh(date = new Date(), cached = null) {
  const { start, end, key } = monthRange(date)
  const contracts = cached ? cached.projects : await fetchContracts()
  const projectsRefreshedAt = cached ? cached.projectsRefreshedAt || cached.refreshedAt : new Date().toISOString()
  const tasks = await fetchPages(page => {
    const params = new URLSearchParams([
      ['page', String(page)], ['key', start], ['key2', end],
      ['key3[]', '5'], ['key3[]', '6'], ['key4', ''], ['key5[]', '5'],
      ['key6', '0'], ['key7', ''], ['key8', ''], ['fire_g_uuid', ''],
      ['fire_p_uuid', ''], ['fire_uuid', ''], ['header_name', '']
    ])
    return `${BASE_URL}/admin/task/index.html?${params}`
  })
  const groups = new Map()
  const statusCounts = { pending: 0, approved: 0, executing: 0, other: 0 }
  const rejectedCounts = { nonTest: 0, outsideMonth: 0, invalidStatus: 0 }
  const eligibleTasks = []
  for (const task of tasks) {
    const status = getTaskStatus(task)
    statusCounts[status] = (statusCounts[status] || 0) + 1

    // 双重校验：即使服务端筛选参数失效，也只允许本月测试任务进入完成统计。
    if (!isTestTask(task)) {
      rejectedCounts.nonTest++
      continue
    }
    if (!isWithinMonth(task, start, end)) {
      rejectedCounts.outsideMonth++
      continue
    }
    if (status !== 'pending' && status !== 'approved') {
      rejectedCounts.invalidStatus++
      continue
    }

    eligibleTasks.push(task)
    const name = projectKey(task?.contract_name)
    if (!name) continue
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(task)
  }
  let matchedTasks = 0
  const projects = contracts.map(contract => {
    const matched = groups.get(projectKey(contract.name)) || []
    matchedTasks += matched.length
    return { ...contract, completed: matched.length > 0, taskCount: matched.length, matchedTasks: matched.map(task => ({ id: task.id ?? task.uuid ?? task.task_sn, name: clean(task.task_name), taskSn: clean(task.task_sn), type: clean(task.type) || (Number(task.type_int) === 5 ? '测试' : '未知'), typeInt: task.type_int ?? null, status: getTaskStatus(task), statusText: clean(task.task_status), commitTime: clean(task.commit_time), submissionDate: getSubmissionDate(task) })) }
  })
  return { projectsRefreshedAt, month: key, start, end, provinceCode: PROVINCE_CODE, projects,
    sourceCounts: { contracts: contracts.length, tasks: tasks.length, eligibleTasks: eligibleTasks.length, matchedTasks }, statusCounts, rejectedCounts }
}

export async function getCachedProjectTaskStatistics(date = new Date()) {
  return readCache(monthRange(date).key)
}
export async function refreshProjectTaskStatistics(date = new Date(), cached = null) {
  if (cached && (cached.month !== monthRange(date).key || !Array.isArray(cached.projects))) throw new Error('本月无有效项目缓存，请刷新全部数据')
  const record = { ...await fetchFresh(date, cached), refreshedAt: new Date().toISOString() }
  try {
    await writeCache(record)
    return { ...record, cacheSaved: true, cacheError: '' }
  } catch (error) {
    console.error('统计数据已获取，但写入 IndexedDB 缓存失败：', error)
    return { ...record, cacheSaved: false, cacheError: error?.message || '本地缓存写入失败' }
  }
}
