import { useState } from 'react'
import * as current from 'vn-local-divisions/current'
import * as legacy from 'vn-local-divisions/legacy'
import type { AddressArea } from '../utils/addressArea'

function AreaSelect({
  label,
  value,
  options,
  disabled = false,
  onChange,
}: {
  label: string
  value?: string
  options: readonly { code: string; name: string }[]
  disabled?: boolean
  onChange: (name: string) => void
}) {
  return (
    <label>
      {label}
      <select
        required
        disabled={disabled}
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Chọn {label.toLowerCase()}</option>
        {value && !options.some((option) => option.name === value) && (
          <option>{value}</option>
        )}
        {options.map(({ code, name }) => (
          <option key={code} value={name}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}

const currentProvinces = current.getProvinces()
const legacyProvinces = legacy.getProvinces()

export default function AddressAreaFields({
  area,
  onChange,
}: {
  area: AddressArea
  onChange: (area: AddressArea) => void
}) {
  const [useLegacy, setUseLegacy] = useState(Boolean(area.district))
  const provinces = useLegacy ? legacyProvinces : currentProvinces
  const province = provinces.find(({ name }) => name === area.city)
  const districts =
    useLegacy && province
      ? legacy.getDistrictsByProvinceCode(province.code)
      : []
  const district = districts.find(({ name }) => name === area.district)
  const wards = useLegacy
    ? district
      ? legacy.getWardsByDistrictCode(district.code)
      : []
    : province
      ? current.getWardsByProvinceCode(province.code)
      : []

  return (
    <>
      <label className="full-field">
        Danh mục địa chỉ
        <select
          value={useLegacy ? 'legacy' : 'current'}
          onChange={(event) => {
            setUseLegacy(event.target.value === 'legacy')
            onChange({})
          }}
        >
          <option value="current">Hiện hành (tỉnh/thành và phường/xã)</option>
          <option value="legacy">Trước 01/07/2025 (có quận/huyện)</option>
        </select>
      </label>
      <AreaSelect
        label="Tỉnh / Thành phố"
        value={area.city}
        options={provinces}
        onChange={(city) => onChange({ city })}
      />
      {useLegacy && (
        <AreaSelect
          label="Quận / Huyện"
          value={area.district}
          options={districts}
          disabled={!area.city}
          onChange={(name) => onChange({ city: area.city, district: name })}
        />
      )}
      <AreaSelect
        label="Phường / Xã"
        value={area.ward}
        options={wards}
        disabled={useLegacy ? !area.district : !area.city}
        onChange={(ward) => onChange({ ...area, ward })}
      />
    </>
  )
}
