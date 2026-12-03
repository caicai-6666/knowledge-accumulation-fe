import { throwIfAborted } from './abortSignal.js'
import { LocalizedError, uiText } from '../i18n/index.js'
import { KNOWLEDGE_API_BASE_PATH, readAccessToken } from './authentication.js'
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_DESCRIPTION_MAX_LENGTH,
  FEEDBACK_MAX_FILES,
  FEEDBACK_PAGE_TITLE_MAX_LENGTH,
  FEEDBACK_PAGE_URL_MAX_LENGTH,
  FEEDBACK_SUGGESTION_MAX_LENGTH,
  modelFeedbackChannelStatus,
  modelFeedbackList,
  modelFeedbackPublish,
  modelFeedbackRead,
  modelFeedbackRecord,
  normalizeFeedbackUploadFile,
} from '../models/feedback.js'

const ACCEPTED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp'])
const hasOwn = (target, key) => Object.prototype.hasOwnProperty.call(target, key)

export class FeedbackApiError extends LocalizedError {
  constructor(message, { status = 0, payload = null } = {}) {
    super(message)
    this.name = 'FeedbackApiError'
    this.status = status
    this.payload = payload
  }
}

function extractDetailMessage(payload) {
  if (!payload) return ''
  if (typeof payload.detail === 'string') return payload.detail.trim()
  if (typeof payload.detail?.message === 'string') return payload.detail.message.trim()
  return ''
}

function buildFeedbackHttpError(response, payload, fallbackMessage, overrides = {}) {
  const detailMessage = extractDetailMessage(payload)
  const messages = {
    403: uiText('当前账号无权访问反馈功能'),
    ...overrides,
  }
  const enrichedPayload = payload && typeof payload === 'object' && typeof payload.detail?.feedback_id === 'string'
    ? { ...payload, existingFeedbackId: payload.detail.feedback_id }
    : payload
  const message = detailMessage || messages[response.status] || fallbackMessage
  return new FeedbackApiError(message, { status: response.status, payload: enrichedPayload })
}

export function createFeedbackApi({ storage, fetch: fetcher = globalThis.fetch, base = KNOWLEDGE_API_BASE_PATH } = {}) {
  const apiBase = `${base}/feedbacks`
  const resourceBase = `${base}/resource/feedbacks`
  const resolveStorage = () => storage || globalThis.window?.localStorage || globalThis.localStorage

  async function authorizedFetch(url, { signal, timeout = 75000, networkErrorMessage, ...init } = {}) {
    throwIfAborted(signal)
    const activeStorage = resolveStorage()
    const token = readAccessToken(activeStorage)
    if (!token) throw new FeedbackApiError(uiText('登录状态已失效，请重新登录'), { status: 401 })

    const controller = new AbortController()
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; controller.abort() }, timeout)
    try {
      const headers = new Headers(init.headers || {})
      headers.set('Authorization', `Bearer ${token}`)
      const response = await fetcher(url, {
        ...init,
        headers,
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'same-origin',
      })
      throwIfAborted(controller.signal)
      if (response.status === 401) {
        if (readAccessToken(activeStorage) !== token) {
          throw new FeedbackApiError(uiText('请求状态已更新，请重试'))
        }
        throw new FeedbackApiError(uiText('登录状态已失效，请重新登录'), { status: 401 })
      }
      return response
    } catch (error) {
      throwIfAborted(signal)
      if (timedOut) throw new FeedbackApiError(uiText('反馈服务请求超时，请重试'))
      if (error instanceof FeedbackApiError || error instanceof LocalizedError) throw error
      if (error instanceof TypeError) throw new FeedbackApiError(networkErrorMessage)
      throw error
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
  }

  async function readJsonPayload(response) {
    return await response.json().catch(error => {
      if (error?.name === 'AbortError') throw error
      return null
    })
  }

  async function getFeedbackChannelStatus({ signal } = {}) {
    const response = await authorizedFetch(`${apiBase}/channel-status`, {
      method: 'GET',
      signal,
      networkErrorMessage: uiText('无法连接反馈通道服务，请稍后重试'),
    })
    const payload = await readJsonPayload(response)
    if (response.status !== 200) {
      throw buildFeedbackHttpError(
        response,
        payload,
        uiText('反馈通道状态查询失败（{value0}）', { value0: response.status }),
        { 503: uiText('反馈通道服务暂不可用，请稍后重试') },
      )
    }
    try {
      return modelFeedbackChannelStatus(payload)
    } catch {
      throw new FeedbackApiError(uiText('反馈通道状态响应格式无效，请重试'), { status: response.status, payload })
    }
  }

  async function listFeedbacks({ limit = 50, offset = 0, signal } = {}) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) })
    const response = await authorizedFetch(`${apiBase}?${params.toString()}`, {
      method: 'GET',
      signal,
      networkErrorMessage: uiText('无法连接意见反馈服务，请稍后重试'),
    })
    const payload = await readJsonPayload(response)
    if (response.status !== 200) {
      throw buildFeedbackHttpError(
        response,
        payload,
        uiText('反馈列表读取失败（{value0}）', { value0: response.status }),
      )
    }
    try {
      return modelFeedbackList(payload)
    } catch {
      throw new FeedbackApiError(uiText('反馈列表响应格式无效，请刷新重试'), { status: response.status, payload })
    }
  }

  async function getFeedbackDetail(feedbackId, { signal } = {}) {
    if (typeof feedbackId !== 'string' || !feedbackId.trim()) {
      throw new FeedbackApiError(uiText('反馈编号格式无效'), { status: 422 })
    }
    const response = await authorizedFetch(`${apiBase}/${encodeURIComponent(feedbackId.trim())}`, {
      method: 'GET',
      signal,
      networkErrorMessage: uiText('无法连接意见反馈服务，请稍后重试'),
    })
    const payload = await readJsonPayload(response)
    if (response.status !== 200) {
      throw buildFeedbackHttpError(
        response,
        payload,
        uiText('反馈详情读取失败（{value0}）', { value0: response.status }),
        { 404: uiText('反馈记录不存在或无权查看') },
      )
    }
    try {
      return modelFeedbackRecord(payload)
    } catch {
      throw new FeedbackApiError(uiText('反馈详情响应格式无效，请刷新重试'), { status: response.status, payload })
    }
  }

  async function submitFeedback({ pageUrl, pageTitle = null, category, description, suggestion = null, requestId = null, files = [] } = {}) {
    const normalizedUrl = typeof pageUrl === 'string' ? pageUrl.trim() : ''
    if (!normalizedUrl || normalizedUrl.length > FEEDBACK_PAGE_URL_MAX_LENGTH) {
      throw new FeedbackApiError(uiText('来源页面地址须为 1–{value0} 个字符', { value0: FEEDBACK_PAGE_URL_MAX_LENGTH }), { status: 422 })
    }
    const normalizedTitle = typeof pageTitle === 'string' ? pageTitle.trim() || null : null
    if (normalizedTitle && normalizedTitle.length > FEEDBACK_PAGE_TITLE_MAX_LENGTH) {
      throw new FeedbackApiError(uiText('页面标题不能超过 {value0} 个字符', { value0: FEEDBACK_PAGE_TITLE_MAX_LENGTH }), { status: 422 })
    }
    if (!hasOwn(FEEDBACK_CATEGORIES, category)) {
      throw new FeedbackApiError(uiText('请选择有效的反馈类别'), { status: 422 })
    }
    const normalizedDescription = typeof description === 'string' ? description.trim() : ''
    if (!normalizedDescription || normalizedDescription.length > FEEDBACK_DESCRIPTION_MAX_LENGTH) {
      throw new FeedbackApiError(uiText('问题描述须为 1–{value0} 个字符', { value0: FEEDBACK_DESCRIPTION_MAX_LENGTH }), { status: 422 })
    }
    const normalizedSuggestion = typeof suggestion === 'string' ? suggestion.trim() || null : null
    if (normalizedSuggestion && normalizedSuggestion.length > FEEDBACK_SUGGESTION_MAX_LENGTH) {
      throw new FeedbackApiError(uiText('建议方案不能超过 {value0} 个字符', { value0: FEEDBACK_SUGGESTION_MAX_LENGTH }), { status: 422 })
    }
    const normalizedRequestId = typeof requestId === 'string' ? requestId.trim() || null : null
    if (normalizedRequestId && normalizedRequestId.length > 128) {
      throw new FeedbackApiError(uiText('幂等请求编号长度无效'), { status: 422 })
    }
    if (!Array.isArray(files) || files.length > FEEDBACK_MAX_FILES) {
      throw new FeedbackApiError(uiText('最多上传 {value0} 张截图', { value0: FEEDBACK_MAX_FILES }), { status: 422 })
    }

    let preparedFiles
    try {
      preparedFiles = files.map((file, index) => normalizeFeedbackUploadFile(file, index))
    } catch (error) {
      throw new FeedbackApiError(error, { status: 422 })
    }

    const requestInit = {
      method: 'POST',
      networkErrorMessage: uiText('连接中断，反馈提交结果未确认，请刷新反馈列表核对后再试'),
    }
    if (!preparedFiles.length) {
      requestInit.headers = { 'Content-Type': 'application/json' }
      requestInit.body = JSON.stringify({
        page_url: normalizedUrl,
        page_title: normalizedTitle,
        category,
        description: normalizedDescription,
        suggestion: normalizedSuggestion,
        request_id: normalizedRequestId,
      })
    } else {
      const formData = new FormData()
      formData.append('page_url', normalizedUrl)
      if (normalizedTitle) formData.append('page_title', normalizedTitle)
      formData.append('category', category)
      formData.append('description', normalizedDescription)
      if (normalizedSuggestion) formData.append('suggestion', normalizedSuggestion)
      if (normalizedRequestId) formData.append('request_id', normalizedRequestId)
      for (const item of preparedFiles) {
        formData.append('files', item.file, item.uploadName)
      }
      requestInit.body = formData
    }

    const response = await authorizedFetch(apiBase, requestInit)
    const payload = await readJsonPayload(response)
    if (response.status !== 201) {
      throw buildFeedbackHttpError(
        response,
        payload,
        uiText('提交反馈失败（{value0}）', { value0: response.status }),
        {
          409: uiText('当前不可重复提交反馈，请刷新通道状态后核对'),
          413: uiText('上传截图超出大小限制'),
          415: uiText('仅支持 png、jpg、jpeg、webp 格式截图'),
          422: uiText('反馈内容或附件格式不符合要求，请检查后重试'),
          429: uiText('提交过于频繁，请稍后重试'),
          503: uiText('反馈服务暂不可用，请稍后重试'),
        },
      )
    }
    try {
      return modelFeedbackPublish(payload)
    } catch {
      throw new FeedbackApiError(uiText('反馈已提交，但返回数据格式无效，请刷新列表确认'), { status: response.status, payload })
    }
  }

  async function markFeedbackRead(feedbackId) {
    if (typeof feedbackId !== 'string' || !feedbackId.trim()) {
      throw new FeedbackApiError(uiText('反馈编号格式无效'), { status: 422 })
    }
    const normalizedId = feedbackId.trim()
    const response = await authorizedFetch(`${apiBase}/${encodeURIComponent(normalizedId)}/read`, {
      method: 'POST',
      networkErrorMessage: uiText('无法连接意见反馈服务，标记已读失败'),
    })
    const payload = await readJsonPayload(response)
    if (response.status !== 200) {
      throw buildFeedbackHttpError(
        response,
        payload,
        uiText('标记已读失败（{value0}）', { value0: response.status }),
        {
          404: uiText('反馈记录不存在或无权操作'),
          409: uiText('反馈尚未收到处理结果，暂不可标记已读'),
        },
      )
    }
    try {
      return modelFeedbackRead(payload, normalizedId)
    } catch {
      throw new FeedbackApiError(uiText('标记已读响应格式无效，请刷新重试'), { status: response.status, payload })
    }
  }

  async function getFeedbackFileBlob(feedbackId, fileId, { signal } = {}) {
    if (typeof feedbackId !== 'string' || !feedbackId.trim() || typeof fileId !== 'string' || !fileId.trim()) {
      throw new FeedbackApiError(uiText('反馈截图标识无效'), { status: 422 })
    }
    const response = await authorizedFetch(
      `${resourceBase}/${encodeURIComponent(feedbackId.trim())}/files/${encodeURIComponent(fileId.trim())}`,
      {
        method: 'GET',
        signal,
        networkErrorMessage: uiText('无法连接反馈截图资源服务，请重试'),
      },
    )
    if (!response.ok) {
      const payload = await readJsonPayload(response)
      throw buildFeedbackHttpError(
        response,
        payload,
        uiText('截图读取失败（{value0}）', { value0: response.status }),
        {
          404: uiText('截图不存在或无权查看'),
          409: uiText('截图本地副本校验失败，暂无法查看'),
        },
      )
    }
    const contentType = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() || ''
    if (!ACCEPTED_IMAGE_MIME.has(contentType)) {
      throw new FeedbackApiError(uiText('反馈截图响应类型不受支持'), { status: response.status })
    }
    return await response.blob()
  }

  return {
    getFeedbackChannelStatus,
    listFeedbacks,
    getFeedbackDetail,
    submitFeedback,
    markFeedbackRead,
    getFeedbackFileBlob,
  }
}

const defaultFeedbackApi = createFeedbackApi()
export const getFeedbackChannelStatus = options => defaultFeedbackApi.getFeedbackChannelStatus(options)
export const listFeedbacks = options => defaultFeedbackApi.listFeedbacks(options)
export const getFeedbackDetail = (feedbackId, options) => defaultFeedbackApi.getFeedbackDetail(feedbackId, options)
export const submitFeedback = payload => defaultFeedbackApi.submitFeedback(payload)
export const markFeedbackRead = feedbackId => defaultFeedbackApi.markFeedbackRead(feedbackId)
export const getFeedbackFileBlob = (feedbackId, fileId, options) => defaultFeedbackApi.getFeedbackFileBlob(feedbackId, fileId, options)
