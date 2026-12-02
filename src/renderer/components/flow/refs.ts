import type { InternalLinkType } from '~/shared/notes/internalLinks'
import { resolveInspectorLinks } from '@/components/notes/inspector/links'
import { findInternalLinks } from '~/shared/notes/internalLinks'

export interface FlowRefRow {
  key: string
  status: 'linked' | 'missing'
  type?: InternalLinkType
  name: string
  target?: { type: InternalLinkType, id: number }
}

// Links produced by "Copy Link" on notes / snippets / HTTP requests.
const GOTO_URL_RE = /masscode:\/\/goto\?[^\s)\]"'”’]+/g
const GOTO_PARAM_TO_TYPE: Record<string, InternalLinkType> = {
  snippetId: 'snippet',
  noteId: 'note',
  httpRequestId: 'http-request',
}

function extractGotoTargets(content: string): string[] {
  const targets: string[] = []
  for (const url of content.match(GOTO_URL_RE) ?? []) {
    const params = new URLSearchParams(url.split('?')[1] ?? '')
    for (const [param, type] of Object.entries(GOTO_PARAM_TO_TYPE)) {
      const id = params.get(param)
      if (id && /^\d+$/.test(id))
        targets.push(`${type}:${id}`)
    }
  }
  return targets
}

/** Target keys like `snippet:5` / `note:12` from every link format in the text. */
export function extractFlowRefTargets(content: string): string[] {
  const targets = new Set<string>()
  for (const match of findInternalLinks(content)) targets.add(match.target)
  for (const target of extractGotoTargets(content)) targets.add(target)
  return [...targets]
}

/** Resolves text links into rows for the flow item reference list. */
export async function resolveFlowRefs(content: string): Promise<FlowRefRow[]> {
  const keys = extractFlowRefTargets(content)
  if (!keys.length)
    return []

  const resolved = await resolveInspectorLinks(keys)
  return keys.map((key) => {
    const link = resolved.get(key)
    if (!link) {
      return {
        key,
        status: 'missing' as const,
        name: key,
      }
    }
    return {
      key,
      status: 'linked' as const,
      type: link.type,
      name: link.name,
      target: { type: link.type, id: link.id },
    }
  })
}
