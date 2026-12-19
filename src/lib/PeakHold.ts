export type PeakSample = {
  color: string
  offset: number
  time: number
  value: number
}

/** A monotonic queue lets old peaks expire without extending lower ones. */
export class PeakHold {
  private readonly queue: Array<PeakSample> = []
  constructor(readonly holdMs: number) {}
  add(sample: PeakSample) {
    if (!Number.isFinite(sample.value)) {
      return
    }
    while (this.queue.length && this.queue.at(-1)!.value <= sample.value) {
      this.queue.pop()
    }
    this.queue.push({
      ...sample,
      value: Math.max(0, sample.value),
    })
    this.get(sample.time)
  }
  get(time: number) {
    while (this.queue.length && this.queue[0].time + this.holdMs <= time) {
      this.queue.shift()
    }
    return this.queue.at(0)
  }
}
