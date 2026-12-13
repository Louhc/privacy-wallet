import type { Asset, Destination, FundingSource, GasAsset, Value } from '../../backend/client'
import { formatExactUnits } from '../holdings/amounts'

export type DisplayAssetMetadata = Pick<Asset | GasAsset, 'chainId' | 'assetId' | 'symbol' | 'decimals'>

export function combineDisplayAssets(
  assets: readonly DisplayAssetMetadata[],
  gasAsset?: GasAsset | null,
): readonly DisplayAssetMetadata[] {
  if (!gasAsset) return assets
  if (assets.some(item => item.chainId === gasAsset.chainId && item.assetId === gasAsset.assetId)) {
    return assets
  }
  return [...assets, gasAsset]
}

export function formatPaymentValue(value: Value, assets: readonly DisplayAssetMetadata[]): string {
  const asset = assets.find(item => item.chainId === value.chainId && item.assetId === value.assetId)
  if (!asset) return `${value.units} base units (${value.assetId}; asset metadata unavailable)`
  const formatted = formatExactUnits(value.units, asset.decimals)
  if (!formatted.ok) {
    return `${value.units} base units (${asset.symbol}; exact decimal display unavailable)`
  }
  return `${formatted.display} ${asset.symbol} (${value.units} base units; ${asset.assetId})`
}

export function formatFundingSource(source: FundingSource): string {
  return source.kind === 'privateBalance'
    ? 'Private balance'
    : `Public account ${source.accountId}`
}

export function formatDestinationScope(destination: Destination): string {
  return destination.kind === 'public' || destination.applicability === 'restricted'
    ? `chain ${destination.chainId}`
    : 'all networks'
}
