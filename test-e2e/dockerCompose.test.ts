import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('docker-compose scraper exposure', () => {
  it('binds the scraper port to loopback instead of exposing it on the LAN', () => {
    const compose = readFileSync(resolve(process.cwd(), 'docker-compose.yml'), 'utf8');
    const scraperBlock = compose.slice(compose.indexOf('  scraper:'));

    expect(scraperBlock).toContain('127.0.0.1:11235:11235');
    expect(scraperBlock).not.toMatch(/^\s*-\s*"?11235:11235"?\s*$/m);
  });

  it('binds the scraper process to all container interfaces so the published port is reachable', () => {
    const compose = readFileSync(resolve(process.cwd(), 'docker-compose.yml'), 'utf8');
    const scraperBlock = compose.slice(compose.indexOf('  scraper:'));
    expect(scraperBlock).toContain('HOST=0.0.0.0');
  });

  it('refuses to start the scraper without authentication and an explicit token', () => {
    const compose = readFileSync(resolve(process.cwd(), 'docker-compose.yml'), 'utf8');
    const scraperBlock = compose.slice(compose.indexOf('  scraper:'));
    expect(scraperBlock).toContain('SCRAPER_REQUIRE_AUTH=1');
    expect(scraperBlock).toMatch(/SCRAPER_API_TOKEN=\$\{SCRAPER_API_TOKEN:\?/);
  });

  it('passes the scraper API token through to the container', () => {
    const compose = readFileSync(resolve(process.cwd(), 'docker-compose.yml'), 'utf8');
    const scraperBlock = compose.slice(compose.indexOf('  scraper:'));
    expect(scraperBlock).toContain('SCRAPER_API_TOKEN=');
  });
});