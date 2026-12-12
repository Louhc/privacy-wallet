import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'

test('the DOM harness supports accessible queries and omits content from errors', () => {
  render(<button>Fictitious sample</button>)
  expect(screen.getByRole('button')).toBeInTheDocument()
  expect(() => screen.getByRole('dialog')).toThrow(/^Element query failed\. DOM omitted for privacy\.$/)
})
