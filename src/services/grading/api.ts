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

/** Send one prompt and return the reply text. */
export async function askApi(api: Api, prompt: string, structured = true, signal?: AbortSignal): Promise<string> {
  const anthropic = api.kind === 'anthropic';
  const base = (api.base_url || (anthropic ? ANTHROPIC_URL : '')).trim().replace(/\/+$/, '');
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (api.api_key) headers.authorization = `Bearer ${api.api_key}`;
  if (anthropic) {
    headers['anthropic-version'] = '2026-10-21';
    // The app's web view counts as a browser. The key is the user's own and stays on this device.
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
  }
  const messages = [{ role: 'user', content: prompt }];
  const res = await platformFetch(anthropic ? `${base.replace(/\/v1$/, '')}/v1/messages` : `${base}/chat/completions`, {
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
