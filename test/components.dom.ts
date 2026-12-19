import {afterEach, describe, expect, test} from 'bun:test'

import {act, cleanup, fireEvent, render, waitFor} from '@testing-library/react'
import {createElement} from 'react'

import App from '#component/App'
import Command from '#component/Command'
import Meter from '#component/Meter'
import PeakTrace from '#component/PeakTrace'
import ProcessTags from '#component/ProcessTags'
import Sparkline from '#component/Sparkline'
import {DashboardSettings} from '#src/lib/dashboardSettings.ts'
import {dateFormats} from '#src/lib/preferences.ts'

const sparkline = (values: Array<number>) => createElement(Sparkline, {
  color: 'red',
  values,
  times: [],
})
const renderApp = (path: string) => {
  history.replaceState(null, '', path)
  return render(createElement(App))
}
afterEach(() => {
  cleanup()
  globalThis.history.replaceState(null, '', '/')
  localStorage.clear()
  globalThis.dispatchEvent(new StorageEvent('storage', {key: null}))
})
describe('components', () => {
  test('Setup builds a live link and keeps the Bearer token out of it', async () => {
    const {container, getByPlaceholderText, getByText} = renderApp('/setup')
    const host = getByPlaceholderText('192.168.1.20') as HTMLInputElement
    act(() => {
      fireEvent.change(host, {target: {value: 'nas.lan'}})
    })
    await waitFor(() => expect(container.textContent).toContain('?host=nas.lan'))
    const token = getByPlaceholderText('paste a token') as HTMLInputElement
    act(() => {
      fireEvent.change(token, {target: {value: 'supersecret'}})
    })
    act(() => {
      fireEvent.click(getByText('Save'))
    })
    expect(JSON.parse(localStorage.getItem('wtop.bearer') ?? '{}')).toEqual({'http://nas.lan:2375': 'supersecret'})
    expect(container.textContent).not.toContain('supersecret')
    expect(container.textContent).toContain('…cret')
  })
  test('Setup validates fields', async () => {
    const {container, getByPlaceholderText} = renderApp('/setup')
    act(() => {
      fireEvent.change(getByPlaceholderText('2375'), {target: {value: '70000'}})
    })
    await waitFor(() => expect(container.textContent).toContain('Expected a value between 1 and 65535'))
  })
  test('Meter clamps segments', () => {
    const {container} = render(createElement(Meter, {segments: [{
      key: 'a',
      percent: 80,
      color: 'red',
    }, {
      key: 'b',
      percent: 50,
      color: 'blue',
    }]}))
    const segments = container.querySelectorAll('span')
    expect(segments).toHaveLength(2)
    expect(segments[1].style.getPropertyValue('--width')).toBe('20%')
  })
})
describe('endpoint credentials', () => {
  test('failed storage writes leave the credential unsaved and report the failure', () => {
    const {getByLabelText, getByText, container} = renderApp('/setup?host=storage-test')
    fireEvent.change(getByLabelText('Bearer token'), {target: {value: 'not-persisted-secret'}})
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!
    const originalStorage = globalThis.localStorage
    Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
      getItem: originalStorage.getItem.bind(originalStorage),
      setItem: () => {
        throw new DOMException('Quota', 'QuotaExceededError')
      },
    }})
    try {
      fireEvent.click(getByText('Save'))
      expect(container.textContent).toContain('could not save the token')
      expect(container.textContent).not.toContain('is saved for this endpoint')
      expect((getByLabelText('Bearer token') as HTMLInputElement).value).toBe('not-persisted-secret')
    } finally {
      Object.defineProperty(globalThis, 'localStorage', descriptor)
    }
  })
  test('switching endpoints clears the unsaved credential draft', async () => {
    const {getByLabelText} = renderApp('/setup?host=one&bearer=from-url')
    fireEvent.change(getByLabelText('Bearer token'), {target: {value: 'endpoint-one-secret'}})
    fireEvent.change(getByLabelText('host'), {target: {value: 'two'}})
    await waitFor(() => expect((getByLabelText('Bearer token') as HTMLInputElement).value).toBe(''))
    expect(location.search).not.toContain('from-url')
  })
})
describe('sparklines', () => {
  test('waits for samples and preserves gaps', () => {
    const {container, rerender} = render(sparkline([1]))
    expect(container.textContent).toContain('collecting')
    rerender(sparkline([1, 2, Number.NaN, 3, 4]))
    const strokes = container.querySelectorAll('path[fill="none"]')
    expect(strokes).toHaveLength(2)
    expect(container.innerHTML).not.toContain('NaN')
  })
})
describe('dashboard preferences and tags', () => {
  test('panel and column checkboxes serialize an explicit empty selection', () => {
    const {container} = renderApp('/setup?host=nas')
    const panels = container.querySelectorAll<HTMLInputElement>('input[name^="panel."]:checked')
    for (const input of panels) {
      fireEvent.click(input)
    }
    for (const input of container.querySelectorAll<HTMLInputElement>('input[name^="column."]:checked')) {
      fireEvent.click(input)
    }
    const link = container.querySelector('[data-testid="dashboard-link"]')!
    expect(link.getAttribute('href')).toContain('panels=none')
    expect(link.getAttribute('href')).toContain('columns=none')
  })
  test('all date-format choices are available and persist in the permalink', () => {
    const {container, getByLabelText} = renderApp('/setup?host=nas')
    const select = getByLabelText('Date format') as HTMLSelectElement
    expect(Array.from(select.options, option => option.value)).toEqual(dateFormats.map(format => format.key))
    fireEvent.change(select, {target: {value: 'european'}})
    expect(container.querySelector('[data-testid="dashboard-link"]')?.getAttribute('href')).toContain('dateFormat=european')
  })
  test('square tags show all requested annotations but no sleeping state tag', () => {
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
    const {container, rerender} = render(createElement(ProcessTags, {process}))
    expect(container.querySelectorAll('[data-tag]')).toHaveLength(4)
    rerender(createElement(ProcessTags, {process: {
      ...process,
      state: 'S',
    }}))
    expect(container.querySelector('[data-tag="state"]')).toBeNull()
  })
  test('renders historical orphan and detached ancestry tags distinctly', () => {
    const {container, rerender} = render(createElement(ProcessTags, {process: {
      isAgent: false,
      isKernelThread: false,
      state: 'S',
      orphan: true,
      detached: false,
      formerParent: {
        name: 'launcher',
        pid: 42,
      },
    }}))
    expect(container.querySelector('[data-tag="orphan"]')?.getAttribute('aria-label')).toContain('observed parent')
    expect(container.querySelector('[data-tag="detached"]')).toBeNull()
    rerender(createElement(ProcessTags, {process: {
      isAgent: false,
      isKernelThread: false,
      state: 'S',
      orphan: false,
      detached: true,
    }}))
    expect(container.querySelector('[data-tag="orphan"]')).toBeNull()
    expect(container.querySelector('[data-tag="detached"]')?.getAttribute('aria-label')).toContain('no non-init parent')
  })
})
describe('visual value treatment', () => {
  test('meter peaks retain their earlier width and color beneath the live bars', () => {
    const {container, rerender} = render(createElement(Meter, {segments: [{
      key: 'load',
      percent: 80,
      color: 'red',
    }]}))
    rerender(createElement(Meter, {segments: [{
      key: 'load',
      percent: 20,
      color: 'green',
    }]}))
    const peak = container.querySelector('i')!
    const live = container.querySelector('span')!
    expect(peak.dataset.peak).toBe('80')
    expect(peak.style.background).toBe('red')
    expect(Number(peak.style.opacity)).toBeGreaterThan(0)
    expect(Number(peak.style.opacity)).toBeLessThan(1)
    expect(live.style.getPropertyValue('--width')).toBe('20%')
  })
  test('command rendering creates text tokens, not injected HTML', () => {
    const process = {
      argv: ['/nix/store/hash/bin/tool', '--name=<script>alert(1)</script>', '-pprivate'],
      isKernelThread: false,
      name: 'tool',
    }
    const {container} = render(createElement(Command, {
      process,
      mode: 'censored',
    }))
    expect(container.querySelector('[data-token="executable"]')?.textContent).toBe('tool')
    expect(container.querySelector('script')).toBeNull()
    expect(container.textContent).not.toContain('private')
    expect(container.textContent).not.toContain('alert(1)')
  })
})
const peakTrace = (value: number, color: string) => createElement(DashboardSettings, {value: {
  interactive: true,
  linger: 0.03,
  sound: 'off',
}}, createElement(PeakTrace, {
  value,
  color,
}))
test('linger applies fractional peak duration and expires independently of polling', async () => {
  const {container, rerender} = render(peakTrace(80, 'red'))
  rerender(peakTrace(20, 'blue'))
  expect(container.querySelector('i')?.dataset.peak).toBe('80')
  expect(container.querySelector('i')?.style.background).toBe('red')
  await act(async () => {
    await Bun.sleep(60)
  })
  expect(container.querySelector('i')?.dataset.peak).toBe('20')
  expect(container.querySelector('i')?.style.background).toBe('blue')
})
