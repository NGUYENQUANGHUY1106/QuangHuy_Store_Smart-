import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { mockApi } from '../services/mockApi'
import { readAddressArea, type AddressArea } from '../utils/addressArea'
import { reportMobileSession } from '../utils/mobileShell'

export type UserAddress = {
  id: string
  receiver: string
  phone: string
  address: string
  area?: AddressArea
  isDefault: boolean
}

export type UserProfile = {
  id: string
  name: string
  fullName?: string
  email: string
  phone: string
  avatarUrl?: string | null
  birthday?: string
  gender?: string
  role?: string
  capabilities?: string[]
  addresses: UserAddress[]
}

type AuthContextValue = {
  user: UserProfile | null
  restoring: boolean
  login: (email: string, password: string) => Promise<UserProfile | null>
  register: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<void>
  logout: () => void
  updateProfile: (profile: Partial<UserProfile>) => Promise<void>
  updateAvatar: (file: File | null) => Promise<void>
  updateAddresses: (addresses: UserProfile['addresses']) => void
  refreshAddresses: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

function profileNames(profile: { display_name?: string; full_name?: string }) {
  const displayName = profile.display_name?.trim() ?? ''
  const fullName =
    profile.full_name ?? (displayName.includes('@') ? '' : displayName)
  return {
    fullName,
    name: fullName || displayName.split('@')[0] || 'Tài khoản',
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [restoring, setRestoring] = useState(() =>
    Boolean(sessionStorage.getItem('qhs-access-token')),
  )
  const authRevision = useRef(0)
  const [user, setUser] = useState<UserProfile | null>(() => {
    try {
      const saved = sessionStorage.getItem('qhs-user')
      if (!saved || !sessionStorage.getItem('qhs-access-token')) return null
      const profile: UserProfile = JSON.parse(saved)
      return {
        ...profile,
        ...profileNames({
          display_name: profile.name,
          full_name: profile.fullName,
        }),
      }
    } catch {
      return null
    }
  })

  useEffect(() => {
    if (user) sessionStorage.setItem('qhs-user', JSON.stringify(user))
    else sessionStorage.removeItem('qhs-user')
    if (!restoring) reportMobileSession(user)
  }, [user, restoring])

  useEffect(() => {
    for (const key of ['qhs-access-token', 'qhs-refresh-token', 'qhs-user']) {
      localStorage.removeItem(key)
    }
  }, [])

  const loadAddresses = async () => {
    try {
      const list = await mockApi.getAddresses()
      if (Array.isArray(list)) {
        return list.map((a: any) => ({
          id: a.id,
          receiver: a.receiver,
          phone: a.phone,
          address: a.street,
          area: readAddressArea(a.area),
          isDefault: Boolean(a.is_default),
        }))
      }
    } catch {
      // Ignored
    }
    return null
  }

  useEffect(() => {
    const token =
      typeof sessionStorage !== 'undefined'
        ? sessionStorage.getItem('qhs-access-token')
        : null
    if (token) {
      let active = true
      const revision = authRevision.current
      mockApi
        .getMe()
        .then(async (me) => {
          if (me && me.id) {
            const addrs = await loadAddresses()
            if (!active || revision !== authRevision.current) return
            setUser((current) => ({
              id: me.id,
              ...profileNames(me),
              avatarUrl: me.avatar_url,
              email: me.email,
              phone: me.phone || '',
              birthday: me.birthday || '',
              gender: me.gender || '',
              role: me.role,
              capabilities: me.capabilities || [],
              addresses: addrs ?? current?.addresses ?? [],
            }))
          }
        })
        .catch(() => {
          if (active && revision === authRevision.current) {
            sessionStorage.removeItem('qhs-access-token')
            sessionStorage.removeItem('qhs-refresh-token')
            setUser(null)
          }
        })
        .finally(() => {
          if (active && revision === authRevision.current) setRestoring(false)
        })
      return () => {
        active = false
      }
    }
  }, [])

  const login = async (email: string, password: string) => {
    try {
      const result = await mockApi.login(email, password)
      if (
        !result?.access ||
        (result.user?.role !== 'ADMIN' && result.user?.role !== 'CUSTOMER')
      )
        return null
      const revision = ++authRevision.current
      sessionStorage.setItem('qhs-access-token', result.access)
      sessionStorage.setItem('qhs-refresh-token', result.refresh)
      const addrs = await loadAddresses()
      if (revision !== authRevision.current) return null
      const profile: UserProfile = {
        id: result.user.id,
        ...profileNames(result.user),
        avatarUrl: result.user.avatar_url,
        email: result.user.email,
        phone: result.user.phone || '',
        birthday: result.user.birthday || '',
        gender: result.user.gender || '',
        role: result.user.role,
        capabilities: result.user.capabilities || [],
        addresses: addrs || [],
      }
      setUser(profile)
      setRestoring(false)
      return profile
    } catch {
      return null
    }
  }

  const register = async (
    email: string,
    password: string,
    displayName: string,
  ) => {
    const result = await mockApi.register(email, password, displayName)
    if (!result?.access) {
      throw new Error('Không thể tạo tài khoản. Vui lòng thử lại.')
    }
    sessionStorage.setItem('qhs-access-token', result.access)
    sessionStorage.setItem('qhs-refresh-token', result.refresh)
    authRevision.current += 1
    setRestoring(false)
    setUser({
      id: result.user.id,
      ...profileNames(result.user),
      avatarUrl: result.user.avatar_url,
      email: result.user.email,
      phone: result.user.phone || '',
      birthday: result.user.birthday || '',
      gender: result.user.gender || '',
      role: result.user.role || 'CUSTOMER',
      capabilities: result.user.capabilities || [],
      addresses: [],
    })
  }

  const logout = () => {
    authRevision.current += 1
    mockApi.logout()
    setUser(null)
    setRestoring(false)
  }

  const updateProfile = async (profile: Partial<UserProfile>) => {
    const saved = await mockApi.updateProfile({
      display_name: profile.name,
      phone: profile.phone,
      birthday: profile.birthday || null,
      gender: profile.gender,
    })
    setUser((current) =>
      current && current.id === saved.id
        ? {
            ...current,
            ...profileNames(saved),
            phone: saved.phone,
            birthday: saved.birthday ?? '',
            gender: saved.gender,
          }
        : current,
    )
  }

  const refreshAddresses = async () => {
    const addrs = await loadAddresses()
    if (!addrs) throw new Error('Không thể tải sổ địa chỉ.')
    setUser((current) =>
      current?.id === user?.id && current
        ? { ...current, addresses: addrs }
        : current,
    )
  }

  const updateAvatar = async (file: File | null) => {
    const saved = await mockApi.updateAvatar(file)
    if (!(
      saved?.avatar_url === null || typeof saved?.avatar_url === 'string'
    )) {
      throw new Error('Không thể cập nhật ảnh đại diện.')
    }
    setUser((current) =>
      current?.id === user?.id && current
        ? { ...current, avatarUrl: saved.avatar_url }
        : current,
    )
  }

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      restoring,
      login,
      register,
      logout,
      updateProfile,
      updateAvatar,
      updateAddresses: (addresses) =>
        setUser((current) => (current ? { ...current, addresses } : current)),
      refreshAddresses,
    }),
    [user, restoring],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
