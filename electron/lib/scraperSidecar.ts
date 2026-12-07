import { spawn, ChildProcess } from 'child_process';
import { join } from 'path';
import http from 'http';

export interface ScraperStatus {
  running: boolean;
  port: number;
  pid?: number;
  error?: string;
}

let scraperProcess: ChildProcess | null = null;
let scraperOwned = false;
let startPromise: Promise<ScraperStatus> | null = null;
const SCRAPER_PORT = 11235;
const SCRAPER_HOST = '127.0.0.1';

/**
 * Check health of local scraper endpoint
 */
export function checkScraperHealth(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(`http://${SCRAPER_HOST}:${SCRAPER_PORT}/health`, (res) => {
      res.resume(); // drain the body so the socket can be reused/closed
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(2000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

/**
 * Start Python Crawl4AI scraper sidecar process. Concurrent callers share
 * the in-flight start so a restart racing app-ready cannot spawn duplicates.
 */
export function startScraperSidecar(projectRoot: string): Promise<ScraperStatus> {
  if (startPromise) return startPromise;
  startPromise = startScraperSidecarInternal(projectRoot).finally(() => {
    startPromise = null;
  });
  return startPromise;
}

async function startScraperSidecarInternal(projectRoot: string): Promise<ScraperStatus> {
  // If already healthy on port, reuse existing instance. We did not spawn
  // it, so we do not own it: stopScraperSidecar must leave it alone.
  const alreadyRunning = await checkScraperHealth();
  if (alreadyRunning) {
    console.log('[ScraperSidecar] Scraper service already running on port', SCRAPER_PORT);
    scraperOwned = false;
    return { running: true, port: SCRAPER_PORT };
  }

  const candidates = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
  const scriptPath = join(projectRoot, 'scraper', 'api_server.py');

  for (const pythonCmd of candidates) {
    try {
      console.log(`[ScraperSidecar] Attempting to spawn sidecar with ${pythonCmd}`);
      const proc = spawn(pythonCmd, [scriptPath], {
        cwd: join(projectRoot, 'scraper'),
        env: {
          ...process.env,
          PYTHONUNBUFFERED: '1',
          HOST: SCRAPER_HOST,
          PORT: String(SCRAPER_PORT),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      // Attach immediately so startup output and an early exit are not missed.
      scraperOwned = true;
      proc.stdout?.on('data', (data) => {
        console.log(`[ScraperSidecar:stdout] ${data.toString().trim()}`);
      });
      proc.stderr?.on('data', (data) => {
        console.warn(`[ScraperSidecar:stderr] ${data.toString().trim()}`);
      });
      proc.on('exit', (code, signal) => {
        console.log(`[ScraperSidecar] Sidecar exited with code ${code}, signal ${signal}`);
        if (scraperProcess === proc) {
          scraperProcess = null;
          scraperOwned = false;
        }
      });
      proc.on('error', () => {
        if (scraperProcess === proc) {
          scraperProcess = null;
          scraperOwned = false;
        }
      });

      const spawnedPromise = new Promise<boolean>((resolve) => {
        proc.on('error', (err: any) => {
          if (err.code === 'ENOENT') {
            console.warn(`[ScraperSidecar] ${pythonCmd} not found on PATH`);
            resolve(false);
          } else {
            console.error('[ScraperSidecar] Failed to start sidecar:', err.message);
            resolve(false);
          }
        });
        // If pid is assigned immediately, assume process started
        if (proc.pid) {
          scraperProcess = proc;
          resolve(true);
        }
      });

      const success = await spawnedPromise;
      if (success && scraperProcess) break;
    } catch {
      continue;
    }
  }

  if (!scraperProcess) {
    return {
      running: false,
      port: SCRAPER_PORT,
      error: 'Python executable not found on system PATH. Scraper sidecar disabled.',
    };
  }

  // Wait up to 5 seconds for health endpoint to become ready
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const healthy = await checkScraperHealth();
    if (healthy) {
      console.log('[ScraperSidecar] Sidecar health check passed!');
      return { running: true, port: SCRAPER_PORT, pid: scraperProcess?.pid };
    }
  }

  return {
    running: false,
    port: SCRAPER_PORT,
    pid: scraperProcess?.pid,
    error: 'Sidecar spawned but health check timed out.',
  };
}

/**
 * Terminate the Python scraper sidecar process on shutdown
 */
export function stopScraperSidecar(): void {
  // Only terminate a process we spawned; an externally started scraper
  // (healthy on the port before we ran) is left untouched.
  if (!scraperProcess || !scraperOwned) return;

  console.log('[ScraperSidecar] Stopping scraper process...');
  try {
    if (process.platform === 'win32' && scraperProcess.pid) {
      spawn('taskkill', ['/pid', String(scraperProcess.pid), '/f', '/t']);
    } else {
      scraperProcess.kill('SIGTERM');
    }
  } catch (e) {
    console.warn('[ScraperSidecar] Error terminating scraper sidecar:', e);
  } finally {
    scraperProcess = null;
    scraperOwned = false;
  }
}

/**
 * Get current scraper sidecar status
 */
export async function getScraperStatus(): Promise<ScraperStatus> {
  const healthy = await checkScraperHealth();
  return {
    running: healthy,
    port: SCRAPER_PORT,
    pid: scraperProcess?.pid,
  };
}
