import { useCallback, useEffect, useState } from 'react'

type Result<T> = { data?: T; error?: string; loading: boolean }

export function useRequest<T>(
  load: (signal: AbortSignal) => Promise<T>,
  enabled = true,
  delay = 0,
) {
  const [revision, setRevision] = useState(0)
  const [snapshot, setSnapshot] = useState<
    Result<T> & { load: typeof load; revision: number }
  >()
  const reload = useCallback(() => setRevision((value) => value + 1), [])
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    async function run() {
      try {
        const data = await load(controller.signal)
        if (!controller.signal.aborted)
          setSnapshot({ data, loading: false, load, revision })
      } catch (error) {
        if (!controller.signal.aborted) {
          setSnapshot({
            error: error instanceof Error ? error.message : 'Đã xảy ra lỗi.',
            loading: false,
            load,
            revision,
          })
        }
      }
    }
    const timer = setTimeout(() => void run(), delay)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [load, revision, enabled, delay])
  const result: Result<T> =
    enabled && snapshot?.load === load && snapshot.revision === revision
      ? snapshot
      : { loading: enabled }
  return { ...result, reload }
}
