import {chmodSync, rmSync} from 'node:fs'

import {Packr} from 'msgpackr/pack'

import {argvModes} from '#src/lib/argv.ts'

import {collectorProtocol, collectorSocket} from '../protocol.ts'
import {Sampler, signalProcess} from './sample.ts'

const packr = new Packr({
  useRecords: false,
  variableMapSize: true,
})
const configuration = JSON.parse(process.argv.at(-1) ?? '{}') as {
  action?: string
  lifetime?: number
}
if (configuration.action !== 'watch' || !Number.isSafeInteger(configuration.lifetime) || configuration.lifetime! < 10 || configuration.lifetime! > 86_400) {
  throw new Error('Invalid collector configuration')
}
process.umask(0o077)
rmSync(collectorSocket, {force: true})
const sampler = new Sampler
let lastRequest = performance.now()
const lifetime = configuration.lifetime! * 1000
let activeRequests = 0
const server = Bun.serve({
  unix: collectorSocket,
  maxRequestBodySize: 4096,
  async fetch(request) {
    if (request.method !== 'POST') {
      return new Response(null, {status: 405})
    }
    let response: unknown
    try {
      const value = await request.json() as Record<string, unknown> | null
      if (value?.action !== 'sample' && value?.action !== 'signal') {
        throw new Error('INVALID_ARGUMENT')
      }
      lastRequest = performance.now()
      activeRequests++
      try {
        if (value.action === 'sample') {
          const argv = argvModes.find(mode => mode === value.argv)
          if (!argv) {
            throw new Error('INVALID_ARGUMENT')
          }
          const started = performance.now()
          const snapshot = await sampler.sample(argv)
          response = {
            ok: true,
            protocol: collectorProtocol,
            snapshot,
            collectionMs: performance.now() - started,
          }
        } else {
          response = signalProcess(value)
        }
      } finally {
        activeRequests--
        // A slow but active sample should not race the idle watchdog.
        lastRequest = performance.now()
      }
    } catch (error) {
      response = {
        ok: false,
        error: Error.isError(error) && error.message === 'INVALID_ARGUMENT' ? 'INVALID_ARGUMENT' : 'COLLECTOR_FAILED',
      }
    }
    // Gzip is an explicit wire layer, not HTTP Content-Encoding (Bun would decode it).
    return new Response(Bun.gzipSync(new Uint8Array(packr.pack(response)), {level: 1}), {headers: {'content-type': 'application/vnd.wtop.msgpack+gzip'}})
  },
})
chmodSync(collectorSocket, 0o600)
const watchdog = setInterval(() => {
  if (activeRequests === 0 && performance.now() - lastRequest >= lifetime) {
    stop()
  }
}, 250)
function stop() {
  clearInterval(watchdog)
  server.stop(true).catch(reportError)
  rmSync(collectorSocket, {force: true})
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
