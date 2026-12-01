import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { driver } from 'driver.js'
import 'driver.js/dist/driver.css'
import * as pdfjsLib from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  Gear, Sun, Moon, Translate, UploadSimple, FilePdf, CaretLeft, CaretRight,
  Minus, Plus, Trash, DownloadSimple, CheckCircle, WarningCircle, ShieldCheck, Stamp, Question,
} from '@phosphor-icons/react'
import { api } from './api.js'
import { tr } from './i18n.js'
import SettingsDialog from './components/SettingsDialog.jsx'
import SealLibrary from './components/SealLibrary.jsx'
import VerifyPanel from './components/VerifyPanel.jsx'
import ApiLogPanel from './components/ApiLogPanel.jsx'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc

const CONFIG_KEYS = [
  'base_url', 'app_key', 'app_secret', 'user_id',
  'extend_identifier', 'organization_id', 'tag_name',
]
const EMPTY_CONFIG = Object.fromEntries(CONFIG_KEYS.map((key) => [key, '']))

function loadOverrides() {
  try {
    const raw = localStorage.getItem('seal-workbench-overrides') || localStorage.getItem('seal-workbench-config') || '{}'
    const stored = JSON.parse(raw)
    return { ...EMPTY_CONFIG, ...Object.fromEntries(CONFIG_KEYS.map((key) => [key, stored[key] || ''])) }
  } catch {
    return { ...EMPTY_CONFIG }
  }
}

const uid = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`)

export default function App() {
  const [lang, setLang] = useState(() => localStorage.getItem('seal-workbench-lang') || 'en')
  const [theme, setTheme] = useState(() => localStorage.getItem('seal-workbench-theme') || 'light')
  const [serverConfig, setServerConfig] = useState(null)
  const [overrides, setOverrides] = useState(loadOverrides)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [toast, setToast] = useState(null)

  const [file, setFile] = useState(null)
  const [fileData, setFileData] = useState('')
  const [pdfDoc, setPdfDoc] = useState(null)
  const [numPages, setNumPages] = useState(0)
  const [pageNum, setPageNum] = useState(1)
  const [scale, setScale] = useState(1)
  const [pageDims, setPageDims] = useState({ width: 595, height: 842 })
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [dragOver, setDragOver] = useState(false)

  const [seals, setSeals] = useState([])
  const [armedId, setArmedId] = useState(null)
  const [loadingSeals, setLoadingSeals] = useState(false)
  const [placements, setPlacements] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const [docNumber, setDocNumber] = useState(`DOC-${Date.now()}`)
  const [docTitle, setDocTitle] = useState('')
  const [operator, setOperator] = useState('')
  const [smsId, setSmsId] = useState('')
  const [description, setDescription] = useState('')

  const [busy, setBusy] = useState('')
  const [signed, setSigned] = useState(null)
  const [verifyResult, setVerifyResult] = useState(null)
  const [apiLogs, setApiLogs] = useState([])

  const canvasRef = useRef(null)
  const stageRef = useRef(null)
  const dragRef = useRef(null)
  const uploadRef = useRef(null)
  const sealLibraryRef = useRef(null)
  const signFormRef = useRef(null)
  const toolbarRef = useRef(null)
  const stagePanelRef = useRef(null)
  const signButtonRef = useRef(null)
  const verifyPanelRef = useRef(null)
  const helpButtonRef = useRef(null)
  const driverRef = useRef(null)
  const t = (key) => tr(lang, key)
  const config = useMemo(() => {
    const defaults = serverConfig?.values ?? EMPTY_CONFIG
    const active = Object.fromEntries(CONFIG_KEYS.filter((key) => overrides[key]).map((key) => [key, overrides[key]]))
    return { ...EMPTY_CONFIG, ...defaults, ...active }
  }, [serverConfig, overrides])
  const configReady = Boolean(config.base_url && config.app_key && (overrides.app_secret || serverConfig?.configured?.app_secret))

  useEffect(() => {
    let active = true
    api.config()
      .then((data) => { if (active) setServerConfig(data) })
      .catch((error) => { if (active) setToast({ text: error.message, kind: 'bad' }) })
    return () => { active = false }
  }, [])

  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('seal-workbench-theme', theme) }, [theme])
  useEffect(() => { document.documentElement.lang = lang; localStorage.setItem('seal-workbench-lang', lang) }, [lang])
  useEffect(() => { if (!toast) return; const id = setTimeout(() => setToast(null), 3600); return () => clearTimeout(id) }, [toast])

  // 轮询 API 调用日志（游标增量拉取：多标签页互不干扰，刷新页面可恢复近期历史）。
  const logCursorRef = useRef(0)
  const pollApiLogs = useCallback(() => {
    api.apiLogsSince?.(logCursorRef.current)
      .then(({ logs, cursor }) => {
        logCursorRef.current = cursor
        if (Array.isArray(logs) && logs.length) setApiLogs((prev) => [...prev, ...logs].slice(-200))
      })
      .catch(() => { /* 面板不可用时静默 */ })
  }, [])
  const clearApiLogs = useCallback(() => {
    setApiLogs([])
    // 游标跳到后端最新位置：此后只拉新日志，历史不会在下次轮询时灌回。
    api.latestLogCursor?.()
      .then((cursor) => { logCursorRef.current = cursor })
      .catch(() => { /* 取不到就保持原游标，最多灌回一轮 */ })
  }, [])
  useEffect(() => {
    if (!api.apiLogsSince) return
    pollApiLogs()
    const id = setInterval(pollApiLogs, 2000)
    return () => clearInterval(id)
  }, [pollApiLogs])

  function buildTour() {
    const exists = (ref) => Boolean(ref.current)
    const steps = [
      exists(uploadRef) && {
        element: uploadRef.current,
        popover: { title: t('tourUploadTitle'), description: t('tourUpload') },
      },
      exists(sealLibraryRef) && {
        element: sealLibraryRef.current,
        popover: { title: t('tourSealsTitle'), description: t('tourSeals') },
      },
      exists(signFormRef) && {
        element: signFormRef.current,
        popover: { title: t('tourMetaTitle'), description: t('tourMeta') },
      },
      exists(stagePanelRef) && {
        element: stagePanelRef.current,
        popover: { title: t('tourStageTitle'), description: t('tourStage') },
      },
      exists(toolbarRef) && {
        element: toolbarRef.current,
        popover: { title: t('tourToolbarTitle'), description: t('tourToolbar') },
      },
      exists(signButtonRef) && {
        element: signButtonRef.current,
        popover: { title: t('tourSignTitle'), description: t('tourSign') },
      },
      exists(verifyPanelRef) && {
        element: verifyPanelRef.current,
        popover: { title: t('tourVerifyTitle'), description: t('tourVerify') },
      },
    ].filter(Boolean)
    if (steps.length === 0) return null
    return driver({
      showProgress: true,
      allowClose: true,
      smoothScroll: true,
      overlayColor: 'rgb(30, 27, 75)',
      overlayOpacity: 0.6,
      stagePadding: 8,
      stageRadius: 16,
      nextBtnText: t('tourNext'),
      prevBtnText: t('tourPrev'),
      doneBtnText: t('tourDone'),
      progressText: t('tourProgress'),
      steps,
      onDestroyed: () => localStorage.setItem('seal-workbench-tour', 'seen'),
    })
  }

  function startTour() {
    driverRef.current?.destroy()
    const tour = buildTour()
    if (tour) {
      driverRef.current = tour
      tour.drive()
    } else {
      setToast({ text: t('tourUnavailable'), kind: 'bad' })
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!localStorage.getItem('seal-workbench-tour')) startTour()
    }, 600)
    return () => clearTimeout(timer)
  }, [lang, serverConfig])

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return
    let cancelled = false
    pdfDoc.getPage(pageNum).then((page) => {
      if (cancelled) return
      const base = page.getViewport({ scale: 1 })
      setPageDims({ width: base.width, height: base.height })
      const vp = page.getViewport({ scale })
      setViewport({ width: vp.width, height: vp.height })
      const canvas = canvasRef.current
      const ctx = canvas.getContext('2d')
      canvas.width = Math.round(vp.width)
      canvas.height = Math.round(vp.height)
      canvas.style.width = `${vp.width}px`
      canvas.style.height = `${vp.height}px`
      page.render({ canvasContext: ctx, viewport: vp })
    })
    return () => { cancelled = true }
  }, [pdfDoc, pageNum, scale])

  async function handleFile(input) {
    const selected = input?.files?.[0]
    if (!selected || selected.type !== 'application/pdf') return
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = reject
      reader.readAsDataURL(selected)
    })
    const raw = dataUrl.split(',')[1]
    const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))
    const doc = await pdfjsLib.getDocument({ data: bytes }).promise
    setFile(selected)
    setFileData(dataUrl)
    setPdfDoc(doc)
    setNumPages(doc.numPages)
    setPageNum(1)
    setPlacements([])
    setSigned(null)
    setDocTitle(selected.name.replace(/\.pdf$/i, ''))
    setToast({ text: selected.name, kind: 'ok' })
  }

  async function loadSeals() {
    if (!configReady) return setToast({ text: t('required'), kind: 'bad' })
    setLoadingSeals(true)
    try {
      const result = await api.seals(config)
      setSeals(result.seals || [])
      setToast({ text: `${result.seals?.length || 0} seals`, kind: 'ok' })
    } catch (error) {
      setToast({ text: error.message, kind: 'bad' })
    } finally {
      setLoadingSeals(false)
    }
  }

  function saveSettings(draft) {
    const next = {}
    for (const key of CONFIG_KEYS) {
      const value = (draft[key] ?? '').trim()
      const defaultValue = key === 'app_secret' ? '' : (serverConfig?.values?.[key] ?? '')
      next[key] = value && value !== defaultValue ? value : ''
    }
    setOverrides(next)
    localStorage.setItem('seal-workbench-overrides', JSON.stringify(next))
    localStorage.removeItem('seal-workbench-config')
    setSettingsOpen(false)
    setToast({ text: t('saved'), kind: 'ok' })
  }

  function resetSettings() {
    setOverrides({ ...EMPTY_CONFIG })
    localStorage.removeItem('seal-workbench-overrides')
    localStorage.removeItem('seal-workbench-config')
    setSettingsOpen(false)
    setToast({ text: t('resetToServer'), kind: 'ok' })
  }

  function addPlacement(seal, x, y) {
    if (!seal || !viewport.width) return
    const size = Math.min(110, Math.max(56, viewport.width * 0.14))
    const placement = {
      id: uid(), seal_id: seal.id, seal_name: seal.name, seal_type: seal.type,
      page: pageNum, x, y, width: size, height: size,
      page_width: pageDims.width, page_height: pageDims.height,
      display_width: viewport.width, display_height: viewport.height,
      print_height: '', append_date: 'no',
    }
    setPlacements((prev) => [...prev, placement])
    setSelectedId(placement.id)
    setArmedId(null)
  }

  function stagePoint(event) {
    const rect = stageRef.current.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  function onStageClick(event) {
    if (!armedId || event.target.closest('.placed-seal')) return
    const seal = seals.find((item) => item.id === armedId)
    const point = stagePoint(event)
    addPlacement(seal, point.x, point.y)
  }

  function onStageDrop(event) {
    event.preventDefault()
    setDragOver(false)
    const id = event.dataTransfer.getData('application/x-seal-id')
    const seal = seals.find((item) => item.id === id)
    const point = stagePoint(event)
    addPlacement(seal, point.x, point.y)
  }

  function startPointer(event, placement, mode) {
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      id: placement.id, mode,
      startX: event.clientX, startY: event.clientY,
      origX: placement.x, origY: placement.y,
      origW: placement.width, origH: placement.height,
    }
    setSelectedId(placement.id)
  }

  function movePointer(event) {
    const drag = dragRef.current
    if (!drag) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    setPlacements((prev) => prev.map((p) => {
      if (p.id !== drag.id) return p
      if (drag.mode === 'move') return { ...p, x: drag.origX + dx, y: drag.origY + dy }
      return { ...p, width: Math.max(48, drag.origW + dx), height: Math.max(48, drag.origH + dy) }
    }))
  }

  function endPointer() { dragRef.current = null }

  function onSealKey(event, placement) {
    const step = event.shiftKey ? 12 : 3
    if (event.key.startsWith('Arrow')) {
      event.preventDefault()
      const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
      setPlacements((prev) => prev.map((p) => p.id === placement.id ? { ...p, x: p.x + delta[0], y: p.y + delta[1] } : p))
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      setPlacements((prev) => prev.filter((p) => p.id !== placement.id))
    }
  }

  async function signDocument() {
    if (!configReady || !fileData || placements.length === 0) return setToast({ text: t('required'), kind: 'bad' })
    setBusy('sign')
    setSigned(null)
    try {
      const result = await api.sign({
        ...config, file_data: fileData, file_name: file.name,
        doc_number: docNumber, doc_title: docTitle || file.name,
        operator: operator || config.user_id || config.app_key,
        description, sms_id: smsId, placements,
      })
      setSigned(result)
      setToast({ text: t('signResult'), kind: 'ok' })
    } catch (error) {
      setToast({ text: error.message, kind: 'bad' })
    } finally {
      setBusy('')
    }
  }

  async function runVerification(kind, payload) {
    setBusy(kind)
    setVerifyResult(null)
    try {
      const result = kind === 'verify' ? await api.verifyMessage(payload) : await api.verifyPdf(payload)
      setVerifyResult(result)
    } catch (error) {
      setToast({ text: error.message, kind: 'bad' })
    } finally {
      setBusy('')
    }
  }

  const steps = [
    { key: 'step1', done: configReady },
    { key: 'step2', done: Boolean(pdfDoc) },
    { key: 'step3', done: placements.length > 0 },
    { key: 'step4', done: Boolean(signed) },
    { key: 'step5', done: Boolean(verifyResult) },
  ]
  const visiblePlacements = placements.filter((p) => p.page === pageNum)
  const signedHref = signed?.signed_doc
    ? (signed.signed_doc.startsWith('data:') ? signed.signed_doc : `data:application/pdf;base64,${signed.signed_doc}`)
    : null

  return (
    <div className="app-shell">
      <a className="skip-link" href="#workspace">{t('skipToContent')}</a>
      <div className="aurora" aria-hidden="true"><span /><span /><span /></div>
      <header className="topbar">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
            <defs>
              <linearGradient id="brand-mark" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
                <stop stopColor="#4F46E5" />
                <stop offset="0.55" stopColor="#818CF8" />
                <stop offset="1" stopColor="#E11D48" />
              </linearGradient>
            </defs>
            <rect x="2" y="2" width="28" height="28" rx="9" fill="url(#brand-mark)" />
            <path d="M10 17.5l4 4 8-10" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div><strong>{t('appName')}</strong><span>{t('tagline')}</span></div>
        </div>
        <nav className="steps" aria-label="Workflow">
          {steps.map((step, index) => (
            <span key={step.key} className={`step ${step.done ? 'done' : ''}`}>
              <span className="step-index">{index + 1}</span>{t(step.key)}
            </span>
          ))}
        </nav>
        <div className="top-actions">
          <button ref={helpButtonRef} className="icon-button" onClick={startTour} aria-label={t('tourHelp')} title={t('tourHelp')}><Question size={18} /></button>
          <button className="icon-button" onClick={() => setLang(lang === 'en' ? 'zh' : 'en')} aria-label={t('language')} title={t('language')}><Translate size={18} /></button>
          <button className="icon-button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label={t('theme')} title={t('theme')}>{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button>
          <button className="button primary small" onClick={() => setSettingsOpen(true)}><Gear size={16} />{t('settings')}</button>
        </div>
      </header>

      <main className="layout">
        <aside className="rail left-rail">
          <section className="panel" ref={uploadRef}>
            <h2>{t('uploadTitle')}</h2>
            <label
              className={`dropzone ${dragOver ? 'over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFile({ files: e.dataTransfer.files }) }}
            >
              <input type="file" accept="application/pdf" hidden onChange={(e) => handleFile(e.target)} />
              <UploadSimple size={26} aria-hidden="true" />
              <span>{t('uploadHint')}</span>
              {file && <small><FilePdf size={13} aria-hidden="true" /> {file.name} · {numPages}p</small>}
            </label>
          </section>

          <div ref={sealLibraryRef}>
            <SealLibrary
              seals={seals} loading={loadingSeals} armedId={armedId} lang={lang}
              canLoad={configReady} onLoad={loadSeals}
              onArm={(seal) => setArmedId((current) => current === seal.id ? null : seal.id)}
            />
          </div>

          <section className="panel" ref={signFormRef}>
            <h2>{t('signReady')}</h2>
            <div className="form-grid compact">
              <label className="field"><span>{t('docNumber')}</span><input value={docNumber} onChange={(e) => setDocNumber(e.target.value)} /></label>
              <label className="field"><span>{t('docTitle')}</span><input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} /></label>
              <label className="field"><span>{t('operator')}</span><input value={operator} placeholder={config.user_id} onChange={(e) => setOperator(e.target.value)} /></label>
              <label className="field"><span>{t('smsId')}</span><input value={smsId} onChange={(e) => setSmsId(e.target.value)} /></label>
              <label className="field full"><span>{t('description')}</span><input value={description} onChange={(e) => setDescription(e.target.value)} /></label>
            </div>
          </section>
        </aside>

        <section className="workspace" id="workspace">
          <div className="workspace-toolbar" ref={toolbarRef}>
            <div className="toolbar-group">
              <button className="icon-button" disabled={pageNum <= 1} onClick={() => setPageNum((n) => Math.max(1, n - 1))} aria-label="Previous page"><CaretLeft size={18} /></button>
              <span>{t('page')} {pageNum} / {numPages || 0}</span>
              <button className="icon-button" disabled={pageNum >= numPages} onClick={() => setPageNum((n) => Math.min(numPages, n + 1))} aria-label="Next page"><CaretRight size={18} /></button>
            </div>
            <div className="toolbar-group">
              <button className="icon-button" onClick={() => setScale((s) => Math.max(0.5, +(s - 0.1).toFixed(2)))} aria-label="Zoom out"><Minus size={16} /></button>
              <span>{Math.round(scale * 100)}%</span>
              <button className="icon-button" onClick={() => setScale((s) => Math.min(2, +(s + 0.1).toFixed(2)))} aria-label="Zoom in"><Plus size={16} /></button>
            </div>
            <span className="hint">{t('moveHint')}</span>
          </div>
          <div
            ref={(node) => { stageRef.current = node; stagePanelRef.current = node }}
            className="pdf-stage"
            onClick={onStageClick}
            onDragOver={(e) => e.preventDefault()}
            onDrop={onStageDrop}
          >
            {!pdfDoc ? (
              <div className="stage-empty">
                <span className="empty-icon large"><FilePdf size={40} aria-hidden="true" /></span>
                <strong>{t('stageEmptyTitle')}</strong>
                <p>{t('uploadHint')}</p>
                <small>{t('stageEmptyMeta')}</small>
              </div>
            ) : (
              <div className="page-wrap" style={{ '--stage-width': `${viewport.width}px`, '--stage-height': `${viewport.height}px` }}>
                <canvas ref={canvasRef} />
                {visiblePlacements.map((p) => {
                  const seal = seals.find((s) => s.id === p.seal_id)
                  return (
                    <div
                      key={p.id}
                      className={`placed-seal ${selectedId === p.id ? 'selected' : ''}`}
                      style={{ '--seal-left': `${p.x - p.width / 2}px`, '--seal-top': `${p.y - p.height / 2}px`, '--seal-width': `${p.width}px`, '--seal-height': `${p.height}px` }}
                      role="button"
                      tabIndex={0}
                      aria-label={`${p.seal_name || 'Seal'} page ${p.page}`}
                      onPointerDown={(e) => startPointer(e, p, 'move')}
                      onPointerMove={movePointer}
                      onPointerUp={endPointer}
                      onPointerCancel={endPointer}
                      onKeyDown={(e) => onSealKey(e, p)}
                      onClick={(e) => { e.stopPropagation(); setSelectedId(p.id) }}
                    >
                      {seal?.image ? <img src={seal.image} alt="" draggable="false" /> : <span>{p.seal_name}</span>}
                      <button
                        className="seal-remove"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => { e.stopPropagation(); setPlacements((prev) => prev.filter((item) => item.id !== p.id)) }}
                        aria-label={t('remove')}
                      ><Trash size={12} /></button>
                      <span className="resize-handle" onPointerDown={(e) => startPointer(e, p, 'resize')} onPointerMove={movePointer} onPointerUp={endPointer} />
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </section>

        <aside className="rail right-rail">
          <section className="panel">
            <header className="panel-header"><h2>{t('placements')}</h2><span className="count">{placements.length}</span></header>
            <div className="placement-list">
              {placements.length === 0 && (
                <div className="empty-state inline">
                  <span className="empty-icon"><Stamp size={20} aria-hidden="true" /></span>
                  <p>{t('noPlacements')}</p>
                </div>
              )}
              {placements.map((p, index) => (
                <div key={p.id} className={`placement-row ${selectedId === p.id ? 'selected' : ''}`} onClick={() => { setSelectedId(p.id); setPageNum(p.page) }}>
                  <span className="row-index">{index + 1}</span>
                  <div><strong>{p.seal_name}</strong><small>{t('page')} {p.page} · {p.seal_type}</small></div>
                  <button className="icon-button small" onClick={(e) => { e.stopPropagation(); setPlacements((prev) => prev.filter((item) => item.id !== p.id)) }} aria-label={t('remove')}><Trash size={14} /></button>
                </div>
              ))}
            </div>
            <button ref={signButtonRef} className="button cta wide" onClick={signDocument} disabled={!configReady || !pdfDoc || placements.length === 0 || Boolean(busy)} aria-busy={busy === 'sign'}>
              {busy !== 'sign' && <ShieldCheck size={16} />}{busy === 'sign' ? t('signing') : t('sign')}
            </button>
            {signed && (
              <div className="sign-result" role="status">
                <CheckCircle size={18} aria-hidden="true" />
                <div><strong>{t('signResult')}</strong>{signed.file_id && <small>{t('fileId')}: {signed.file_id}</small>}</div>
                {signedHref && <a className="button small" href={signedHref} download={`signed-${file?.name || 'document.pdf'}`}><DownloadSimple size={14} />{t('download')}</a>}
              </div>
            )}
          </section>

          <div ref={verifyPanelRef}>
            <VerifyPanel
              lang={lang} config={config} busy={Boolean(busy)}
              result={verifyResult}
              onMessageVerify={(payload) => runVerification('verify', payload)}
              onPdfVerify={(payload) => runVerification('pdf', payload)}
            />
          </div>

          <ApiLogPanel
            lang={lang}
            logs={apiLogs}
            loading={false}
            onRefresh={pollApiLogs}
            onClear={clearApiLogs}
          />
        </aside>
      </main>

      <SettingsDialog
        open={settingsOpen} initial={config} serverConfig={serverConfig} overrides={overrides} lang={lang}
        onClose={() => setSettingsOpen(false)}
        onSave={saveSettings}
        onReset={resetSettings}
      />

      {toast && (
        <div className={`toast ${toast.kind}`} role="status">
          {toast.kind === 'bad' ? <WarningCircle size={16} /> : <CheckCircle size={16} />}{toast.text}
        </div>
      )}
    </div>
  )
}
