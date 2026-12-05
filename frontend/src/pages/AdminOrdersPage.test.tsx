import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { mockApi } from '../services/mockApi'
import { AdminOrdersPage } from './AdminPages'

afterEach(() => vi.restoreAllMocks())

it('shows payment from the API independently of the order status', async () => {
  vi.spyOn(mockApi, 'getAdminOrders').mockResolvedValue({
    results: [
      {
        id: '1',
        number: 'QHS-PAID',
        total: '3290000',
        status: 'PENDING',
        payment_status: 'PAID',
      },
      {
        id: '2',
        number: 'QHS-UNPAID',
        total: '3290000',
        status: 'COMPLETED',
        payment_status: 'UNPAID',
      },
      { id: '3', number: 'QHS-UNKNOWN', total: '3290000', status: 'PENDING' },
    ],
  })
  render(
    <MemoryRouter>
      <AdminOrdersPage />
    </MemoryRouter>,
  )

  expect(screen.getByRole('columnheader', { name: 'Thanh toán' })).toBeVisible()
  const paid = await screen.findByRole('row', { name: /QHS-PAID/ })
  expect(within(paid).getByText('Đã thanh toán')).toHaveClass('badge-success')
  const unpaid = screen.getByRole('row', { name: /QHS-UNPAID/ })
  expect(within(unpaid).getByText('Chưa thanh toán')).toHaveClass(
    'badge-danger',
  )
  const unknown = screen.getByRole('row', { name: /QHS-UNKNOWN/ })
  expect(within(unknown).getByText('Chưa rõ')).toHaveClass('badge-neutral')
})
