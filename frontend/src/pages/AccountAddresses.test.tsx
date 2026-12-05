import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthProvider } from '../context/AuthContext'
import { mockApi } from '../services/mockApi'
import { mockAuthenticatedCustomer } from '../test/mockAuthenticatedCustomer'
import { AddressesPage } from './AccountPages'

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
})

it('saves a legacy address and restores its province, district and ward when editing', async () => {
  mockAuthenticatedCustomer({ id: 'buyer', addresses: [] })
  const area = {
    city: 'Thành phố Hà Nội',
    district: 'Quận Ba Đình',
    ward: 'Phường Phúc Xá',
  }
  const create = vi
    .spyOn(mockApi, 'createAddress')
    .mockImplementation(async (address) => {
      vi.mocked(mockApi.getAddresses).mockResolvedValue([
        { id: 'address', ...address },
      ])
    })
  render(
    <AuthProvider>
      <AddressesPage />
    </AuthProvider>,
  )

  fireEvent.click(screen.getByRole('button', { name: 'Thêm địa chỉ' }))
  const province = await screen.findByLabelText('Tỉnh / Thành phố')
  const ward = screen.getByLabelText('Phường / Xã')
  expect(ward).toBeDisabled()
  fireEvent.change(province, { target: { value: area.city } })
  fireEvent.change(ward, { target: { value: 'Phường Ba Đình' } })
  fireEvent.change(screen.getByLabelText('Danh mục địa chỉ'), {
    target: { value: 'legacy' },
  })
  expect(province).toHaveValue('')
  const district = screen.getByLabelText('Quận / Huyện')
  expect(district).toBeDisabled()
  fireEvent.change(province, { target: { value: area.city } })
  fireEvent.change(district, { target: { value: area.district } })
  fireEvent.change(ward, { target: { value: area.ward } })
  fireEvent.change(district, { target: { value: 'Quận Hoàn Kiếm' } })
  expect(ward).toHaveValue('')
  fireEvent.change(district, { target: { value: area.district } })
  fireEvent.change(ward, { target: { value: area.ward } })

  fireEvent.change(screen.getByLabelText('Người nhận'), {
    target: { value: 'Khách thử' },
  })
  fireEvent.change(screen.getByLabelText('Số điện thoại'), {
    target: { value: '0900000000' },
  })
  fireEvent.change(screen.getByLabelText('Số nhà, tên đường hoặc thôn / ấp'), {
    target: { value: '12 Đường Test' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Lưu địa chỉ' }))
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ area })),
  )
  expect(
    await screen.findByText(
      '12 Đường Test, Phường Phúc Xá, Quận Ba Đình, Thành phố Hà Nội',
    ),
  ).toBeVisible()

  fireEvent.click(screen.getByRole('button', { name: 'Sửa' }))
  expect(await screen.findByLabelText('Tỉnh / Thành phố')).toHaveValue(
    area.city,
  )
  expect(screen.getByLabelText('Quận / Huyện')).toHaveValue(area.district)
  expect(screen.getByLabelText('Phường / Xã')).toHaveValue(area.ward)
})
