// @vitest-environment happy-dom
import {afterEach, describe, expect, test} from 'bun:test'

import {act, cleanup, fireEvent, render, waitFor} from '@testing-library/react'

import App from '#component/App'
import Command from '#component/Command'
import Meter from '#component/Meter'
import PeakTrace from '#component/PeakTrace'
import ProcessTags from '#component/ProcessTags'
import Sparkline from '#component/Sparkline'
import {DashboardSettings} from '#src/lib/dashboardSettings.ts'

const renderApp = (path: string) => {
  history.replaceState(null, '', path)
  return render(<App />)
}
afterEach(() => {
  cleanup()
  history.replaceState(null, '', '/')
  localStorage.clear()
  dispatchEvent(new StorageEvent('storage', {key: null}))
})
describe('setup', () => {
  test('builds a live link and keeps the Bearer token out of it', async () => {
    const {container, getByPlaceholderText, getByText} = renderApp('/setup')
    act(() => {
      fireEvent.change(getByPlaceholderText('192.168.1.20'), {target: {value: 'nas.lan'}})
    })
    await waitFor(() => expect(container.textContent).toContain('?host=nas.lan'))
    act(() => {
      fireEvent.change(getByPlaceholderText('paste a token'), {target: {value: 'supersecret'}})
    })
    act(() => {
      fireEvent.click(getByText('Save'))
    })
    expect(JSON.parse(localStorage.getItem('wtop.bearer') ?? '{}')).toEqual({'http://nas.lan:2375': 'supersecret'})
    expect(container.textContent).not.toContain('supersecret')
    expect(container.textContent).toContain('…cret')
  })
  test('validates fields', async () => {
    const {container, getByLabelText} = renderApp('/setup')
    act(() => {
      fireEvent.change(getByLabelText('port'), {target: {value: '70000'}})
    })
    await waitFor(() => expect(container.querySelector('[role="alert"]')).not.toBeNull())
  })
  test('failed storage writes leave the credential unsaved and report the failure', () => {
    const {getByLabelText, getByText, container} = renderApp('/setup?host=storage-test')
    const input = getByLabelText('Bearer token') as HTMLInputElement
    fireEvent.change(input, {target: {value: 'not-persisted-secret'}})
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!
    const storage = localStorage
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: storage.getItem.bind(storage),
        setItem: () => {
          throw new DOMException('Quota', 'QuotaExceededError')
        },
      },
    })
    try {
      fireEvent.click(getByText('Save'))
      expect(container.querySelector('[role="alert"]')).not.toBeNull()
      expect(storage.getItem('wtop.bearer')).toBeNull()
      expect(input.value).toBe('not-persisted-secret')
    } finally {
      Object.defineProperty(globalThis, 'localStorage', descriptor)
    }
  })
  test('switching endpoints clears the unsaved credential draft', async () => {
    const {getByLabelText} = renderApp('/setup?host=one&bearer=from-url')
    const input = getByLabelText('Bearer token') as HTMLInputElement
    fireEvent.change(input, {target: {value: 'endpoint-one-secret'}})
    fireEvent.change(getByLabelText('host'), {target: {value: 'two'}})
    await waitFor(() => expect(input.value).toBe(''))
    expect(location.search).not.toContain('from-url')
  })
  test('panel and column checkboxes serialize an explicit empty selection', () => {
    const {container} = renderApp('/setup?host=nas')
    for (const input of container.querySelectorAll<HTMLInputElement>('input:is([name^="panel."], [name^="column."]):checked')) {
      fireEvent.click(input)
    }
    const {searchParams} = new URL(container.querySelector<HTMLAnchorElement>('[data-testid="dashboard-link"]')!.href)
    expect(searchParams.get('panels')).toBe('none')
    expect(searchParams.get('columns')).toBe('none')
  })
})
describe('process presentation', () => {
  test('tags show every annotation but no sleeping state', () => {
    const process = {
      isAgent: true,
      isKernelThread: false,
      heavy: true,
      state: 'R',
      container: {
        name: 'web',
        id: 'container',
        status: 'Up',
        state: 'running',
        image: 'test',
        composeProject: 'stack',
      },
    }
    const {container, rerender} = render(<ProcessTags process={process} />)
    expect(Array.from(container.querySelectorAll<HTMLElement>('[data-tag]'), tag => tag.dataset.tag)).toEqual(['wtop', 'state', 'heavy', 'container'])
    rerender(<ProcessTags
      process={{
        ...process,
        state: 'S',
      }}
    />)
    expect(container.querySelector('[data-tag="state"]')).toBeNull()
  })
  test('orphan and detached ancestry render as distinct tags', () => {
    const process = {
      isAgent: false,
      isKernelThread: false,
      state: 'S',
    }
    const {container, rerender} = render(<ProcessTags
      process={{
        ...process,
        orphan: true,
        formerParent: {
          name: 'launcher',
          pid: 42,
        },
      }}
    />)
    expect(container.querySelector('[data-tag="orphan"]')).not.toBeNull()
    expect(container.querySelector('[data-tag="detached"]')).toBeNull()
    rerender(<ProcessTags
      process={{
        ...process,
        detached: true,
      }}
    />)
    expect(container.querySelector('[data-tag="orphan"]')).toBeNull()
    expect(container.querySelector('[data-tag="detached"]')).not.toBeNull()
  })
  test('commands render as text tokens, not injected HTML', () => {
    const process = {
      argv: ['/nix/store/hash/bin/tool', '--name=<script>alert(1)</script>', '-pprivate'],
      isKernelThread: false,
      name: 'tool',
    }
    const {container} = render(<Command mode='censored' process={process} />)
    expect(container.querySelector('[data-token="executable"]')?.textContent).toBe('tool')
    expect(container.querySelector('script')).toBeNull()
    expect(container.textContent).not.toContain('private')
    expect(container.textContent).not.toContain('alert(1)')
  })
})
describe('charts and meters', () => {
  test('sparklines wait for samples and preserve gaps', () => {
    const {container, rerender} = render(<Sparkline color='red' times={[]} values={[1]} />)
    expect(container.querySelector('svg')).toBeNull()
    rerender(<Sparkline color='red' times={[]} values={[1, 2, Number.NaN, 3, 4]} />)
    expect(container.querySelectorAll('path[fill="none"]')).toHaveLength(2)
    expect(container.innerHTML).not.toContain('NaN')
  })
  test('meters clamp segments to the remaining width', () => {
    const {container} = render(<Meter
      segments={[
        {
          key: 'a',
          percent: 80,
          color: 'red',
        },
        {
          key: 'b',
          percent: 50,
          color: 'blue',
        },
      ]}
    />)
    expect(Array.from(container.querySelectorAll('span'), segment => segment.style.getPropertyValue('--width'))).toEqual(['80%', '20%'])
  })
  test('meter peaks keep their earlier width and color beneath the live bar', () => {
    const {container, rerender} = render(<Meter
      segments={[{
        key: 'load',
        percent: 80,
        color: 'red',
      }]}
    />)
    rerender(<Meter
      segments={[{
        key: 'load',
        percent: 20,
        color: 'green',
      }]}
    />)
    const peak = container.querySelector('i')!
    expect(peak.dataset.peak).toBe('80')
    expect(peak.style.background).toBe('red')
    expect(Number(peak.style.opacity)).toBeGreaterThan(0)
    expect(Number(peak.style.opacity)).toBeLessThan(1)
    expect(container.querySelector('span')!.style.getPropertyValue('--width')).toBe('20%')
  })
  test('peaks expire after a fractional linger without another sample', async () => {
    const settings = {
      interactive: true,
      linger: 0.03,
      sound: 'off' as const,
    }
    const {container, rerender} = render(<DashboardSettings value={settings}><PeakTrace color='red' value={80} /></DashboardSettings>)
    rerender(<DashboardSettings value={settings}><PeakTrace color='blue' value={20} /></DashboardSettings>)
    const peak = container.querySelector('i')!
    expect(peak.dataset.peak).toBe('80')
    expect(peak.style.background).toBe('red')
    await act(async () => {
      await Bun.sleep(60)
    })
    expect(peak.dataset.peak).toBe('20')
    expect(peak.style.background).toBe('blue')
  })
})
