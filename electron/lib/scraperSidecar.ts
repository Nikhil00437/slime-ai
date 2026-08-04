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
const SCRAPER_PORT = 11235;
const SCRAPER_HOST = '127.0.0.1';

/**
 * Check health of local scraper endpoint
 */
export function checkScraperHealth(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(`http://${SCRAPER_HOST}:${SCRAPER_PORT}/health`, (res) => {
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
 * Start Python Crawl4AI scraper sidecar process
 */
export async function startScraperSidecar(projectRoot: string): Promise<ScraperStatus> {
  // If already healthy on port, reuse existing instance
  const alreadyRunning = await checkScraperHealth();
  if (alreadyRunning) {
    console.log('[ScraperSidecar] Scraper service already running on port', SCRAPER_PORT);
    return { running: true, port: SCRAPER_PORT };
  }

  const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
  const scriptPath = join(projectRoot, 'scraper', 'api_server.py');

  try {
    console.log(`[ScraperSidecar] Spawning sidecar: ${pythonCmd} ${scriptPath}`);
    scraperProcess = spawn(pythonCmd, [scriptPath], {
      cwd: join(projectRoot, 'scraper'),
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        HOST: SCRAPER_HOST,
        PORT: String(SCRAPER_PORT),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    if (scraperProcess.pid) {
      console.log(`[ScraperSidecar] Sidecar spawned with PID ${scraperProcess.pid}`);
    }

    scraperProcess.stdout?.on('data', (data) => {
      console.log(`[ScraperSidecar:stdout] ${data.toString().trim()}`);
    });

    scraperProcess.stderr?.on('data', (data) => {
      console.warn(`[ScraperSidecar:stderr] ${data.toString().trim()}`);
    });

    scraperProcess.on('exit', (code, signal) => {
      console.log(`[ScraperSidecar] Sidecar exited with code ${code}, signal ${signal}`);
      scraperProcess = null;
    });

    scraperProcess.on('error', (err) => {
      console.error('[ScraperSidecar] Failed to start sidecar:', err.message);
      scraperProcess = null;
    });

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
  } catch (err: any) {
    return {
      running: false,
      port: SCRAPER_PORT,
      error: err.message || 'Failed to spawn scraper process.',
    };
  }
}

/**
 * Terminate the Python scraper sidecar process on shutdown
 */
export function stopScraperSidecar(): void {
  if (!scraperProcess) return;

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
