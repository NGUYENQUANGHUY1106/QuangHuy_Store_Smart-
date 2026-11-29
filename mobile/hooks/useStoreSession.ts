import { createContext, useContext } from 'react'

export type StoreSession = { name: string; admin: boolean } | null

export const StoreSessionContext = createContext<StoreSession>(null)
export const useStoreSession = () => useContext(StoreSessionContext)

export function readStoreSession(message: string): StoreSession | undefined {
  try {
    const data: unknown = JSON.parse(message)
    if (
      !data ||
      typeof data !== 'object' ||
      !('type' in data) ||
      data.type !== 'qhs.session' ||
      !('user' in data)
    )
      return undefined
    const user = data.user
    if (user === null) return null
    if (
      user &&
      typeof user === 'object' &&
      'name' in user &&
      typeof user.name === 'string' &&
      'admin' in user &&
      typeof user.admin === 'boolean'
    ) {
      return { name: user.name.slice(0, 150), admin: user.admin }
    }
  } catch {
    return undefined
  }
}
