import type { Purchase, VendorInfo } from '../api/types'

/** Human-readable vendor location: NPC · zone · X / Y. */
export function vendorLocation(vendor: VendorInfo | null, fallback = 'NPC vendor'): string {
  if (!vendor) {
    return fallback
  }
  const coordinates =
    vendor.x != null && vendor.y != null
      ? `${vendor.x.toFixed(2)} / ${vendor.y.toFixed(2)}`
      : null
  return [vendor.npcName ?? fallback, vendor.zone, coordinates]
    .filter((part): part is string => Boolean(part))
    .join(' · ')
}

export function purchaseLocation(purchase: Purchase): string {
  return vendorLocation(purchase.vendor, purchase.world)
}
