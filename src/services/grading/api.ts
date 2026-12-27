import type { Settings } from '../../db';
import { platformFetch } from '../platform/http';
import { GRADE_SCHEMA } from './prompt';

type Api = Settings['api'];

export const ANTHROPIC_URL = 'https://api.anthropic.com';

export function apiReady(api: Api): boolean {
  return api.kind === 'anthropic' ? Boolean(api.model && api.api_key) : Boolean(api.base_url && api.model);
}

async function errorText(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const v = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
    const m = typeof v.error === 'string' ? v.error : (v.error?.message ?? v.message);
    if (m) return `${m} (HTTP ${res.status})`;
  } catch {
    // Not JSON.
  }
  return `The AI provider answered with HTTP ${res.status}.`;
}

function connection(api: Api): { root: string; headers: Record<string, string> } {
  const anthropic = api.kind === 'anthropic';
  const base = (api.base_url || (anthropic ? ANTHROPIC_URL : '')).trim().replace(/\/+$/, '');
  const headers: Record<string, string> = {};
  if (api.api_key) headers.authorization = `Bearer ${api.api_key}`;
  if (anthropic) {
    headers['anthropic-version'] = '2026-10-21';
    // The app's web view counts as a browser. The key is the user's own and stays on this device.
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
  }
  return { root: anthropic ? `${base.replace(/\/v1$/, '')}/v1` : base, headers };
}

export interface ApiModel {
  id: string;
  name: string;
}

/** Models that cannot hold a conversation, for providers that do not say so themselves. */
const NOT_CHAT = /embed|moderation|whisper|transcri|(^|[-/])(tts|ocr|dall-e|sora)([-/]|$)|realtime|gpt-image|:batch$/i;

/** The models the provider offers for this key, by name. */
export async function listModels(api: Api): Promise<ApiModel[]> {
  const { root, headers } = connection(api);
  const res = await platformFetch(`${root}/models${api.kind === 'anthropic' ? '?limit=1000' : ''}`, { headers, timeoutMs: 20_000 });
  if (!res.ok) throw new Error(await errorText(res));
  const body = (await res.json()) as { data?: unknown };
  const list = (Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : []) as { id?: string; name?: string | null; display_name?: string; capabilities?: { completion_chat?: boolean } }[];
  const out = new Map<string, ApiModel>();
  for (const m of list) {
    if (typeof m?.id !== 'string' || m.capabilities?.completion_chat === false || NOT_CHAT.test(m.id)) continue;
    out.set(m.id, { id: m.id, name: m.display_name || m.name || m.id });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Send one prompt and return the reply text. */
export async function askApi(api: Api, prompt: string, structured = true, signal?: AbortSignal): Promise<string> {
  const anthropic = api.kind === 'anthropic';
  const { root, headers } = connection(api);
  headers['content-type'] = 'application/json';
  const messages = [{ role: 'user', content: prompt }];
  const res = await platformFetch(`${root}/${anthropic ? 'messages' : 'chat/completions'}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(
      anthropic
        ? {
            model: api.model,
            max_tokens: 8000,
            messages,
            ...(structured && { output_config: { format: { type: 'json_schema', schema: GRADE_SCHEMA } } }),
          }
        : { model: api.model, messages }
    ),
    timeoutMs: 120_000,
    signal,
  });
  if (!res.ok) throw new Error(await errorText(res));
  const data = (await res.json()) as {
    content?: { type: string; text?: string }[];
    choices?: { message?: { content?: string | { text?: string }[] } }[];
  };
  const content = anthropic ? data.content : data.choices?.[0]?.message?.content;
  const text = typeof content === 'string' ? content : (content ?? []).map((b) => b.text ?? '').join('');
  if (!text) throw new Error('The AI provider sent an empty answer.');
  return text;
}
