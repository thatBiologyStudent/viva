/**
 * A small client for the Agent Client Protocol (JSON-RPC, one message per line), as spoken by
 * `vibe-acp`. After Giverny's server/acp.js, reduced to one prompt per throwaway session.
 */
export interface LineTransport {
  send(line: string): void | Promise<void>;
  onLine(fn: (line: string) => void): void;
  onExit(fn: (reason: string) => void): void;
  stop(): void;
}

type Json = Record<string, any>;

/** What to grade with. Empty means Vibe's own default. */
export interface VibeChoice {
  model: string;
  thinking: string;
}
export interface VibeModels {
  models: { id: string; name: string; thinking: string[] }[];
  /** Vibe's own default. */
  current: string;
}

const option = (options: unknown, id: string): Json | undefined => (Array.isArray(options) ? options.find((o) => o?.id === id) : undefined);
const offers = (o: Json | undefined, value: string) => Boolean(value && o?.options?.some((x: Json) => x.value === value));

export class AcpClient {
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private readonly texts = new Map<string, string>();
  private init: Json | null = null;
  closed = false;

  constructor(private readonly transport: LineTransport) {
    transport.onLine((l) => this.receive(l));
    transport.onExit((reason) => this.close(new Error(reason || 'Vibe stopped.')));
  }

  private close(err: Error) {
    this.closed = true;
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }

  stop() {
    this.close(new Error('Stopped.'));
    this.transport.stop();
  }

  private write(msg: Json) {
    void Promise.resolve(this.transport.send(JSON.stringify({ jsonrpc: '2.0', ...msg }))).catch((e) => this.close(new Error(String(e))));
  }

  private request(method: string, params: Json, timeoutMs = 60_000): Promise<any> {
    if (this.closed) return Promise.reject(new Error('Vibe is not running.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Vibe did not answer in time.'));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => (clearTimeout(timer), resolve(v)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      this.write({ id, method, params });
    });
  }

  private receive(line: string) {
    let msg: Json;
    try {
      msg = JSON.parse(line);
    } catch {
      return; // log output
    }
    if (msg.id != null && !msg.method) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) p?.reject(new Error(msg.error.message || 'Vibe reported an error.'));
      else p?.resolve(msg.result);
    } else if (msg.id != null) {
      // Grading needs no tools: refuse whatever the agent asks for.
      if (msg.method === 'session/request_permission') this.write({ id: msg.id, result: { outcome: { outcome: 'cancelled' } } });
      else if (msg.method === 'elicitation/create') this.write({ id: msg.id, result: { action: 'cancel' } });
      else this.write({ id: msg.id, error: { code: -32601, message: 'Not supported' } });
    } else if (msg.method === 'session/update') {
      const { sessionId, update } = msg.params ?? {};
      if (update?.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text' && this.texts.has(sessionId))
        this.texts.set(sessionId, this.texts.get(sessionId) + update.content.text);
    }
  }

  async start(): Promise<void> {
    this.init = await this.request('initialize', {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'viva', title: 'Viva', version: '1' },
    });
  }

  /** The models this Vibe offers, as it lists them for a new session. */
  async models(cwd: string): Promise<VibeModels> {
    const { sessionId, configOptions } = await this.request('session/new', { cwd, mcpServers: [] });
    this.remove(sessionId);
    const model = option(configOptions, 'model');
    return {
      models: (model?.options ?? []).map((m: Json) => ({ id: m.value, name: m.name ?? m.value, thinking: m._meta?.thinking_levels ?? [] })),
      current: model?.currentValue ?? '',
    };
  }

  private remove(sessionId: string) {
    const can = this.init?.agentCapabilities?.sessionCapabilities;
    const method = can?.delete ? 'session/delete' : can?.close ? 'session/close' : null;
    if (method && !this.closed) this.request(method, { sessionId }).catch(() => undefined);
  }

  /** One prompt in a session of its own, which is removed afterwards. */
  async ask(cwd: string, prompt: string, choice?: VibeChoice): Promise<string> {
    const { sessionId, configOptions } = await this.request('session/new', { cwd, mcpServers: [] });
    this.texts.set(sessionId, '');
    try {
      // For this session only. A choice this Vibe does not offer (another computer, an older version) is
      // skipped, so its default grades. The thinking levels depend on the model, so that comes first.
      let options = configOptions;
      const set = async (configId: string, value: string) => {
        if (offers(option(options, configId), value)) options = (await this.request('session/set_config_option', { sessionId, configId, value }))?.configOptions ?? options;
      };
      if (choice) {
        await set('model', choice.model);
        await set('thinking', choice.thinking);
      }
      await this.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: prompt }] }, 180_000);
      return this.texts.get(sessionId)!;
    } finally {
      this.texts.delete(sessionId);
      this.remove(sessionId);
    }
  }
}
