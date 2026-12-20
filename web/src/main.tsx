import { Moon, Sun, Monitor } from 'lucide-react';
import './appearance.css';
import { linkRule, type Rule, type ServerType } from './model';
import './links.css';
import '@fontsource-variable/inter';
import './style.css';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowDownToLine,
  Check,
  CircleAlert,
  CircleCheck,
  CloudUpload,
  Eye,
  FolderOpen,
  GitBranch,
  Layers3,
  Link2,
  Plus,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import { Canvas, Conditions, Inspector, Library } from './Editor';
import { Connections, Dialog, Export, JobLink, Preview, Wizard } from './Dialogs';
import {
  api,
  blank,
  demo,
  refs,
  type Kind,
  type Parameter,
  type Profile,
  type Workspace,
} from './model';

type Modal =
  | 'new'
  | ''
  | 'preview'
  | 'conditions'
  | 'connections'
  | 'create'
  | 'update'
  | 'export'
  | 'validation';

function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('studio-theme') || 'system');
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
    setProfile((current) => available.some((p) => p.id === current) ? current : available[0]?.id ?? 0);
  };

  useEffect(() => {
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
  }
  function unique(base: string) {
    let name = base,
      index = 2;
    while (workspace.parameters.some((p) => p.name === name)) name = `${base}_${index++}`;
    return name;
  }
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
    insert({ ...blank(kind, unique(kind.toUpperCase().replaceAll(/[^A-Z]+/g, '_'))), group }, before);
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
          rules: p.rules.map((rule) => ({
            ...rule,
            tests: rule.tests.map((test) =>
              test.field === oldName ? { ...test, field: newName } : test,
            ),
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
          ' and its related conditions in ' +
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
    setJob({ path, url: '' });
    setNotice(messages);
  }
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <SlidersHorizontal size={23} />
          </div>
          <div>
            <strong>Jenkins Parameter Studio</strong>
            <span>Job configuration workspace</span>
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
          <button
            className="button top-export"
            onClick={() => {
              setExportKind(workspace.parameters.some((p) => p.gitUrl) ? 'Freestyle' : 'Pipeline');
              setModal('export');
            }}
          >
            <ArrowDownToLine size={16} /> Export
          </button>
          <button className="button primary" onClick={() => setModal(profiles.length ? 'create' : 'connections')}>
            <Plus size={17} /> Create job
          </button>
        </div>
      </header>
      <section className="project-bar">
        <div className="project-info">
          <div className="crumb">
            <FolderOpen size={14} /> Workspace <span>/</span> Parameter editor
          </div>
          <input
            aria-label="Workspace title"
            value={workspace.title}
            onChange={(e) => setWorkspace({ ...workspace, title: e.target.value })}
          />
        </div>
        <div className="project-actions">
          <button className="button secondary" onClick={() => setModal('new')}>
            <Plus size={16} /> New design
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
          <button className="button secondary" onClick={() => file.current?.click()}>
            <Upload size={15} /> Import file
          </button>
          <button className="button secondary" onClick={() => setModal(profiles.length ? 'update' : 'connections')}>
            <CloudUpload size={16} /> Update job
          </button>
          <button className="button preview-button" onClick={() => setModal('preview')}>
            <Eye size={17} /> Preview
          </button>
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
        <Library add={add} profile={profiles.length ? profile : undefined} path={job.path} />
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
          selected={current?.id}
          select={setSelected}
          add={add}
          move={move}
          addGroup={addGroup}
          renameGroup={renameGroup}
          removeGroup={removeGroup}
        />
        <Inspector
          p={current}
          workspace={workspace}
          update={modify}
          clone={() => {
            if (current)
              insert({
                ...structuredClone(current),
                id: crypto.randomUUID(),
                name: unique(`${current.name}_COPY`),
              });
          }}
          remove={() => current && removeField(current)}
          shift={shift}
          editRules={() => setModal('conditions')}
        />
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
            <p>
              This replaces the locally saved canvas. Export studio.json first to keep an editable copy.
            </p>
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
      {(modal === 'create' || modal === 'update') && (
        <Dialog
          title={modal === 'create' ? 'Create Jenkins job' : 'Update Jenkins parameters'}
          label="Jenkins"
          close={close}
          wide
        >
          <Wizard
            workspace={workspace}
            profiles={profiles}
            selected={profile}
            importedPath={job.path}
            mode={modal}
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
