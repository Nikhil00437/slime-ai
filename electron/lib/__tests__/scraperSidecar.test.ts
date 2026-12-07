import { describe, it, expect, vi, afterEach } from 'vitest';

type Listener = (...args: never[]) => void;

const hoisted = vi.hoisted(() => {
  class FakeEmitter {
    listeners = new Map<string, Listener[]>();
    on(event: string, listener: Listener) {
      if (!this.listeners.has(event)) this.listeners.set(event, []);
      this.listeners.get(event)!.push(listener);
      return this;
    }
    emit(event: string, ...args: never[]) {
      this.listeners.get(event)?.forEach((listener) => listener(...args));
    }
  }
  const instances: Array<Record<string, unknown>> = [];
  const spawnCalls: Array<{ cmd: string; args: string[] }> = [];
  const state = {
    spawned: false,
    forceOk: false,
    instances,
    spawnCalls,
    resumeMock: vi.fn(),
  };

  class FakeProc extends FakeEmitter {
    pid: number;
    stdout = new FakeEmitter();
    stderr = new FakeEmitter();
    kill = vi.fn(() => true);
    constructor(pid: number) {
      super();
      this.pid = pid;
    }
  }

  const spawnMock = (cmd: string, args: string[]) => {
    state.spawned = true;
    state.spawnCalls.push({ cmd, args });
    const proc = new FakeProc(4200 + instances.length);
    instances.push(proc as unknown as Record<string, unknown>);
    return proc;
  };

  const httpGet = (_url: string, cb: (res: unknown) => void) => {
    const req = {
      handlers: {} as Record<string, Listener>,
      on(event: string, listener: Listener) {
        this.handlers[event] = listener;
        return this;
      },
      setTimeout: () => undefined,
      destroy: () => undefined,
    };
    if (state.forceOk || state.spawned) {
      queueMicrotask(() => cb({ statusCode: 200, resume: state.resumeMock }));
    } else {
      setTimeout(() => req.handlers.error?.(new Error('ECONNREFUSED') as never), 10);
    }
    return req;
  };

  return { state, spawnMock, httpGet };
});

vi.mock('child_process', () => ({ spawn: hoisted.spawnMock, default: { spawn: hoisted.spawnMock } }));
vi.mock('http', () => ({ default: { get: hoisted.httpGet } }));

async function loadSidecar() {
  vi.resetModules();
  return import('../scraperSidecar');
}

afterEach(() => {
  hoisted.state.spawned = false;
  hoisted.state.forceOk = false;
  hoisted.state.instances.length = 0;
  hoisted.state.spawnCalls.length = 0;
  hoisted.state.resumeMock.mockClear();
});

describe('scraperSidecar', () => {
  it('consumes the health response body', async () => {
    hoisted.state.forceOk = true;
    const mod = await loadSidecar();

    await expect(mod.checkScraperHealth()).resolves.toBe(true);
    expect(hoisted.state.resumeMock).toHaveBeenCalledTimes(1);
  });

  it('spawns only one sidecar for concurrent starts', async () => {
    const mod = await loadSidecar();

    const [a, b] = await Promise.all([
      mod.startScraperSidecar('/proj'),
      mod.startScraperSidecar('/proj'),
    ]);

    expect(hoisted.state.spawnCalls).toHaveLength(1);
    expect(a.running).toBe(true);
    expect(b.running).toBe(true);
    mod.stopScraperSidecar();
  });

  it('stop terminates a sidecar it spawned', async () => {
    const mod = await loadSidecar();
    const status = await mod.startScraperSidecar('/proj');
    expect(status.running).toBe(true);

    const proc = hoisted.state.instances[0] as unknown as { kill: ReturnType<typeof vi.fn> };
    mod.stopScraperSidecar();
    expect(proc.kill).toHaveBeenCalledWith('SIGTERM');
  });
});
