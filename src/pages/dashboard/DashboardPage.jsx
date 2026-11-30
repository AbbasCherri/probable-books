import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Plus } from 'lucide-react'
import { PageShell } from '@/components/layout/PageShell'
import { pageTitleClass } from '@/components/layout/pageTitle'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { useAsync } from '@/hooks/useAsync'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useToast } from '@/hooks/useToast'
import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/format'
import * as api from '@/services/api'
import { LedgerLoading } from './LedgerLoading'
import { ListingsTab } from './ListingsTab'
import { OffersReceivedTab } from './OffersReceivedTab'
import { OffersSentTab } from './OffersSentTab'
import { TabPanel, Tabs } from './Tabs'
import { STATUS_FILTERS, TAB_IDS, ledgerSummary, plural, sentence } from './ledger'

const STATUS_TOASTS = {
  reserved: 'Marked reserved. Buyers see it as on hold.',
  active: 'Back to active.',
  sold: 'Marked sold.',
}

/**
 * 5.6 My Listings and Offers: /dashboard (behind RequireAuth).
 * The ledger. Tab and status filter live in the URL: ?tab=received, ?status=sold.
 */
export default function DashboardPage() {
  useDocumentTitle('Your ledger')
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const tab = TAB_IDS.includes(params.get('tab')) ? params.get('tab') : 'listings'
  const status = STATUS_FILTERS.some((f) => f.id === params.get('status'))
    ? params.get('status')
    : 'all'

  const listingsQ = useAsync(() => api.getMyListings(), [])
  const receivedQ = useAsync(() => api.getOffers({ direction: 'received' }), [])
  const sentQ = useAsync(() => api.getOffers({ direction: 'sent' }), [])

  const [busyId, setBusyId] = useState(null)
  // After a change succeeds the row stays disabled until the ledger has reloaded, so it never
  // shows the old state (Accept/Decline buttons on an offer that is already accepted).
  const [settling, setSettling] = useState(false)
  const [askDeclineFor, setAskDeclineFor] = useState(null)
  const [toDelete, setToDelete] = useState(null)
  const focusTitle = useRef(false)
  const titleRef = useRef(null)

  // After a delete the row (and its menu button) is gone: put focus on the page title. Runs
  // after the dialog's focus trap has handed focus back, so this wins.
  useEffect(() => {
    if (!focusTitle.current || toDelete) return
    focusTitle.current = false
    titleRef.current?.focus()
  }, [toDelete])

  const listings = listingsQ.data ?? []
  const received = receivedQ.data ?? []
  const sent = sentQ.data ?? []
  const pendingReceived = received.filter((o) => o.status === 'pending').length
  // Like the received count, the sent count is what needs you: counters to answer.
  const countersToAnswer = sent.filter((o) => o.status === 'countered').length

  function setQuery(changes) {
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      for (const [k, v] of Object.entries(changes)) {
        if (v == null) next.delete(k)
        else next.set(k, v)
      }
      return next
    })
  }

  const showTab = (id) => setQuery({ tab: id === 'listings' ? null : id })

  /**
   * Runs an API call, then reloads the ledger. Keeps the button disabled meanwhile.
   * `failure(err)` may replace the server's message in the error toast.
   */
  async function run(id, action, success, failure) {
    setSettling(false)
    setBusyId(id)
    try {
      await action()
      if (success) toast(success)
      listingsQ.retry()
      receivedQ.retry()
      sentQ.retry()
      setSettling(true)
      return true
    } catch (err) {
      toast(failure?.(err) || err?.message || "That didn't go through. Try again.")
      setBusyId(null)
      return false
    }
  }

  // Busy until the reload that follows a change has finished (derived, so no effect needed).
  const reloading = listingsQ.loading || receivedQ.loading || sentQ.loading
  const shownBusyId = settling && !reloading ? null : busyId

  const setListingStatus = (listing, next) => {
    // Publishing a draft runs the full listing rules on the server; an unfinished draft
    // comes back as a 422 listing every missing field, too long for a toast.
    const publishing = listing.status === 'draft'
    return run(
      listing.id,
      () => api.updateListing(listing.id, { status: next }),
      publishing ? 'Published. Buyers can see it now.' : STATUS_TOASTS[next],
      publishing
        ? (err) =>
            err?.status === 422 &&
            'This draft isn’t finished yet. Choose Edit to fill in the rest.'
        : undefined,
    )
  }

  async function acceptOffer(offer) {
    const listing = listings.find((l) => l.id === offer.listingId)
    const ok = await run(
      offer.id,
      // The server reserves the listing in the same transaction as the accept (C3), so no
      // second request is needed; the ledger reload below picks up the new status.
      () => api.respondToOffer(offer.id, 'accept'),
      `Offer accepted. ${listing?.title ?? 'The listing'} is now reserved.`,
    )
    const others = received.filter(
      (o) =>
        o.listingId === offer.listingId && o.id !== offer.id && o.status === 'pending',
    )
    if (ok && others.length) setAskDeclineFor(offer.listingId)
  }

  const declineOffer = (offer) =>
    run(
      offer.id,
      () => api.respondToOffer(offer.id, 'decline'),
      `Declined. ${offer.buyer?.name ?? 'The buyer'} gets a short note.`,
    )

  const counterOffer = (offer, cents) =>
    run(
      offer.id,
      () => api.respondToOffer(offer.id, 'counter', cents),
      sentence(
        `Counter of ${formatPrice(cents)} sent to ${offer.buyer?.name ?? 'the buyer'}`,
      ),
    )

  async function declineOthers(listingId) {
    const others = received.filter(
      (o) => o.listingId === listingId && o.status === 'pending',
    )
    await run(
      listingId,
      () => Promise.all(others.map((o) => api.respondToOffer(o.id, 'decline'))),
      others.length === 1
        ? 'Declined the other offer.'
        : `Declined ${others.length} other offers.`,
    )
    setAskDeclineFor(null)
  }

  const withdrawOffer = (offer) =>
    run(offer.id, () => api.respondToOffer(offer.id, 'withdraw'), 'Offer withdrawn.')

  // Buyer answering the seller's counter. Accepting agrees to counterCents, and the server
  // reserves the listing in the same transaction (C3), so this is one request too.
  const acceptCounter = (offer) =>
    run(
      offer.id,
      () => api.respondToOffer(offer.id, 'accept'),
      `Deal at ${formatPrice(offer.counterCents)}. ${offer.listing?.title ?? 'The listing'} is reserved for you.`,
    )

  const declineCounter = (offer) =>
    run(offer.id, () => api.respondToOffer(offer.id, 'decline'), 'Counter declined.')

  async function confirmDelete() {
    const listing = toDelete
    const ok = await run(
      listing.id,
      () => api.deleteListing(listing.id),
      'Listing deleted.',
    )
    if (ok) {
      focusTitle.current = true
      setToDelete(null)
    }
  }

  const pendingOnDelete = toDelete
    ? received.filter((o) => o.listingId === toDelete.id && o.status === 'pending').length
    : 0
  const loading = !listingsQ.data && !listingsQ.error
  const failed = listingsQ.error || receivedQ.error || sentQ.error
  const tabs = [
    { id: 'listings', label: 'Listings' },
    {
      id: 'received',
      label: pendingReceived ? `Offers received (${pendingReceived})` : 'Offers received',
    },
    {
      id: 'sent',
      label: countersToAnswer ? `Offers sent (${countersToAnswer})` : 'Offers sent',
    },
  ]

  return (
    <PageShell chapter="Ledger" title={null}>
      <h1
        ref={titleRef}
        tabIndex={-1}
        className={cn(pageTitleClass, 'mt-5 outline-none sm:mt-6')}
      >
        Your ledger
      </h1>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pb-7">
        {/* A line is reserved (and on phones a row of its own) so the summary arriving moves nothing. */}
        <p className="min-h-lh basis-full text-ink-700 sm:basis-auto">
          {loading ? '' : ledgerSummary(listings, received)}
        </p>
        <Button as={Link} to="/sell" variant="outline" size="lg">
          <Plus strokeWidth={1.5} aria-hidden="true" className="size-4.5" />
          Sell something
        </Button>
      </div>

      <Tabs
        label="Ledger sections"
        tabs={tabs}
        value={tab}
        onChange={showTab}
        idPrefix="ledger"
      />

      {failed && (
        <div
          role="alert"
          className="mt-6 flex flex-wrap items-center gap-4 rounded-paper border-2 border-redpen-600 bg-paper-50 px-4 py-3"
        >
          <p>Part of your ledger didn&apos;t load.</p>
          <Button
            variant="outline"
            onClick={() => {
              listingsQ.retry()
              receivedQ.retry()
              sentQ.retry()
            }}
          >
            Retry
          </Button>
        </div>
      )}

      {loading ? (
        <LedgerLoading />
      ) : (
        <TabPanel id={tab} idPrefix="ledger">
          {tab === 'listings' && (
            <ListingsTab
              listings={listings}
              received={received}
              status={status}
              onStatusChange={(id) => setQuery({ status: id === 'all' ? null : id })}
              onSetStatus={setListingStatus}
              onDelete={setToDelete}
              onShowOffers={() => showTab('received')}
              busyId={shownBusyId}
            />
          )}
          {tab === 'received' && (
            <OffersReceivedTab
              listings={listings}
              offers={received}
              askDeclineFor={askDeclineFor}
              busyId={shownBusyId}
              onAccept={acceptOffer}
              onDecline={declineOffer}
              onCounter={counterOffer}
              onDeclineOthers={declineOthers}
              onKeepOthers={() => setAskDeclineFor(null)}
              onShowListings={() => showTab('listings')}
            />
          )}
          {tab === 'sent' && (
            <OffersSentTab
              offers={sent}
              busyId={shownBusyId}
              onWithdraw={withdrawOffer}
              onAcceptCounter={acceptCounter}
              onDeclineCounter={declineCounter}
            />
          )}
        </TabPanel>
      )}

      <Dialog
        open={Boolean(toDelete)}
        onClose={() => setToDelete(null)}
        title="Delete this listing?"
      >
        {toDelete && (
          <>
            <p className="mt-2 text-ink-700">
              “{toDelete.title}” comes off Probable Books
              {pendingOnDelete > 0 &&
                `, and ${plural(pendingOnDelete, 'buyer with a pending offer is', 'buyers with pending offers are')} told it’s gone`}
              . You can’t undo this.
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <Button variant="outline" onClick={() => setToDelete(null)}>
                Keep listing
              </Button>
              <Button
                variant="redpen"
                onClick={confirmDelete}
                disabled={shownBusyId === toDelete.id}
              >
                Delete listing
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </PageShell>
  )
}
