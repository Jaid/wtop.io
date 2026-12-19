import {existsSync} from 'node:fs'
import {join} from 'node:path'

import puppeteer from 'puppeteer-core'

export const createStaticServer = (folder = 'dist') => {
  const routes: Record<string, Response> = {}
  const assets = new Bun.Glob('**/*')
  for (const asset of assets.scanSync(folder)) {
    const name = asset.replaceAll('\\', '/')
    routes[`/${name}`] = new Response(Bun.file(join(folder, asset)))
  }
  if (!Object.hasOwn(routes, '/index.html')) {
    throw new Error('Build the app before running browser tests.')
  }
  const index = routes['/index.html']
  return Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    routes: {
      ...routes,
      '/': index.clone(),
      '/home': index.clone(),
      '/demo': index.clone(),
      '/setup': index.clone(),
    },
    fetch: () => new Response(null, {status: 404}),
  })
}
export const launchBrowser = () => {
  const candidates = [Bun.env.BROWSER_PATH, Bun.which('chrome'), Bun.which('chromium'), Bun.which('chromium-browser'), Bun.which('brave'), 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe', '/usr/bin/google-chrome']
  const executablePath = candidates.find((path): path is string => Boolean(path && existsSync(path)))
  if (!executablePath) {
    throw new Error('Set BROWSER_PATH to a Chromium-compatible browser executable.')
  }
  return puppeteer.launch({
    executablePath,
    headless: true,
    // Pixel readbacks demote accelerated canvases to software rendering, which repaints identical frames with different antialiasing.
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-accelerated-2d-canvas'],
    defaultViewport: {
      width: 1920,
      height: 960,
    },
  })
}
