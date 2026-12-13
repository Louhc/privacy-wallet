import { useState } from 'react'
import type { Private } from '../../backend/client'

export interface ReceiveAddressesProps {
  readonly addresses: readonly Private[]
  readonly canReceive: boolean
}

export function ReceiveAddresses({ addresses, canReceive }: ReceiveAddressesProps) {
  const [copied, setCopied] = useState<string | null>(null)
  const [copyFailed, setCopyFailed] = useState(false)

  async function copyAddress(value: string): Promise<void> {
    setCopied(null)
    setCopyFailed(false)
    try {
      if (typeof navigator.clipboard?.writeText !== 'function') {
        setCopyFailed(true)
        return
      }
      await navigator.clipboard.writeText(value)
      setCopied(value)
    } catch {
      setCopyFailed(true)
    }
  }

  return (
    <section className="pw-subsection" aria-label="Receive private funds">
      <h3 className="pw-subsection-title">Receive addresses</h3>
      <p className="pw-hint">
        Universal addresses can receive on supported networks. Restricted addresses accept funds
        only on their named network. Copy only when you intend to share the complete address.
      </p>
      {addresses.length === 0 ? (
        <p className="pw-hint">No private receive addresses reported for this wallet.</p>
      ) : (
        <ul className="pw-address-list">
          {addresses.map(address => {
            const universal = address.applicability === 'universal'
            const network = universal ? 'All supported networks' : `Only chain ${address.chainId}`
            const label = universal
              ? 'Copy universal private address'
              : `Copy chain ${address.chainId} private address`
            return (
              <li key={`${address.applicability}:${address.value}`} className="pw-address-item">
                <span className="pw-address-chain">{network}</span>
                <code>{address.value}</code>
                <button
                  type="button"
                  className="pw-button"
                  onClick={() => void copyAddress(address.value)}
                  disabled={!canReceive}
                  hidden={!canReceive}
                >
                  {label}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {copied !== null ? <p role="status">Receive address copied.</p> : null}
      {copyFailed ? (
        <p role="alert">Clipboard unavailable. Select and copy the complete address manually.</p>
      ) : null}
    </section>
  )
}
