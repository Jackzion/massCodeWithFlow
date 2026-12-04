import { AiError } from '../errors'

// OpenAI-compatible embeddings client: works with Ollama (`/api` host with
// `/v1` base), LM Studio, vLLM and other /v1/embeddings implementations.
export interface RemoteEmbeddingConnection {
  baseURL: string
  model: string
  apiKey: string | undefined
}

const EMBED_TIMEOUT_MS = 60_000

export async function embedRemote(
  connection: RemoteEmbeddingConnection,
  texts: string[],
  signal: AbortSignal,
): Promise<number[][]> {
  let response: Response
  try {
    response = await fetch(`${connection.baseURL}/embeddings`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(connection.apiKey
          ? { authorization: `Bearer ${connection.apiKey}` }
          : {}),
      },
      body: JSON.stringify({ model: connection.model, input: texts }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(EMBED_TIMEOUT_MS)]),
    })
  }
  catch (error) {
    if (signal.aborted)
      throw error
    throw new AiError('connection')
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403)
      throw new AiError('authentication')
    if (response.status === 404)
      throw new AiError('modelUnavailable')
    if (response.status === 429)
      throw new AiError('rateLimit')
    if (response.status >= 500)
      throw new AiError('upstream')
    throw new AiError('invalidRequest')
  }

  let payload: unknown
  try {
    payload = await response.json()
  }
  catch {
    throw new AiError('invalidResponse')
  }

  const data = (payload as { data?: unknown } | null)?.data
  if (!Array.isArray(data) || data.length !== texts.length)
    throw new AiError('invalidResponse')

  const vectors = data.map(
    item => (item as { embedding?: unknown }).embedding,
  )
  if (vectors.some(vector => !Array.isArray(vector) || vector.length === 0)) {
    throw new AiError('invalidResponse')
  }

  return vectors as number[][]
}
