import React from 'react'
import { ArrowsClockwise, Stamp } from '@phosphor-icons/react'
import { tr } from '../i18n.js'

export default function SealLibrary({ seals, loading, armedId, lang, canLoad, onLoad, onArm }) {
  const t = (key) => tr(lang, key)

  return (
    <section className="panel">
      <header className="panel-header">
        <div><h2>{t('sealsTitle')}</h2><p className="hint">{t('clickToPlace')}</p></div>
        <button
          className="button small"
          onClick={onLoad}
          disabled={!canLoad || loading}
          aria-busy={loading}
        >
          <ArrowsClockwise size={16} aria-hidden="true" />
          {loading ? t('loadingSeals') : t('loadSeals')}
        </button>
      </header>

      {loading ? (
        <div className="seal-grid" aria-busy="true" aria-label={t('loadingSeals')}>
          {[0, 1].map((item) => (
            <div className="seal-skeleton" key={item}>
              <span className="skeleton-thumb" />
              <span className="skeleton-line" />
              <span className="skeleton-line short" />
            </div>
          ))}
        </div>
      ) : seals.length === 0 ? (
        <div className="empty-state compact">
          <span className="empty-icon"><Stamp size={24} aria-hidden="true" /></span>
          <strong>{t('noSealsTitle')}</strong>
          <p>{t('noSeals')}</p>
        </div>
      ) : (
        <div className="seal-grid">
          {seals.map((seal) => (
            <article
              key={seal.id}
              className={`seal-card ${armedId === seal.id ? 'armed' : ''} ${seal.enabled === false ? 'disabled' : ''}`}
              draggable={seal.enabled !== false}
              tabIndex={seal.enabled === false ? -1 : 0}
              role="button"
              aria-pressed={armedId === seal.id}
              aria-label={`${seal.name} ${seal.type}`}
              onClick={() => seal.enabled !== false && onArm(seal)}
              onKeyDown={(e) => {
                if (seal.enabled === false) return
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onArm(seal) }
              }}
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-seal-id', seal.id)
                e.dataTransfer.effectAllowed = 'copy'
              }}
            >
              <div className="seal-thumb">
                {seal.image ? <img src={seal.image} alt={seal.name} /> : <Stamp size={32} aria-hidden="true" />}
              </div>
              <div className="seal-meta">
                <strong title={seal.name}>{seal.name}</strong>
                <span>{seal.type === 'official_seal' ? 'Official' : 'Personal'}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
