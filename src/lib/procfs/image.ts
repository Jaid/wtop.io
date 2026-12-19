import {packageManager} from '#root/package.json'

export const collectorImage = `oven/bun:${packageManager.slice('bun@'.length)}-distroless`
