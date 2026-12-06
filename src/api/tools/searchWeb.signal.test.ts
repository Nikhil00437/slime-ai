import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  webSearch: vi.fn(),
  isSearchSuccess: vi.fn(),
}));

vi.mock('../searchTool', () => ({
  webSearch: mocks.webSearch,
  isSearchSuccess: mocks.isSearchSuccess,
  searchAndSummarize: vi.fn(),
}));

import { searchWeb } from './toolDispatcher';

describe('searchWeb signal pass-through', () => {
  it('passes the execution signal to webSearch', async () => {
    const controller = new AbortController();
    mocks.isSearchSuccess.mockReturnValue(true);
    mocks.webSearch.mockResolvedValue({
      results: [{ title: 'T', url: 'https://example.com', snippet: 'S' }],
      provider: 'ddg',
      query: 'q',
    });

    const result = await searchWeb('q', { numResults: 3 }, controller.signal);

    expect(mocks.webSearch).toHaveBeenCalledWith('q', {
      fetchFullContent: false,
      signal: controller.signal,
    });
    expect(result.results).toHaveLength(1);
  });
});