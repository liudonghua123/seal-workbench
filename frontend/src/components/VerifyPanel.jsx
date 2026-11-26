import React, { useState } from 'react'
import { ShieldCheck, FilePdf } from '@phosphor-icons/react'
import { tr } from '../i18n.js'

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

export default function VerifyPanel({ lang, config, busy, result, onMessageVerify, onPdfVerify }) {
  const [tab, setTab] = useState('message')
  const [plaintext, setPlaintext] = useState('')
  const [signature, setSignature] = useState('')
  const [pdf, setPdf] = useState(null)
  const t = (key) => tr(lang, key)

  return (
    <section className="panel verify-panel">
      <header className="panel-header">
        <div><h2>{t('verify')}</h2></div>
        <div className="segmented" role="tablist" aria-label={t('verify')}>
          <button role="tab" aria-selected={tab === 'message'} className={tab === 'message' ? 'active' : ''} onClick={() => setTab('message')}>{t('messageVerify')}</button>
          <button role="tab" aria-selected={tab === 'pdf'} className={tab === 'pdf' ? 'active' : ''} onClick={() => setTab('pdf')}>{t('pdfVerify')}</button>
        </div>
      </header>

      {tab === 'message' ? (
        <form className="form-stack" onSubmit={(e) => { e.preventDefault(); onMessageVerify({ ...config, plaintext, signature_value: signature }) }}>
          <label className="field"><span>{t('plaintext')}</span><textarea rows="3" value={plaintext} onChange={(e) => setPlaintext(e.target.value)} /></label>
          <label className="field"><span>{t('signatureValue')}</span><textarea rows="4" value={signature} onChange={(e) => setSignature(e.target.value)} /></label>
          <button className="button primary" type="submit" disabled={busy || !plaintext || !signature} aria-busy={busy}>
            <ShieldCheck size={16} aria-hidden="true" />{busy ? t('verifying') : t('verifyBtn')}
          </button>
        </form>
      ) : (
        <form className="form-stack" onSubmit={async (e) => {
          e.preventDefault()
          if (!pdf) return
          onPdfVerify({ file_data: await readAsDataUrl(pdf) })
        }}>
          <label className="field file-field"><span>Signed PDF</span><input type="file" accept="application/pdf" onChange={(e) => setPdf(e.target.files?.[0] ?? null)} /></label>
          <p className="hint">{t('pdfVerifyHint')}</p>
          <button className="button primary" type="submit" disabled={busy || !pdf} aria-busy={busy}>
            <FilePdf size={16} aria-hidden="true" />{busy ? t('verifying') : t('verifyBtn')}
          </button>
        </form>
      )}

      {result && (
        <div className={`result-badge ${result.valid ? 'ok' : 'bad'}`} role="status">
          {result.valid ? t('valid') : t('invalid')}
          {result.signatures?.length ? <span> · {result.signatures.length} signature(s)</span> : null}
        </div>
      )}
    </section>
  )
}
