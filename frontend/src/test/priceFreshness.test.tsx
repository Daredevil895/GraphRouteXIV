import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'

import { PriceFreshness } from '../components/PriceFreshness'
import i18n from '../i18n'

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

afterEach(() => {
  cleanup()
})

describe('price freshness', () => {
  it('shows the listing upload time next to the price snapshot time', () => {
    render(
      <PriceFreshness
        pricesAsOf="2026-11-28T10:00:00.000Z"
        marketDataAsOf="2026-11-28T09:45:00.000Z"
        now={Date.parse('2026-11-28T10:02:00.000Z')}
      />,
    )

    const pill = screen.getByTestId('price-freshness')
    expect(pill).toHaveTextContent(/received/i)
    expect(screen.getByTestId('price-listings')).toHaveTextContent(/listings as of/i)
    expect(pill).not.toHaveTextContent(/undefined/i)
  })

  it('keeps the old single line when marketDataAsOf is absent', () => {
    render(
      <PriceFreshness
        pricesAsOf="2026-11-28T10:00:00.000Z"
        now={Date.parse('2026-11-28T10:02:00.000Z')}
      />,
    )

    const pill = screen.getByTestId('price-freshness')
    expect(pill).not.toHaveTextContent(/listings/i)
    expect(pill).not.toHaveTextContent(/undefined/i)
    expect(screen.queryByTestId('price-listings')).toBeNull()
  })
})
