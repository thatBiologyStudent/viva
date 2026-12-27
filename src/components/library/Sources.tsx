import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { FileText, Plus, X } from 'lucide-react';
import { db } from '../../db';
import { addSources, removeSource } from '../../db/library';
import { readSource } from '../../format/read';
import { estimateTokens, MAX_PROMPT } from '../../services/grading/ask';
import { Button, IconButton, toast } from '../ui';
import { pickFiles } from './Import';

const tokens = (n: number) => `about ${n < 1000 ? Math.max(10, Math.round(n / 10) * 10) : `${Math.round(n / 1000)}k`} tokens`;

/** The texts a lecture's questions were written from, for "Ask why". */
export function Sources({ deckId }: { deckId: string }) {
  const files = useLiveQuery(async () => (await db.sources.get(deckId))?.files ?? [], [deckId]);
  const total = useMemo(() => (files ?? []).reduce((n, f) => n + estimateTokens(f.text), 0), [files]);
  // A little is needed for the question, the rules and the conversation.
  const whole = (files ?? []).reduce((n, f) => n + f.text.length, 0) < MAX_PROMPT - 10_000;
  const add = async () => {
    const good = [];
    for (const f of await pickFiles()) {
      const r = readSource(f.name, new Uint8Array(await f.arrayBuffer()));
      if (typeof r === 'string') toast(`${f.name}: ${r}`);
      else good.push(r);
    }
    if (good.length) await addSources(deckId, good).catch((e) => toast(`Could not save it: ${e instanceof Error ? e.message : e}`));
  };
  return (
    <section className="mt-8">
      <h2 className="text-xl">Source text</h2>
      <p className="mb-3 text-muted">When you ask why an answer is wrong, the AI looks here. Add your summary or study guide as .md, .txt or .tex.</p>
      <ul className="card mb-3 divide-y divide-line empty:hidden">
        {files?.map((f) => (
          <li key={f.name} className="flex items-center gap-3 py-1.5 pr-2 pl-4">
            <FileText size={18} className="shrink-0 text-muted" aria-hidden />
            <span className="min-w-0 flex-1 break-words">{f.name}</span>
            <span className="shrink-0 text-sm text-muted">{tokens(estimateTokens(f.text))}</span>
            <IconButton label={`Remove ${f.name}`} onClick={() => void removeSource(deckId, f.name)}><X size={18} /></IconButton>
          </li>
        ))}
      </ul>
      {Boolean(files?.length) && <p className="mb-3 text-sm text-muted">{files!.length > 1 && `Together ${tokens(total)}. `}{whole ? 'Sent in full with every question you ask.' : 'Too long for one request of 64k tokens, so only the passages closest to your question are sent.'}</p>}
      <Button onClick={() => void add()}><Plus size={18} aria-hidden /> Add source</Button>
    </section>
  );
}
