import { useEffect, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download } from 'lucide-react';
import { DEFAULT_SETTINGS, getSettings, saveSettings, type Settings } from '../../db';
import { ANTHROPIC_URL, apiReady, askApi } from '../../services/grading/api';
import { gradingPrompt, parseGrade } from '../../services/grading/prompt';
import { askVibe, findVibe, vibePossible } from '../../services/grading/vibe';
import { saveSkill } from '../library/Home';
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
            <Segmented label="Questions per session" value={String(s.sessionSize)} options={['10', '20', '30', '50'].map((v) => ({ value: v, label: v }))} onChange={(v) => void saveSettings({ sessionSize: Number(v) })} />
          </div>
          <div>
            <span className="mb-1 block font-semibold">Appearance</span>
            <Segmented label="Appearance" value={s.theme} options={[{ value: 'system', label: 'Like the system' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} onChange={(theme) => void saveSettings({ theme })} />
          </div>
        </Section>
        <Section title="Question skill" intro="Teaches your AI to write files for this app. For a tool that wants a .zip, change the ending; the content is the same.">
          <Button onClick={() => void saveSkill()}><Download size={18} aria-hidden /> Save viva-deck.skill</Button>
        </Section>
        <p className="text-sm text-muted">Viva {__APP_VERSION__}, free software under the GPL 3.0 or later.</p>
      </div>
    </Page>
  );
}

function Grading({ s }: { s: Settings }) {
  const [vibe, setVibe] = useState<string | null>();
  const [test, setTest] = useState<{ busy?: boolean; text: string; ok?: boolean }>();
  useEffect(() => void findVibe(true).then(setVibe), []);
  const api = (patch: Partial<Settings['api']>) => void saveSettings({ api: { ...s.api, ...patch } });
  const showApi = s.grader === 'api' || (s.grader === 'auto' && vibe === null);
  const uses = s.grader === 'self' ? null : s.grader !== 'api' && vibe ? 'vibe' : s.grader !== 'vibe' && apiReady(s.api) ? 'api' : null;

  const tryIt = async () => {
    setTest({ busy: true, text: 'Grading a sample answer…' });
    const started = Date.now();
    try {
      const prompt = gradingPrompt({ prompt: 'What is osmosis?', modelAnswer: 'Diffusion of water through a semipermeable membrane.', keyPoints: [{ text: 'Water moves', points: 1 }, { text: 'Through a semipermeable membrane', points: 1 }], answer: 'Water moves somewhere.', language: 'en' });
      const g = parseGrade(uses === 'vibe' ? await askVibe(prompt) : await askApi(s.api, prompt), 2);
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
        options={[{ value: 'auto', label: 'Automatic' }, ...(vibePossible() ? [{ value: 'vibe' as const, label: 'Vibe' }] : []), { value: 'api', label: 'AI provider' }, { value: 'self', label: 'Only me' }]}
        onChange={(grader) => (setTest(undefined), void saveSettings({ grader }))}
      />
      {s.grader === 'auto' && <p className="text-muted">Uses Mistral Vibe on computers where it is installed, otherwise your AI provider, otherwise you mark the key points yourself.</p>}
      {(s.grader === 'auto' || s.grader === 'vibe') && vibePossible() && vibe !== undefined && (
        <p>{vibe ? <>Vibe found: <code className="text-sm break-all">{vibe}</code></> : 'Vibe is not installed on this computer. Install the Mistral Vibe command line and sign in once.'}</p>
      )}
      {showApi && (
        <div className="space-y-4">
          <Segmented label="Kind of provider" value={s.api.kind} options={[{ value: 'openai', label: 'OpenAI-compatible' }, { value: 'anthropic', label: 'Claude' }]} onChange={(kind) => api({ kind, base_url: '', model: '' })} />
          <Field label="Address" hint={s.api.kind === 'openai' ? 'For example https://api.mistral.ai/v1, https://openrouter.ai/api/v1, or http://localhost:11434/v1 for Ollama.' : 'Leave empty for the official one.'}>
            <LazyInput type="url" placeholder={s.api.kind === 'anthropic' ? ANTHROPIC_URL : ''} value={s.api.base_url} onSave={(v) => api({ base_url: v.trim() })} />
          </Field>
          <Field label="Model"><LazyInput placeholder={s.api.kind === 'anthropic' ? 'claude-sonnet-5-6' : 'mistral-medium-latest'} value={s.api.model} onSave={(v) => api({ model: v.trim() })} /></Field>
          <Field label="API key" hint="Kept on this device. Local models usually need none."><LazyInput type="password" autoComplete="off" value={s.api.api_key} onSave={(v) => api({ api_key: v.trim() })} /></Field>
        </div>
      )}
      {uses && <Button disabled={test?.busy} onClick={() => void tryIt()}>Test {uses === 'vibe' ? 'Vibe' : 'the provider'}</Button>}
      {test && <p role="status" className={test.ok === false ? 'text-wrong' : test.ok ? 'text-good' : 'text-muted'}>{test.text}</p>}
    </>
  );
}
