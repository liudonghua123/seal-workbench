/**
 * 请求层：Tauri 桌面端走 Rust command（本地直连 SMP，无 Web Server）；
 * 浏览器环境回退到 FastAPI 代理，便于开发调试。
 */
const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

let invokeFn = null

async function ensureInvoke() {
  if (invokeFn) return invokeFn
  const mod = await import('@tauri-apps/api/core')
  invokeFn = mod.invoke
  return invokeFn
}

async function invoke(cmd, args) {
  const fn = await ensureInvoke()
  try {
    return await fn(cmd, args)
  } catch (error) {
    throw new Error(typeof error === 'string' ? error : (error?.message || String(error)))
  }
}

async function http(path, body) {
  const response = await fetch(`/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.detail || `Request failed (${response.status})`)
  return payload
}

function configArgs(config) {
  return {
    baseUrl: config.base_url || '',
    appKey: config.app_key || '',
    appSecret: config.app_secret || '',
    userId: config.user_id || '',
    extendIdentifier: config.extend_identifier || '',
    organizationId: config.organization_id || '',
    tagName: config.tag_name || '',
  }
}

export const api = {
  config: async () => {
    if (isTauri) {
      const view = await invoke('get_config', { config: configArgs({}) })
      // 与后端视图对齐：values 需含 app_secret 占位（空串）
      return { ...view, values: { ...view.values, app_secret: '' } }
    }
    const response = await fetch('/api/config')
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.detail || `Request failed (${response.status})`)
    return payload
  },

  seals: (config) =>
    isTauri
      ? invoke('list_seals', { config: configArgs(config) }).then((seals) => ({ seals }))
      : http('/seals', config),

  sign: (payload) =>
    isTauri
      ? invoke('sign_document', {
          config: configArgs(payload),
          fileData: payload.file_data,
          fileName: payload.file_name,
          docNumber: payload.doc_number,
          docTitle: payload.doc_title,
          description: payload.description || '',
          operator: payload.operator || '',
          smsId: payload.sms_id || '',
          placements: payload.placements,
        })
      : http('/sign', payload),

  verifyMessage: (payload) =>
    isTauri
      ? invoke('verify_message', {
          config: configArgs(payload),
          plaintext: payload.plaintext,
          signatureValue: payload.signature_value,
        }).then((valid) => ({ valid }))
      : http('/verify/message', payload),

  verifyPdf: (payload) =>
    isTauri
      ? invoke('verify_pdf', { fileData: payload.file_data })
      : http('/verify/pdf', payload),

  // 取出 API 调用日志（take 语义；浏览器模式由后端 /api/logs 提供）。
  takeApiLogs: async () => {
    if (isTauri) return invoke('take_api_logs_command', {})
    const response = await fetch('/api/logs')
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.detail || `Request failed (${response.status})`)
    return payload.logs ?? []
  },
}
