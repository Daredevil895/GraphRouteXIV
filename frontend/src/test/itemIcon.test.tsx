import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { ItemIcon } from '../components/ItemIcon'

afterEach(() => {
  cleanup()
})

function img(container: HTMLElement): HTMLImageElement {
  const element = container.querySelector('img')
  expect(element).not.toBeNull()
  return element as HTMLImageElement
}

describe('ItemIcon', () => {
  it('renders a relative icon path with lazy/async/no-referrer attributes', () => {
    const { container } = render(<ItemIcon src="/api/v1/icons/22456.png" size={42} />)
    const icon = img(container)

    expect(icon).toHaveAttribute('src', '/api/v1/icons/22456.png')
    expect(icon).toHaveAttribute('width', '42')
    expect(icon).toHaveAttribute('height', '42')
    expect(icon).toHaveAttribute('loading', 'lazy')
    expect(icon).toHaveAttribute('decoding', 'async')
    expect(icon).toHaveAttribute('referrerpolicy', 'no-referrer')
    expect(icon).not.toHaveAttribute('data-fallback')
  })

  it('keeps absolute legacy URLs untouched', () => {
    const { container } = render(<ItemIcon src="https://xivapi.com/i/022000/22456.png" />)
    expect(img(container)).toHaveAttribute('src', 'https://xivapi.com/i/022000/22456.png')
  })

  it('shows an inline SVG placeholder when the image fails to load', () => {
    const { container } = render(<ItemIcon src="/api/v1/icons/missing.png" size={31} />)
    fireEvent.error(img(container))

    const fallback = img(container)
    expect(fallback.getAttribute('src')).toMatch(/^data:image\/svg\+xml,/)
    expect(fallback).toHaveAttribute('data-fallback', 'true')
    expect(fallback).toHaveAttribute('width', '31')
    expect(fallback).toHaveAttribute('height', '31')
  })

  it('shows the placeholder when no icon URL is available', () => {
    const { container } = render(<ItemIcon src={null} size={28} />)
    const fallback = img(container)

    expect(fallback.getAttribute('src')).toMatch(/^data:image\/svg\+xml,/)
    expect(fallback).toHaveAttribute('data-fallback', 'true')
    expect(fallback).toHaveAttribute('width', '28')
    expect(fallback).toHaveAttribute('height', '28')
  })

  it('recovers when a new valid src arrives after a failure', () => {
    const { container, rerender } = render(<ItemIcon src="/api/v1/icons/broken.png" />)
    fireEvent.error(img(container))
    expect(img(container)).toHaveAttribute('data-fallback', 'true')

    rerender(<ItemIcon src="/api/v1/icons/22456.png" />)
    expect(img(container)).toHaveAttribute('src', '/api/v1/icons/22456.png')
    expect(img(container)).not.toHaveAttribute('data-fallback')
  })
})
