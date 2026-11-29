import { vi } from 'vitest'
import type { UserProfile } from '../context/AuthContext'
import { mockApi } from '../services/mockApi'

export function mockAuthenticatedCustomer(
  customer: Partial<UserProfile> & Pick<UserProfile, 'id'>,
) {
  sessionStorage.setItem('qhs-access-token', 'test-access')
  sessionStorage.setItem('qhs-user', JSON.stringify(customer))
  vi.spyOn(mockApi, 'getMe').mockResolvedValue({
    id: customer.id,
    email: customer.email ?? '',
    display_name: customer.name,
    full_name: customer.fullName,
    phone: customer.phone,
    role: 'CUSTOMER',
  })
  if (!vi.isMockFunction(mockApi.getAddresses)) {
    vi.spyOn(mockApi, 'getAddresses').mockResolvedValue(
      (customer.addresses ?? []).map((address) => ({
        ...address,
        street: address.address,
        is_default: address.isDefault,
      })),
    )
  }
}
