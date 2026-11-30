import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ListMagnifyingGlass, Copy, Check, ArrowsOutSimple,
  X, CircleNotch, Gauge, Clock, Stamp, CaretRight,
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

/** 状态行：方法 + 完整 URL + 状态码 + 耗时 + 大小。粘性吸顶，滚动时保持可见。 */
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

/**
 * 选中条目的详情：渲染在列表之外的独立固定区域，
 * 自身整体滚动（单一滚动容器），内部内容不再限高、互不覆盖。
 */
function LogDetail({ log }) {
  const [reqTab, setReqTab] = useState('params')
  const [resTab, setResTab] = useState('pretty')
  const [resView, setResView] = useState('text')

  const responseJson = useMemo(() => parseLooseJson(log.response), [log.response])
  const responseIsJson = Boolean(responseJson)

  const prettyResponse = useMemo(() => (
    responseJson ? JSON.stringify(responseJson.data, null, 2) : log.response
  ), [responseJson, log.response])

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
            <pre className="api-pre">{prettyResponse}</pre>
          )}
          {resTab === 'pretty' && responseIsJson && resView === 'table' && (
            <KvTable data={responseJson.data} expandable />
          )}
          {resTab === 'pretty' && !responseIsJson && <pre className="api-pre">{log.response}</pre>}
          {resTab === 'raw' && <pre className="api-pre">{log.response}</pre>}
          {resTab === 'headers' && <KvTable data={log.response_headers} />}
        </div>
        {resTab === 'pretty' && responseIsJson && !responseJson.complete && (
          <p className="api-truncated-note">响应超长被截断，格式化视图可能不完整；Raw 为原始报文。</p>
        )}
      </section>
    </div>
  )
}

/**
 * 列表行：只渲染行头，点击选中；详情不在这里渲染，
 * 由面板统一放在下方固定详情区（Postman 布局）。
 */
function LogRow({ log, selected, onSelect }) {
  return (
    <li className={`api-log-item ${log.ok ? 'ok' : 'bad'}`}>
      <button
        type="button"
        className={`api-log-head ${selected ? 'selected' : ''}`}
        onClick={() => onSelect(log)}
        aria-pressed={selected}
      >
        <span className="api-log-time">{log.time}</span>
        <span className={`api-log-method ${log.ok ? '' : 'bad'}`}>{log.method || 'POST'}</span>
        <span className="api-log-path" title={log.url}>{log.path}</span>
        <span className={`api-log-badge ${log.ok ? 'ok' : 'bad'}`}>
          {log.http_status || 'ERR'}
        </span>
        <span className="api-log-ms">{log.elapsed_ms}ms</span>
        <span className={`api-log-caret ${selected ? 'open' : ''}`}>
          <CaretRight size={12} />
        </span>
      </button>
    </li>
  )
}

const keyOf = (log) => log.id ?? `${log.time}-${log.path}`

export default function ApiLogPanel({ lang, logs, loading, onRefresh, onClear }) {
  const t = (key) => tr(lang, key)
  const [maximized, setMaximized] = useState(false)
  const [selectedId, setSelectedId] = useState(null)
  const listRef = useRef(null)

  const ordered = useMemo(() => [...logs].reverse(), [logs])

  // 选中项被清空/淘汰时，自动选中最新一条
  useEffect(() => {
    if (!ordered.length) {
      if (selectedId !== null) setSelectedId(null)
      return
    }
    if (!ordered.some((l) => keyOf(l) === selectedId)) {
      setSelectedId(keyOf(ordered[0]))
    }
  }, [ordered, selectedId])

  // 新日志到来时列表回到顶部
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0
  }, [logs.length, maximized])

  const selected = ordered.find((l) => keyOf(l) === selectedId) || null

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
        <>
          <div className="api-log-list-wrap">
            <ul className="api-log-list" ref={listRef}>
              {ordered.map((log) => (
                <LogRow
                  key={keyOf(log)}
                  log={log}
                  selected={selectedId === keyOf(log)}
                  onSelect={(l) => setSelectedId(keyOf(l))}
                />
              ))}
            </ul>
          </div>
          {selected && (
            <div className="api-log-detail-area">
              <LogDetail key={keyOf(selected)} log={selected} />
            </div>
          )}
        </>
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
