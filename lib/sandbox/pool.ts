import pLimit from 'p-limit'

export interface SandboxPoolOptions {
  concurrency?: number
}

export class SandboxPool {
  private concurrency: number

  constructor(options: SandboxPoolOptions = {}) {
    this.concurrency = options.concurrency ?? 5
  }

  async run<T>(tasks: Array<() => Promise<T>>): Promise<T[]> {
    const limit = pLimit(this.concurrency)
    return Promise.all(tasks.map(task => limit(task)))
  }

  async runSettled<T>(
    tasks: Array<() => Promise<T>>
  ): Promise<PromiseSettledResult<T>[]> {
    const limit = pLimit(this.concurrency)
    return Promise.allSettled(tasks.map(task => limit(task)))
  }
}

export const sandboxPool = new SandboxPool()
