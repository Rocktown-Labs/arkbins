import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { DEFAULT_FAMILY_MEMBERS, INITIAL_DEMO_BINS } from '../lib/bins'

export function FamilyAppShowcase() {
  const [selectedMember, setSelectedMember] = useState<string>('all')

  const memberMap = Object.fromEntries(DEFAULT_FAMILY_MEMBERS.map((m) => [m.id, m]))
  const visibleBins = INITIAL_DEMO_BINS.filter((bin) => {
    if (bin.isDonation) return false
    if (selectedMember === 'all') return true
    return bin.assigneeId === selectedMember
  }).slice(0, 3)

  return (
    <section className="band band-white" id="bin-app">
      <div className="container app-showcase-grid">
        <div className="app-showcase-copy">
          <h2>Find what you packed without opening every bin.</h2>
          <p>
            Scan a bin&apos;s QR code in ArkBins, add what&apos;s inside, and search for it when you need it. It&apos;s included with your rental.
          </p>

          <div className="app-benefits-list">
            <div className="app-benefit-item">
              <strong>Scan &amp; label in seconds</strong>
              <span>Point your phone camera at any bin&apos;s QR code to log items, attach a quick lid-open photo, or set its room right inside your ArkBins rental account.</span>
            </div>
            <div className="app-benefit-item">
              <strong>Assign bins by person or room</strong>
              <span>Tag stacks for Mom, Dad, or the kids so everyone knows which bins belong in which room on move-in day.</span>
            </div>
            <div className="app-benefit-item">
              <strong>Search anything on move-in night</strong>
              <span>Type &ldquo;coffee&rdquo; or &ldquo;sheets&rdquo; in ArkBins to see the exact bin code, room, and photo you saved before closing the lid.</span>
            </div>
          </div>

          <div className="app-showcase-actions">
            <Link to="/dashboard" search={{ tab: 'overview' }} className="btn btn-outline-clean">
              Preview QR bin tracking →
            </Link>
          </div>
        </div>

        <div className="app-preview-panel" aria-label="Interactive ArkBins QR Bin Tracking Preview">
          <div className="app-preview-top">
            <div>
              <strong>The Carter Family Move</strong>
              <span>40 bins assigned · 2-week rental</span>
            </div>
            <Link to="/dashboard" search={{ tab: 'scan' }} className="preview-scan-btn">
              Scan Bin
            </Link>
          </div>

          <div className="member-filter-row" role="tablist" aria-label="Filter preview by family member">
            <button
              type="button"
              role="tab"
              aria-selected={selectedMember === 'all'}
              className={`member-chip${selectedMember === 'all' ? ' active' : ''}`}
              onClick={() => setSelectedMember('all')}
            >
              Everyone
            </button>
            {DEFAULT_FAMILY_MEMBERS.map((member) => (
              <button
                key={member.id}
                type="button"
                role="tab"
                aria-selected={selectedMember === member.id}
                className={`member-chip${selectedMember === member.id ? ' active' : ''}`}
                onClick={() => setSelectedMember(member.id)}
              >
                <span
                  className="member-dot"
                  style={{ background: member.accent }}
                  aria-hidden="true"
                >
                  {member.initials}
                </span>
                {member.name}
              </button>
            ))}
          </div>

          <div className="preview-bin-stack">
            {visibleBins.map((bin) => {
              const owner = memberMap[bin.assigneeId]
              return (
                <Link
                  key={bin.code}
                  to="/bin/$binCode"
                  params={{ binCode: bin.code }}
                  className="preview-bin-row"
                >
                  <div className="preview-bin-thumb">
                    {bin.photos[0] ? (
                      <img src={bin.photos[0].dataUrl} alt={bin.photos[0].caption} />
                    ) : (
                      <div className="preview-bin-thumb-empty">{bin.code}</div>
                    )}
                  </div>
                  <div className="preview-bin-body">
                    <div className="preview-bin-meta">
                      <span className="mono-code">{bin.code}</span>
                      <span>{bin.room}</span>
                      {owner && <span className="owner-inline">· {owner.name}</span>}
                    </div>
                    <div className="preview-bin-title">{bin.name}</div>
                    <div className="preview-bin-items">
                      {bin.items.length} items · {bin.photos.length}{' '}
                      {bin.photos.length === 1 ? 'photo' : 'photos'}
                    </div>
                  </div>
                  <span className="preview-bin-arrow" aria-hidden="true">
                    →
                  </span>
                </Link>
              )
            })}
          </div>
        </div>
      </div>
    </section>
  )
}
