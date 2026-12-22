import { Moon, Sun, Monitor } from 'lucide-react';
import './appearance.css';
import { linkRule, type Rule, type ServerType } from './model';
import './links.css';
import '@fontsource-variable/inter';
import './style.css';
import './form-workspace.css';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowDownToLine,
  Check,
  CircleAlert,
  CircleCheck,
  CloudUpload,
  ChevronDown,
  FolderOpen,
  GitBranch,
  Layers3,
  Link2,
  PencilLine,
  Plus,
  LogOut,
  SlidersHorizontal,
  TextCursorInput,
  Upload,
} from 'lucide-react';
import { Canvas, Conditions, Inspector, Library } from './Editor';
import { Connections, Dialog, ExistingJobPicker, Export, JobLink, Preview, Wizard } from './Dialogs';
import { TextParameterDialog } from './TextParameterDialog';
import { api, artifactoryReferenceFields, blank, demo, refs, type Kind, type Parameter, type Profile, type Workspace } from './model';

type Modal =
  | 'new'
  | ''
  | 'preview'
  | 'text-parameter'
  | 'conditions'
  | 'connections'
  | 'create'
  | 'edit-job'
  | 'save-job'
  | 'update'
  | 'export'
  | 'validation';

function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('studio-theme') || 'dark');
  const [deletion, setDeletion] = useState<{ before: Workspace; after: Workspace; field: Parameter }>();
  useEffect(() => {
    const system = matchMedia('(prefers-color-scheme: dark)');
    const sync = () => {
      document.documentElement.dataset.theme =
        theme === 'system' ? (system.matches ? 'dark' : 'light') : theme;
    };
    sync();
    localStorage.setItem('studio-theme', theme);
    system.addEventListener('change', sync);
    return () => system.removeEventListener('change', sync);
  }, [theme]);
  const [workspace, setWorkspace] = useState(demo),
    [selected, setSelected] = useState(''),
    [loaded, setLoaded] = useState(false);
  const [save, setSave] = useState('Loading'),
    [modal, setModal] = useState<Modal>(''),
    [profiles, setProfiles] = useState<Profile[]>([]),
    [profile, setProfile] = useState(0);
  const [errors, setErrors] = useState<string[]>([]),
    [notice, setNotice] = useState<string[]>([]),
    [job, setJob] = useState({ path: '', url: '' });
  const [exportKind, setExportKind] = useState('Pipeline');
  const [browserSession, setBrowserSession] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [view, setView] = useState<'canvas' | 'dependencies'>('canvas');
  const file = useRef<HTMLInputElement>(null);
  const current =
    workspace.parameters.find((p) => p.id === selected) ||
    workspace.parameters.find((p) => p.name === 'GIT_TAG') ||
    workspace.parameters[0];
  const [sourceId, setSourceId] = useState('');
  const [draft, setDraft] = useState<Rule>();
  const close = () => {
    setModal('');
    setDraft(undefined);
  };
  function link(from: string, to: string) {
    const source = workspace.parameters.find((p) => p.id === from);
    const target = workspace.parameters.find((p) => p.id === to);
    setSourceId('');
    if (!source || !target || source === target) return;
    if (!source.name || workspace.parameters.filter((p) => p.name === source.name).length !== 1) {
      setNotice(['Give the source a unique name first.']);
      return;
    }
    setSelected(target.id);
    setDraft(linkRule(source, target));
    setModal('conditions');
  }
  const loadProfiles = async () => {
    const available = await api<Profile[]>('/profiles');
    setProfiles(available);
    setProfile((current) => (available.some((p) => p.id === current) ? current : (available[0]?.id ?? 0)));
  };

  useEffect(() => {
    api<{ browserSession: boolean }>('/session')
      .then((session) => setBrowserSession(session.browserSession))
      .catch(() => undefined);
    api<Workspace | null>('/workspace')
      .then((data) => {
        if (data) setWorkspace(data);
        setLoaded(true);
      })
      .catch((error) => {
        setNotice([error.message]);
        setSave('Load failed');
      });
    loadProfiles().catch((error) => setNotice([error.message]));
  }, []);
  useEffect(() => {
    if (!loaded) return;
    let active = true;
    setSave('Saving…');
    const timer = setTimeout(() => {
      api('/workspace', 'PUT', workspace)
        .then(() => {
          if (active) setSave('Saved locally');
        })
        .catch(() => {
          if (active) setSave('Save failed');
        });
      api<{ errors: string[] }>('/validate', 'POST', workspace)
        .then((value) => {
          if (active) setErrors(value.errors);
        })
        .catch((error) => {
          if (active) setErrors([error.message]);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [workspace, loaded]);

  function insert(p: Parameter, before?: string) {
    setWorkspace((w) => {
      const parameters = w.parameters.filter((item) => item.id !== p.id);
      const index = before
        ? parameters.findIndex((item) => item.id === before)
        : parameters.map((item) => item.group || '').lastIndexOf(p.group || '') + 1;
      parameters.splice((index <= 0 && !before) || index < 0 ? parameters.length : index, 0, p);
      return { ...w, parameters };
    });
    setSelected(p.id);
    setEditorOpen(true);
    setView('canvas');
  }
  function unique(base: string) {
    let name = base,
      index = 2;
    while (workspace.parameters.some((p) => p.name === name)) name = `${base}_${index++}`;
    return name;
  }
  const newParameterName = (kind: Kind) => unique(kind.toUpperCase().replaceAll(/[^A-Z]+/g, '_'));
  function add(
    kind: Kind,
    group = current?.group || workspace.groups[0] || '',
    before?: string,
    plugin?: ServerType,
  ) {
    if (plugin) {
      const name = unique('PLUGIN_PARAM');
      insert(
        {
          ...blank('Imported XML', name),
          group,
          pluginLabel: plugin.label,
          rawXml: '<' + plugin.tag + '><name>' + name + '</name><description/></' + plugin.tag + '>',
        },
        before,
      );
      return;
    }
    insert({ ...blank(kind, newParameterName(kind)), group }, before);
  }
  function modify(value: Partial<Parameter>) {
    if (!current) return;
    setSelected(current.id);
    const oldName = current.name,
      newName = value.name;
    setWorkspace((w) => ({
      ...w,
      parameters: w.parameters.map((p) => {
        if (p.id === current.id) return { ...p, ...value };
        if (
          newName === undefined ||
          oldName === newName ||
          (!oldName && w.parameters.filter((item) => !item.name).length > 1)
        )
          return p;
        return {
          ...p,
          refs: p.refs.map((ref) => (ref === oldName ? newName : ref)),
          ...Object.fromEntries(artifactoryReferenceFields.filter((field) => p[field] && p[field] === oldName)
            .map((field) => [field, newName])),
          rules: p.rules.map((rule) => ({
            ...rule,
            tests: rule.tests.map((test) => (test.field === oldName ? { ...test, field: newName } : test)),
          })),
        };
      }),
    }));
  }
  function removeField(current: Parameter) {
    if (!current) return;
    const dependents = workspace.parameters.filter((p) => refs(p).includes(current.name));
    if (
      dependents.length &&
      !window.confirm(
        'Delete ' +
          current.name +
          ' and its references in ' +
          dependents.map((p) => p.name).join(', ') +
          '?',
      )
    )
      return;
    const after = {
      ...workspace,
      parameters: workspace.parameters
        .filter((p) => p.id !== current.id)
        .map((p) => ({
          ...p,
          refs: p.refs.filter((name) => name !== current.name),
          ...Object.fromEntries(artifactoryReferenceFields.filter((field) => p[field] && p[field] === current.name)
            .map((field) => [field, ''])),
          rules: p.rules
            .map((rule) => ({ ...rule, tests: rule.tests.filter((t) => t.field !== current.name) }))
            .filter((rule) => rule.tests.length),
        })),
    };
    setDeletion({ before: workspace, after, field: current });
    setWorkspace(after);
    if (current.id === selected) setSelected('');
    setSourceId('');
  }
  function move(id: string, group = '', before?: string) {
    if (id === before) return;
    const p = workspace.parameters.find((item) => item.id === id);
    if (p) insert({ ...p, group }, before);
  }
  function shift(delta: number) {
    const siblings = workspace.parameters.filter((p) => (p.group || '') === (current?.group || ''));
    const index = siblings.findIndex((p) => p.id === current?.id),
      target = siblings[index + delta];
    if (!current || !target) return;
    const parameters = [...workspace.parameters],
      from = parameters.indexOf(current),
      to = parameters.indexOf(target);
    parameters.splice(from, 1);
    parameters.splice(to, 0, current);
    setWorkspace({ ...workspace, parameters });
  }
  function addGroup() {
    let name = 'New group',
      index = 2;
    while (workspace.groups.includes(name)) name = `New group ${index++}`;
    setWorkspace({ ...workspace, groups: [...workspace.groups, name] });
  }
  function renameGroup(old: string, name: string) {
    if (!name || old === name) return;
    if (workspace.groups.includes(name)) {
      setNotice(['A group with that name already exists.']);
      return;
    }
    setWorkspace({
      ...workspace,
      groups: workspace.groups.map((g) => (g === old ? name : g)),
      parameters: workspace.parameters.map((p) => (p.group === old ? { ...p, group: name } : p)),
    });
  }
  function removeGroup(name: string) {
    setWorkspace({
      ...workspace,
      groups: workspace.groups.filter((g) => g !== name),
      parameters: workspace.parameters.map((p) => (p.group === name ? { ...p, group: '' } : p)),
    });
  }
  function replace(value: Workspace, path = '', messages: string[] = []) {
    setWorkspace({ title: value.title, parameters: value.parameters, groups: value.groups });
    setSelected(value.parameters[0]?.id || '');
    setEditorOpen(false);
    setView('canvas');
    setJob({ path, url: '' });
    setNotice(messages);
  }
  return (
    <div className="app-shell form-workspace">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <SlidersHorizontal size={23} />
          </div>
          <div>
            <strong>Jenkins Parameter Studio</strong>
          </div>
        </div>
        <div className="top-actions">
          <label className="theme-select">
            {theme === 'light' ? (
              <Sun size={16} />
            ) : theme === 'dark' ? (
              <Moon size={16} />
            ) : (
              <Monitor size={16} />
            )}
            <select aria-label="Appearance" value={theme} onChange={(e) => setTheme(e.target.value)}>
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <button className="top-link" onClick={() => setModal('connections')}>
            <Link2 size={16} />
            <span>Connections · {profiles.find((p) => p.id === profile)?.name || 'Select server'}</span>
          </button>
          {browserSession && (
            <form action="/logout" method="post">
              <button className="top-link" type="submit">
                <LogOut size={16} /> Sign out
              </button>
            </form>
          )}
        </div>
      </header>
      <div className="design-page">
        <section className="project-bar">
          <div className="project-info">
            <div className="crumb">
              <FolderOpen size={14} /> Workspace
            </div>
            <input
              aria-label="Workspace title"
              value={workspace.title}
              onChange={(e) => setWorkspace({ ...workspace, title: e.target.value })}
            />
          </div>
          <div className="project-actions">
            <button
              className="button secondary"
              onClick={() => setModal(profiles.length ? 'edit-job' : 'connections')}
            >
              <PencilLine size={16} /> Edit existing job
            </button>
            <button
              className={`button ${job.path ? 'secondary' : 'primary'}`}
              onClick={() => setModal(profiles.length ? 'create' : 'connections')}
            >
              <Plus size={16} /> Create job
            </button>
            {job.path && (
              <button className="button primary" onClick={() => setModal('save-job')}>
                <CloudUpload size={16} /> Save to Jenkins
              </button>
            )}
          </div>
        </section>
        {(notice.length > 0 || job.url) && (
          <div className="banner">
            <span>
              {job.url && (
                <>
                  <Check size={16} /> Created disabled job <JobLink url={job.url} />
                </>
              )}
              {notice.join(' · ')}
            </span>
            <button
              className="text-button"
              onClick={() => {
                setNotice([]);
                setJob({ ...job, url: '' });
              }}
            >
              Dismiss
            </button>
          </div>
        )}
        {deletion && deletion.after === workspace && (
          <div className="banner" role="status">
            <span>Removed {deletion.field.name}</span>
            <button
              className="text-button"
              onClick={() => {
                setWorkspace(deletion.before);
                setSelected(deletion.field.id);
                setDeletion(undefined);
              }}
            >
              Undo deletion
            </button>
          </div>
        )}
        <div className="workbench">
          <Canvas
            removeField={removeField}
            sourceId={sourceId}
            startLink={setSourceId}
            link={link}
            edit={(id) => {
              setSelected(id);
              setModal('conditions');
            }}
            workspace={workspace}
            selected={editorOpen ? current?.id : undefined}
            select={(id) => {
              setSelected(id);
              setEditorOpen(!editorOpen || id !== current?.id);
            }}
            add={add}
            move={move}
            addGroup={addGroup}
            renameGroup={renameGroup}
            removeGroup={removeGroup}
            view={view}
            setView={setView}
            preview={() => setModal('preview')}
            changeDefault={(id, value) =>
              setWorkspace((w) => ({
                ...w,
                parameters: w.parameters.map((p) => (p.id === id ? { ...p, ...value } : p)),
              }))
            }
            settings={
              editorOpen && current ? (
                <Inspector
                  p={current}
                  workspace={workspace}
                  update={modify}
                  clone={() =>
                    insert({
                      ...structuredClone(current),
                      id: crypto.randomUUID(),
                      name: unique(`${current.name}_COPY`),
                    })
                  }
                  remove={() => removeField(current)}
                  shift={shift}
                  editRules={() => setModal('conditions')}
                />
              ) : null
            }
          />
          <aside className="build-actions" aria-label="Add parameters and manage the design">
            <div className="add-input">
              <h2>Add an input</h2>
              <details className="parameter-type-picker">
                <summary className="button secondary">
                  <Plus size={16} /> Choose a type <ChevronDown size={15} />
                </summary>
                <Library add={add} profile={profiles.length ? profile : undefined} path={job.path} />
              </details>
              <button className="button from-text" onClick={() => setModal('text-parameter')}>
                <TextCursorInput size={16} /> Add from text
              </button>
            </div>
            <div className="design-actions">
              <button className="text-button" onClick={() => setModal('new')}>
                <Plus size={15} /> New design
              </button>
              <input
                ref={file}
                type="file"
                accept=".xml,.json,text/xml,application/json"
                hidden
                onChange={async (e) => {
                  const selected = e.target.files?.[0];
                  e.target.value = '';
                  if (!selected) return;
                  try {
                    replace(
                      await api<Workspace>('/import', 'POST', {
                        format: selected.name.toLowerCase().endsWith('.xml') ? 'xml' : 'json',
                        content: await selected.text(),
                      }),
                    );
                  } catch (error) {
                    setNotice([(error as Error).message]);
                  }
                }}
              />
              <button className="text-button" onClick={() => file.current?.click()}>
                <Upload size={15} /> Import file
              </button>
              <button
                className="text-button"
                onClick={() => {
                  setExportKind(workspace.parameters.some((p) => p.gitUrl) ? 'Freestyle' : 'Pipeline');
                  setModal('export');
                }}
              >
                <ArrowDownToLine size={15} /> Export
              </button>
              <button
                className="text-button"
                onClick={() => setModal(profiles.length ? 'update' : 'connections')}
              >
                <CloudUpload size={15} /> Update job
              </button>
            </div>
          </aside>
        </div>
        <footer className="statusbar">
          <button className={errors.length ? 'invalid' : ''} onClick={() => setModal('validation')}>
            {errors.length ? <CircleAlert size={15} /> : <CircleCheck size={15} />}{' '}
            {errors.length ? `${errors.length} validation issues` : 'Configuration valid'}
          </button>
          <span>
            <Layers3 size={14} /> {workspace.parameters.length} parameters
          </span>
          <span>
            <GitBranch size={14} /> {workspace.parameters.reduce((total, p) => total + refs(p).length, 0)}{' '}
            dependencies
          </span>
          <span className="save-state">
            <i /> {save}
          </span>
        </footer>
      </div>
      {modal === 'conditions' && current && (
        <Dialog title="Condition builder" label={current.name} close={close} wide>
          <Conditions
            draft={draft}
            p={current}
            parameters={workspace.parameters}
            apply={(rules) => {
              modify({ rules });
              close();
            }}
            close={close}
          />
        </Dialog>
      )}
      {modal === 'new' && (
        <Dialog title="Start a new parameter design?" close={close}>
          <div className="dialog-content">
            <p>This replaces the locally saved canvas. Export studio.json first to keep an editable copy.</p>
          </div>
          <div className="dialog-footer">
            <button className="button secondary" onClick={close}>
              Cancel
            </button>
            <button
              className="button primary"
              onClick={() => {
                replace({ title: 'Untitled job', parameters: [], groups: [] });
                setSourceId('');
                close();
              }}
            >
              Start empty
            </button>
          </div>
        </Dialog>
      )}
      {modal === 'preview' && (
        <Dialog title="Build with Parameters" label="Jenkins preview" close={close} wide>
          <Preview workspace={workspace} />
        </Dialog>
      )}
      {modal === 'text-parameter' && (
        <Dialog title="Add parameter from text" close={close}>
          <TextParameterDialog
            names={workspace.parameters.map((p) => p.name)}
            suggestedName={newParameterName}
            add={(p) => {
              insert({ ...p, group: current?.group || workspace.groups[0] || '' });
              close();
            }}
            close={close}
          />
        </Dialog>
      )}
      {modal === 'connections' && (
        <Dialog title="Jenkins connections" close={close} wide>
          <Connections
            profiles={profiles}
            reload={loadProfiles}
            selected={profile}
            select={(id) => {
              setProfile(id);
              if (id !== profile) setJob({ path: '', url: '' });
            }}
            importJob={replace}
            close={close}
          />
        </Dialog>
      )}
      {modal === 'edit-job' && (
        <Dialog title="Edit existing job" close={close} wide>
          <ExistingJobPicker
            profiles={profiles}
            selected={profile}
            load={(design, path, warnings, id) => {
              setProfile(id);
              replace(design, path, warnings);
              close();
            }}
            close={close}
          />
        </Dialog>
      )}
      {(modal === 'create' || modal === 'update' || modal === 'save-job') && (
        <Dialog
          title={
            modal === 'create'
              ? 'Create Jenkins job'
              : modal === 'save-job'
                ? 'Save to Jenkins'
                : 'Update Jenkins parameters'
          }
          label="Jenkins"
          close={close}
          wide
        >
          <Wizard
            workspace={workspace}
            profiles={profiles}
            selected={profile}
            importedPath={job.path}
            mode={modal === 'create' ? 'create' : 'update'}
            fixedTarget={modal === 'save-job'}
            onCreated={(path, url, id) => {
              setProfile(id);
              setJob({ path, url });
            }}
            close={close}
          />
        </Dialog>
      )}
      {modal === 'export' && (
        <Dialog title="Export configuration" close={close} wide>
          <div className="export-kind">
            <label>
              Job type{' '}
              <select value={exportKind} onChange={(e) => setExportKind(e.target.value)}>
                <option>Pipeline</option>
                <option>Freestyle</option>
              </select>
            </label>
          </div>
          <Export workspace={workspace} profile={profile} path={job.path} kind={exportKind} />
        </Dialog>
      )}
      {modal === 'validation' && (
        <Dialog title="Configuration validation" close={close}>
          <div className="dialog-content">
            {errors.length ? (
              <ul>
                {errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            ) : (
              <p>No validation issues.</p>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
