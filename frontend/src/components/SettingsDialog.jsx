import React, { useEffect, useState } from 'react'
import { Key, X, ArrowCounterClockwise } from '@phosphor-icons/react'
import { tr } from '../i18n.js'

const FIELDS = [
  ['base_url', 'baseUrl', 'text'],
  ['app_key', 'appKey', 'text'],
  ['app_secret', 'appSecret', 'password'],
  ['user_id', 'userId', 'text'],
  ['extend_identifier', 'extendId', 'text'],
  ['organization_id', 'orgId', 'text'],
  ['tag_name', 'tagName', 'text'],
]

const PLACEHOLDERS = {
  base_url: 'https://smp.example.com',
  app_key: '',
  app_secret: '',
  user_id: '',
  extend_identifier: '',
  organization_id: '',
  tag_name: '',
}

export default function SettingsDialog({ open, initial, serverConfig, overrides, lang, onClose, onSave, onReset }) {
  const [draft, setDraft] = useState(initial)
  useEffect(() => setDraft(initial), [initial, open])

  if (!open) return null
  const t = (key) => tr(lang, key)

  function placeholderFor(name) {
    if (name === 'app_secret') {
      return serverConfig?.configured?.app_secret ? t('secretFromEnv') : PLACEHOLDERS.app_secret
    }
    const value = serverConfig?.values?.[name]
    return value ? `${t('envDefault')}: ${value}` : PLACEHOLDERS[name]
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="dialog-header">
          <div className="dialog-title"><Key size={18} aria-hidden="true" /><h2 id="settings-title">{t('settings')}</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close settings"><X size={18} /></button>
        </header>
        <form
          className="form-grid"
          onSubmit={(e) => { e.preventDefault(); onSave(draft) }}
        >
          {FIELDS.map(([name, labelKey, type]) => {
            const isOverridden = Boolean(overrides?.[name])
            const hasDefault = name === 'app_secret'
              ? Boolean(serverConfig?.configured?.app_secret)
              : Boolean(serverConfig?.values?.[name])
            return (
              <label className="field" key={name}>
                <span className="field-head">
                  <span>{t(labelKey)}</span>
                  {isOverridden
                    ? <small className="source-badge override">{t('overridden')}</small>
                    : hasDefault && <small className="source-badge">.env</small>}
                </span>
                <input
                  type={type}
                  value={draft[name] ?? ''}
                  placeholder={placeholderFor(name)}
                  autoComplete="off"
                  onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
                />
              </label>
            )
          })}
          <p className="hint full">{t('settingsHint')}</p>
          <div className="dialog-actions full">
            <button type="button" className="button ghost" onClick={onReset}><ArrowCounterClockwise size={15} />{t('resetToServer')}</button>
            <span className="spacer" />
            <button type="button" className="button ghost" onClick={onClose}>{t('cancel')}</button>
            <button type="submit" className="button primary">{t('save')}</button>
          </div>
        </form>
      </section>
    </div>
  )
}
