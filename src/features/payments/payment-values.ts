import type { Asset, Value } from '../../backend/client'
import { formatExactUnits } from '../holdings/amounts'

export function formatPaymentValue(value: Value, assets: readonly Asset[]): string {
  const asset = assets.find(item => item.chainId === value.chainId && item.assetId === value.assetId)
  if (!asset) return `${value.units} base units (${value.assetId}; asset metadata unavailable)`
  const formatted = formatExactUnits(value.units, asset.decimals)
  if (!formatted.ok) {
    return `${value.units} base units (${asset.symbol}; exact decimal display unavailable)`
  }
  return `${formatted.display} ${asset.symbol} (${value.units} base units; ${asset.assetId})`
}
