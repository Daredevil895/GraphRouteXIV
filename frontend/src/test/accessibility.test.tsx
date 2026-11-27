import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { PlanOption } from '../api/types'
import { UnavailableDialog } from '../features/results/UnavailableDialog'
import { ParetoList } from '../features/results/ParetoList'
import i18n from '../i18n'

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

afterEach(() => {
  cleanup()
})

const unavailable = {
  items: [{ itemId: 1, name: 'Widget', reason: 'NO_MARKET_OR_VENDOR', hq: false }],
  canCraftFallback: true,
}

describe('UnavailableDialog accessibility', () => {
  it('focuses the first button, traps Tab and closes on Escape', () => {
    const onClose = vi.fn()
    render(
      <UnavailableDialog
        state={unavailable}
        onCraft={() => undefined}
        onClose={onClose}
      />,
    )

    const first = screen.getByRole('button', { name: /craft missing/i })
    const last = screen.getByRole('button', { name: /close/i })
    expect(first).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(last).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Tab' })
    expect(first).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('returns focus to the trigger after unmount', () => {
    const trigger = document.createElement('button')
    trigger.textContent = 'Open'
    document.body.appendChild(trigger)
    trigger.focus()

    const { unmount } = render(
      <UnavailableDialog
        state={unavailable}
        onCraft={() => undefined}
        onClose={() => undefined}
      />,
    )
    expect(trigger).not.toHaveFocus()

    unmount()
    expect(trigger).toHaveFocus()
    trigger.remove()
  })
})

describe('ParetoList keyboard selection', () => {
  const plans: PlanOption[] = [
    {
      moves: 0,
      totalCost: 100,
      purchases: [],
      crafts: [],
      leftovers: [],
      worlds: ['Omega'],
    },
    {
      moves: 2,
      totalCost: 80,
      purchases: [],
      crafts: [],
      leftovers: [],
      worlds: ['Omega', 'Raiden'],
    },
  ]

  it('makes the selected row focusable and supports Enter/arrows', () => {
    const onSelect = vi.fn()
    render(<ParetoList plans={plans} selected={0} onSelect={onSelect} />)

    const rows = screen.getAllByRole('row')
    expect(rows[1]).toHaveAttribute('tabindex', '0')
    expect(rows[2]).toHaveAttribute('tabindex', '-1')

    fireEvent.keyDown(rows[1], { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledWith(0)

    fireEvent.keyDown(rows[1], { key: 'ArrowDown' })
    expect(onSelect).toHaveBeenCalledWith(1)
    expect(rows[2]).toHaveFocus()

    fireEvent.keyDown(rows[2], { key: 'Home' })
    expect(rows[1]).toHaveFocus()
  })
})
