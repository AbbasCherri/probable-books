import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithRouter } from '@/test/render'
import * as api from '@/services/api'
import { ApiError } from '@/services/errors'
import DashboardPage from './DashboardPage'

vi.mock('@/services/api', () => ({
  getMyListings: vi.fn(),
  getOffers: vi.fn(),
  updateListing: vi.fn(),
  deleteListing: vi.fn(),
  respondToOffer: vi.fn(),
}))

const listing = (o) => ({
  id: 'lst_a',
  title: 'Organic Chemistry, 4th edition',
  category: 'textbook',
  courseCodes: ['CHEM 201'],
  priceCents: 4500,
  photos: [],
  status: 'active',
  sellerId: 'usr_demo',
  createdAt: '2026-11-20T10:00:00.000Z',
  offerCount: 0,
  ...o,
})

const offer = {
  id: 'off_a',
  listingId: 'lst_a',
  buyerId: 'usr_b',
  amountCents: 3500,
  message: '',
  status: 'pending',
  counterCents: null,
  createdAt: '2026-11-21T10:00:00.000Z',
  buyer: { id: 'usr_b', name: 'Karim S.' },
  seller: { id: 'usr_demo', name: 'Demo' },
  listing: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getMyListings.mockResolvedValue([
    listing(),
    listing({ id: 'lst_d', title: 'Lab coat, size M (draft)', status: 'draft' }),
  ])
  api.getOffers.mockImplementation(({ direction }) =>
    Promise.resolve(direction === 'received' ? [offer] : []),
  )
  api.respondToOffer.mockResolvedValue({ ...offer, status: 'accepted' })
  api.updateListing.mockResolvedValue({})
})

const renderPage = (route = '/dashboard') =>
  renderWithRouter(<DashboardPage />, { route, path: '/dashboard' })

describe('DashboardPage', () => {
  it('accepting an offer is one request: the server reserves the listing', async () => {
    const { user } = renderPage('/dashboard?tab=received')
    await user.click(await screen.findByRole('button', { name: 'Accept' }))
    expect(await screen.findByText(/Offer accepted\./)).toBeInTheDocument()
    expect(api.respondToOffer).toHaveBeenCalledTimes(1)
    expect(api.respondToOffer).toHaveBeenCalledWith('off_a', 'accept')
    expect(api.updateListing).not.toHaveBeenCalled()
  })

  it('filters to drafts', async () => {
    const { user } = renderPage()
    await user.click(await screen.findByRole('button', { name: /Drafts/ }))
    const table = screen.getByRole('table', { name: 'Your listings' })
    expect(within(table).getByText('Lab coat, size M (draft)')).toBeInTheDocument()
    expect(within(table).queryByText('Organic Chemistry, 4th edition')).toBeNull()
  })

  it('publishes a draft from its row menu', async () => {
    const { user } = renderPage('/dashboard?status=draft')
    const [menu] = await screen.findAllByRole('button', {
      name: 'Actions for Lab coat, size M (draft)',
    })
    await user.click(menu)
    expect(screen.queryByRole('menuitem', { name: 'Mark sold' })).toBeNull()
    await user.click(screen.getByRole('menuitem', { name: 'Publish' }))
    await waitFor(() =>
      expect(api.updateListing).toHaveBeenCalledWith('lst_d', { status: 'active' }),
    )
    expect(await screen.findByText('Published. Buyers can see it now.')).toBeVisible()
  })

  it('an unfinished draft gets a short message instead of every field error', async () => {
    api.updateListing.mockRejectedValue(
      new ApiError(422, 'Choose a category. Choose the condition.', {
        category: 'Choose a category.',
        condition: 'Choose the condition.',
      }),
    )
    const { user } = renderPage('/dashboard?status=draft')
    const [menu] = await screen.findAllByRole('button', {
      name: 'Actions for Lab coat, size M (draft)',
    })
    await user.click(menu)
    await user.click(screen.getByRole('menuitem', { name: 'Publish' }))
    expect(
      await screen.findByText(
        'This draft isn’t finished yet. Choose Edit to fill in the rest.',
      ),
    ).toBeVisible()
  })
})

describe('Offers sent: answering a counter', () => {
  const countered = (listingStatus = 'active') => ({
    ...offer,
    id: 'off_s',
    listingId: 'lst_x',
    buyerId: 'usr_demo',
    status: 'countered',
    counterCents: 4000,
    buyer: { id: 'usr_demo', name: 'Demo' },
    seller: { id: 'usr_l', name: 'Lina K.' },
    listing: {
      id: 'lst_x',
      title: 'TI-84 Plus CE',
      priceCents: 4500,
      courseCodes: ['MATH 201'],
      status: listingStatus,
      sellerName: 'Lina K.',
    },
  })
  const sentOnly = (o) =>
    api.getOffers.mockImplementation(({ direction }) =>
      Promise.resolve(direction === 'sent' ? [o] : []),
    )

  it('accepts the counter in one request', async () => {
    sentOnly(countered())
    const { user } = renderPage('/dashboard?tab=sent')
    expect(await screen.findByText('The seller countered at $40.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Accept $40' }))
    expect(
      await screen.findByText('Deal at $40. TI-84 Plus CE is reserved for you.'),
    ).toBeVisible()
    expect(api.respondToOffer).toHaveBeenCalledTimes(1)
    expect(api.respondToOffer).toHaveBeenCalledWith('off_s', 'accept')
    expect(api.updateListing).not.toHaveBeenCalled()
  })

  it('declines the counter', async () => {
    sentOnly(countered())
    const { user } = renderPage('/dashboard?tab=sent')
    await user.click(await screen.findByRole('button', { name: 'Decline' }))
    expect(await screen.findByText('Counter declined.')).toBeVisible()
    expect(api.respondToOffer).toHaveBeenCalledWith('off_s', 'decline')
  })

  it('hides Accept once the listing is no longer active', async () => {
    sentOnly(countered('reserved'))
    renderPage('/dashboard?tab=sent')
    expect(
      await screen.findByText(/but the listing is no longer available/),
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: /^Accept/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled()
  })

  it('shows the server message when the accept loses a race', async () => {
    sentOnly(countered())
    api.respondToOffer.mockRejectedValue(
      new ApiError(422, 'This listing is reserved for another buyer.'),
    )
    const { user } = renderPage('/dashboard?tab=sent')
    await user.click(await screen.findByRole('button', { name: 'Accept $40' }))
    expect(
      await screen.findByText('This listing is reserved for another buyer.'),
    ).toBeVisible()
  })

  it('an accepted counter shows the agreed price', async () => {
    sentOnly({ ...countered(), status: 'accepted' })
    renderPage('/dashboard?tab=sent')
    expect(
      await screen.findByText('Accepted at $40. Arrange the pickup with the seller.'),
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: /Accept|Decline|Withdraw/ })).toBeNull()
  })
})

describe('Offers sent on a phone: counters are easy to find', () => {
  const sentOffer = (id, status, createdAt, extra = {}) => ({
    ...offer,
    id,
    listingId: `lst_${id}`,
    buyerId: 'usr_demo',
    status,
    createdAt,
    listing: {
      id: `lst_${id}`,
      title: `Listing ${id}`,
      priceCents: 4500,
      courseCodes: [],
      status: 'active',
      sellerName: 'Lina K.',
    },
    ...extra,
  })

  beforeEach(() => {
    api.getOffers.mockImplementation(({ direction }) =>
      Promise.resolve(
        direction === 'sent'
          ? [
              sentOffer('new_pending', 'pending', '2026-11-29T10:00:00.000Z'),
              sentOffer('old_counter', 'countered', '2026-11-20T10:00:00.000Z', {
                counterCents: 4000,
              }),
              sentOffer('declined', 'declined', '2026-11-28T10:00:00.000Z'),
            ]
          : [],
      ),
    )
  })

  it('lists counters waiting on you first, even when older', async () => {
    renderPage('/dashboard?tab=sent')
    await screen.findByRole('button', { name: 'Accept $40' })
    const titles = screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))
    expect(titles).toEqual([
      'Your offer on Listing old_counter',
      'Your offer on Listing new_pending',
      'Your offer on Listing declined',
    ])
  })

  it('the tab counts counters to answer, like Offers received counts pending', async () => {
    renderPage()
    expect(await screen.findByRole('tab', { name: 'Offers sent (1)' })).toBeVisible()
  })
})
