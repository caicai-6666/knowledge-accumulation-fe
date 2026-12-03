import { LocalizedError, uiText } from '../i18n/index.js'

export const FEEDBACK_CATEGORIES = {
  bug: '缺陷反馈',
  feature: '功能建议',
  data_issue: '数据问题',
}

export const FEEDBACK_RESULT_LABELS = {
  pending: '等待处理',
  resolved: '已解决',
  rejected: '已驳回',
  deferred: '已延期',
}

export const FEEDBACK_ALLOWED_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp']
export const FEEDBACK_ACCEPT = '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp'
export const FEEDBACK_MAX_FILES = 5
export const FEEDBACK_MAX_FILE_BYTES = 10 * 1024 * 1024
export const FEEDBACK_DESCRIPTION_MAX_LENGTH = 2000
export const FEEDBACK_SUGGESTION_MAX_LENGTH = 2000
export const FEEDBACK_PAGE_URL_MAX_LENGTH = 512
export const FEEDBACK_PAGE_TITLE_MAX_LENGTH = 128

const MIME_TO_EXTENSION = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
}

const hasOwn = (target, key) => Object.prototype.hasOwnProperty.call(target, key)
const isIsoTime = value => typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) && Number.isFinite(Date.parse(value))
const isNullableText = value => value === null || typeof value === 'string'
const isNullableTime = value => value === null || isIsoTime(value)
const invalid = () => { throw new LocalizedError(uiText('意见反馈响应格式无效，请刷新重试')) }

export function createFeedbackClientId() {
  const cryptoApi = globalThis.crypto
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID()
  if (typeof cryptoApi?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16)
    cryptoApi.getRandomValues(bytes)
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }
  return `fb-${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`
}

export function modelFeedbackChannelStatus(payload) {
  if (!payload || typeof payload !== 'object' || typeof payload.enabled !== 'boolean') return invalid()
  if (!isNullableText(payload.batch_id) || !isNullableText(payload.feedback_id)
    || !isNullableTime(payload.created_at) || !isNullableTime(payload.updated_at)
    || (payload.has_submitted !== null && typeof payload.has_submitted !== 'boolean')) {
    return invalid()
  }
  return {
    enabled: payload.enabled,
    batchId: payload.batch_id,
    createdAt: payload.created_at,
    updatedAt: payload.updated_at,
    hasSubmitted: payload.has_submitted,
    feedbackId: payload.feedback_id,
  }
}

export function modelFeedbackFile(item) {
  if (!item || typeof item !== 'object'
    || typeof item.file_id !== 'string' || !item.file_id.trim()
    || typeof item.file_extension !== 'string' || !FEEDBACK_ALLOWED_EXTENSIONS.includes(item.file_extension.toLowerCase())
    || typeof item.content_type !== 'string' || !item.content_type.trim()
    || !Number.isSafeInteger(item.size_bytes) || item.size_bytes < 0) {
    return invalid()
  }
  return {
    fileId: item.file_id,
    fileExtension: item.file_extension.toLowerCase(),
    contentType: item.content_type,
    sizeBytes: item.size_bytes,
  }
}

export function modelFeedbackRecord(item) {
  if (!item || typeof item !== 'object'
    || typeof item.feedback_id !== 'string' || !item.feedback_id.trim()
    || typeof item.batch_id !== 'string'
    || typeof item.userid !== 'string' || !item.userid.trim()
    || typeof item.page_url !== 'string'
    || !isNullableText(item.page_title)
    || !hasOwn(FEEDBACK_CATEGORIES, item.category)
    || typeof item.description !== 'string'
    || !isNullableText(item.suggestion)
    || !isNullableText(item.request_id)
    || !Array.isArray(item.files)
    || !hasOwn(FEEDBACK_RESULT_LABELS, item.result_status)
    || !isNullableText(item.result_description)
    || !isNullableTime(item.result_received_at)
    || !isNullableTime(item.result_read_at)
    || typeof item.is_unread !== 'boolean'
    || !isIsoTime(item.created_at)
    || !isIsoTime(item.updated_at)) {
    return invalid()
  }
  return {
    feedbackId: item.feedback_id,
    batchId: item.batch_id,
    userid: item.userid,
    pageUrl: item.page_url,
    pageTitle: item.page_title,
    category: item.category,
    description: item.description,
    suggestion: item.suggestion,
    requestId: item.request_id,
    files: item.files.map(modelFeedbackFile),
    resultStatus: item.result_status,
    resultDescription: item.result_description,
    resultReceivedAt: item.result_received_at,
    resultReadAt: item.result_read_at,
    isUnread: item.is_unread,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
  }
}

export function modelFeedbackList(payload) {
  if (!payload || typeof payload !== 'object'
    || !Number.isSafeInteger(payload.total) || payload.total < 0
    || !Number.isSafeInteger(payload.unread_count) || payload.unread_count < 0
    || !Array.isArray(payload.items)) {
    return invalid()
  }
  const items = payload.items.map(modelFeedbackRecord)
  const ids = new Set(items.map(item => item.feedbackId))
  if (ids.size !== items.length) return invalid()
  return {
    total: payload.total,
    unreadCount: payload.unread_count,
    items,
  }
}

export function modelFeedbackPublish(payload) {
  if (!payload || typeof payload !== 'object'
    || payload.status !== 'published'
    || typeof payload.duplicate !== 'boolean') {
    return invalid()
  }
  return {
    status: payload.status,
    duplicate: payload.duplicate,
    feedback: modelFeedbackRecord(payload.feedback),
  }
}

export function modelFeedbackRead(payload, expectedId) {
  if (!payload || typeof payload !== 'object'
    || payload.feedback_id !== expectedId
    || !isIsoTime(payload.result_read_at)
    || typeof payload.is_unread !== 'boolean') {
    return invalid()
  }
  return {
    feedbackId: payload.feedback_id,
    resultReadAt: payload.result_read_at,
    isUnread: payload.is_unread,
  }
}

export function normalizeFeedbackUploadFile(file, index = 0) {
  if (!file || typeof file.size !== 'number' || file.size <= 0) {
    throw new LocalizedError(uiText('第 {value0} 张截图文件内容不能为空', { value0: index + 1 }))
  }
  const rawName = typeof file.name === 'string' ? file.name.trim() : ''
  if (file.size > FEEDBACK_MAX_FILE_BYTES) {
    throw new LocalizedError(
      rawName
        ? uiText('「{value0}」超出 10 MiB 大小限制', { value0: rawName })
        : uiText('第 {value0} 张截图超出 10 MiB 大小限制', { value0: index + 1 }),
    )
  }
  const dotIndex = rawName.lastIndexOf('.')
  const nameExt = dotIndex > 0 ? rawName.slice(dotIndex + 1).toLowerCase() : ''
  const mime = typeof file.type === 'string' ? file.type.split(';')[0].trim().toLowerCase() : ''
  const mimeExt = MIME_TO_EXTENSION[mime] || ''

  if (nameExt && !FEEDBACK_ALLOWED_EXTENSIONS.includes(nameExt)) {
    throw new LocalizedError(uiText('「{value0}」格式不受支持，仅支持 png、jpg、jpeg、webp 截图', { value0: rawName }))
  }
  if (mime && !mimeExt && mime !== 'application/octet-stream') {
    throw new LocalizedError(
      rawName
        ? uiText('「{value0}」媒体类型不受支持，仅支持 png、jpg、jpeg、webp', { value0: rawName })
        : uiText('第 {value0} 张截图媒体类型不受支持，仅支持 png、jpg、jpeg、webp', { value0: index + 1 }),
    )
  }
  const extension = nameExt || mimeExt
  if (!extension) {
    throw new LocalizedError(uiText('仅支持 png、jpg、jpeg、webp 格式截图'))
  }
  const uploadName = nameExt ? rawName : `${rawName || `screenshot-${index + 1}`}.${extension}`
  return { file, uploadName, extension }
}

export function formatFeedbackFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function formatFeedbackTime(value, lang = 'zh') {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
}

export function createFeedbackFileCache({ maxEntries = 30, maxBytes = 50 * 1024 * 1024 } = {}) {
  const entries = new Map()
  let bytes = 0
  function remove(key) {
    const blob = entries.get(key)
    if (!blob) return
    bytes -= blob.size
    entries.delete(key)
  }
  return {
    get(key) {
      const blob = entries.get(key)
      if (blob) { entries.delete(key); entries.set(key, blob) }
      return blob
    },
    set(key, blob) {
      remove(key)
      if (!blob?.size || blob.size > maxBytes || maxEntries < 1) return
      while (entries.size >= maxEntries || bytes + blob.size > maxBytes) remove(entries.keys().next().value)
      entries.set(key, blob)
      bytes += blob.size
    },
    remove,
    clear() { entries.clear(); bytes = 0 },
  }
}
