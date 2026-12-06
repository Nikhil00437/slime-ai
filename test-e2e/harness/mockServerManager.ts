/**
 * Mock Server Manager
 * 
 * Provides unified programmatic control for launching, configuring, querying,
 * and stopping Node.js and Python Mock LLM and Mock Scraper servers.
 */

import { spawn, ChildProcess } from 'node:child_process';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { MockLlmServer } from '../server/mock_llm.js';
import { MockScraperServer } from '../server/mock_scraper.js';
import type { MockServerOptions, MockLlmStats, MockScraperStats } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_DIR = path.resolve(__dirname, '../server');

export async function checkEndpointHealth(url: string, timeoutMs = 2000): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const req = http.get(url, (res) => {
        resolve(res.statusCode === 200);
      });
      req.on('error', () => resolve(false));
      req.setTimeout(timeoutMs, () => {
        req.destroy();
        resolve(false);
      });
    } catch {
      resolve(false);
    }
  });
}

export async function waitForHealthy(url: string, maxWaitMs = 5000, intervalMs = 200): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const ok = await checkEndpointHealth(url, 500);
    if (ok) return true;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}

export class MockLlmManager {
  private serverInstance: MockLlmServer | null = null;
  private childProc: ChildProcess | null = null;
  public port: number;
  public host: string;
  public url: string;
  public type: 'node' | 'python';

  constructor(options: MockServerOptions = {}) {
    this.port = options.port ?? 11434;
    this.host = options.host || '127.0.0.1';
    this.type = options.type || 'node';
    this.url = `http://${this.host}:${this.port}`;
  }

  async start(): Promise<{ url: string; port: number }> {
    if (this.type === 'node') {
      this.serverInstance = new MockLlmServer({
        port: this.port,
        host: this.host,
      });
      const info = await this.serverInstance.start();
      this.port = info.port;
      this.url = info.url;
      return info;
    }

    // Python process
    const scriptPath = path.join(SERVER_DIR, 'mock_llm.py');
    const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
    this.childProc = spawn(pythonCmd, [scriptPath, '--port', String(this.port), '--host', this.host], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const isHealthy = await waitForHealthy(`${this.url}/health`, 6000);
    if (!isHealthy) {
      this.stop();
      throw new Error(`Python Mock LLM Server failed to become healthy on ${this.url}`);
    }

    return { url: this.url, port: this.port };
  }

  async stop(): Promise<void> {
    if (this.serverInstance) {
      await this.serverInstance.stop();
      this.serverInstance = null;
    }
    if (this.childProc) {
      this.childProc.kill('SIGTERM');
      this.childProc = null;
    }
  }

  async getStats(): Promise<MockLlmStats> {
    const res = await fetch(`${this.url}/mock/stats`);
    return await res.json();
  }

  async getAborts(): Promise<any[]> {
    const res = await fetch(`${this.url}/mock/aborts`);
    return await res.json();
  }

  async configure(config: Record<string, any>): Promise<any> {
    const res = await fetch(`${this.url}/mock/configure`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
    return await res.json();
  }

  async reset(): Promise<void> {
    await fetch(`${this.url}/mock/reset`, { method: 'POST' });
  }
}

export class MockScraperManager {
  private serverInstance: MockScraperServer | null = null;
  private childProc: ChildProcess | null = null;
  public port: number;
  public host: string;
  public url: string;
  public type: 'node' | 'python';

  constructor(options: MockServerOptions = {}) {
    this.port = options.port ?? 11235;
    this.host = options.host || '127.0.0.1';
    this.type = options.type || 'node';
    this.url = `http://${this.host}:${this.port}`;
  }

  async start(): Promise<{ url: string; port: number }> {
    if (this.type === 'node') {
      this.serverInstance = new MockScraperServer({
        port: this.port,
        host: this.host,
      });
      const info = await this.serverInstance.start();
      this.port = info.port;
      this.url = info.url;
      return info;
    }

    // Python process
    const scriptPath = path.join(SERVER_DIR, 'mock_scraper.py');
    const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
    this.childProc = spawn(pythonCmd, [scriptPath, '--port', String(this.port), '--host', this.host], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const isHealthy = await waitForHealthy(`${this.url}/health`, 6000);
    if (!isHealthy) {
      this.stop();
      throw new Error(`Python Mock Scraper Server failed to become healthy on ${this.url}`);
    }

    return { url: this.url, port: this.port };
  }

  async stop(): Promise<void> {
    if (this.serverInstance) {
      await this.serverInstance.stop();
      this.serverInstance = null;
    }
    if (this.childProc) {
      this.childProc.kill('SIGTERM');
      this.childProc = null;
    }
  }

  async getStats(): Promise<MockScraperStats> {
    const res = await fetch(`${this.url}/mock/stats`);
    return await res.json();
  }

  async configure(config: Record<string, any>): Promise<any> {
    const res = await fetch(`${this.url}/mock/configure`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
    return await res.json();
  }

  async reset(): Promise<void> {
    await fetch(`${this.url}/mock/reset`, { method: 'POST' });
  }
}
