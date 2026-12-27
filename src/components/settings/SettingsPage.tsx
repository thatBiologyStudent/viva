import { useEffect, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download } from 'lucide-react';
import { DEFAULT_SETTINGS, getSettings, saveSettings, type Settings } from '../../db';
import { apiReady, askApi, listModels, type ApiModel } from '../../services/grading/api';
import { gradingPrompt, parseGrade } from '../../services/grading/prompt';
import type { VibeModels } from '../../services/grading/acp';
import { askVibe, findVibe, vibeModels, vibePossible } from '../../services/grading/vibe';
import { isPhone, isTauriRuntime } from '../../services/platform/http';
import { saveSkill } from '../library/Add';
import { checkForUpdate, openReleasePage, restartToUpdate, useUpdate } from '../../services/update';
import { Button, Field, LazyInput, Segmented } from '../ui';
import { Page } from '../ui/Page';
import { SyncPanel } from './SyncPanel';

function Section({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl">{title}</h2>
      {intro && <p className="mt-1 text-muted">{intro}</p>}
      <div className="card mt-3 space-y-5 p-5">{children}</div>
    </section>
  );
}

export function SettingsPage() {
  const s = useLiveQuery(() => getSettings(), []) ?? DEFAULT_SETTINGS;
  return (
    <Page narrow title="Settings" back={[]}>
      <div className="space-y-9">
        <Section title="Grading written answers" intro="Everything with a definitive answer is checked by the app itself, without AI. This is only for answers in your own words.">
          <Grading s={s} />
        </Section>
        <SyncPanel />
        <Section title="Practice">
          <div>
            <span className="mb-1 block font-semibold">Questions per session</span>
            <Segmented label="Questions per session" value={String(s.sessionSize)} options={['0', '10', '20', '30', '50'].map((v) => ({ value: v, label: v === '0' ? 'No limit' : v }))} onChange={(v) => void saveSettings({ sessionSize: Number(v) })} />
          </div>
          <div>
            <span className="mb-1 block font-semibold">Appearance</span>
            <Segmented label="Appearance" value={s.theme} options={[{ value: 'system', label: 'Like the system' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} onChange={(theme) => void saveSettings({ theme })} />
          </div>
        </Section>
        <Section title="Question skill" intro="Teaches your AI to write files for this app. For a tool that wants a .zip, change the ending; the content is the same.">
          <Button onClick={() => void saveSkill()}><Download size={18} aria-hidden /> Save viva-deck.skill</Button>
        </Section>
        {isTauriRuntime() && <Section title="Updates" intro="Viva looks for new versions on GitHub and fetches them in the background. It never restarts on its own."><Updates /></Section>}
        <p className="text-sm text-muted">Viva {__APP_VERSION__}, free software under the GPL 3.0 or later.</p>
      </div>
    </Page>
  );
}

function Updates() {
  const u = useUpdate();
  const text = {
    idle: `You have version ${__APP_VERSION__}.`,
    checking: 'Looking for a new version…',
    latest: `You have the newest version, ${__APP_VERSION__}.`,
    loading: `Fetching version ${u.version}…`,
    ready: `Version ${u.version} is ready. It starts with the next restart.`,
    installing: 'Restarting…',
    manual: `Version ${u.version} is available. You have ${__APP_VERSION__}.`,
    error: 'The update did not work. Check your connection and try again.',
  }[u.step];
  return (
    <div>
      <p role="status" className="mb-3">{text}</p>
      {u.step === 'error' && <p className="mb-3 text-sm break-words text-muted">{u.error}</p>}
      {u.step === 'ready' ? (
        <Button kind="primary" onClick={() => void restartToUpdate()}>Restart now</Button>
      ) : u.step === 'manual' ? (
        <Button kind="primary" onClick={openReleasePage}>Download</Button>
      ) : (
        <Button disabled={['checking', 'loading', 'installing'].includes(u.step)} onClick={() => void checkForUpdate()}>Check for updates</Button>
      )}
    </div>
  );
}

const OTHER = 'Other';
const PROVIDERS: { name: string; url: string; model?: string; kind?: 'anthropic'; local?: boolean; needsKey?: boolean }[] = [
  { name: 'Mistral', url: 'https://api.mistral.ai/v1', model: 'mistral-medium-latest', needsKey: true },
  { name: 'Claude', url: '', model: 'claude-sonnet-5-6', kind: 'anthropic', needsKey: true },
  { name: 'LiteRouter', url: 'https://api.literouter.com/v1', needsKey: true },
  { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { name: 'Ollama (on this computer)', url: 'http://localhost:11434/v1', local: true },
  { name: 'LM Studio (on this computer)', url: 'http://localhost:1234/v1', local: true },
  { name: OTHER, url: '' },
];

const levelName = (l: string) => l.charAt(0).toUpperCase() + l.slice(1);

/** Vibe lists its own models, so new ones show up here by themselves. */
export function VibeChooser({ s, onChange, load = vibeModels }: { s: Settings; onChange: () => void; load?: () => Promise<VibeModels> }) {
  const [list, setList] = useState<VibeModels>();
  const [error, setError] = useState('');
  const get = () => {
    setError('');
    load().then(setList, (e) => setError(e instanceof Error ? e.message : String(e)));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(get, []);
  const save = (patch: Partial<Settings>) => (onChange(), void saveSettings(patch));

  if (error) return <div className="space-y-3"><p role="alert" className="text-wrong">Vibe's models could not be loaded. {error}</p><Button onClick={get}>Try again</Button></div>;
  if (!list) return <p role="status" className="text-muted">Asking Vibe for its models…</p>;
  const chosen = list.models.find((m) => m.id === s.vibeModel);
  const standard = list.models.find((m) => m.id === list.current);
  const levels = (chosen ?? standard)?.thinking ?? [];
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Vibe model" hint={s.vibeModel && !chosen ? 'The model you chose is not offered on this computer, so the default is used.' : 'Only for grading here. Vibe itself keeps its own setting.'}>
        <select className="field" value={chosen?.id ?? ''} onChange={(e) => save({ vibeModel: e.target.value, vibeThinking: '' })}>
          <option value="">Vibe's default{standard && `: ${standard.name}`}</option>
          {list.models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </Field>
      {levels.length > 0 && (
        <Field label="Thinking" hint="Less is faster, more is more careful.">
          <select className="field" value={levels.includes(s.vibeThinking) ? s.vibeThinking : ''} onChange={(e) => save({ vibeThinking: e.target.value })}>
            <option value="">Default</option>
            {levels.map((l) => <option key={l} value={l}>{levelName(l)}</option>)}
          </select>
        </Field>
      )}
    </div>
  );
}

/** The provider's own list. Typing a name is only the way out when there is none. */
function ModelChooser({ api, example, program, onPick }: { api: Settings['api']; example?: string; /** Runs on this computer and has to be started. */ program?: string; onPick: (model: string) => void }) {
  const [list, setList] = useState<ApiModel[]>();
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [again, setAgain] = useState(0);
  const { kind, base_url, api_key } = api;
  useEffect(() => {
    let live = true;
    setList(undefined);
    setError('');
    if (kind !== 'anthropic' && !base_url) return;
    listModels({ kind, base_url, api_key, model: '' }).then((l) => live && setList(l), (e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => void (live = false);
  }, [kind, base_url, api_key, again]);

  if (kind !== 'anthropic' && !base_url) return null;
  if (error || list?.length === 0)
    return (
      <div className="space-y-3">
        <p role="alert" className="text-near">{error && program ? `${program} does not answer. Start it, then try again.` : error ? `The models could not be loaded. ${error}` : 'This provider does not list any models.'}</p>
        <Button onClick={() => setAgain(again + 1)}>Try again</Button>
        <Field label="Model" hint="Or type the name exactly as your provider writes it."><LazyInput placeholder={example} value={api.model} onSave={(v) => onPick(v.trim())} /></Field>
      </div>
    );
  if (!list) return <p role="status" className="text-muted">Loading the models…</p>;

  const known = list.some((m) => m.id === api.model);
  if (list.length <= 30)
    return (
      <Field label="Model" hint={api.model && !known ? 'Your provider no longer lists this model.' : undefined}>
        <select className="field" value={api.model} onChange={(e) => onPick(e.target.value)}>
          {!api.model && <option value="">Choose one</option>}
          {api.model && !known && <option value={api.model}>{api.model}</option>}
          {list.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </Field>
    );
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = list.filter((m) => words.every((w) => `${m.name} ${m.id}`.toLowerCase().includes(w)));
  return (
    <div>
      <Field label="Model" hint={api.model ? <>Chosen: <strong className="text-ink">{list.find((m) => m.id === api.model)?.name ?? api.model}</strong></> : 'None chosen yet.'}>
        <input type="search" className="field" placeholder={`Search ${list.length} models`} value={search} onChange={(e) => setSearch(e.target.value)} />
      </Field>
      <ul aria-label="Models" className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-line">
        {hits.map((m) => (
          <li key={m.id}>
            <button type="button" aria-pressed={m.id === api.model} onClick={() => onPick(m.id)} className={`min-h-11 w-full px-3 py-1.5 text-left ${m.id === api.model ? 'bg-pen-soft font-semibold text-pen' : 'hover:bg-raised'}`}>
              {m.name}
              {m.name !== m.id && <span className="block text-sm font-normal text-muted">{m.id}</span>}
            </button>
          </li>
        ))}
        {!hits.length && <li className="px-3 py-2.5 text-muted">No model matches.</li>}
      </ul>
    </div>
  );
}

function Grading({ s }: { s: Settings }) {
  const [vibe, setVibe] = useState<string | null>();
  const [test, setTest] = useState<{ busy?: boolean; text: string; ok?: boolean }>();
  useEffect(() => void findVibe(true).then(setVibe), []);
  const api = (patch: Partial<Settings['api']>) => void saveSettings({ api: { ...s.api, ...patch } });
  const showApi = s.grader === 'api' || (s.grader === 'auto' && vibe === null);
  const [other, setOther] = useState(false);
  const preset = PROVIDERS.find((p) => (s.api.kind === 'anthropic' ? p.kind === 'anthropic' && !s.api.base_url : p.kind !== 'anthropic' && p.url === s.api.base_url && p.url));
  const provider = preset?.name ?? (other || s.api.base_url ? OTHER : '');
  // The key belongs to one provider, so it must not travel to the next.
  const choose = (name: string) => {
    const p = PROVIDERS.find((x) => x.name === name)!;
    setTest(undefined);
    setOther(name === OTHER);
    void saveSettings({ api: { kind: p.kind ?? 'openai', base_url: p.url, model: '', api_key: '' } });
  };
  const uses = s.grader === 'self' ? null : s.grader !== 'api' && vibe ? 'vibe' : s.grader !== 'vibe' && apiReady(s.api) ? 'api' : null;

  const tryIt = async () => {
    setTest({ busy: true, text: 'Grading a sample answer…' });
    const started = Date.now();
    try {
      const prompt = gradingPrompt({ prompt: 'What is osmosis?', modelAnswer: 'Diffusion of water through a semipermeable membrane.', keyPoints: [{ text: 'Water moves', points: 1 }, { text: 'Through a semipermeable membrane', points: 1 }], answer: 'Water moves somewhere.', language: 'en' });
      const g = parseGrade(uses === 'vibe' ? await askVibe(prompt, { model: s.vibeModel, thinking: s.vibeThinking }) : await askApi(s.api, prompt), 2);
      setTest({ ok: true, text: `Works (${Math.round((Date.now() - started) / 100) / 10} s). Feedback: ${g.feedback}` });
    } catch (e) {
      setTest({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <>
      <Segmented
        label="Who grades"
        value={s.grader}
        options={[{ value: 'auto', label: 'Automatic' }, ...(vibePossible() ? [{ value: 'vibe' as const, label: 'Vibe' }] : []), { value: 'api', label: 'AI provider' }, { value: 'self', label: 'I do it myself' }]}
        onChange={(grader) => (setTest(undefined), void saveSettings({ grader }))}
      />
      {s.grader === 'auto' && <p className="text-muted">Uses Vibe where it is installed, otherwise your AI provider. Without either, you tick off the key points yourself.</p>}
      {(s.grader === 'auto' || s.grader === 'vibe') && vibePossible() && vibe === null && <p>Vibe is not installed on this computer. Install the Mistral Vibe command line and sign in once.</p>}
      {uses === 'vibe' && <VibeChooser s={s} onChange={() => setTest(undefined)} />}
      {showApi && (
        <div className="space-y-4">
          <Field label="Provider">
            <select className="field" value={provider} onChange={(e) => choose(e.target.value)}>
              {provider === '' && <option value="">Choose one</option>}
              {PROVIDERS.filter((p) => !p.local || !isPhone() || p.name === provider).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
            </select>
          </Field>
          {provider === OTHER && (
            <Field label="Address" hint="Any service that works like OpenAI's. The address usually ends in /v1.">
              <LazyInput soon type="url" value={s.api.base_url} onSave={(v) => api({ base_url: v.trim() })} />
            </Field>
          )}
          {provider && (
            <>
              <Field label="API key" hint={preset?.local ? 'Usually not needed for this one.' : 'From your account with the provider. Kept on this device.'}><LazyInput soon type="password" autoComplete="off" value={s.api.api_key} onSave={(v) => api({ api_key: v.trim() })} /></Field>
              {preset?.needsKey && !s.api.api_key ? <p className="text-muted">Enter your API key and the models appear here.</p> : <ModelChooser api={s.api} example={preset?.model} program={preset?.local ? preset.name.split(' (')[0] : undefined} onPick={(model) => (setTest(undefined), api({ model }))} />}
            </>
          )}
        </div>
      )}
      {uses && <Button disabled={test?.busy} onClick={() => void tryIt()}>Test {uses === 'vibe' ? 'Vibe' : 'the provider'}</Button>}
      {test && <p role="status" className={test.ok === false ? 'text-wrong' : test.ok ? 'text-good' : 'text-muted'}>{test.text}</p>}
    </>
  );
}
