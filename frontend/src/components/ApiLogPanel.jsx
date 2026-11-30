import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ListMagnifyingGlass, CaretDown, CaretUp, Copy, Check, ArrowsOutSimple,
  X, CircleNotch, Gauge, Clock, Stamp,
} from '@phosphor-icons/react'
import { tr } from '../i18n.js'

const pretty = (value) => {
  try {
    return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

/**
 * 容错 JSON 解析：日志中的响应可能被截断（20k 上限），
 * 尝试补齐缺失的括号/引号后 parse，尽量恢复格式化视图。
 */
function parseLooseJson(text) {
  try {
    return { data: JSON.parse(text), complete: true }
  } catch { /* fall through */ }
  let candidate = text.trim()
  const quoteCount = (candidate.match(/"/g) || []).length
  if (quoteCount % 2 === 1) candidate += '"'
  const stack = []
  let inString = false
  let escape = false
  for (const ch of candidate) {
    if (escape) { escape = false; continue }
    if (ch === '\\') { escape = true; continue }
    if (ch === '"') { inString = !inString; continue }
    if (inString) continue
    if (ch === '{' || ch === '[') stack.push(ch)
    else if (ch === '}' || ch === ']') stack.pop()
  }
  while (stack.length) {
    candidate += stack.pop() === '{' ? '}' : ']'
  }
  try {
    return { data: JSON.parse(candidate), complete: false }
  } catch {
    return null
  }
}

/** 值过长时缩略显示，点击展开完整内容。 */
function ExpandableValue({ value }) {
  const [open, setOpen] = useState(false)
  const long = value.length > 96
  if (!long) return <span className="kv-val-text">{value}</span>
  return (
    <span className="kv-val-wrap">
      <span className="kv-val-text">{open ? value : `${value.slice(0, 96)}…`}</span>
      {!open && <span className="kv-more">[{value.length} chars]</span>}
      <button type="button" className="kv-toggle" onClick={() => setOpen((v) => !v)}>
        {open ? 'collapse' : 'expand'}
      </button>
    </span>
  )
}

function KvTable({ data, expandable = false }) {
  const entries = useMemo(() => {
    if (!data || typeof data !== 'object') return []
    if (Array.isArray(data)) return data.map((v, i) => [String(i + 1), pretty(v)])
    return Object.entries(data)
  }, [data])
  if (!entries.length) return <div className="kv-empty">—</div>
  return (
    <table className="kv-table">
      <tbody>
        {entries.map(([key, value]) => (
          <tr key={key}>
            <td className="kv-key" title={key}>{key}</td>
            <td className="kv-val">
              {expandable && typeof value === 'string'
                ? <ExpandableValue value={value} />
                : <span className="kv-val-text">{value}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard unavailable */ }
  }
  return (
    <button type="button" className="icon-button tiny" onClick={copy} aria-label="copy" title="Copy">
      {copied ? <Check size={12} /> : <Copy size={12} />}
    </button>
  )
}

function sizeLabel(bytes) {
  if (!bytes) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

/** 状态行：方法 + 完整 URL + 状态码 + 耗时 + 大小。 */
function MetaBar({ log }) {
  return (
    <div className="api-metabar">
      <span className={`api-method ${log.ok ? '' : 'bad'}`}>{log.method || 'POST'}</span>
      <span className="api-url" title={log.url}>{log.url}</span>
      <span className={`api-status-chip ${log.ok ? 'ok' : 'bad'}`}>
        <span className="dot" />
        {log.http_status ? `${log.http_status} ${log.ok ? 'OK' : 'Error'}` : 'Network Error'}
      </span>
      <span className="api-meta-item"><Clock size={12} />{log.elapsed_ms}ms</span>
      <span className="api-meta-item"><Gauge size={12} />{sizeLabel(log.response_size)}</span>
      <CopyButton text={`${log.method} ${log.url}\n\nRequest:\n${pretty(log.request)}\n\nResponse:\n${log.response}`} />
    </div>
  )
}

function LogDetail({ log }) {
  const [reqTab, setReqTab] = useState('params')
  const [resTab, setResTab] = useState('pretty')
  const [resView, setResView] = useState('text')

  const responseJson = useMemo(() => parseLooseJson(log.response), [log.response])
  const responseIsJson = Boolean(responseJson)

  const prettyResponse = useMemo(() => (
    responseJson ? JSON.stringify(responseJson.data, null, 2) : log.response
  ), [responseJson, log.response])

  const [showFull, setShowFull] = useState(false)
  const prettyClipped = showFull || prettyResponse.length <= 4000
    ? prettyResponse
    : prettyResponse.slice(0, 4000)

  return (
    <div className="api-detail">
      <MetaBar log={log} />

      <section className="api-detail-block">
        <header className="api-tabs" role="tablist">
          <span className="api-tabs-label">Request</span>
          {[['params', 'Params'], ['headers', 'Headers'], ['raw', 'Raw']].map(([tab, label]) => (
            <button
              key={tab}
              role="tab"
              aria-selected={reqTab === tab}
              className={`api-tab ${reqTab === tab ? 'active' : ''}`}
              onClick={() => setReqTab(tab)}
            >
              {label}
            </button>
          ))}
          <span className="api-tab-spacer" />
          <CopyButton text={pretty(log.request)} />
        </header>
        <div className="api-tab-body">
          {reqTab === 'params' && <KvTable data={log.request} expandable />}
          {reqTab === 'headers' && <KvTable data={log.request_headers} />}
          {reqTab === 'raw' && <pre className="api-pre">{pretty(log.request)}</pre>}
        </div>
      </section>

      <section className="api-detail-block">
        <header className="api-tabs" role="tablist">
          <span className="api-tabs-label">Response</span>
          {[['pretty', 'Pretty'], ['raw', 'Raw'], ['headers', 'Headers']].map(([tab, label]) => (
            <button
              key={tab}
              role="tab"
              aria-selected={resTab === tab}
              className={`api-tab ${resTab === tab ? 'active' : ''}`}
              onClick={() => setResTab(tab)}
              disabled={tab === 'pretty' && !responseIsJson}
              title={tab === 'pretty' && !responseIsJson ? 'Response is not JSON' : undefined}
            >
              {label}
            </button>
          ))}
          {resTab === 'pretty' && responseIsJson && (
            <span className="tiny-seg" role="tablist">
              {['text', 'table'].map((view) => (
                <button
                  key={view}
                  role="tab"
                  aria-selected={resView === view}
                  className={resView === view ? 'active' : ''}
                  onClick={() => setResView(view)}
                >
                  {view === 'text' ? 'Text' : 'Table'}
                </button>
              ))}
            </span>
          )}
          <span className="api-tab-spacer" />
          <CopyButton text={log.response} />
        </header>
        <div className="api-tab-body">
          {resTab === 'pretty' && responseIsJson && resView === 'text' && (
            <div className={`api-collapse ${!showFull && prettyResponse.length > 4000 ? 'clipped' : ''}`}>
              <pre className="api-pre">{prettyClipped}{!showFull && prettyResponse.length > 4000 ? '\n…' : ''}</pre>
            </div>
          )}
          {resTab === 'pretty' && responseIsJson && resView === 'table' && (
            <KvTable data={responseJson.data} expandable />
          )}
          {resTab === 'pretty' && !responseIsJson && <pre className="api-pre">{log.response}</pre>}
          {resTab === 'raw' && <pre className="api-pre">{log.response}</pre>}
          {resTab === 'headers' && <KvTable data={log.response_headers} />}
        </div>
        {resTab === 'pretty' && responseIsJson && resView === 'text' && prettyResponse.length > 4000 && (
          <button type="button" className="kv-toggle wide" onClick={() => setShowFull((v) => !v)}>
            {showFull ? 'Show less' : `Show all (${prettyResponse.length} chars)`}
          </button>
        )}
        {resTab === 'pretty' && responseIsJson && !responseJson.complete && (
          <p className="api-truncated-note">响应超长被截断，格式化视图可能不完整；Raw 为原始报文。</p>
        )}
      </section>
    </div>
  )
}

/** 每条日志独立维护展开状态，互不影响。 */
function LogRow({ log }) {
  const [open, setOpen] = useState(false)
  return (
    <li className={`api-log-item ${log.ok ? 'ok' : 'bad'} ${open ? 'open' : ''}`}>
      <button
        type="button"
        className="api-log-head"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="api-log-time">{log.time}</span>
        <span className={`api-log-method ${log.ok ? '' : 'bad'}`}>{log.method || 'POST'}</span>
        <span className="api-log-path" title={log.url}>{log.path}</span>
        <span className={`api-log-badge ${log.ok ? 'ok' : 'bad'}`}>
          {log.http_status || 'ERR'}
        </span>
        <span className="api-log-ms">{log.elapsed_ms}ms</span>
        <span className="api-log-caret">{open ? <CaretUp size={13} /> : <CaretDown size={13} />}</span>
      </button>
      {open && <LogDetail log={log} />}
    </li>
  )
}

export default function ApiLogPanel({ lang, logs, loading, onRefresh, onClear }) {
  const t = (key) => tr(lang, key)
  const [maximized, setMaximized] = useState(false)
  const listRef = useRef(null)

  const ordered = useMemo(() => [...logs].reverse(), [logs])

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0
  }, [logs.length, maximized])

  const panel = (
    <section className="panel api-log-panel">
      <header className="panel-header">
        <div>
          <h2>
            <ListMagnifyingGlass size={18} aria-hidden="true" /> {t('apiLog')}
            {logs.length > 0 && <span className="count">{logs.length}</span>}
          </h2>
          <p className="hint">{t('apiLogHint')}</p>
        </div>
        <div className="toolbar-group">
          <button className="icon-button" onClick={onRefresh} aria-label={t('apiLogRefresh')} disabled={loading} title={t('apiLogRefresh')}>
            <CircleNotch size={16} className={loading ? 'spin' : ''} />
          </button>
          <button className="button small" onClick={onClear} aria-label={t('apiLogClear')}>{t('apiLogClear')}</button>
          <button
            className="icon-button"
            onClick={() => setMaximized((v) => !v)}
            aria-label={maximized ? 'Restore' : 'Maximize'}
            title={maximized ? 'Restore' : 'Maximize'}
          >
            {maximized ? <X size={16} /> : <ArrowsOutSimple size={16} />}
          </button>
        </div>
      </header>
      {ordered.length === 0 ? (
        <div className="api-log-empty">
          <Stamp size={26} aria-hidden="true" />
          <p>{t('apiLogEmpty')}</p>
        </div>
      ) : (
        <ul className="api-log-list" ref={listRef}>
          {ordered.map((log) => (
            <LogRow key={log.id || `${log.time}-${log.path}`} log={log} />
          ))}
        </ul>
      )}
    </section>
  )

  if (maximized) {
    return (
      <div className="api-log-overlay" role="dialog" aria-modal="true" aria-label={t('apiLog')}>
        {panel}
      </div>
    )
  }
  return panel
}
