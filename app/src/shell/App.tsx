import type { DockviewApi } from 'dockview-react';
import { AlertTriangle, CircleCheck, Command, Maximize, Minimize, UserRound } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { problemSummary } from '../bitsy';
import { Toaster } from 'sonner';
import type { Creator } from '../creator';
import { Button } from '../ui/button';
import { cn } from '../ui/cn';
import { Select } from '../ui/input';
import { CommandPalette } from './CommandPalette';
import { EngineChoice } from './EngineChoice';
import { CreatorProvider, useCreator, useI18nState, useProjects, useT } from './creator-context';
import { clearLayout } from './layout-storage';
import { PhoneWorkspace } from './PhoneWorkspace';
import { applyPreset, layoutPresets } from './presets';
import { ProjectBar } from './ProjectBar';
import { Feedback } from './Feedback';
import { Help } from './Help';
import { Tour, tourDone } from './Tour';
import { PHONE, useMediaQuery } from './use-media-query';
import { fullscreenSupported, toggleFullscreen, useFullscreen } from './use-fullscreen';
import { useRegistry } from './use-registry';
import { openDefaultTools, openTool, showTool, Workspace } from './Workspace';

export function App({ creator }: { creator: Creator }) {
  return (
    <CreatorProvider value={creator}>
      <Shell creator={creator} />
    </CreatorProvider>
  );
}

function Account() {
  const projects = useProjects();
  return (
    <span className="flex min-w-0 items-center gap-2 border-l border-line pl-3 text-xs whitespace-nowrap text-muted">
      <UserRound className="size-4" />
      {projects.profile && <span className="max-w-32 truncate text-text">{projects.profile.displayName}</span>}
      {projects.mode === 'local' && <span>Not signed in</span>}
      {projects.mode === 'unknown' && <span>…</span>}
    </span>
  );
}

/** The open game's problem count; it opens the Problems tool. */
function ProblemCount({ onOpen }: { onOpen(): void }) {
  const { open } = useProjects();
  const { projects } = useCreator();
  const doc = open.status === 'ready' ? open.doc : null;
  const engine = open.status === 'ready' ? projects.engine() : null;
  // Info notes are tips, not problems.
  const problems = useMemo(() => (engine && doc ? engine.check(doc).filter((p) => p.severity !== 'info') : []), [engine, doc]);
  if (!doc) return null;
  const summary = problemSummary(problems);
  return (
    <button
      type="button"
      aria-label={`Problems: ${summary || 'none'}`}
      onClick={onOpen}
      className="flex items-center gap-1 hover:text-text [&_svg]:size-3"
    >
      {problems.length ? <AlertTriangle className="text-amber" aria-hidden /> : <CircleCheck aria-hidden />}
      {summary || 'No problems'}
    </button>
  );
}

function Shell({ creator }: { creator: Creator }) {
  const t = useT();
  const { language } = useI18nState();
  const tools = useRegistry(creator.tools);
  const editor = useSyncExternalStore(creator.activeEditor.subscribe, creator.activeEditor.get, creator.activeEditor.get);
  // No engine picked yet: the engine choice fills the window.
  const choosing = useProjects().engine === null;
  const engineTitle = creator.projects.engine()?.title ?? creator.engines.get(creator.projects.getState().engine ?? undefined)?.title;
  const commands = useRegistry(creator.commands);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [touring, setTouring] = useState(() => creator.tour && !tourDone());
  const [helping, setHelping] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const signedIn = useProjects().mode === 'platform';
  const dock = useRef<DockviewApi | null>(null);
  const phone = useMediaQuery(PHONE);
  const [phoneTool, setPhoneTool] = useState('projects');
  const isPhone = useRef(phone);
  isPhone.current = phone;
  const fullscreen = useFullscreen();

  /** Opens a tool: in front on a phone, as a docked panel elsewhere. */
  const open = useCallback(
    (id: string) => {
      if (isPhone.current) {
        if (creator.tools.list().some((tool) => tool.id === id)) setPhoneTool(id);
        return;
      }
      const tool = creator.tools.list().find((t) => t.id === id);
      if (tool && dock.current) openTool(dock.current, tool);
    },
    [creator],
  );

  // Shell commands. Tools contribute their own the same way.
  useEffect(() => {
    const unregister = [
      creator.commands.register({
        id: 'palette.open',
        title: 'Show all commands',
        keybinding: 'mod+k',
        whileTyping: true,
        run: () => setPaletteOpen(true),
      }),
      creator.commands.register({
        id: 'layout.reset',
        title: 'Reset layout',
        category: 'Layout',
        run: () => {
          clearLayout(creator.activeEditor.get().id);
          if (dock.current && !isPhone.current) openDefaultTools(dock.current, creator.tools.list());
        },
      }),
      ...layoutPresets.map((preset) =>
        creator.commands.register({
          id: `layout.preset.${preset.id}`,
          title: `Layout: ${preset.title}`,
          category: 'Layout',
          run: () => {
            if (dock.current && !isPhone.current) applyPreset(dock.current, preset.id, creator.tools.list());
          },
        }),
      ),
      creator.commands.register({
        id: 'help.tour',
        title: 'Take the tour',
        category: 'Help',
        run: () => setTouring(true),
      }),
      creator.commands.register({
        id: 'help.open',
        title: 'What each tool does',
        category: 'Help',
        run: () => setHelping(true),
      }),
      creator.commands.register({
        id: 'help.feedback',
        title: 'Send feedback',
        category: 'Help',
        run: () => setFeedbackOpen(true),
      }),
      ...(fullscreenSupported()
        ? [
            creator.commands.register({
              id: 'view.fullscreen',
              title: 'Toggle full screen',
              category: 'View',
              run: toggleFullscreen,
            }),
          ]
        : []),
    ];
    return () => unregister.forEach((fn) => fn());
  }, [creator]);

  useEffect(() => {
    const unregister = tools.map((tool) =>
      creator.commands.register({
        id: `tool.open.${tool.id}`,
        title: `Open ${tool.title}`,
        category: 'Tools',
        run: () => open(tool.id),
      }),
    );
    return () => unregister.forEach((fn) => fn());
  }, [creator, tools, open]);

  // An opened game shows its room; closing it goes back to the dashboard.
  useEffect(() => {
    // Undefined until the first change, so a restored layout starts on the dashboard too.
    let shown: string | null | undefined;
    return creator.projects.subscribe(() => {
      const { open } = creator.projects.getState();
      const id = open.status === 'ready' ? open.project.id : null;
      if (id === shown) return;
      shown = id;
      // The editor's first tool, for example Bitsy's Room.
      const first = id ? (creator.activeEditor.get().tools[0]?.id ?? 'projects') : 'projects';
      if (isPhone.current) setPhoneTool(first);
      else if (dock.current) showTool(dock.current, first);
    });
  }, [creator]);

  // Load projects (and the one the platform asked for), and keep work safe.
  useEffect(() => {
    void creator.projects.start(creator.initialProject);
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!creator.projects.hasUnsavedWork()) return;
      creator.projects.flush().catch(() => {});
      event.preventDefault();
    }
    function onOnline() {
      if (creator.projects.getState().save.state === 'error') creator.projects.retrySave().catch(() => {});
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('online', onOnline);
    };
  }, [creator]);

  useEffect(() => {
    function onKeydown(event: KeyboardEvent) {
      if (creator.commands.handleKeydown(event)) {
        event.preventDefault();
      }
    }
    window.addEventListener('keydown', onKeydown);
    return () => window.removeEventListener('keydown', onKeydown);
  }, [creator]);

  // The tool in front stays in sight on the phone's sliding tool bar.
  useEffect(() => {
    if (phone) document.querySelector('nav[aria-label="Tools"] [aria-current="page"]')?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  }, [phone, phoneTool]);

  const toolBar = (
    <nav
      aria-label="Tools"
      data-tour="tools"
      className={cn(
        'flex bg-bg-2',
        phone
          ? 'order-last h-14 items-stretch gap-0.5 overflow-x-auto border-t border-line px-1 pb-[env(safe-area-inset-bottom)]'
          : 'w-12 flex-col items-center gap-1 overflow-y-auto border-r border-line py-2',
      )}
    >
      {tools.map((tool) => {
        const Icon = tool.icon;
        const current = phone && tool.id === phoneTool;
        return (
          <Button
            key={tool.id}
            variant="ghost"
            size={phone ? 'sm' : 'icon'}
            aria-label={t(tool.title)}
            aria-current={current ? 'page' : undefined}
            title={t(tool.title)}
            className={cn(phone && 'h-full min-w-16 shrink-0 flex-col gap-0.5 px-1 text-[10px]', current && 'bg-bg-3 text-text')}
            onClick={() => open(tool.id)}
          >
            <Icon />
            {phone && <span className="max-w-16 truncate">{t(tool.title)}</span>}
          </Button>
        );
      })}
    </nav>
  );

  return (
    <div className={cn('grid h-full', phone ? 'grid-rows-[auto_1fr_auto_auto]' : 'grid-cols-[auto_1fr] grid-rows-[auto_1fr_auto]')}>
      <header className={cn('flex h-12 items-center gap-3 border-b border-line bg-bg-2 px-3', !phone && 'col-span-2')}>
        <span className="font-display text-base font-bold whitespace-nowrap">
          {phone ? (
            <>
              <span className="text-chili" aria-hidden>
                C
              </span>
              <span className="sr-only">Chili Creator</span>
            </>
          ) : (
            <>
              Chili <span className="text-chili">Creator</span>
            </>
          )}
        </span>
        <span className="hidden rounded border border-amber/40 px-1.5 py-0.5 text-[10px] tracking-widest text-amber sm:inline">
          PREVIEW
        </span>
        {!choosing && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${engineTitle}, change editor`}
            title="Change editor"
            className="shrink-0 border-l border-line"
            onClick={() => void creator.projects.chooseEngine(null)}
          >
            {engineTitle}
          </Button>
        )}
        <ProjectBar />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setPaletteOpen(true)}
            aria-label="Show all commands"
            data-tour="commands"
            // Phones have no keyboard shortcuts to look up; the tools have the same buttons.
            className="hidden sm:inline-flex"
          >
            <Command />
            <span className="hidden sm:inline">Commands</span>
          </Button>
          {fullscreenSupported() && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
              title={fullscreen ? 'Exit full screen (Esc)' : 'Full screen'}
              onClick={toggleFullscreen}
            >
              {fullscreen ? <Minimize /> : <Maximize />}
            </Button>
          )}
          <Account />
        </div>
      </header>

      {!phone && !choosing && toolBar}

      <main className={cn('min-h-0 min-w-0', choosing && !phone && 'col-span-2')} data-tour="workspace">
        {choosing ? <EngineChoice /> : phone ? <PhoneWorkspace tools={tools} current={phoneTool} /> : <Workspace
            // A new editor brings its own tools and layout.
            key={editor.id}
            editor={editor.id}
            tools={tools}
            onReady={(api) => {
              dock.current = api;
              // A freshly picked editor starts on its list of games.
              const list = creator.tools.get('projects');
              if (list && creator.projects.getState().open.status !== 'ready') openTool(api, list);
            }}
          />}
      </main>

      <footer className={cn('flex h-6 items-center gap-4 border-t border-line bg-bg-2 px-3 text-[11px] text-muted', !phone && 'col-span-2')}>
        <span>{creator.bridge.embedded ? 'In Chili Platform' : 'Standalone'}</span>
        <ProblemCount onOpen={() => open(creator.activeEditor.get().tools.find((tool) => tool.title === 'Problems')?.id ?? 'problems')} />
        <button type="button" className="hover:text-text" onClick={() => setHelping((h) => !h)}>
          {t('Help')}
        </button>
        <button type="button" className="hover:text-text" onClick={() => setFeedbackOpen((f) => !f)}>
          {t('Feedback')}
        </button>
        {creator.i18n.languages().length > 1 && (
          <Select
            aria-label={t('Language')}
            value={language}
            className="h-5 py-0 text-[11px]"
            onChange={(event) => void creator.i18n.setLanguage(event.target.value)}
          >
            {creator.i18n.languages().map((l) => (
              <option key={l.id} value={l.id} lang={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        )}
        {!phone && !choosing && (
          <>
            <Select
              aria-label="Layout"
              value=""
              className="ml-auto h-5 py-0 text-[11px]"
              onChange={(event) => event.target.value && creator.commands.execute(`layout.preset.${event.target.value}`)}
            >
              <option value="">Choose a layout</option>
              {layoutPresets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.title}
                </option>
              ))}
            </Select>
            <span>Ctrl+K for commands</span>
          </>
        )}
      </footer>

      {phone && !choosing && toolBar}

      {!creator.bridge.embedded && <Toaster theme="dark" position={phone ? 'top-center' : 'bottom-right'} />}

      {helping && (
        <Help
          tools={tools}
          editor={editor.id}
          phone={phone}
          onOpenTool={(id) => {
            setHelping(false);
            open(id);
          }}
          onTour={() => {
            setHelping(false);
            setTouring(true);
          }}
          onClose={() => setHelping(false)}
        />
      )}

      {feedbackOpen && (
        <Feedback
          signedIn={signedIn}
          phone={phone}
          onSend={(body) =>
            creator.feedback.send({
              ...body,
              context: { engine: creator.activeEditor.get().id, app_version: __APP_VERSION__ },
            })
          }
          onClose={() => setFeedbackOpen(false)}
        />
      )}

      {touring && !choosing && <Tour phone={phone} onOpenTool={open} onClose={() => setTouring(false)} />}

      {paletteOpen && (
        <CommandPalette
          commands={commands.filter((command) => command.id !== 'palette.open')}
          onRun={(id) => creator.commands.execute(id)}
          onClose={() => setPaletteOpen(false)}
        />
      )}
    </div>
  );
}
