import { PluginList, ServerCheck, type Inventory, type Report } from './Compatibility';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CircleAlert,
  Download,
  Eye,
  Folder,
  GitBranch,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import { Field } from './Editor';
import {
  actionLabels,
  api,
  multipleChoice,
  isChoice,
  sampleGitRefs,
  simulate,
  supported,
  type Item,
  type Parameter,
  type Profile,
  type Workspace,
} from './model';

export function Dialog({
  title,
  label,
  close,
  children,
  wide,
}: {
  title: string;
  label?: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const rect = ref.current.getBoundingClientRect();
          if (
            e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom
          )
            close();
        }
      }}
    >
      <div className="dialog-header">
        <div>
          {label && <p>{label}</p>}
          <h2>{title}</h2>
        </div>
        <button aria-label="Close dialog" className="icon-button" onClick={close}>
          <X size={19} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function Notices({ messages }: { messages: string[] }) {
  return (
    messages.length > 0 && (
      <div className="notice" role="status">
        <CircleAlert size={17} />
        <div>
          {messages.map((m, i) => (
            <div key={i}>{m}</div>
          ))}
        </div>
      </div>
    )
  );
}

function levels(p: Parameter, inputs: Record<string, string>) {
  let rows = p.rows || [];
  return (p.variables || []).map((name, i) => {
    const options = [...new Set(rows.map((row) => row[i]))];
    const id = p.id + ':' + i;
    const value = options.includes(inputs[id]) ? inputs[id] : options[0] || '';
    rows = rows.filter((row) => row[i] === value);
    return { id, name, value, options, label: p.labels?.[i] || name };
  });
}

function runtimeHint(p: Parameter, git: boolean, customScript: boolean) {
  if (git) return 'Jenkins loads refs from Git. Use a sample ref to test the form.';
  if (p.type === 'Artifactory Folders')
    return 'Jenkins loads folder names from Artifactory. Enter a sample name to test the form.';
  if (p.type === 'Artifactory Helm')
    return 'Jenkins loads the Helm index from Artifactory. Enter a sample value to test the form.';
  if (p.type === 'Artifactory Repositories' || p.type === 'Artifactory Helm Packages')
    return 'Jenkins loads Artifactory choices when the build form opens. Enter a sample value here.';
  if (p.type === 'Credentials')
    return 'Jenkins lists credentials available to the build user. Use a sample ID.';
  if (customScript || p.type === 'Imported XML')
    return 'Jenkins renders this plugin field. Enter a sample value to test dependent fields.';
  if (
    p.globalList ||
    [
      'Run Parameter',
      'Node',
      'REST List Parameter',
      'REST Multi List',
      'Jira Issue Parameter',
      'Jira Release Version',
      'Copy Artifact Selector',
      'Promoted Build',
      'List Subversion Tags',
      'Matrix Combinations',
      'Artifact Repository',
      'Tool Version',
    ].includes(p.type)
  )
    return 'Jenkins resolves the available values at runtime. Enter a sample value here.';
  if (['File', 'Stashed File', 'Base64 File'].includes(p.type)) return 'Only the file name is shown here.';
  return '';
}

export function Preview({
  workspace,
  job,
}: {
  workspace: Workspace;
  job?: { path: string; kind: string; template: string; back: () => void };
}) {
  const [queries, setQueries] = useState<Record<string, string>>({});
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [studioRules, setStudioRules] = useState(false);
  const [result, setResult] = useState(false),
    [reset, setReset] = useState(0);
  const positions = new Map(workspace.groups.map((group, index) => [group, index]));
  const position = (p: Parameter) => positions.get(p.group || '') ?? positions.size;
  const parameters = [...workspace.parameters].sort((a, b) => position(a) - position(b));
  const studioOnly = parameters.flatMap((p) => {
    const actions = [
      ...new Set(p.rules.filter((r) => !supported(p, r.action)).map((r) => actionLabels[r.action])),
    ];
    return actions.length ? [{ id: p.id, name: p.name, actions }] : [];
  });
  const fields = simulate(parameters, inputs, !studioRules);
  const visible = parameters.filter((p) => fields.get(p.id)?.visible);
  const hidden = parameters.filter((p) => !fields.get(p.id)?.visible);
  const payload = Object.fromEntries(
    visible
      .filter((p) => !['Parameter Separator', 'Multiselect Parameter'].includes(p.type))
      .map((p) => {
        const value = fields.get(p.id)!.value;
        return [
          p.name,
          ['Password', 'Non-Stored Password'].includes(p.type)
            ? value
              ? '••••••'
              : ''
            : p.type === 'Boolean'
              ? value === 'true'
              : value,
        ];
      }),
  );
  for (const p of visible)
    if (p.type === 'Multiselect Parameter')
      for (const level of levels(p, inputs)) payload[level.name] = level.value;
  return (
    <>
      <div className="dialog-content preview-layout">
        <div className="preview-form">
          <div className="preview-form-header">
            {job && <p className="muted">Build with Parameters</p>}
            <h3>{job?.path || workspace.title || 'Untitled job'}</h3>
            <p className="muted">
              {job ? `${job.kind} job preview` : 'Try input values before creating the job.'}
            </p>
            {job?.template && <p className="muted">Template · {job.template}</p>}
          </div>
          {!visible.some((p) => p.type !== 'Hidden Parameter') && (
            <p className="muted preview-empty">No fields are visible with these values.</p>
          )}
          {visible.map((p) => {
            const field = fields.get(p.id)!;
            if (p.type === 'Hidden Parameter') return null;
            if (p.type === 'Parameter Separator')
              return (
                <h3 className="preview-divider" key={p.id}>
                  {p.sectionHeader}
                </h3>
              );
            if (p.type === 'Multiselect Parameter')
              return (
                <div key={p.id} className="preview-field">
                  {levels(p, inputs).map(({ id, value, label, options }) => (
                    <Field key={id} label={label}>
                      <select
                        value={value}
                        onChange={(e) => {
                          setInputs({ ...inputs, [id]: e.target.value });
                          setResult(false);
                        }}
                      >
                        {options.map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    </Field>
                  ))}
                </div>
              );
            const git = ['Git Parameter', 'List Git Branches'].includes(p.type);
            const lab = git && p.gitUrl === 'git://127.0.0.1/demo.git';
            const scripted = !!p.script && !p.rules.some((r) => supported(p, r.action));
            const hint = runtimeHint(p, git, scripted);
            const searchable = lab ? p.quickFilter !== false : !!p.filterable;
            const query = queries[p.id] || '';
            const options = git ? sampleGitRefs(p) : field.options;
            const filtered =
              searchable && query.length >= (lab ? 1 : (p.filterLength ?? 1))
                ? options.filter((v) => v.toLowerCase().includes(query.toLowerCase()))
                : options;
            const change = (value: string) => {
              setInputs({ ...inputs, [p.id]: value });
              setResult(false);
            };
            const checkboxList = p.type === 'Extended Choice' && p.choiceType === 'PT_CHECKBOX';
            const radioList = p.type === 'Extended Choice' && p.choiceType === 'PT_RADIO';
            if (checkboxList || radioList) {
              const delimiter = p.multiSelectDelimiter || ',';
              const selected = checkboxList ? field.value.split(delimiter) : [field.value];
              return (
                <div className="preview-field" key={p.id}>
                  <fieldset className="preview-choice-list">
                    <legend>{p.name}</legend>
                    {p.description && <p className="muted">{p.description}</p>}
                    {options.map((option, index) => (
                      <label className="checkline" key={index}>
                        <input
                          type={checkboxList ? 'checkbox' : 'radio'}
                          name={p.id}
                          checked={selected.includes(option)}
                          onChange={(e) => {
                            if (radioList) change(option);
                            else
                              change(
                                options
                                  .filter((value) =>
                                    value === option ? e.target.checked : selected.includes(value),
                                  )
                                  .join(delimiter),
                              );
                          }}
                        />
                        {option}
                      </label>
                    ))}
                  </fieldset>
                  {result && <Notices messages={field.errors} />}
                </div>
              );
            }
            return (
              <div className="preview-field" key={`${p.id}-${reset}`}>
                {searchable && (
                  <div className="search">
                    <input
                      type="search"
                      aria-label={'Search ' + p.name}
                      placeholder={'Search ' + p.name}
                      value={query}
                      onChange={(e) => setQueries({ ...queries, [p.id]: e.target.value })}
                    />
                    <small>
                      {filtered.length}/{options.length}
                    </small>
                  </div>
                )}
                <Field label={p.name} hint={p.description}>
                  {lab ? (
                    <select value={field.value} onChange={(e) => change(e.target.value)}>
                      <option value="">Choose a sample ref</option>
                      {filtered.map((ref) => (
                        <option key={ref}>{ref}</option>
                      ))}
                    </select>
                  ) : git ||
                    p.type === 'Editable Choice' ||
                    (p.type === 'Extensible Choice' && p.editable) ? (
                    <>
                      <input
                        list={`options-${p.id}`}
                        value={field.value}
                        placeholder={git ? 'Enter or select a sample ref' : undefined}
                        onChange={(e) => change(e.target.value)}
                      />
                      <datalist id={`options-${p.id}`}>
                        {filtered.map((o, i) => (
                          <option key={i} value={o} />
                        ))}
                      </datalist>
                    </>
                  ) : multipleChoice(p) ? (
                    <select
                      multiple
                      value={field.value.split(p.multiSelectDelimiter || ',')}
                      onChange={(e) =>
                        change(
                          Array.from(e.target.selectedOptions, (o) => o.value).join(
                            p.multiSelectDelimiter || ',',
                          ),
                        )
                      }
                    >
                      {filtered.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  ) : isChoice(p.type) && !p.globalList && !scripted ? (
                    <select
                      value={filtered.includes(field.value) ? field.value : ''}
                      onChange={(e) => change(e.target.value)}
                    >
                      {!filtered.includes(field.value) && (
                        <option value="" disabled>
                          {filtered.length ? 'Choose a match' : 'No matches'}
                        </option>
                      )}
                      {filtered.map((o, i) => (
                        <option key={i}>{o}</option>
                      ))}
                    </select>
                  ) : p.type === 'Boolean' ? (
                    <input
                      type="checkbox"
                      checked={field.value === 'true'}
                      onChange={(e) => change(String(e.target.checked))}
                    />
                  ) : p.type === 'Multi-line String' ? (
                    <textarea value={field.value} onChange={(e) => change(e.target.value)} />
                  ) : ['File', 'Stashed File', 'Base64 File'].includes(p.type) ? (
                    <input type="file" onChange={(e) => change(e.target.files?.[0]?.name || '')} />
                  ) : (
                    <input
                      type={['Password', 'Non-Stored Password'].includes(p.type) ? 'password' : 'text'}
                      value={field.value}
                      onChange={(e) => change(e.target.value)}
                    />
                  )}
                </Field>
                {hint && <p className="muted">{hint}</p>}
                {field.notes.map((note, i) => (
                  <p key={i} className="muted">
                    {note}
                  </p>
                ))}
                {result && <Notices messages={field.errors} />}
              </div>
            );
          })}
        </div>
        <aside className="preview-output">
          <h3>Simulated build values</h3>
          <pre>{JSON.stringify(payload, null, 2)}</pre>
          {hidden.length > 0 && (
            <>
              <h3>Hidden inputs</h3>
              <div className="hidden-list">
                {hidden.map((p) => (
                  <code key={p.id}>{p.name}</code>
                ))}
              </div>
              {!studioRules && (
                <p>Jenkins may keep the field label or submit an empty value for a hidden input.</p>
              )}
            </>
          )}
          {studioOnly.length > 0 && (
            <div className="preview-rules">
              <label className="checkline">
                <input
                  type="checkbox"
                  checked={studioRules}
                  onChange={(e) => {
                    setStudioRules(e.target.checked);
                    setResult(false);
                  }}
                />
                Include Studio-only conditions
              </label>
              <ul>
                {studioOnly.map(({ id, name, actions }) => (
                  <li key={id}>
                    <code>{name}</code> · {actions.join(', ')}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result && (
            <p role="status">
              {visible.some((p) => fields.get(p.id)!.errors.length)
                ? 'Some inputs failed validation.'
                : 'Preview inputs passed local validation.'}
            </p>
          )}
          <p>Simulating checks the form locally. Build steps run in Jenkins after job creation.</p>
        </aside>
      </div>
      <div className="dialog-footer preview-actions">
        {job && (
          <button className="button secondary" onClick={job.back}>
            <ArrowLeft size={15} /> Back to job
          </button>
        )}
        <button
          className="button secondary"
          onClick={() => {
            setQueries({});
            setInputs({});
            setResult(false);
            setReset(reset + 1);
          }}
        >
          <RotateCcw size={15} /> Reset
        </button>
        <button className="button primary" onClick={() => setResult(true)}>
          <Play size={15} /> Simulate build
        </button>
      </div>
    </>
  );
}

function Browser({
  profile,
  pick,
  foldersOnly = false,
}: {
  profile: number;
  pick: (path: string) => void;
  foldersOnly?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [folder, setFolder] = useState(''),
    [items, setItems] = useState<Item[]>([]),
    [status, setStatus] = useState('');
  useEffect(() => {
    setFolder('');
  }, [profile]);
  useEffect(() => {
    let active = true;
    setSearch('');
    setItems([]);
    setStatus('Loading Jenkins items…');
    api<Item[]>(`/jenkins/jobs?profile=${profile}&path=${encodeURIComponent(folder)}`)
      .then((value) => {
        if (active) {
          setItems(value);
          setStatus(value.length ? '' : 'This folder is empty.');
        }
      })
      .catch((error) => {
        if (active) setStatus(error.message);
      });
    return () => {
      active = false;
    };
  }, [profile, folder]);
  const matches = items.filter(
    (item) =>
      (!foldersOnly || item.regularFolder) && item.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="job-browser">
      <div className="job-location">
        <button
          className="icon-button"
          aria-label="Parent folder"
          disabled={!folder}
          onClick={() => setFolder(folder.split('/').slice(0, -1).join('/'))}
        >
          <ArrowLeft size={16} />
        </button>
        <code>/{folder}</code>
        {foldersOnly && (
          <button className="button secondary small" onClick={() => pick(folder)}>
            Use folder
          </button>
        )}
      </div>
      {status && <p className="muted">{status}</p>}
      {!status && (
        <div className="search">
          <input
            type="search"
            aria-label="Search this folder"
            placeholder="Search this folder"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <small>{matches.length}</small>
        </div>
      )}
      {!status && !matches.length && <p className="muted">No matches in this folder.</p>}
      {matches.map((item) => (
        <button
          key={item.path}
          className="job-item"
          onClick={() => (item.folder ? setFolder(item.path) : pick(item.path))}
        >
          {item.folder ? <Folder size={16} /> : <GitBranch size={16} />} {item.name}
          {item.folder && <ArrowRight size={14} />}
        </button>
      ))}
    </div>
  );
}

function loadJobDesign(profile: number, path: string) {
  return api<Workspace & { warnings: string[] }>(
    `/jenkins/import?profile=${profile}&path=${encodeURIComponent(path)}`,
  );
}

export function ExistingJobPicker({
  profiles,
  selected,
  load,
  close,
}: {
  profiles: Profile[];
  selected: number;
  load: (workspace: Workspace, path: string, alerts: string[], profile: number) => void;
  close: () => void;
}) {
  const [profile, setProfile] = useState(selected);
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function openJob() {
    const target = path.trim();
    setBusy(true);
    setMessage('');
    try {
      const design = await loadJobDesign(profile, target);
      if (active.current) load(design, target, design.warnings, profile);
    } catch (error) {
      if (active.current) setMessage((error as Error).message);
    } finally {
      if (active.current) setBusy(false);
    }
  }

  return (
    <>
      <div className="dialog-content">
        <p>
          Loading a job replaces the current design in Studio. Jenkins is updated when you review and save
          your changes.
        </p>
        <Field label="Connection profile">
          <select
            value={profile}
            disabled={busy}
            onChange={(e) => {
              setProfile(Number(e.target.value));
              setPath('');
              setMessage('');
            }}
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Browser
          key={profile}
          profile={profile}
          pick={(value) => {
            if (!busy) {
              setPath(value);
              setMessage('');
            }
          }}
        />
        <Field label="Job path" hint="Choose a job above or enter its full path.">
          <input
            className="mono"
            value={path}
            disabled={busy}
            placeholder="team/releases/build"
            onChange={(e) => setPath(e.target.value)}
          />
        </Field>
        <Notices messages={message ? [message] : []} />
      </div>
      <div className="dialog-footer">
        <button className="button secondary" onClick={close}>
          Cancel
        </button>
        <button
          className="button primary"
          disabled={busy || !path.trim() || path.trim().endsWith('/')}
          onClick={openJob}
        >
          {busy ? 'Loading…' : 'Load job to edit'}
        </button>
      </div>
    </>
  );
}

export function Connections({
  profiles,
  reload,
  selected,
  select,
  importJob,
  close,
}: {
  profiles: Profile[];
  reload: () => Promise<void>;
  selected: number;
  select: (id: number) => void;
  importJob: (workspace: Workspace, path: string, alerts: string[]) => void;
  close: () => void;
}) {
  const [newProfile, setNewProfile] = useState(profiles.length === 0),
    [messages, setMessages] = useState<string[]>([]),
    [state, setState] = useState<Inventory>(),
    [testing, setTesting] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const value = Object.fromEntries(new FormData(event.currentTarget));
      const { id } = await api<{ id: number }>('/profiles', 'POST', value);
      await reload();
      select(id);
      setState(undefined);
      setNewProfile(false);
      setMessages([]);
    } catch (error) {
      setMessages([(error as Error).message]);
    }
  }
  return (
    <>
      <div className="dialog-content">
        <div className="inline-controls">
          <Field label="Connection profile">
            <select
              disabled={testing}
              value={selected}
              onChange={(e) => {
                select(Number(e.target.value));
                setState(undefined);
              }}
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <button className="button secondary" disabled={testing} onClick={() => setNewProfile(!newProfile)}>
            {newProfile ? 'Cancel profile' : 'Add profile'}
          </button>
          {profiles.length > 0 && (
            <button
              className="button secondary"
              onClick={async () => {
                try {
                  setTesting(true);
                  const connection = await api<Inventory>(`/jenkins/inventory?profile=${selected}`);
                  setState(connection);
                  setMessages([]);
                } catch (error) {
                  setMessages([(error as Error).message]);
                  setState(undefined);
                } finally {
                  setTesting(false);
                }
              }}
              disabled={testing || newProfile}
            >
              {testing ? 'Checking…' : 'Test connection'}
            </button>
          )}
        </div>
        {state && <PluginList data={state} key={selected} />}
        {newProfile && (
          <form onSubmit={save} className="profile-form">
            <Field label="Profile name">
              <input name="name" required />
            </Field>
            <Field label="Jenkins URL">
              <input name="url" type="url" required placeholder="http://localhost:8080" />
            </Field>
            <Field label="Username">
              <input name="username" required />
            </Field>
            <Field label="API token">
              <input name="token" type="password" autoComplete="new-password" required />
            </Field>
            <button className="button primary" type="submit">
              Save profile
            </button>
          </form>
        )}
        <Notices messages={messages} />
        {profiles.length > 0 && (
          <>
            <h3 className="browser-title">Import parameters from a job</h3>
            <Browser
              profile={selected}
              pick={async (path) => {
                try {
                  const w = await loadJobDesign(selected, path);
                  importJob(w, path, w.warnings);
                  close();
                } catch (error) {
                  setMessages([(error as Error).message]);
                }
              }}
            />
          </>
        )}
      </div>
    </>
  );
}

type JobPayload = Workspace & {
  profile: number;
  path: string;
  kind: string;
  template: string;
  create_folders: boolean;
  revision?: string;
  confirmed?: boolean;
};

type FolderIds = { credentials: { id: string; folder: string }[]; unavailable: string[] };
function CredentialSelection({
  fields,
  folder,
  profile,
  choose,
}: {
  fields: Parameter[];
  folder: string;
  profile: number;
  choose: (id: string, value: string) => void;
}) {
  const [result, setResult] = useState<FolderIds>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  async function loadIds() {
    setLoading(true);
    setError('');
    setResult(undefined);
    try {
      setResult(
        await api<FolderIds>(
          '/jenkins/folder-credentials?profile=' + profile + '&folder=' + encodeURIComponent(folder),
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  return (
    <section className="plugin-panel">
      <h3>Jenkins folder credentials</h3>
      <p>
        {folder
          ? 'IDs from ' + folder + ' and its parent folders. Jenkins checks type and access when used.'
          : 'Choose a destination folder to list IDs, or enter an ID manually.'}
      </p>
      {folder && (
        <button className="text-button" disabled={loading} onClick={loadIds}>
          {loading ? 'Loading IDs…' : result ? 'Refresh folder IDs' : 'Load folder IDs'}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {result && result.unavailable.length > 0 && (
        <p role="status">Missing folder or no permission to list IDs in {result.unavailable.join(', ')}.</p>
      )}
      {result && !result.credentials.length && (
        <p>No folder IDs visible. You can still enter an ID manually.</p>
      )}
      {fields.map((p) => {
        const id = p.type === 'Credentials' ? p.default : p.gitCredentials || '';
        return (
          <div key={p.id} className="folder-id">
            {result && result.credentials.length > 0 && (
              <Field label={p.name + ' · folder IDs'}>
                <select
                  value={result.credentials.some((c) => c.id === id) ? id : ''}
                  onChange={(e) => choose(p.id, e.target.value)}
                >
                  <option value="">Choose an ID</option>
                  {result.credentials.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id} · {c.folder}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field
              label={p.name + (p.type === 'Credentials' ? ' · default credential ID' : ' · credential ID')}
              hint={
                p.type === 'Credentials'
                  ? 'Build users can change this default. Enter only the Jenkins ID.'
                  : 'Enter only the Jenkins ID. Leave blank for anonymous access.'
              }
            >
              <input autoComplete="off" value={id} onChange={(e) => choose(p.id, e.target.value)} />
            </Field>
          </div>
        );
      })}
    </section>
  );
}

export function Wizard({
  workspace,
  profiles,
  selected,
  importedPath,
  mode,
  fixedTarget = false,
  onCreated,
  close,
}: {
  workspace: Workspace;
  profiles: Profile[];
  selected: number;
  importedPath: string;
  mode: 'create' | 'update';
  fixedTarget?: boolean;
  onCreated: (path: string, url: string, profile: number) => void;
  close: () => void;
}) {
  const checkout = workspace.parameters.find((p) => p.type === 'Git Parameter' && p.gitUrl);
  const title = workspace.title.trim();
  const defaultJobName =
    /["?*/\\%!@#$^&|<>[\]:;\p{Cc}]/u.test(title) || title === '.' || title === '..' ? '' : title;
  const [profile, setProfile] = useState(selected),
    [path, setPath] = useState(mode === 'update' ? importedPath : defaultJobName),
    [kind, setKind] = useState(checkout ? 'Freestyle' : 'Pipeline');
  const [template, setTemplate] = useState(''),
    [folders, setFolders] = useState(false),
    [browse, setBrowse] = useState(''),
    [step, setStep] = useState(1);
  const [confirmed, setConfirmed] = useState(false),
    [showPreview, setShowPreview] = useState(false),
    [diff, setDiff] = useState(''),
    [rev, setRev] = useState(''),
    [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(''),
    [messages, setMessages] = useState<string[]>([]),
    [backupList, setBackupList] = useState<{ id: number; created: string }[]>([]),
    [backupId, setBackupId] = useState('');
  const folder = path.split('/').slice(0, -1).join('/');
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const parameters = workspace.parameters.map((p) =>
    overrides[p.id] === undefined
      ? p
      : p.type === 'Credentials'
        ? { ...p, default: overrides[p.id] }
        : { ...p, gitCredentials: overrides[p.id] },
  );
  const credentialFields = parameters.filter(
    (p) =>
      p.type === 'Credentials' ||
      [
        'List Git Branches',
        'REST List Parameter',
        'REST Multi List',
        'List Subversion Tags',
        'Artifact Repository',
        'Artifactory Folders',
        'Artifactory Helm',
        'Artifactory Repositories',
        'Artifactory Helm Packages',
      ].includes(p.type) ||
      (mode === 'create' && p.type === 'Git Parameter' && p.gitUrl),
  );
  const body: JobPayload = {
    ...workspace,
    parameters,
    path,
    profile,
    kind,
    template,
    create_folders: folders,
    confirmed,
    revision: rev,
  };
  const [report, setReport] = useState<Report>();
  const validateJob = async () => {
    setBusy(true);
    setMessages([]);
    setStatus('');
    try {
      if (mode === 'create') {
        const result = await api<{ warnings: string[]; compatibility: Report }>(
          '/jenkins/review',
          'POST',
          body,
        );
        setReport(result.compatibility);
        setMessages(result.warnings);
      } else {
        const result = await api<{
          diff: string;
          revision: string;
          warnings: string[];
          compatibility: Report;
        }>('/jenkins/diff', 'POST', body);
        setReport(result.compatibility);
        setDiff(result.diff);
        setRev(result.revision);
        setMessages(result.warnings);
        setBackupList(await api(`/jenkins/backups?profile=${profile}&path=${encodeURIComponent(path)}`));
      }
      setStep(2);
    } catch (error) {
      setMessages([(error as Error).message]);
    } finally {
      setBusy(false);
    }
  };
  const submit = async (rollback = false) => {
    setBusy(true);
    setMessages([]);
    try {
      if (mode === 'create') {
        const job = await api<{ url: string }>('/jenkins/create', 'POST', body);
        onCreated(path, job.url, profile);
        close();
      } else {
        const result = await api<{ backup: number }>(
          rollback ? `/jenkins/rollback/${backupId}` : '/jenkins/update',
          'POST',
          body,
        );
        setStatus(
          rollback
            ? `Restored backup #${backupId}. Previous configuration saved as #${result.backup}.`
            : `Updated parameters. Previous configuration saved as backup #${result.backup}.`,
        );
        setConfirmed(false);
        setStep(1);
        setBackupId('');
      }
    } catch (error) {
      setMessages([(error as Error).message]);
    } finally {
      setBusy(false);
    }
  };
  if (showPreview) {
    return <Preview workspace={body} job={{ path, kind, template, back: () => setShowPreview(false) }} />;
  }
  return (
    <>
      <div className="dialog-content wizard-content">
        {mode === 'create' && (
          <div className="wizard-steps">
            <span className={step === 1 ? 'on' : ''}>
              <b>1</b> Job details
            </span>
            <ArrowRight size={15} />
            <span className={step === 2 ? 'on' : ''}>
              <b>2</b> Review
            </span>
          </div>
        )}
        {status && <p className="connection-status">{status}</p>}
        {step === 1 ? (
          <>
            <Field label="Connection">
              <select
                value={profile}
                disabled={busy || fixedTarget}
                onChange={(e) => {
                  setOverrides({});
                  setProfile(Number(e.target.value));
                  setTemplate('');
                  setBrowse('');
                  if (mode === 'update') setPath('');
                }}
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            {mode === 'create' && (
              <Field label="Job type">
                <div className="job-type">
                  {['Pipeline', 'Freestyle'].map((t) => (
                    <button
                      key={t}
                      disabled={!!checkout && t === 'Pipeline'}
                      className={t === kind ? 'chosen' : ''}
                      onClick={() => setKind(t)}
                    >
                      <GitBranch size={17} />
                      {t}
                    </button>
                  ))}
                </div>
              </Field>
            )}
            <div className="inline-controls">
              <Field
                label="Job path"
                hint={
                  fixedTarget
                    ? 'Changes apply to the job loaded in Studio.'
                    : mode === 'create' && defaultJobName
                      ? 'Starts with the design title. Edit the name or browse for a folder.'
                      : 'Separate nested folders with a slash.'
                }
              >
                <input
                  className="mono"
                  value={path}
                  readOnly={fixedTarget}
                  placeholder="team/releases/build"
                  onChange={(e) => {
                    setOverrides({});
                    setPath(e.target.value);
                  }}
                />
              </Field>
              {!fixedTarget && (
                <button
                  className="button secondary"
                  onClick={() => setBrowse(browse === 'path' ? '' : 'path')}
                >
                  Browse {mode === 'create' ? 'folders' : 'jobs'}
                </button>
              )}
            </div>
            {path.trim().endsWith('/') && <p role="alert">Enter a job name after the final slash.</p>}
            {browse === 'path' && (
              <Browser
                profile={profile}
                foldersOnly={mode === 'create'}
                pick={(selectedPath) => {
                  setOverrides({});
                  if (mode === 'create') {
                    const name = path.trim().split('/').at(-1)?.trim() || defaultJobName;
                    setPath(selectedPath ? `${selectedPath}/${name}` : name);
                  } else {
                    setPath(selectedPath);
                  }
                  setBrowse('');
                }}
              />
            )}
            {credentialFields.length > 0 && (
              <CredentialSelection
                key={profile + ':' + folder}
                folder={folder}
                profile={profile}
                fields={credentialFields}
                choose={(id, value) => setOverrides((prev) => ({ ...prev, [id]: value }))}
              />
            )}
            {checkout && (
              <Notices
                messages={[
                  mode === 'create'
                    ? 'Freestyle will check out the selected Git ref from ' + checkout.gitUrl
                    : 'Parameter updates preserve the existing SCM and checkout configuration.',
                ]}
              />
            )}
            {mode === 'create' && (
              <>
                {!checkout && (
                  <div className="inline-controls">
                    <Field label="Existing template (optional)">
                      <input
                        className="mono"
                        placeholder="Path to an existing job of the same type"
                        value={template}
                        onChange={(e) => setTemplate(e.target.value)}
                      />
                    </Field>
                    <button
                      className="button secondary"
                      onClick={() => setBrowse(browse === 'template' ? '' : 'template')}
                    >
                      Browse jobs
                    </button>
                  </div>
                )}
                {browse === 'template' && (
                  <Browser
                    profile={profile}
                    pick={(p) => {
                      setTemplate(p);
                      setBrowse('');
                    }}
                  />
                )}
                <label className="checkline">
                  <input type="checkbox" checked={folders} onChange={(e) => setFolders(e.target.checked)} />{' '}
                  Create missing folders
                </label>
                <Notices messages={['New jobs start disabled.']} />
              </>
            )}
          </>
        ) : mode === 'create' ? (
          <div className="review">
            <h3>{path}</h3>
            <p>
              {kind} · {workspace.parameters.length} parameters · Disabled
            </p>
            {template && <p>Template: {template}</p>}
            <ul>
              {workspace.parameters.map((p) => (
                <li key={p.id}>
                  <code>{p.name}</code> <span>{p.type}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <h3>Parameter configuration diff</h3>
            <pre className="diff">{diff || 'No XML changes.'}</pre>
            {backupList.length > 0 && (
              <Field label="Backup to restore">
                <select
                  value={backupId}
                  onChange={(e) => {
                    setBackupId(e.target.value);
                    setConfirmed(false);
                  }}
                >
                  <option value="">Apply parameter update</option>
                  {backupList.map((b) => (
                    <option key={b.id} value={b.id}>
                      #{b.id} · {b.created} UTC
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <label className="checkline">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />{' '}
              {backupId ? 'Restore this complete Jenkins configuration' : 'Apply this XML change to Jenkins'}
            </label>
          </>
        )}
        {step === 2 &&
          !backupId &&
          credentialFields.map((p) => (
            <p key={p.id}>
              {p.name} · Credential ID:{' '}
              <code>{(p.type === 'Credentials' ? p.default : p.gitCredentials) || 'None'}</code>
            </p>
          ))}
        {step === 2 && report && !backupId && <ServerCheck report={report} />}
        <Notices messages={messages} />
      </div>
      <div className="dialog-footer">
        {mode === 'create' && (
          <button className="button secondary" disabled={busy} onClick={() => setShowPreview(true)}>
            <Eye size={16} /> Preview build form
          </button>
        )}
        {step === 1 ? (
          <>
            <button className="button secondary" onClick={close}>
              Cancel
            </button>
            <button
              className="button primary"
              disabled={!path.trim() || path.trim().endsWith('/') || !profiles.length || busy}
              onClick={validateJob}
            >
              {mode === 'create' ? 'Review job' : fixedTarget ? 'Review changes' : 'Generate XML diff'}{' '}
              <ArrowRight size={16} />
            </button>
          </>
        ) : (
          <>
            <button
              className="button secondary"
              onClick={() => {
                setStep(1);
                setBackupId('');
                setConfirmed(false);
                setMessages([]);
              }}
            >
              Back
            </button>
            <button
              className="button primary"
              disabled={busy || (!backupId && !!report?.blocked.length) || (mode === 'update' && !confirmed)}
              onClick={() => submit(Boolean(backupId))}
            >
              {mode === 'create'
                ? 'Create disabled job'
                : backupId
                  ? 'Restore backup'
                  : fixedTarget
                    ? 'Save changes'
                    : 'Back up and update'}
            </button>
          </>
        )}
      </div>
    </>
  );
}

export function Export({
  workspace,
  profile,
  path,
  kind,
}: {
  workspace: Workspace;
  profile: number;
  path: string;
  kind: string;
}) {
  const [files, setFiles] = useState<Record<string, string>>({}),
    [selected, setSelected] = useState('config.xml');
  const [warnings, setWarnings] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    api<Record<string, string> & { warnings: string[] }>('/export', 'POST', {
      ...workspace,
      profile,
      path,
      kind,
    })
      .then(({ warnings, ...files }) => {
        if (active) {
          setFiles(files);
          setWarnings(warnings);
        }
      })
      .catch((error) => {
        if (active) setWarnings([error.message]);
      });
    return () => {
      active = false;
    };
  }, [workspace, profile, path, kind]);
  return (
    <>
      <div className="dialog-content">
        <div className="file-tabs">
          {Object.keys(files).map((file) => (
            <button
              key={file}
              className={`button ${selected === file ? 'primary' : 'secondary'}`}
              onClick={() => setSelected(file)}
            >
              {file}
            </button>
          ))}
        </div>
        <Notices messages={warnings} />
        {files[selected] && <pre className="diff">{files[selected]}</pre>}
      </div>
      <div className="dialog-footer">
        <button
          disabled={!files[selected]}
          className="button primary"
          onClick={() => {
            const url = URL.createObjectURL(new Blob([files[selected]], { type: 'text/plain' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = selected;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          <Download size={16} /> Download {selected}
        </button>
      </div>
    </>
  );
}

export function JobLink({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noreferrer">
      Open Jenkins job <ArrowUpRight size={14} />
    </a>
  );
}
