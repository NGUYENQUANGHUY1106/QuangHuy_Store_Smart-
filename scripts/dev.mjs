import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer, isIPv4 } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const windows = process.platform === 'win32'
const children = new Set()

function envFile(path) {
  return existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {}
}

function port(value, fallback) {
  const result = value ? Number(value) : fallback
  if (!Number.isInteger(result) || result < 1 || result > 65535)
    throw new Error(`Cổng không hợp lệ: ${value}`)
  return result
}

function lanHost() {
  const adapters = Object.entries(networkInterfaces()).filter(
    ([name]) =>
      !/virtual|vEthernet|loopback|wsl|docker|vpn|bluetooth|vmware|virtualbox|^utun/i.test(
        name,
      ),
  )
  const candidates = adapters.flatMap(([, addresses]) =>
    (addresses ?? []).filter(
      ({ family, internal, address }) =>
        family === 'IPv4' && !internal && !address.startsWith('169.254.'),
    ),
  )
  const wifi = adapters.find(([name]) => /wi-?fi|wireless|^wlan/i.test(name))
  return (
    candidates.find(({ address }) =>
      wifi?.[1]?.some((adapter) => adapter.address === address),
    )?.address ?? candidates[0]?.address
  )
}

function checkPort(portNumber) {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.on('error', (error) =>
      reject(
        new Error(
          `Không thể mở cổng ${portNumber} (${error.code}). Dừng tiến trình cũ hoặc đổi cổng trong .env.`,
        ),
      ),
    )
    server.listen(portNumber, '0.0.0.0', () => server.close(resolve))
  })
}

function run(label, program, args, directory, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      cwd: join(root, directory),
      env,
      stdio: 'inherit',
    })
    children.add(child)
    child.once('error', (error) => {
      children.delete(child)
      reject(new Error(`${label}: ${error.message}`))
    })
    child.once('exit', (code, signal) => {
      children.delete(child)
      if (code === 0) resolve()
      else reject(new Error(`${label} đã dừng (${signal ?? code}).`))
    })
  })
}

function stop() {
  for (const child of children) child.kill()
}

process.on('SIGINT', () => {
  stop()
  process.exit(130)
})
process.on('SIGTERM', () => {
  stop()
  process.exit(143)
})

async function main() {
  const settings = { ...envFile(join(root, '.env')), ...process.env }
  const host = settings.QHS_LAN_HOST || lanHost()
  if (!host || !isIPv4(host) || host.startsWith('127.') || host === '0.0.0.0')
    throw new Error(
      'Đặt QHS_LAN_HOST bằng IPv4 Wi-Fi hoặc Ethernet trong .env ở thư mục gốc.',
    )
  const backend = port(settings.QHS_BACKEND_PORT, 8000)
  const web = port(settings.QHS_WEB_PORT, 5173)
  const expo = port(settings.QHS_EXPO_PORT, 8081)
  if (new Set([backend, web, expo]).size !== 3)
    throw new Error('Chọn ba cổng khác nhau cho Django, Vite và Expo.')

  const webOrigin = `http://${host}:${web}`
  const apiOrigin = `http://${host}:${backend}`
  const mobileWeb = settings.EXPO_PUBLIC_WEB_BASE_URL || webOrigin
  const mode = process.argv[2]

  if (mode === 'backend') {
    await checkPort(backend)
    const file = envFile(join(root, 'backend', '.env'))
    const localOrigins = [
      webOrigin,
      mobileWeb,
      `http://localhost:${web}`,
      `http://127.0.0.1:${web}`,
    ]
    const extend = (key, extra) =>
      [
        ...new Set([
          ...(process.env[key] ?? file[key] ?? '')
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean),
          ...extra,
        ]),
      ].join(',')
    const env = {
      ...process.env,
      DJANGO_ALLOWED_HOSTS: extend('DJANGO_ALLOWED_HOSTS', [
        host,
        'localhost',
        '127.0.0.1',
      ]),
      DJANGO_CORS_ALLOWED_ORIGINS: extend(
        'DJANGO_CORS_ALLOWED_ORIGINS',
        localOrigins,
      ),
      PRODUCT_CHAT_ORIGINS: extend('PRODUCT_CHAT_ORIGINS', localOrigins),
    }
    const venv = join(
      root,
      '.venv',
      windows ? 'Scripts/python.exe' : 'bin/python',
    )
    const python =
      settings.QHS_PYTHON ||
      (existsSync(venv) ? venv : windows ? 'python' : 'python3')
    console.log(`Django ASGI · ${apiOrigin} · HTTP và WebSocket`)
    await run(
      'Django',
      python,
      ['manage.py', 'runserver', `0.0.0.0:${backend}`, '--noreload'],
      'backend',
      env,
    )
    return
  }

  if (mode !== 'all')
    throw new Error('Dùng npm run dev:backend hoặc npm run dev:all.')
  await Promise.all([checkPort(web), checkPort(expo)])
  const vite = join(root, 'frontend', 'node_modules', 'vite', 'bin', 'vite.js')
  const expoCli = join(root, 'mobile', 'node_modules', 'expo', 'bin', 'cli')
  if (!existsSync(vite) || !existsSync(expoCli))
    throw new Error(
      'Chạy npm ci --prefix frontend và npm ci --prefix mobile trước.',
    )
  const webEnv = {
    ...process.env,
    VITE_API_ORIGIN: settings.VITE_API_ORIGIN || apiOrigin,
  }
  const mobileEnv = {
    ...process.env,
    EXPO_PUBLIC_API_BASE_URL: settings.EXPO_PUBLIC_API_BASE_URL || apiOrigin,
    EXPO_PUBLIC_WEB_BASE_URL: mobileWeb,
    REACT_NATIVE_PACKAGER_HOSTNAME: host,
  }
  await run('Vite build', process.execPath, [vite, 'build'], 'frontend', webEnv)
  console.log(`Web · ${webOrigin}`)
  console.log(`Expo Go · exp://${host}:${expo}`)
  await Promise.race([
    run(
      'Vite',
      process.execPath,
      [
        vite,
        'preview',
        '--host',
        '0.0.0.0',
        '--port',
        String(web),
        '--strictPort',
      ],
      'frontend',
      webEnv,
    ),
    run(
      'Expo',
      process.execPath,
      [expoCli, 'start', '--lan', '--port', String(expo)],
      'mobile',
      mobileEnv,
    ),
  ])
}

try {
  await main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  stop()
}
