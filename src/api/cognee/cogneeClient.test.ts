/**
 * Tests for the Cognee API client.
 *
 * These tests use Vitest's built-in `vi.fn()` to mock `globalThis.fetch`
 * so no real network requests are made during unit tests.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  cogneeSearch,
  cogneeAdd,
  cogneeDatasets,
  cogneeDelete,
  cogneeVerifyConnection,
  type CogneeConfig,
} from './cogneeClient';

// ── Helpers ──────────────────────────────────────────────────────────

const TEST_CONFIG: CogneeConfig = {
  apiKey: 'test-api-key-da0d947efbd47c5140aa952b31ff19f70abeb533f81eefc944bffbf990f86d68',
  baseUrl: 'https://api.cognee.ai',
};

function mockFetch(status: number, body: unknown): void {
  globalThis.fetch = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: () => Promise.resolve(body),
  } as Response);
}

function mockFetchError(message: string): void {
  globalThis.fetch = vi.fn().mockRejectedValue(new Error(message));
}

beforeEach(() => {
  vi.restoreAllMocks();
});

// ── cogneeSearch ─────────────────────────────────────────────────────

describe('cogneeSearch', () => {
  it('returns search results on a successful query', async () => {
    const expected = [
      {
        search_result: 'Answer: The sky is blue due to Rayleigh scattering.',
        dataset_id: 'uuid-1',
        dataset_name: 'default_dataset',
      },
    ];
    mockFetch(200, expected);

    const results = await cogneeSearch(TEST_CONFIG, 'Why is the sky blue?');
    expect(results).toEqual(expected);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);

    const callArgs = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(callArgs[0]).toBe('https://api.cognee.ai/api/v1/search');
    expect(callArgs[1].method).toBe('POST');
    expect(callArgs[1].headers['X-Api-Key']).toBe(TEST_CONFIG.apiKey);
    expect(JSON.parse(callArgs[1].body)).toMatchObject({
      query: 'Why is the sky blue?',
      searchType: 'GRAPH_COMPLETION',
    });
  });

  it('throws when API key is missing', async () => {
    await expect(cogneeSearch({ apiKey: '' }, 'test')).rejects.toThrow(
      'Cognee API key is not configured',
    );
  });

  it('throws when query is empty', async () => {
    await expect(cogneeSearch(TEST_CONFIG, '')).rejects.toThrow(
      'cognee_search requires a non-empty "query" string argument',
    );
  });

  it('throws on non-2xx response', async () => {
    mockFetch(401, { error: 'Unauthorized', detail: 'Invalid API key' });
    await expect(cogneeSearch(TEST_CONFIG, 'test')).rejects.toThrow(
      'Cognee API error: Unauthorized — Invalid API key',
    );
  });

  it('sends optional parameters when provided', async () => {
    mockFetch(200, []);
    await cogneeSearch(TEST_CONFIG, 'test', {
      searchType: 'CHUNKS',
      datasets: ['my_data'],
      topK: 5,
      onlyContext: true,
    });

    const body = JSON.parse(
      (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].body,
    );
    expect(body).toMatchObject({
      query: 'test',
      searchType: 'CHUNKS',
      datasets: ['my_data'],
      topK: 5,
      onlyContext: true,
    });
  });
});

// ── cogneeAdd ────────────────────────────────────────────────────────

describe('cogneeAdd', () => {
  it('adds text data successfully', async () => {
    mockFetch(200, {
      message: 'Data ingested and cognified',
      dataset_id: 'uuid-123',
      dataset_name: 'my_dataset',
    });

    const result = await cogneeAdd(TEST_CONFIG, 'Some important text', 'my_dataset');
    expect(result.dataset_name).toBe('my_dataset');
    expect(result.dataset_id).toBe('uuid-123');

    const callArgs = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(callArgs[0]).toBe('https://api.cognee.ai/api/v1/remember');
    const body = JSON.parse(callArgs[1].body);
    expect(body.data).toBe('Some important text');
    expect(body.datasetName).toBe('my_dataset');
  });

  it('defaults dataset name to default_dataset', async () => {
    mockFetch(200, { message: 'OK' });
    await cogneeAdd(TEST_CONFIG, 'Hello');

    const body = JSON.parse(
      (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].body,
    );
    expect(body.datasetName).toBe('default_dataset');
  });

  it('throws when text is empty', async () => {
    await expect(cogneeAdd(TEST_CONFIG, '')).rejects.toThrow(
      'cognee_add requires a non-empty "text" string argument',
    );
  });

  it('throws on API error', async () => {
    mockFetch(500, { error: 'Internal server error' });
    await expect(cogneeAdd(TEST_CONFIG, 'test')).rejects.toThrow(
      'Cognee API error: Internal server error',
    );
  });
});

// ── cogneeDatasets ───────────────────────────────────────────────────

describe('cogneeDatasets', () => {
  it('returns a list of datasets', async () => {
    const expected = [
      { id: 'uuid-1', name: 'default_dataset' },
      { id: 'uuid-2', name: 'my_notes' },
    ];
    mockFetch(200, expected);

    const datasets = await cogneeDatasets(TEST_CONFIG);
    expect(datasets).toEqual(expected);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.cognee.ai/api/v1/datasets',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('throws when API key is missing', async () => {
    await expect(cogneeDatasets({ apiKey: '' })).rejects.toThrow(
      'Cognee API key is not configured',
    );
  });
});

// ── cogneeDelete ─────────────────────────────────────────────────────

describe('cogneeDelete', () => {
  it('deletes a dataset successfully', async () => {
    mockFetch(200, { message: 'Dataset deleted' });

    const result = await cogneeDelete(TEST_CONFIG, 'uuid-to-delete');
    expect(result.message).toBe('Dataset deleted');

    const body = JSON.parse(
      (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].body,
    );
    expect(body.dataset_id).toBe('uuid-to-delete');
  });

  it('throws when datasetId is empty', async () => {
    await expect(cogneeDelete(TEST_CONFIG, '')).rejects.toThrow(
      'cognee_delete requires a non-empty "datasetId" string argument',
    );
  });
});

// ── cogneeVerifyConnection ────────────────────────────────────────────

describe('cogneeVerifyConnection', () => {
  it('returns true when API responds successfully', async () => {
    mockFetch(200, []);
    const ok = await cogneeVerifyConnection(TEST_CONFIG);
    expect(ok).toBe(true);
  });

  it('returns false when API returns an error', async () => {
    mockFetch(401, { error: 'Unauthorized' });
    const ok = await cogneeVerifyConnection(TEST_CONFIG);
    expect(ok).toBe(false);
  });

  it('returns false on network error', async () => {
    mockFetchError('Network failure');
    const ok = await cogneeVerifyConnection(TEST_CONFIG);
    expect(ok).toBe(false);
  });
});
