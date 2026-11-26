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
}
