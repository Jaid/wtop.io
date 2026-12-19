import type {KnipConfig} from 'knip'

const config: KnipConfig = {
  entry: ['scripts/**/*.ts', 'test/**/*.{ts,tsx}'],
  project: ['src/**/*.{ts,tsx,sass,scss}', 'scripts/**/*.ts', 'test/**/*.{ts,tsx}', '*.config.ts'],
}
export default config
