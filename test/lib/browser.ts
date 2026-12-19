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
  const executablePath = Bun.env.BROWSER_PATH
  return puppeteer.launch({
    ...executablePath ? {executablePath} : {channel: 'chrome'},
    headless: true,
    // Pixel readbacks demote accelerated canvases to software rendering, which repaints identical frames with different antialiasing.
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-accelerated-2d-canvas'],
    defaultViewport: {
      width: 1920,
      height: 960,
    },
  })
}
