async function request(path, body) {
  const response = await fetch(`/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(payload.detail || `Request failed (${response.status})`)
  }
  return payload
}

export const api = {
  config: async () => {
    const response = await fetch('/api/config')
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.detail || `Request failed (${response.status})`)
    return payload
  },
  seals: (config) => request('/seals', config),
  sign: (payload) => request('/sign', payload),
  verifyMessage: (payload) => request('/verify/message', payload),
  verifyPdf: (payload) => request('/verify/pdf', payload),
  // 增量拉取 API 调用日志（后端游标模式：返回 id > since 的日志与新游标）。
  apiLogsSince: async (since) => {
    const response = await fetch(`/api/logs?since=${encodeURIComponent(since)}`)
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.detail || `Request failed (${response.status})`)
    return { logs: payload.logs ?? [], cursor: payload.cursor ?? since }
  },
  // 当前最新游标（Clear 后跳位，避免历史被重新灌回）。
  latestLogCursor: async () => {
    const response = await fetch('/api/logs/cursor')
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.detail || `Request failed (${response.status})`)
    return payload.cursor ?? 0
  },
}
