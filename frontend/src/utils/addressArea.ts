export type AddressArea = {
  city?: string
  district?: string
  ward?: string
}

export function readAddressArea(value: unknown): AddressArea {
  if (typeof value !== 'object' || value === null) return {}
  return {
    city:
      'city' in value && typeof value.city === 'string'
        ? value.city
        : undefined,
    district:
      'district' in value && typeof value.district === 'string'
        ? value.district
        : undefined,
    ward:
      'ward' in value && typeof value.ward === 'string'
        ? value.ward
        : undefined,
  }
}

export function formatAddress(street: string, area?: AddressArea): string {
  return [street, area?.ward, area?.district, area?.city]
    .filter(Boolean)
    .join(', ')
}

export function formatOrderAddress(snapshot: {
  receiver?: string
  phone?: string
  street?: string
  area?: unknown
}): string {
  const area = readAddressArea(snapshot.area)
  return [
    snapshot.receiver,
    snapshot.phone,
    formatAddress(snapshot.street ?? '', area.ward ? area : undefined),
  ]
    .filter(Boolean)
    .join(' · ')
}
