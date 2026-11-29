type MobileBridge = {
  ReactNativeWebView?: { postMessage: (message: string) => void }
}

export function isMobileShell() {
  return (
    typeof navigator !== 'undefined' &&
    /\bQuangHuySportMobile\b/.test(navigator.userAgent)
  )
}

export const mobileAccountReturn =
  /^\/account(?:\/(?:profile|addresses|orders|security)(?:\/[a-f0-9-]+)?)?$/

export function reportMobileSession(
  user: { name: string; role?: string } | null,
) {
  postMobileMessage(
    JSON.stringify({
      type: 'qhs.session',
      user: user ? { name: user.name, admin: user.role === 'ADMIN' } : null,
    }),
  )
}

export function reportMobileRoute(path: string) {
  const area =
    path === '/'
      ? 'home'
      : /^\/admin(?:\/|$)/i.test(path)
        ? 'admin'
        : 'customer'
  postMobileMessage(`qhs.route.${area}`)
}

function postMobileMessage(message: string) {
  if (!isMobileShell()) return
  const bridge: MobileBridge = window as Window & MobileBridge
  bridge.ReactNativeWebView?.postMessage(message)
}
