/**
 * Cognee Client — REST API wrapper for Cognee knowledge graph platform.
 *
 * Cognee transforms raw text into structured knowledge graphs with entities,
 * relationships, and semantic search capabilities.
 *
 * @see https://docs.cognee.ai/api-reference/introduction
 *
 * ## Tools exposed to the LLM
 *
 * | Tool name          | Description                                      |
 * |--------------------|--------------------------------------------------|
 * | `cognee_search`    | Query the knowledge graph (semantic search)       |
 * | `cognee_add`       | Add text to the knowledge graph                   |
 * | `cognee_datasets`  | List available datasets                           |
 * | `cognee_delete`    | Delete a dataset                                  |
 *
 * ## Authentication
 *
 * All requests require an API key sent via the `X-Api-Key` header.
 * The API key is stored in the user's settings (Vault / localStorage).
 */

const DEFAULT_BASE_URL = 'https://api.cognee.ai';

// ── Types ────────────────────────────────────────────────────────────

export interface CogneeConfig {
  /** Cognee API key (required) */
  apiKey: string;
  /** API base URL — defaults to https://api.cognee.ai */
  baseUrl?: string;
}

export interface CogneeSearchResult {
  /** The search result content */
  search_result: string;
  /** Dataset UUID the result came from */
  dataset_id: string | null;
  /** Dataset name */
  dataset_name: string | null;
}

export interface CogneeDataset {
  id: string;
  name: string;
  created_at?: string;
}

export interface CogneeAddResponse {
  message: string;
  dataset_id?: string;
  dataset_name?: string;
}

export interface CogneeError {
  error: string;
  detail?: string;
}

// ── Client ───────────────────────────────────────────────────────────

function buildHeaders(config: CogneeConfig): HeadersInit {
  return {
    'Content-Type': 'application/json',
    'X-Api-Key': config.apiKey,
  };
}

function buildUrl(config: CogneeConfig, path: string): string {
  const base = (config.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  return `${base}${path}`;
}

/**
 * Parse the response body, throwing a descriptive error on non-2xx
 * status codes.
 */
async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let detail = `HTTP ${response.status} ${response.statusText}`;
    try {
      const body = (await response.json()) as CogneeError;
      if (body.error) detail = body.error;
      if (body.detail) detail += ` — ${body.detail}`;
    } catch {
      // ignore JSON parse failures
    }
    throw new Error(`Cognee API error: ${detail}`);
  }
  return response.json() as Promise<T>;
}

// ── API methods ──────────────────────────────────────────────────────

/**
 * Search the Cognee knowledge graph.
 *
 * Supports multiple search types (default: GRAPH_COMPLETION):
 *   - GRAPH_COMPLETION  — LLM-powered responses with graph context
 *   - RAG_COMPLETION    — LLM answer from retrieved chunks
 *   - CHUNKS            — Raw text segments matching the query
 *   - SUMMARIES         — Pre-generated hierarchical summaries
 *   - FEELING_LUCKY     — Auto-select search type
 *
 * @param config    Cognee configuration
 * @param query     The search query string
 * @param options   Optional parameters (searchType, datasets, topK, etc.)
 */
export async function cogneeSearch(
  config: CogneeConfig,
  query: string,
  options?: {
    searchType?: string;
    datasets?: string[];
    datasetIds?: string[];
    topK?: number;
    systemPrompt?: string;
    onlyContext?: boolean;
    verbose?: boolean;
    includeReferences?: boolean;
  },
): Promise<CogneeSearchResult[]> {
  if (!config.apiKey) {
    throw new Error('Cognee API key is not configured. Set it in Settings > Cognee.');
  }
  if (!query || typeof query !== 'string') {
    throw new Error('cognee_search requires a non-empty "query" string argument');
  }

  const response = await fetch(buildUrl(config, '/api/v1/search'), {
    method: 'POST',
    headers: buildHeaders(config),
    body: JSON.stringify({
      query,
      searchType: options?.searchType ?? 'GRAPH_COMPLETION',
      datasets: options?.datasets ?? null,
      datasetIds: options?.datasetIds ?? null,
      topK: options?.topK ?? 15,
      systemPrompt: options?.systemPrompt ?? null,
      onlyContext: options?.onlyContext ?? false,
      verbose: options?.verbose ?? false,
      includeReferences: options?.includeReferences ?? true,
    }),
  });

  return handleResponse<CogneeSearchResult[]>(response);
}

/**
 * Add text data to the Cognee knowledge graph (ingest + cognify in one call).
 *
 * @param config        Cognee configuration
 * @param text          The text content to add
 * @param datasetName   Dataset name (created if it doesn't exist)
 */
export async function cogneeAdd(
  config: CogneeConfig,
  text: string,
  datasetName?: string,
): Promise<CogneeAddResponse> {
  if (!config.apiKey) {
    throw new Error('Cognee API key is not configured. Set it in Settings > Cognee.');
  }
  if (!text || typeof text !== 'string') {
    throw new Error('cognee_add requires a non-empty "text" string argument');
  }

  const response = await fetch(buildUrl(config, '/api/v1/remember'), {
    method: 'POST',
    headers: buildHeaders(config),
    body: JSON.stringify({
      data: text,
      datasetName: datasetName ?? 'default_dataset',
    }),
  });

  const result = await handleResponse<CogneeAddResponse>(response);
  return {
    message: result.message ?? 'Data added to Cognee knowledge graph successfully',
    dataset_id: result.dataset_id,
    dataset_name: result.dataset_name ?? datasetName ?? 'default_dataset',
  };
}

/**
 * List all available datasets in the Cognee knowledge graph.
 */
export async function cogneeDatasets(
  config: CogneeConfig,
): Promise<CogneeDataset[]> {
  if (!config.apiKey) {
    throw new Error('Cognee API key is not configured. Set it in Settings > Cognee.');
  }

  const response = await fetch(buildUrl(config, '/api/v1/datasets'), {
    method: 'GET',
    headers: buildHeaders(config),
  });

  return handleResponse<CogneeDataset[]>(response);
}

/**
 * Delete a dataset from the Cognee knowledge graph.
 *
 * @param config    Cognee configuration
 * @param datasetId The UUID of the dataset to delete
 */
export async function cogneeDelete(
  config: CogneeConfig,
  datasetId: string,
): Promise<{ message: string }> {
  if (!config.apiKey) {
    throw new Error('Cognee API key is not configured. Set it in Settings > Cognee.');
  }
  if (!datasetId || typeof datasetId !== 'string') {
    throw new Error('cognee_delete requires a non-empty "datasetId" string argument');
  }

  const response = await fetch(buildUrl(config, '/api/v1/datasets'), {
    method: 'DELETE',
    headers: buildHeaders(config),
    body: JSON.stringify({ dataset_id: datasetId }),
  });

  return handleResponse<{ message: string }>(response);
}

/**
 * Verify that the configured Cognee API key is valid by listing datasets.
 * Returns true if authentication succeeds, false otherwise.
 */
export async function cogneeVerifyConnection(config: CogneeConfig): Promise<boolean> {
  try {
    await cogneeDatasets(config);
    return true;
  } catch {
    return false;
  }
}
