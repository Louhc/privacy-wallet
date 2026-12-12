import '@testing-library/jest-dom/vitest'
import { configure } from '@testing-library/dom'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

configure({
  getElementError: () => new Error('Element query failed. DOM omitted for privacy.'),
})

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
})
