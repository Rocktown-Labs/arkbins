import { useEffect } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { privatePageHead } from '../lib/seo'

interface MyMoveSearch {
  scan?: string
}

export const Route = createFileRoute('/my-move')({
  validateSearch: (search: Record<string, unknown>): MyMoveSearch => ({
    scan: typeof search.scan === 'string' ? search.scan : undefined,
  }),
  head: () => privatePageHead('Customer Dashboard — ArkBins'),
  component: MyMoveRedirectPage,
})

function MyMoveRedirectPage() {
  const search = Route.useSearch()
  const navigate = useNavigate()

  useEffect(() => {
    void navigate({
      to: '/dashboard',
      search: { tab: search.scan === '1' ? 'scan' : 'overview' },
      replace: true,
    })
  }, [navigate, search.scan])

  return (
    <section className="login-shell">
      <div className="container login-wrap">
        <div className="login-card" style={{ textAlign: 'center' }}>
          <p>Opening your Customer Dashboard...</p>
        </div>
      </div>
    </section>
  )
}
