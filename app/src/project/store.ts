import {
  ApiError,
  type AiUseKind,
  createSaveController,
  type KeyValueStore,
  type Profile,
  type Project,
  type ProfileService,
  type ProjectRepository,
  type ProjectSummary,
  type SaveStatus,
} from '../chili-api';
import type { EmbedMessage } from '../embed/bridge';
import type { EngineRegistry } from '../engines/registry';
import type { EngineModule } from '../engines/types';
import { AGENT_AI_KEY, type AgentAiRecord, agentAiMissing, agentAiProblem, readAgentAi, withKinds } from './agent-ai';

export type NoticeKind = 'success' | 'error' | 'info';

export type OpenState =
  | { status: 'none' }
  | { status: 'loading'; id: string }
  /** `doc` is the engine's own type: a Bitsy `World`, a Chili Beat `Game`, … */
  | { status: 'ready'; project: Project; engine: string; doc: unknown; issues: { message: string }[] }
  | { status: 'error'; id: string; message: string };

export interface ProjectsState {
  /** Where projects are kept: the platform when signed in, else this device. */
  mode: 'unknown' | 'platform' | 'local';
  username?: string;
  profile?: Profile;
  list: {
    status: 'idle' | 'loading' | 'ready' | 'error';
    projects: ProjectSummary[];
    released: ProjectSummary[];
    /** Signed in: games made as a guest, still only on this device. Signed out they are `projects`. */
    device: ProjectSummary[];
    error?: string;
  };
  open: OpenState;
  /** The editor's engine the person picked, or the open game's. Null: show the engine choice. */
  engine: string | null;
  save: SaveStatus;
  history: { canUndo: boolean; canRedo: boolean };
  /** What an AI agent changed in each game, by project id (#76). */
  agentAi: AgentAiRecord;
}

export interface EditOptions {
  /** Edits with the same group in a row are one undo step (one paint stroke, one typed title). */
  group?: string;
}

export interface ProjectStoreOptions {
  /** Parses, saves and titles each game with its own engine. */
  engines: EngineRegistry;
  profile: ProfileService;
  platform: ProjectRepository;
  local: ProjectRepository;
  /** Where the record of what AI agents changed is kept on this device (#76). */
  records?: KeyValueStore;
  /** Messages for the platform page around the creator. */
  post(message: Exclude<EmbedMessage, { type: 'chili-auth-request' }>): void;
  notify(kind: NoticeKind, message: string): void;
}

/** Where the id of the last open game that is only on this device is kept, to open it again after sign-in. */
export const DEVICE_GAME_KEY = 'device-game';

export const NEW_GAME_TITLE = 'Untitled game';

/** Undo steps kept per open game. */
export const HISTORY_LIMIT = 100;

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isLocal(id: string): boolean {
  return id.startsWith('local-');
}

/** The open project, the project lists and autosave, for every tool to share. */
export function createProjectStore({ engines, profile, platform, local, records, post, notify }: ProjectStoreOptions) {
  let state: ProjectsState = {
    mode: 'unknown',
    list: { status: 'idle', projects: [], released: [], device: [] },
    open: { status: 'none' },
    engine: null,
    save: { state: 'saved', unsaved: false },
    history: { canUndo: false, canRedo: false },
    agentAi: {},
  };
  const listeners = new Set<() => void>();
  let reportedFailure = false;
  let started: Promise<void> | null = null;
  // Documents are replaced, never changed, on every edit, so history keeps them as they are.
  let past: unknown[] = [];
  let future: unknown[] = [];
  let lastGroup: string | undefined;
  // Games changed in this visit that no account has.
  const deviceEdits = new Set<string>();
  // Games on their way from this device to the account.
  const moving = new Map<string, Promise<void>>();

  function set(patch: Partial<ProjectsState>) {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  }

  const repo = (id?: string) => (state.mode === 'local' || (id && isLocal(id)) ? local : platform);

  function openProject(): Project | null {
    return state.open.status === 'ready' ? state.open.project : null;
  }

  function openEngine(): EngineModule | null {
    return state.open.status === 'ready' ? engines.get(state.open.engine)! : null;
  }

  /** The title a game is listed under: the first line of its own title. */
  function savedTitle(engine: EngineModule, doc: unknown): string {
    return engine.gameTitle(doc).split('\n')[0]!.trim() || 'untitled';
  }

  async function saveOpen(data: string) {
    const project = openProject();
    if (!project || state.open.status !== 'ready') return;
    const title = savedTitle(openEngine()!, state.open.doc);
    const saved = await repo(project.id).update(project.id, { title, data });
    if (openProject()?.id === saved.id && state.open.status === 'ready') {
      set({ open: { ...state.open, project: { ...saved, data } } });
    }
    const { data: _data, ...summary } = saved;
    set({ list: listed(summary) });
  }

  /** The lists with `summary` moved to the top of the one it belongs to: projects or released games. */
  function listed(summary: ProjectSummary): ProjectsState['list'] {
    const others = (list: ProjectSummary[]) => list.filter((p) => p.id !== summary.id);
    if (state.mode === 'platform' && isLocal(summary.id)) {
      return { ...state.list, device: [summary, ...others(state.list.device)] };
    }
    return {
      ...state.list,
      projects: summary.released ? others(state.list.projects) : [summary, ...others(state.list.projects)],
      released: summary.released ? [summary, ...others(state.list.released)] : others(state.list.released),
    };
  }

  const autosave = createSaveController({
    save: saveOpen,
    onChange(status) {
      if (status.state === 'saved') reportedFailure = false;
      if (status.state === 'error' && !reportedFailure) {
        reportedFailure = true;
        notify('error', `Could not save your game: ${messageOf(status.error)}`);
      }
      set({ save: status });
      reportSave();
    },
  });

  function reportSave() {
    const { state: saveState, unsaved } = autosave.status();
    post({ type: 'chili-save-state', state: saveState, unsaved, ...(deviceEdits.size ? { device: true as const } : {}) });
  }

  /** Every change to the open game goes through here to be saved. */
  function changed(data: string) {
    const id = openProject()?.id;
    if (id && isLocal(id)) deviceEdits.add(id);
    autosave.edit(data);
  }

  /** Remembers which game to open again after sign-in; null forgets it. */
  async function rememberDeviceGame(id: string | null) {
    try {
      if (id) await records?.set(DEVICE_GAME_KEY, id);
      else await records?.delete(DEVICE_GAME_KEY);
    } catch (err) {
      console.warn('Could not remember the open game:', err);
    }
  }

  async function refresh() {
    set({ list: { ...state.list, status: 'loading' } });
    try {
      const repository = repo();
      const [projects, released, device] = await Promise.all([
        repository.listProjects(),
        state.username ? repository.listReleased(state.username) : Promise.resolve([]),
        // A browser that keeps nothing has no guest games; the account's still show.
        state.mode === 'platform' ? local.listProjects().catch(() => []) : Promise.resolve([]),
      ]);
      set({ list: { status: 'ready', projects, released, device } });
    } catch (err) {
      set({ list: { ...state.list, status: 'error', error: messageOf(err) } });
    }
  }

  /** Saves what is open; false when that failed and the user should know first. */
  async function settle(): Promise<boolean> {
    if (!autosave.hasUnsavedWork()) return true;
    try {
      await autosave.flush();
      return true;
    } catch {
      return false;
    }
  }

  function forget() {
    past = [];
    future = [];
    lastGroup = undefined;
  }

  function historyState() {
    return { canUndo: past.length > 0, canRedo: future.length > 0 };
  }

  /** Puts a document from history back and saves it. */
  function restore(doc: unknown) {
    if (state.open.status !== 'ready') return;
    lastGroup = undefined;
    set({ open: { ...state.open, doc }, history: historyState() });
    changed(openEngine()!.format.serialize(doc));
  }

  function show(project: Project) {
    const engine = engines.of(project.data, project.engine);
    const { doc, issues } = engine.format.parse(project.data);
    autosave.reset();
    forget();
    set({ open: { status: 'ready', project, engine: engine.id, doc, issues }, engine: engine.id, history: historyState() });
    void rememberDeviceGame(isLocal(project.id) ? project.id : null);
    if (!isLocal(project.id)) post({ type: 'chili-project', id: project.id });
  }

  /** The guest game that was open last, if it is still on this device. */
  async function lastDeviceGame(): Promise<string | undefined> {
    try {
      const id = await records?.get<string>(DEVICE_GAME_KEY);
      return state.list.device.find((p) => p.id === id)?.id;
    } catch {
      return undefined;
    }
  }

  async function moveToAccount(id: string) {
    await settle();
    const { open } = state;
    const game =
      open.status === 'ready' && open.project.id === id
        ? { ...open.project, title: savedTitle(openEngine()!, open.doc), data: openEngine()!.format.serialize(open.doc) }
        : await local.get(id);
    const created = await platform.create({
      title: game.title,
      data: game.data,
      ...(game.engine ? { engine: game.engine } : {}),
      ...(game.cover ? { cover: game.cover } : {}),
    });
    const recorded = state.agentAi[id];
    if (recorded) {
      await keepAgentAi(created.id, recorded);
      await keepAgentAi(id, []);
    }
    // Edits made meanwhile reach the device first, so no save to it is on its way when it goes.
    while (autosave.hasUnsavedWork() && (await settle()));
    if (state.open.status === 'ready' && state.open.project.id === id) {
      const data = openEngine()!.format.serialize(state.open.doc);
      set({ open: { ...state.open, project: created } });
      void rememberDeviceGame(null);
      post({ type: 'chili-project', id: created.id });
      if (data !== game.data) changed(data);
    }
    deviceEdits.delete(id);
    reportSave();
    await local.remove(id);
    await refresh();
  }

  async function loadAgentAi() {
    try {
      set({ agentAi: { ...readAgentAi(await records?.get(AGENT_AI_KEY)), ...state.agentAi } });
    } catch (err) {
      console.warn('Could not read what AI agents changed:', err);
    }
  }

  /** Sets the record for `id` (none when `kinds` is empty) and keeps it on this device. */
  async function keepAgentAi(id: string, kinds: AiUseKind[]) {
    const { [id]: _old, ...others } = state.agentAi;
    const agentAi = kinds.length ? { ...others, [id]: kinds } : others;
    set({ agentAi });
    try {
      await records?.set(AGENT_AI_KEY, agentAi);
    } catch (err) {
      console.warn('Could not keep what AI agents changed:', err);
    }
  }

  /** Throws when the AI answer a release would carry leaves out what an agent changed. */
  function checkAgentAi(id: string, aiUse?: AiUseKind[]) {
    const recorded = state.agentAi[id] ?? [];
    if (!recorded.length) return;
    const project = openProject()?.id === id ? openProject() : [...state.list.projects, ...state.list.released].find((p) => p.id === id);
    const answer = aiUse ?? (project?.aiDeclared ? (project.aiUse ?? []) : undefined);
    // No answer at all: the platform asks for one.
    if (answer === undefined) return;
    const missing = agentAiMissing(recorded, answer);
    if (missing.length) throw new Error(agentAiProblem(missing));
  }

  async function begin(initialId?: string) {
    await loadAgentAi();
    try {
      const me = await profile.me();
      set({ mode: 'platform', username: me.username, profile: me });
    } catch (err) {
      if (!(err instanceof ApiError) || err.kind !== 'unauthorized') {
        set({ mode: 'platform', list: { ...state.list, status: 'error', error: messageOf(err) } });
        if (initialId) await store.open(initialId);
        return;
      }
      set({ mode: 'local' });
    }
    await refresh();
    const first = initialId ?? (state.mode === 'platform' ? await lastDeviceGame() : undefined);
    if (first) await store.open(first);
  }

  const store = {
    getState: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** Works out where projects live, lists them, and opens `initialId` if given. Runs once. */
    start(initialId?: string): Promise<void> {
      started ??= begin(initialId);
      return started;
    },

    refresh,

    async open(id: string) {
      if (!(await settle())) {
        notify('error', 'Your latest changes are not saved yet. Try again once they are.');
        return;
      }
      set({ open: { status: 'loading', id } });
      try {
        show(await repo(id).get(id));
      } catch (err) {
        set({ open: { status: 'error', id, message: messageOf(err) } });
      }
    },

    /** Saves and closes the open project. */
    async close() {
      if (!(await settle())) return;
      forget();
      set({ open: { status: 'none' }, history: historyState() });
      void rememberDeviceGame(null);
      post({ type: 'chili-project-new' });
    },

    /** Picks the engine whose editor shows, or null to go back to the engine choice (closing the open game). */
    async chooseEngine(id: string | null) {
      if (id === null && state.open.status !== 'none') {
        await store.close();
        // Still open: the latest changes did not save, and the person was told.
        if (store.getState().open.status !== 'none') return;
      }
      set({ engine: id });
    },

    /** True for a game kept in this browser only, not on an account. */
    onDevice: (id: string): boolean => isLocal(id),

    /** Projects (not released games) of one engine, guest games on this device too. Games with no engine are the default engine's. */
    projectsOf(engineId: string): ProjectSummary[] {
      return [...state.list.projects, ...state.list.device].filter((p) => (p.engine ?? engines.default().id) === engineId);
    },

    /** Starts a new game of an engine (the chosen one if not given), or from imported data, and opens it. */
    async create(title = NEW_GAME_TITLE, data?: string, engineId?: string) {
      if (!(await settle())) return;
      const engine = engines.get(engineId ?? state.engine ?? undefined) ?? engines.default();
      const project = await repo().create({ title, data: data ?? engine.newGame(title), engine: engine.id });
      await refresh();
      show(project);
    },

    /**
     * Moves a game made as a guest from this device to the account. The open game stays open, with its undo steps.
     * When the account does not take it (email not verified, 30 games), it stays on the device and this throws.
     */
    saveToAccount(id: string): Promise<void> {
      const running = moving.get(id);
      if (running) return running;
      const move = moveToAccount(id).finally(() => moving.delete(id));
      moving.set(id, move);
      return move;
    },

    async duplicate(id: string) {
      const copy = await repo(id).duplicate(id);
      // The copy holds what the agent made, so it carries the record too.
      const recorded = state.agentAi[id];
      if (recorded) await keepAgentAi(copy.id, recorded);
      await refresh();
    },

    async remove(id: string) {
      await repo(id).remove(id);
      deviceEdits.delete(id);
      if (openProject()?.id === id) {
        autosave.reset();
        forget();
        set({ open: { status: 'none' }, history: historyState() });
        void rememberDeviceGame(null);
        post({ type: 'chili-project-new' });
      }
      const others = (list: ProjectSummary[]) => list.filter((p) => p.id !== id);
      set({ list: { ...state.list, projects: others(state.list.projects), device: others(state.list.device) } });
      if (state.agentAi[id]) await keepAgentAi(id, []);
    },

    /**
     * Releases a project, or a released game's unpublished changes, with its latest edits saved, and tells the platform page.
     * `aiUse` is the answer to "Did you use generative AI?" (chili-platform#179); the platform needs one before release.
     */
    async release(id: string, aiUse?: AiUseKind[]) {
      if (state.mode === 'platform' && isLocal(id)) throw new Error('Save this game to your account before you release it.');
      checkAgentAi(id, aiUse);
      if (openProject()?.id === id) await autosave.flush();
      const released = await repo(id).release(id, aiUse);
      const { data: _data, ...summary } = released;
      if (openProject()?.id === id && state.open.status === 'ready') {
        const { released: isReleased, releaseNumber, hasUnreleasedChanges, updatedAt, aiDeclared, aiUse: kinds } = released;
        set({
          open: {
            ...state.open,
            project: {
              ...state.open.project,
              released: isReleased,
              releaseNumber,
              hasUnreleasedChanges,
              updatedAt,
              aiDeclared,
              aiUse: kinds,
            },
          },
        });
      }
      set({ list: listed(summary) });
      post({ type: 'chili-released', id, slug: released.slug });
    },

    /** What an AI agent changed in a game through the creator (#76); empty when nothing. */
    agentAiOf(id: string): AiUseKind[] {
      return state.agentAi[id] ?? [];
    },

    /** Records that an AI agent changed these kinds of the open game (#76). */
    async recordAgentAi(kinds: readonly AiUseKind[]) {
      const project = openProject();
      if (!project || !kinds.length) return;
      const recorded = withKinds(state.agentAi[project.id], kinds);
      if (recorded.length === (state.agentAi[project.id] ?? []).length) return;
      await keepAgentAi(project.id, recorded);
    },

    /** Throws when an AI answer for `id` leaves out what an AI agent changed (#76). */
    checkAgentAi,

    /** Sets the open game's cover from a PNG data URL, or removes it with null. */
    async setCover(cover: string | null) {
      const project = openProject();
      if (!project) return;
      const saved = await repo(project.id).update(project.id, { cover });
      if (openProject()?.id === saved.id && state.open.status === 'ready') {
        set({ open: { ...state.open, project: { ...state.open.project, cover: saved.cover } } });
      }
      const withCover = (list: ProjectSummary[]) =>
        list.map((p) => (p.id === saved.id ? { ...p, cover: saved.cover } : p));
      set({ list: { ...state.list, projects: withCover(state.list.projects), released: withCover(state.list.released), device: withCover(state.list.device) } });
    },

    /** Changes the open document on a copy, keeps the old one for undo, and autosaves. */
    updateDoc<Doc>(recipe: (doc: Doc) => void, { group }: EditOptions = {}) {
      if (state.open.status !== 'ready') return;
      const before = state.open.doc;
      const doc = structuredClone(before) as Doc;
      recipe(doc);
      if (group === undefined || group !== lastGroup) {
        past.push(before);
        if (past.length > HISTORY_LIMIT) past.shift();
      }
      future = [];
      lastGroup = group;
      set({ open: { ...state.open, doc }, history: historyState() });
      changed(openEngine()!.format.serialize(doc));
    },

    /** Ends the current group, so the next edit is its own undo step. */
    endGroup() {
      lastGroup = undefined;
    },

    undo(): boolean {
      const doc = past.pop();
      if (doc === undefined || state.open.status !== 'ready') return false;
      future.push(state.open.doc);
      restore(doc);
      return true;
    },

    redo(): boolean {
      const doc = future.pop();
      if (doc === undefined || state.open.status !== 'ready') return false;
      past.push(state.open.doc);
      restore(doc);
      return true;
    },

    setTitle(title: string) {
      const engine = openEngine();
      if (engine) store.updateDoc((doc) => engine.setTitle(doc, title), { group: 'title' });
    },

    /** The open game's engine, or null when none is open. */
    engine: openEngine,

    /** The open game's text, for the player. */
    data(): string {
      return state.open.status === 'ready' ? openEngine()!.format.serialize(state.open.doc) : '';
    },

    flush: () => autosave.flush(),
    retrySave: () => autosave.retry(),
    hasUnsavedWork: () => autosave.hasUnsavedWork(),

    /** Games that count against the platform's limit (released ones count). */
    gamesUsed: () => state.list.projects.length + state.list.released.length,

    dispose: () => autosave.dispose(),
  };
  return store;
}

export type ProjectStore = ReturnType<typeof createProjectStore>;
