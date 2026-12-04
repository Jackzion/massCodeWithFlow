import type { AiErrorCode, AiVaultRef } from './ai'
import { z } from 'zod'

export const aiSemanticSourceSchema = z.enum(['off', 'builtin', 'remote'])
export type AiSemanticSource = z.infer<typeof aiSemanticSourceSchema>

export const aiSemanticRemoteSchema = z
  .object({
    baseURL: z.string().trim().min(1),
    model: z.string().trim().min(1),
    apiKey: z.string().optional(),
  })
  .strict()
export type AiSemanticRemote = z.infer<typeof aiSemanticRemoteSchema>

export const aiSemanticConfigureSchema = z
  .object({
    source: aiSemanticSourceSchema,
    remote: aiSemanticRemoteSchema.optional(),
  })
  .strict()
export type AiSemanticConfigure = z.infer<typeof aiSemanticConfigureSchema>

// Иероглиф, кана, хангыль или тайская буква несут столько же, сколько около трёх латинских букв.
export const DENSE_SCRIPT
  = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u
const DENSE_WEIGHT = 3
// Короче этого запрос — начало слова, а не мысль: смысл по нему не ищется ни в main, ни в renderer.
export const MIN_MEANING_QUERY_WEIGHT = 3

export function semanticQueryWeight(query: string) {
  let weight = 0
  for (const char of query) {
    if (/[\p{L}\p{N}]/u.test(char))
      weight += DENSE_SCRIPT.test(char) ? DENSE_WEIGHT : 1
  }
  return weight
}

// tagId и folderId принадлежат одному пространству, поэтому с ними ищут только по одному типу.
export const aiSemanticSearchTypeSchema = z.enum([
  'snippet',
  'note',
  'http_request',
  'flow',
])
export type AiSemanticSearchType = z.infer<typeof aiSemanticSearchTypeSchema>

export const aiSemanticSearchSchema = z
  .object({
    query: z.string().trim().min(1).max(500),
    types: z.array(aiSemanticSearchTypeSchema).min(1).max(4),
    mode: z.enum(['words', 'full']),
    tagId: z.number().int().positive().optional(),
    // Free-form tag of a flow item: flow tags are strings, not tag entities.
    tagName: z.string().trim().min(1).max(100).optional(),
    folderId: z.number().int().positive().optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict()
  .refine(
    search =>
      (search.tagId === undefined
        && search.folderId === undefined
        && search.tagName === undefined)
      || search.types.length === 1,
  )
  .refine(
    search =>
      search.tagId === undefined || search.types[0] !== 'http_request',
  )
  .refine(
    search => search.tagName === undefined || search.types[0] === 'flow',
  )
export type AiSemanticSearch = z.infer<typeof aiSemanticSearchSchema>

export type PaletteMatchReason = 'name' | 'words' | 'meaning' | 'both'

export interface PaletteSearchItem {
  // 'flow' widens the vault ref types for search results only: flow items are
  // never AI chat attachments.
  type: AiVaultRef['type'] | 'flow'
  // Элемент списка соответствующего API (без тел): GET /snippets, /notes или /http-requests.
  item: Record<string, unknown>
  id: number
  score: number
  reason: PaletteMatchReason
  // Подсветка — диапазоны [from, to) в text, без HTML.
  excerpt?: { text: string, ranges: [number, number][] }
}

export interface AiSemanticSearchResult {
  items: PaletteSearchItem[]
  // Столько первых items показываются сразу, остальные свёрнуты как слабые.
  strongCount: number
  // off — семантики нет (выключена, нет модели, первая индексация упала); warming — индекс строится.
  meaning: 'ready' | 'warming' | 'off'
}

export interface AiSemanticStatus {
  source: AiSemanticSource
  builtin: {
    supported: boolean
    state: 'absent' | 'downloading' | 'ready' | 'error'
    progress?: number
    error?: 'download' | 'runtime'
  }
  // OpenAI-compatible /v1/embeddings endpoint (Ollama, LM Studio, vLLM...).
  remote: {
    baseURL: string
    model: string
    hasStoredKey: boolean
  }
  index: {
    // off — смысла нет: источник выключен или встроенная модель не скачана.
    state: 'off' | 'idle' | 'indexing' | 'error'
    indexed: number
    // Первая полная сборка для текущего источника завершена; пока нет — renderer опрашивает статус.
    complete: boolean
    done?: number
    total?: number
    error?: AiErrorCode
  }
}

// Рассылается во все окна для индикатора в рейке пространств, поэтому без счётчиков.
export interface AiSemanticProgress {
  source: AiSemanticSource
  builtin: Pick<AiSemanticStatus['builtin'], 'state' | 'progress' | 'error'>
  index: Pick<AiSemanticStatus['index'], 'state' | 'done' | 'total' | 'error'>
}
