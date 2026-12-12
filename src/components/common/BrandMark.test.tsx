// @vitest-environment happy-dom
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BrandMark } from './BrandMark'

describe('BrandMark', () => {
  it('uses unique gradient IDs when multiple marks render together', () => {
    const { container } = render(
      <>
        <BrandMark animated={false} />
        <BrandMark animated={false} />
      </>,
    )
    const gradients = Array.from(container.querySelectorAll('linearGradient'))
    const ids = gradients.map((gradient) => gradient.id)

    expect(ids).toHaveLength(4)
    expect(new Set(ids).size).toBe(ids.length)
    for (const mark of container.querySelectorAll('svg')) {
      for (const fill of mark.querySelectorAll('[fill^="url("]')) {
        const id = fill.getAttribute('fill')?.match(/^url\(#(.+)\)$/)?.[1]
        expect(id).toBeDefined()
        expect(ids).toContain(id)
      }
    }
  })
})
