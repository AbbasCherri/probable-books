import { Link } from 'react-router'
import { CourseTab } from '@/components/annotate/CourseTab'
import { Stamp } from '@/components/annotate/Stamp'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { formatPrice } from '@/lib/format'
import { byPendingThenNewest, shortDate } from './ledger'

const NOTES = {
  accepted: 'Accepted. Arrange the pickup with the seller.',
  declined: 'The seller passed on this one.',
  withdrawn: 'You withdrew this offer.',
}

/**
 * Offers you made, with status stamps. Withdraw while pending; when the seller counters,
 * accept the counter price or decline it (C3, offer actions table).
 */
export function OffersSentTab({
  offers,
  busyId,
  onWithdraw,
  onAcceptCounter,
  onDeclineCounter,
}) {
  if (offers.length === 0) {
    return (
      <EmptyState
        title="You haven't made any offers."
        note="Look up your course, then offer on anything open to offers."
        action={
          <Button as={Link} to="/browse" variant="outline" size="lg">
            Browse listings
          </Button>
        }
      />
    )
  }

  return (
    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
      {[...offers].sort(byPendingThenNewest).map((offer) => {
        const l = offer.listing ?? {}
        let note = NOTES[offer.status] ?? ''
        const countered = offer.status === 'countered'
        // Only an active listing can be reserved, so Accept would fail on any other status.
        const canAccept = countered && l.status === 'active'
        if (countered) {
          note = canAccept
            ? `The seller countered at ${formatPrice(offer.counterCents)}.`
            : `The seller countered at ${formatPrice(offer.counterCents)}, but the listing is no longer available.`
        }
        if (offer.status === 'accepted' && offer.counterCents) {
          note = `Accepted at ${formatPrice(offer.counterCents)}. Arrange the pickup with the seller.`
        }
        return (
          <article
            key={offer.id}
            aria-label={`Your offer on ${l.title ?? 'a listing'}`}
            className="flex flex-col gap-2.5 rounded-paper border border-paper-400 bg-paper-50 p-4 shadow-stack sm:p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-wrap gap-1">
                {(l.courseCodes ?? []).map((c) => (
                  <CourseTab key={c} code={c} />
                ))}
              </div>
              <Stamp status={offer.status} />
            </div>
            <h2 className="font-sans text-lead leading-snug font-semibold">
              {l.id ? (
                <Link
                  to={`/listings/${l.id}`}
                  // min-h-11: a 44px tap target, like the title links in the Listings tab.
                  className="inline-flex min-h-11 items-center text-ink-900 no-underline hover:underline"
                >
                  {l.title}
                </Link>
              ) : (
                'Listing removed'
              )}
            </h2>
            <p className="flex flex-wrap items-baseline gap-x-2.5">
              <span className="font-serif text-price font-semibold text-pen-600 tabular-nums">
                {formatPrice(offer.amountCents)}
              </span>
              {l.priceCents ? (
                <span className="text-ink-700">
                  {Math.round((offer.amountCents / l.priceCents) * 100)}% of{' '}
                  {formatPrice(l.priceCents)} asking
                </span>
              ) : null}
            </p>
            <p className="text-small text-ink-500">
              {l.sellerName ? `Seller ${l.sellerName}, sent ` : 'Sent '}
              {shortDate(offer.createdAt)}
            </p>
            {note && (
              <p className="border-t border-paper-300 pt-2 text-ink-700">{note}</p>
            )}
            {offer.status === 'pending' && (
              <Button
                variant="outline"
                size="lg"
                className="self-start"
                onClick={() => onWithdraw(offer)}
                disabled={busyId === offer.id}
              >
                Withdraw offer
              </Button>
            )}
            {countered && (
              <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
                {canAccept && (
                  <Button
                    size="lg"
                    className="w-full sm:w-auto"
                    onClick={() => onAcceptCounter(offer)}
                    disabled={busyId === offer.id}
                  >
                    Accept {formatPrice(offer.counterCents)}
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full sm:w-auto"
                  onClick={() => onDeclineCounter(offer)}
                  disabled={busyId === offer.id}
                >
                  Decline
                </Button>
              </div>
            )}
          </article>
        )
      })}
    </div>
  )
}
