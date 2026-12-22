import { listShortNames, shortNames, releaseTags, gitTest } from './model';
import {
  Link2,
  Plug,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  CircleHelp,
  Copy,
  Eye,
  GitBranch,
  GripVertical,
  Layers3,
  ListTree,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState, type DragEvent, type ReactNode } from 'react';
import {
  api,
  artifactoryKinds,
  artifactoryReferenceFields,
  artifactoryRefs,
  type ServerType,
  actionLabels,
  actionsFor,
  catalog,
  integrationFields,
  fieldLabels,
  fieldOptions,
  fieldDefaults,
  hasDefault,
  isChoice,
  operators,
  refs,
  supported,
  type Kind,
  type Parameter,
  type Rule,
  type Workspace,
} from './model';

const tiers = [
  ['Core parameters', Object.keys(catalog).slice(0, 6)],
  [
    'Dynamic & plugin parameters',
    Object.keys(catalog)
      .slice(6)
      .filter((k) => !(k in integrationFields)),
  ],
  ['Extended & integration parameters', Object.keys(integrationFields)],
] as const;
export const iconFor = (kind: Kind) => catalog[kind as keyof typeof catalog] || Layers3;

function QuickDefault({ p, update }: { p: Parameter; update: (change: Partial<Parameter>) => void }) {
  const label = `Default for ${p.name || 'unnamed parameter'}`;
  if (p.type === 'Boolean') {
    return (
      <select
        aria-label={label}
        value={p.default || 'false'}
        onChange={(e) => update({ default: e.target.value })}
      >
        <option>false</option>
        <option>true</option>
      </select>
    );
  }
  if (p.type === 'Choice' && p.options.some(Boolean)) {
    return (
      <select
        aria-label={label}
        value={p.default || p.options.find(Boolean)}
        onChange={(e) => {
          const value = e.target.value;
          update({ default: value, options: [value, ...p.options.filter((option) => option !== value)] });
        }}
      >
        {p.options.filter(Boolean).map((option, index) => (
          <option key={index}>{option}</option>
        ))}
      </select>
    );
  }
  if (
    [
      'String',
      'Validating String',
      'Git Parameter',
      'List Git Branches',
      'Label',
      'Editable Choice',
    ].includes(p.type)
  ) {
    return (
      <input
        aria-label={label}
        value={p.default}
        placeholder="Set default value"
        onChange={(e) => update({ default: e.target.value })}
      />
    );
  }
  if (p.type === 'Multi-line String') {
    return (
      <textarea
        aria-label={label}
        rows={2}
        value={p.default}
        placeholder="Set default value"
        onChange={(e) => update({ default: e.target.value })}
      />
    );
  }
  return null;
}

export function Library({
  add,
  profile,
  path,
}: {
  add: (kind: Kind, group?: string, before?: string, plugin?: ServerType) => void;
  profile?: number;
  path: string;
}) {
  const [types, setTypes] = useState<ServerType[]>([]);
  const [status, setStatus] = useState('');
  useEffect(() => {
    let active = true;
    setTypes([]);
    if (profile === undefined) {
      setStatus('Connect to Jenkins to discover installed parameter types');
      return;
    }
    setStatus('Reading Jenkins parameter menu…');
    api<ServerType[]>('/jenkins/types?profile=' + profile + '&path=' + encodeURIComponent(path))
      .then((data) => {
        if (active) {
          setTypes(data);
          setStatus(data.length + ' types detected in Jenkins');
        }
      })
      .catch(() => {
        if (active) setStatus('Built-in library · server menu unavailable');
      });
    return () => {
      active = false;
    };
  }, [profile, path]);
  const [search, setSearch] = useState('');
  return (
    <aside className="library">
      <div className="side-heading">
        <Layers3 size={17} />
        <h2>Parameter library</h2>
      </div>
      <div className="search">
        <Search size={16} />
        <input
          aria-label="Find a parameter type"
          placeholder="Find a parameter type…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {tiers.map(([title, items]) => {
        const filtered = items.filter((item) => item.toLowerCase().includes(search.toLowerCase()));
        return (
          filtered.length > 0 && (
            <section className="library-section" key={title}>
              <h3>{title}</h3>
              {filtered.map((item) => {
                const kind = item as Kind,
                  Icon = iconFor(kind);
                return (
                  <button
                    key={item}
                    className="library-item"
                    onClick={() => add(kind)}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/studio-type', kind);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                  >
                    <Icon size={16} />
                    <span>{item}</span>
                    <Plus className="add-icon" size={14} />
                  </button>
                );
              })}
            </section>
          )
        );
      })}
      <section className="library-section">
        <h3>{status}</h3>
        {types
          .filter((t) => !t.kind && t.label.toLowerCase().includes(search.toLowerCase()))
          .map((t) => (
            <button
              className="library-item"
              key={t.tag}
              draggable
              onDragStart={(e) => e.dataTransfer.setData('application/studio-plugin', JSON.stringify(t))}
              onClick={() => add('Imported XML', undefined, undefined, t)}
            >
              <Plug size={15} />
              {t.label}
              <small>XML</small>
            </button>
          ))}
      </section>
      <div className="library-tip">
        <CircleHelp size={15} />
        <span>Drag a type onto the canvas or click to add it.</span>
      </div>
    </aside>
  );
}

export function Canvas({
  removeField,
  sourceId,
  startLink,
  link,
  edit,
  workspace,
  selected,
  select,
  add,
  move,
  addGroup,
  renameGroup,
  removeGroup,
  view,
  setView,
  preview,
  settings,
  changeDefault,
}: {
  removeField: (p: Parameter) => void;
  sourceId: string;
  startLink: (id: string) => void;
  link: (source: string, target: string) => void;
  edit: (id: string) => void;
  workspace: Workspace;
  selected?: string;
  select: (id: string) => void;
  add: (kind: Kind, group?: string, before?: string, plugin?: ServerType) => void;
  move: (id: string, group?: string, before?: string) => void;
  addGroup: () => void;
  renameGroup: (old: string, value: string) => void;
  removeGroup: (name: string) => void;
  view: 'canvas' | 'dependencies';
  setView: (view: 'canvas' | 'dependencies') => void;
  preview: () => void;
  settings?: ReactNode;
  changeDefault: (id: string, value: Partial<Parameter>) => void;
}) {
  const [query, setQuery] = useState('');
  const [linked, setLinked] = useState(false);
  const term = query.trim().toLowerCase();
  const filtered = linked || !!term;
  const groups = workspace.groups;
  const parameters = workspace.parameters.filter(
    (p) =>
      (!linked || refs(p).length > 0) &&
      [p.name, p.description, p.group, p.type, p.pluginLabel, ...refs(p)].some((label) =>
        label?.toLowerCase().includes(term),
      ),
  );

  function drop(event: DragEvent, group = '', before?: string) {
    event.preventDefault();
    event.stopPropagation();
    const from = event.dataTransfer.getData('application/studio-source');
    if (from) {
      if (before) link(from, before);
      return;
    }
    const plugin = event.dataTransfer.getData('application/studio-plugin');
    if (plugin) {
      try {
        const spec = JSON.parse(plugin);
        if (/^[a-zA-Z][a-zA-Z0-9_.-]*$/.test(spec.tag)) add('Imported XML', group, before, spec);
      } catch {
        return;
      }
      return;
    }
    const kind = event.dataTransfer.getData('application/studio-type') as Kind;
    const id = event.dataTransfer.getData('application/studio-id');
    if (kind in catalog) add(kind, group, before);
    if (id) move(id, group, before);
  }
  const source = workspace.parameters.find((p) => p.id === sourceId);
  return (
    <main className="canvas">
      <div className="canvas-top">
        <div className="tabs" aria-label="Canvas views">
          <button onClick={() => setView('canvas')} className={view === 'canvas' ? 'selected' : ''}>
            <Layers3 size={16} /> Edit form
          </button>
          <button
            onClick={() => setView('dependencies')}
            className={view === 'dependencies' ? 'selected' : ''}
          >
            <GitBranch size={16} /> Dependencies
          </button>
          <button onClick={preview}>
            <Eye size={16} /> Preview
          </button>
        </div>
        <button className="button secondary small" onClick={addGroup}>
          <Plus size={15} /> Add group
        </button>
      </div>
      <div className="canvas-body" onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e)}>
        <div className="filter-row">
          <div className="search">
            <Search size={15} />
            <input
              type="search"
              aria-label="Find fields"
              placeholder="Find by name, type, group or dependency"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <label className="checkline">
            <input type="checkbox" checked={linked} onChange={(e) => setLinked(e.target.checked)} />
            Dependent fields
          </label>
          {filtered && (
            <button
              className="text-button"
              onClick={() => {
                setQuery('');
                setLinked(false);
              }}
            >
              Clear
            </button>
          )}
        </div>
        {filtered && !parameters.length && <div className="notice">No fields match these filters.</div>}
        {view === 'canvas' ? (
          <>
            <div className="canvas-heading">
              <div>
                <h2>Build parameters</h2>
              </div>
              <span>
                {parameters.length} {parameters.length === 1 ? 'field' : 'fields'}
              </span>
            </div>
            {source && (
              <div className="link-guide">
                <Link2 size={16} /> Choose a field that depends on <strong>{source.name}</strong>
                <button className="text-button" onClick={() => startLink('')}>
                  Cancel
                </button>
              </div>
            )}
            {[...groups, '']
              .filter((group) => (group && !filtered) || parameters.some((p) => (p.group || '') === group))
              .map((group) => (
                <section
                  className="group"
                  key={group}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => drop(e, group)}
                >
                  <div className="group-title">
                    <ChevronDown size={15} />
                    {group ? (
                      <>
                        <input
                          aria-label="Group name"
                          key={group}
                          defaultValue={group}
                          onBlur={(e) => {
                            renameGroup(group, e.target.value.trim());
                            e.target.value = e.target.value.trim() || group;
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                          }}
                        />
                        <button
                          title="Remove group"
                          aria-label={`Remove ${group} group`}
                          className="icon-button"
                          onClick={() => removeGroup(group)}
                        >
                          <X size={14} />
                        </button>
                      </>
                    ) : (
                      <strong>Ungrouped</strong>
                    )}
                  </div>
                  {parameters
                    .filter((p) => (p.group || '') === group)
                    .map((p) => {
                      const Icon = iconFor(p.type),
                        dependencies = refs(p);
                      const [rule] = p.rules;
                      const visibleWhen =
                        p.rules.length === 1 &&
                        rule.action === 'show' &&
                        rule.tests.length === 1 &&
                        rule.tests[0].op === 'eq' &&
                        supported(p, 'show')
                          ? rule.tests[0]
                          : undefined;
                      return (
                        <div
                          className={`field-card ${p.id === selected ? 'current' : ''} ${source && source.id !== p.id ? 'link-target' : ''}`}
                          key={p.id}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => drop(e, group, p.id)}
                        >
                          <span
                            className="grip"
                            title="Drag to reorder"
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData('application/studio-id', p.id);
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                          >
                            <GripVertical size={17} />
                          </span>
                          <div className="field-main">
                            <button
                              aria-label={`${p.name || 'Unnamed field'} ${p.description || p.type}`}
                              aria-expanded={p.id === selected && !!settings}
                              className="card-select"
                              onClick={() => (source ? link(source.id, p.id) : select(p.id))}
                            >
                              <span className={`type-icon ${p.type === 'Choice' ? 'choice-icon' : ''}`}>
                                <Icon size={18} />
                              </span>
                              <span className="card-label">
                                <strong>{p.name || 'Unnamed field'}</strong>
                                <span>{p.pluginLabel || p.type}</span>
                              </span>
                              <ChevronDown size={15} className="settings-chevron" />
                            </button>
                            <div className="quick-default">
                              <QuickDefault p={p} update={(change) => changeDefault(p.id, change)} />
                            </div>
                            {p.description && <p className="field-description">{p.description}</p>}
                          </div>
                          <div className="card-badges">
                            {dependencies.length > 0 && (
                              <button
                                className="badge rule-badge"
                                onClick={() => edit(p.id)}
                                title={
                                  visibleWhen
                                    ? `Shown when ${visibleWhen.field} = ${visibleWhen.value}`
                                    : 'Edit conditions'
                                }
                              >
                                <GitBranch size={12} />{' '}
                                {visibleWhen ? `Shown for ${visibleWhen.value}` : dependencies.join(', ')}
                              </button>
                            )}
                          </div>
                          <button
                            className="link-handle"
                            title="Drag to another field or click to connect"
                            aria-label={'Connect ' + p.name}
                            draggable
                            onClick={() => startLink(sourceId === p.id ? '' : p.id)}
                            onDragStart={(e) => {
                              e.dataTransfer.setData('application/studio-source', p.id);
                              e.dataTransfer.effectAllowed = 'link';
                              startLink(p.id);
                            }}
                            onDragEnd={() => startLink('')}
                          >
                            <Link2 size={17} />
                          </button>
                          <button
                            className="icon-button danger"
                            title={'Delete ' + p.name}
                            aria-label={'Delete ' + p.name + ' from canvas'}
                            onClick={() => removeField(p)}
                          >
                            <Trash2 size={16} />
                          </button>
                          {p.id === selected && settings && <div className="inline-settings">{settings}</div>}
                        </div>
                      );
                    })}
                  {!parameters.some((p) => (p.group || '') === group) && (
                    <p className="empty-group">Drop a field into this group.</p>
                  )}
                </section>
              ))}
            <div
              className="dropzone"
              role="button"
              tabIndex={0}
              onClick={() => add('String')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  add('String');
                }
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => drop(e)}
            >
              <Plus size={18} /> Drop a parameter here
            </div>
          </>
        ) : (
          <>
            <div className="canvas-heading">
              <div>
                <h2>Dependencies</h2>
                <p>Follow the parameters that drive each field.</p>
              </div>
              <ListTree size={21} />
            </div>
            <div className="dependency-list">
              {parameters.flatMap((p) =>
                refs(p).map((source) => (
                  <button className="edge" key={`${p.id}-${source}`} onClick={() => edit(p.id)}>
                    <code>{source}</code>
                    <GitBranch size={16} />
                    <code>{p.name}</code>
                    <span>
                      {p.rules
                        .filter((r) => r.tests.some((t) => t.field === source))
                        .map((r) => actionLabels[r.action])
                        .join(', ')}
                    </span>
                  </button>
                )),
              )}
              {!parameters.some((p) => refs(p).length) && <p>No dependencies yet.</p>}
            </div>
          </>
        )}
      </div>
    </main>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="form-field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

function Levels({ p, update }: { p: Parameter; update: (data: Partial<Parameter>) => void }) {
  const { variables = [], labels = [], rows = [] } = p;
  const replaceAt = <T,>(items: T[], index: number, value: T) =>
    items.map((item, i) => (i === index ? value : item));
  const omit = <T,>(items: T[], index: number) => items.filter((_, i) => i !== index);
  return (
    <>
      <p className="muted">
        Each column is a dropdown. Add one row per allowed path. The first path is selected by default.
      </p>
      <div className="level-grid">
        <table>
          <thead>
            <tr>
              {variables.map((v, i) => (
                <th key={i}>
                  <input
                    aria-label={'Level ' + (i + 1) + ' label'}
                    placeholder="Label"
                    value={labels[i]}
                    onChange={(e) => update({ labels: replaceAt(labels, i, e.target.value) })}
                  />
                  <input
                    aria-label={'Level ' + (i + 1) + ' variable'}
                    placeholder="VARIABLE"
                    className="mono"
                    value={v}
                    onChange={(e) => update({ variables: replaceAt(variables, i, e.target.value) })}
                  />
                  {variables.length > 1 && (
                    <button
                      className="text-button"
                      onClick={() =>
                        update({
                          variables: omit(variables, i),
                          labels: omit(labels, i),
                          rows: rows.map((r) => omit(r, i)),
                        })
                      }
                    >
                      Remove level
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((value, j) => (
                  <td key={j}>
                    <input
                      aria-label={'Path ' + (i + 1) + ' level ' + (j + 1)}
                      value={value}
                      onChange={(e) =>
                        update({ rows: replaceAt(rows, i, replaceAt(row, j, e.target.value)) })
                      }
                    />
                  </td>
                ))}
                <td>
                  <button
                    className="icon-button"
                    aria-label={'Remove path ' + (i + 1)}
                    disabled={rows.length === 1}
                    onClick={() => update({ rows: omit(rows, i) })}
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <button className="text-button" onClick={() => update({ rows: [...rows, variables.map(() => '')] })}>
          + Add path
        </button>
        <button
          className="text-button"
          disabled={variables.length >= 32}
          onClick={() =>
            update({
              variables: [...variables, 'LEVEL_' + (variables.length + 1)],
              labels: [...labels, 'Level ' + (variables.length + 1)],
              rows: rows.map((r) => [...r, '']),
            })
          }
        >
          + Add level
        </button>
      </div>
    </>
  );
}
function ArtifactoryLookup({ parameter }: { parameter: Parameter }) {
  const [samples, setSamples] = useState<Record<string, string>>({});
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    url: string; count: number; choices: { value: string; label: string }[];
  }>();
  const references = [...new Set(artifactoryRefs(parameter))];
  async function testLookup() {
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      setResult(await api('/artifactory/lookup', 'POST', { parameter, samples, username, password }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Artifactory lookup failed');
    } finally {
      setPassword('');
      setBusy(false);
    }
  }
  return (
    <details className="advanced">
      <summary>Test lookup</summary>
      <p>Studio makes a read-only request. Jenkins uses its credential when the build form opens.</p>
      {references.map((name) => (
        <Field key={name} label={'Test value for ' + name}>
          <input value={samples[name] || ''} onChange={(e) => setSamples({ ...samples, [name]: e.target.value })} />
        </Field>
      ))}
      <Field label="Artifactory test username" hint="Optional for a public repository. Test credentials are not saved.">
        <input value={username} autoComplete="off" onChange={(e) => setUsername(e.target.value)} />
      </Field>
      <Field label="Artifactory test password or token">
        <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <button type="button" className="button secondary full" disabled={busy} onClick={testLookup}>
        {busy ? 'Checking Artifactory…' : 'Run lookup'}
      </button>
      {error && <p role="alert" style={{ overflowWrap: 'anywhere' }}>{error}</p>}
      {result && (
        <div role="status">
          <p style={{ overflowWrap: 'anywhere' }}>{result.url}</p>
          <p>{result.count} {result.count === 1 ? 'result' : 'results'}{result.count > result.choices.length ? ' (first 20 shown)' : ''}</p>
          <ul>
            {result.choices.map(({ value, label }) => <li key={value}>{label}</li>)}
          </ul>
        </div>
      )}
    </details>
  );
}

export function Inspector({
  p,
  workspace,
  update,
  clone,
  remove,
  shift,
  editRules,
}: {
  p?: Parameter;
  workspace: Workspace;
  update: (value: Partial<Parameter>) => void;
  clone: () => void;
  remove: () => void;
  shift: (delta: number) => void;
  editRules: () => void;
}) {
  const [tab, setTab] = useState<'properties' | 'logic'>('properties');
  if (!p)
    return (
      <aside className="inspector">
        <div className="side-heading">
          <h2>Properties</h2>
        </div>
        <p className="blank-note">Select a parameter to edit its settings.</p>
      </aside>
    );
  const Icon = iconFor(p.type),
    siblings = workspace.parameters.filter((item) => (item.group || '') === (p.group || ''));
  const index = siblings.findIndex((item) => item.id === p.id);
  const artifactory = artifactoryKinds.includes(p.type);
  const sourceParameters = workspace.parameters
    .slice(0, workspace.parameters.findIndex((item) => item.id === p.id))
    .filter((item) => item.name && item.choiceType !== 'PT_MULTI_SELECT' && item.choiceType !== 'PT_CHECKBOX');
  return (
    <aside className="inspector">
      <div className="inspector-title">
        <span className="type-icon">
          <Icon size={20} />
        </span>
        <div>
          <h2>{p.name || 'Unnamed field'}</h2>
          <p>{p.type}</p>
        </div>
      </div>
      <div className="tabs inspector-tabs">
        <button className={tab === 'properties' ? 'selected' : ''} onClick={() => setTab('properties')}>
          Properties
        </button>
        <button className={tab === 'logic' ? 'selected' : ''} onClick={() => setTab('logic')}>
          Conditions <span className="tab-count">{p.rules.length}</span>
        </button>
      </div>
      <div className="inspector-body">
        {tab === 'properties' ? (
          <>
            <Field label="Parameter name">
              <input className="mono" value={p.name} onChange={(e) => update({ name: e.target.value })} />
            </Field>
            <Field label="Description">
              <textarea
                rows={2}
                value={p.description}
                onChange={(e) => update({ description: e.target.value })}
              />
            </Field>
            <Field label="Group">
              <select value={p.group || ''} onChange={(e) => update({ group: e.target.value })}>
                <option value="">Ungrouped</option>
                {workspace.groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </Field>
            {p.type === 'Multiselect Parameter' && <Levels p={p} update={update} />}
            {p.type === 'Non-Stored Password' && (
              <p>Jenkins prompts for a password at build time. No default is stored.</p>
            )}
            {p.type === 'Hidden Parameter' && (
              <p>Jenkins submits the default without displaying a field. Avoid secrets here.</p>
            )}
            {p.type === 'Extended Choice' && (
              <p role="note">
                This plugin is deprecated and has unresolved security issues. Use it only for existing
                installations.
              </p>
            )}
            {p.type === 'Artifactory Folders' && (
              <p role="note">
                Jenkins lists immediate subfolders when the build form opens. Uses Active Choices
                and may require administrator script approval.
              </p>
            )}
            {p.type === 'Artifactory Helm' && (
              <p role="note">
                Jenkins reads the existing Helm index when the build form opens. Uses Active Choices
                and may require administrator script approval.
              </p>
            )}
            {integrationFields[p.type]?.map((key) => {
              if (key === 'repoName' && p.repositoryParameter) return null;
              if (key === 'chartParameter' && p.helmField === 'name') return null;
              if (key === 'helmChart' && (p.helmField === 'name' || p.chartParameter)) return null;
              const value = p[key] ?? fieldDefaults[key] ?? '';
              const label = fieldLabels[key];
              if (artifactoryReferenceFields.some((field) => field === key))
                return (
                  <Field key={key} label={label} hint="Optional. Choose an earlier single-value field.">
                    <select value={String(value)} onChange={(e) => update({ [key]: e.target.value })}>
                      <option value="">None</option>
                      {!!value && !sourceParameters.some((item) => item.name === value) && (
                        <option value={String(value)}>{String(value)} (unavailable)</option>
                      )}
                      {sourceParameters.map((item) => (
                        <option key={item.id} value={item.name}>{item.name}</option>
                      ))}
                    </select>
                  </Field>
                );
              const choices =
                artifactory && key === 'choiceType'
                  ? ['PT_SINGLE_SELECT', 'PT_MULTI_SELECT']
                  : fieldOptions[key];
              const hints: Partial<Record<keyof Parameter, string>> = {
                serverUrl: 'Artifactory base URL, such as https://artifactory.example.com/artifactory.',
                projectKey: 'Optional. Limits the lookup to this project.',
                repoName: 'Full repository key shown in Artifactory, such as x-foo.',
                folderPath: 'Leave empty for the repository root, or enter a path such as releases/helm.',
                helmChart: 'Use the chart name listed under entries in index.yaml.',
                helmIndexPath: 'Leave empty for the Helm repository index, or enter a file path such as releases/index.yaml.',
                gitCredentials: 'Jenkins username and password credential ID. Leave empty for anonymous access.',
              };
              const optionLabels: Record<string, string> = artifactory
                ? { PT_SINGLE_SELECT: 'Single selection', PT_MULTI_SELECT: 'Multiple selection',
                    name: 'Chart names', version: 'Chart versions (chartVersion)',
                    appVersion: 'Application versions (appVersion)', combined: 'Chart and application versions' }
                : {};
              if (typeof value === 'boolean')
                return (
                  <label key={key} className="checkline">
                    <input
                      type="checkbox"
                      checked={value}
                      onChange={(e) => update({ [key]: e.target.checked })}
                    />
                    {label}
                  </label>
                );
              return (
                <Field key={key} label={label} hint={artifactory ? hints[key] : undefined}>
                  {choices ? (
                    <select value={String(value)} onChange={(e) => update({ [key]: e.target.value })}>
                      {choices.map((option) => (
                        <option key={option} value={option}>
                          {optionLabels[option] || option}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={typeof value === 'number' ? 'number' : 'text'}
                      value={String(value)}
                      onChange={(e) =>
                        update({ [key]: typeof value === 'number' ? Number(e.target.value) : e.target.value })
                      }
                    />
                  )}
                </Field>
              );
            })}
            {artifactory && <ArtifactoryLookup key={p.id} parameter={p} />}
            {p.type === 'Run Parameter' && (
              <>
                <Field label="Source job" hint="Full Jenkins path, including any folders.">
                  <input
                    value={p.projectName || ''}
                    placeholder="team/releases/build"
                    onChange={(e) => update({ projectName: e.target.value })}
                  />
                </Field>
                <Field label="Build filter">
                  <select
                    value={p.runFilter || 'ALL'}
                    onChange={(e) => update({ runFilter: e.target.value })}
                  >
                    <option value="ALL">All builds</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="SUCCESSFUL">Successful</option>
                    <option value="STABLE">Stable</option>
                  </select>
                </Field>
              </>
            )}
            {p.type === 'Parameter Separator' && (
              <>
                <Field label="Section title" hint="Drop above the first field in this section.">
                  <input
                    value={p.sectionHeader || ''}
                    onChange={(e) => update({ sectionHeader: e.target.value })}
                  />
                </Field>
                <details className="advanced">
                  <summary>Custom styles in Jenkins</summary>
                  <Field label="Title CSS">
                    <input
                      placeholder="font-weight: bold;"
                      value={p.sectionHeaderStyle || ''}
                      onChange={(e) => update({ sectionHeaderStyle: e.target.value })}
                    />
                  </Field>
                  <Field label="Divider CSS">
                    <input
                      placeholder="border-top: 1px solid gray;"
                      value={p.separatorStyle || ''}
                      onChange={(e) => update({ separatorStyle: e.target.value })}
                    />
                  </Field>
                </details>
              </>
            )}
            {p.type === 'Extensible Choice' && (
              <>
                <Field label="Choice source">
                  <select
                    value={p.globalList ? 'global' : 'local'}
                    onChange={(e) => update({ globalList: e.target.value === 'global', default: '' })}
                  >
                    <option value="local">List for this job</option>
                    <option value="global">Global Jenkins list</option>
                  </select>
                </Field>
                {p.globalList && (
                  <Field label="Global list name" hint="Must already exist in Jenkins.">
                    <input value={p.listName || ''} onChange={(e) => update({ listName: e.target.value })} />
                  </Field>
                )}
                <label className="checkline">
                  <input
                    type="checkbox"
                    checked={!!p.editable}
                    onChange={(e) => update({ editable: e.target.checked })}
                  />
                  Allow custom values
                </label>
                {p.editable && (
                  <label className="checkline">
                    <input
                      type="checkbox"
                      checked={p.editableType === 'Filter'}
                      onChange={(e) => update({ editableType: e.target.checked ? 'Filter' : 'NoFilter' })}
                    />
                    Filter while typing
                  </label>
                )}
              </>
            )}
            {hasDefault(p.type) &&
              ![
                'Parameter Separator',
                'Multiselect Parameter',
                'Run Parameter',
                'File',
                'Stashed File',
                'Base64 File',
                'Password',
                'Imported XML',
              ].includes(p.type) && (
                <Field label="Default value">
                  {p.type === 'Boolean' ? (
                    <select
                      value={p.default || 'false'}
                      onChange={(e) => update({ default: e.target.value })}
                    >
                      <option>false</option>
                      <option>true</option>
                    </select>
                  ) : p.type === 'Choice' ? (
                    <select
                      value={p.default}
                      onChange={(e) => {
                        const value = e.target.value;
                        update({
                          default: value,
                          options: [value, ...p.options.filter((v) => v !== value)],
                        });
                      }}
                    >
                      <option value="">First configured option</option>
                      {p.options.filter(Boolean).map((option, index) => (
                        <option key={index}>{option}</option>
                      ))}
                    </select>
                  ) : (
                    <input value={p.default} onChange={(e) => update({ default: e.target.value })} />
                  )}
                </Field>
              )}
            {isChoice(p.type) && !p.globalList && (
              <Field label="Options" hint="One option per line.">
                <textarea
                  rows={3}
                  className="mono"
                  value={p.options.join('\n')}
                  onChange={(e) =>
                    update({
                      options: e.target.value.split('\n'),
                      ...(p.type === 'Choice' ? { default: e.target.value.split('\n')[0] } : {}),
                    })
                  }
                />
              </Field>
            )}
            {['Choice', 'Active Choices', 'Reactive'].includes(p.type) && (
              <>
                <label className="checkline">
                  <input
                    type="checkbox"
                    checked={!!p.filterable}
                    onChange={(e) => update({ filterable: e.target.checked })}
                  />
                  Enable search in Jenkins
                </label>
                {p.filterable && (
                  <Field
                    label="Start searching after"
                    hint="Minimum characters. Search uses the Active Choices plugin."
                  >
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={p.filterLength ?? 1}
                      onChange={(e) => update({ filterLength: Number(e.target.value) })}
                    />
                  </Field>
                )}
              </>
            )}
            {['Reactive', 'Reactive Reference'].includes(p.type) && (
              <Field label="Referenced parameters" hint="Comma-separated parameter names.">
                <input
                  value={p.refs.join(',')}
                  onChange={(e) => update({ refs: e.target.value.split(',').map((s) => s.trim()) })}
                />
              </Field>
            )}
            {['Reactive', 'Reactive Reference', 'Active Choices'].includes(p.type) && (
              <details>
                <summary>Sandboxed Groovy</summary>
                <Field label="Main script" hint="Optional. Supported visual rules generate the main script.">
                  <textarea
                    className="mono"
                    rows={4}
                    value={p.script || ''}
                    onChange={(e) => update({ script: e.target.value })}
                  />
                </Field>
                <Field label="Fallback script">
                  <textarea
                    className="mono"
                    rows={3}
                    value={p.fallback || ''}
                    onChange={(e) => update({ fallback: e.target.value })}
                  />
                </Field>
              </details>
            )}
            {(p.type === 'Git Parameter' || p.type === 'List Git Branches') && (
              <>
                <Field label="Git selector">
                  <select value={p.gitType || 'PT_TAG'} onChange={(e) => update({ gitType: e.target.value })}>
                    {['PT_TAG', 'PT_BRANCH', 'PT_BRANCH_TAG', 'PT_REVISION', 'PT_PULL_REQUEST']
                      .slice(0, p.type === 'List Git Branches' ? 3 : 5)
                      .map((t) => (
                        <option key={t} value={t}>
                          {
                            {
                              PT_TAG: 'Tags',
                              PT_BRANCH: 'Branches',
                              PT_BRANCH_TAG: 'Branches and tags',
                              PT_REVISION: 'Revisions',
                              PT_PULL_REQUEST: 'Pull requests',
                            }[t]
                          }
                        </option>
                      ))}
                  </select>
                </Field>
                <label className="checkline">
                  <input
                    type="checkbox"
                    checked={p.quickFilter !== false}
                    onChange={(e) => update({ quickFilter: e.target.checked })}
                  />
                  Enable search in Jenkins
                </label>
                {['PT_BRANCH', 'PT_BRANCH_TAG'].includes(p.gitType || '') && (
                  <Field label="Branch names" hint="Short names keep nested paths like feature/demo.">
                    <select
                      value={
                        p.branchFilter === (p.type === 'List Git Branches' ? listShortNames : shortNames)
                          ? 'short'
                          : (p.branchFilter || '.*') === '.*'
                            ? 'full'
                            : 'custom'
                      }
                      onChange={(e) => {
                        const short = e.target.value === 'short';
                        update({
                          branchFilter: short
                            ? p.type === 'List Git Branches'
                              ? listShortNames
                              : shortNames
                            : e.target.value === 'full'
                              ? '.*'
                              : p.type === 'List Git Branches'
                                ? 'refs/heads/(.+)'
                                : 'origin/(.*)',
                          default: short ? p.default.replace(/^origin\//, '') : p.default,
                        });
                      }}
                    >
                      <option value="short">main · short names</option>
                      <option value="full">
                        {p.type === 'List Git Branches'
                          ? 'refs/heads/main · full ref'
                          : 'origin/main · include remote'}
                      </option>
                      <option value="custom">Custom branch pattern</option>
                    </select>
                  </Field>
                )}
                <details className="advanced">
                  <summary>Filters, sorting and list size</summary>
                  {p.gitType !== 'PT_TAG' && (
                    <Field
                      label="Branch filter"
                      hint={
                        p.type === 'List Git Branches'
                          ? 'Regex on refs/heads/branch. Use one capture group to shorten names.'
                          : 'Regex on remote/branch. A single capture group becomes the returned value.'
                      }
                    >
                      <input
                        value={p.branchFilter ?? '.*'}
                        onChange={(e) => update({ branchFilter: e.target.value })}
                      />
                    </Field>
                  )}
                  {['PT_TAG', 'PT_BRANCH_TAG'].includes(p.gitType || 'PT_TAG') && (
                    <Field label="Tag filter" hint="Use * for all tags or v* for version tags.">
                      <input
                        value={p.tagFilter ?? '*'}
                        onChange={(e) => update({ tagFilter: e.target.value })}
                      />
                    </Field>
                  )}
                  {p.gitType === 'PT_BRANCH_TAG' && p.branchFilter && p.branchFilter !== '.*' && (
                    <Field
                      label="Tag naming pattern"
                      hint="Used by new branch and tag conditions. Adjust to your naming convention."
                    >
                      <input
                        value={p.tagPattern ?? releaseTags}
                        onChange={(e) => update({ tagPattern: e.target.value })}
                      />
                    </Field>
                  )}
                  <Field label="Sort order">
                    <select
                      value={p.sortMode || 'DESCENDING_SMART'}
                      onChange={(e) => update({ sortMode: e.target.value })}
                    >
                      <option value="DESCENDING_SMART">Natural · descending</option>
                      <option value="ASCENDING_SMART">Natural · ascending</option>
                      <option value="ASCENDING">A–Z</option>
                      <option value="DESCENDING">Z–A</option>
                      <option value="NONE">Unsorted</option>
                    </select>
                  </Field>
                  <Field label="Visible rows">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={p.listSize ?? 10}
                      onChange={(e) => update({ listSize: Number(e.target.value) })}
                    />
                  </Field>
                </details>
                <Field
                  label={p.type === 'List Git Branches' ? 'Remote URL' : 'Git checkout URL'}
                  hint={
                    p.type === 'List Git Branches'
                      ? 'Required. Lists refs without changing the job checkout.'
                      : 'Optional for new Freestyle jobs. Leave empty to use the job’s existing SCM.'
                  }
                >
                  <input
                    placeholder="https://git.example.com/team/repo.git"
                    value={p.gitUrl || ''}
                    onChange={(e) => update({ gitUrl: e.target.value, repository: '' })}
                  />
                </Field>
                {p.type === 'List Git Branches' && (
                  <Field label="Initial selection">
                    <select
                      value={p.selectedValue || 'DEFAULT'}
                      onChange={(e) => update({ selectedValue: e.target.value })}
                    >
                      <option value="DEFAULT">Default value</option>
                      <option value="TOP">First result</option>
                      <option value="NONE">No selection</option>
                    </select>
                  </Field>
                )}
                {p.gitUrl || p.type === 'List Git Branches' ? (
                  <Field label="Jenkins credentials ID">
                    <input
                      value={p.gitCredentials || ''}
                      onChange={(e) => update({ gitCredentials: e.target.value })}
                    />
                  </Field>
                ) : (
                  <Field
                    label="Repository URL pattern"
                    hint="Matches an SCM already configured on the Jenkins job."
                  >
                    <input
                      value={p.repository || ''}
                      onChange={(e) => update({ repository: e.target.value })}
                    />
                  </Field>
                )}
              </>
            )}
            {p.type === 'Credentials' && (
              <Field label="Credential type class">
                <input
                  value={p.credentialType || ''}
                  onChange={(e) => update({ credentialType: e.target.value })}
                />
              </Field>
            )}
            {p.type === 'Validating String' && (
              <>
                <Field label="Validation regex">
                  <input value={p.regex || ''} onChange={(e) => update({ regex: e.target.value })} />
                </Field>
                <Field label="Error message">
                  <input value={p.message || ''} onChange={(e) => update({ message: e.target.value })} />
                </Field>
              </>
            )}
            {p.type === 'Imported XML' && (
              <Field
                label={p.pluginLabel || 'Plugin XML'}
                hint="Supply the plugin’s Jenkins XML fields. Name and description come from the editor. Custom conditions run in Preview only."
              >
                <textarea
                  rows={7}
                  className="mono"
                  value={p.rawXml}
                  onChange={(e) => update({ rawXml: e.target.value })}
                />
              </Field>
            )}
            <div className="inspector-divider" />
            <button className="button secondary full" onClick={editRules}>
              <GitBranch size={15} /> {p.rules.length ? 'Edit conditions' : 'Add condition'}
            </button>
          </>
        ) : (
          <>
            <div className="logic-heading">
              <h3>Condition rules</h3>
              <p>Use another parameter’s value to change this field.</p>
            </div>
            {p.rules.map((r, i) => (
              <button className="rule-summary" key={i} onClick={editRules}>
                <strong>{actionLabels[r.action]}</strong>
                <span>
                  {r.tests
                    .map(
                      (t) =>
                        `${t.field} ${operators[t.op]} ${['empty', 'present'].includes(t.op) ? '' : t.value}`,
                    )
                    .join(` ${r.join} `)}
                </span>
                <small>{supported(p, r.action) ? 'Jenkins form' : 'Simulation only'}</small>
              </button>
            ))}
            <button className="button secondary full" onClick={editRules}>
              <Plus size={16} /> {p.rules.length ? 'Edit conditions' : 'Add condition'}
            </button>
          </>
        )}
      </div>
      <div className="inspector-footer">
        <button
          className="icon-button"
          disabled={index < 1}
          title="Move up"
          aria-label="Move up"
          onClick={() => shift(-1)}
        >
          <ArrowUp size={17} />
        </button>
        <button
          className="icon-button"
          disabled={index === siblings.length - 1}
          title="Move down"
          aria-label="Move down"
          onClick={() => shift(1)}
        >
          <ArrowDown size={17} />
        </button>
        <i />
        <button
          className="icon-button"
          title="Duplicate parameter"
          aria-label="Duplicate parameter"
          onClick={clone}
        >
          <Copy size={17} />
        </button>
        <button
          className="icon-button danger"
          title="Delete parameter"
          aria-label="Delete parameter"
          onClick={remove}
        >
          <Trash2 size={17} />
        </button>
      </div>
    </aside>
  );
}

export function Conditions({
  draft,
  p,
  parameters,
  apply,
  close,
}: {
  draft?: Rule;
  p: Parameter;
  parameters: Parameter[];
  apply: (rules: Rule[]) => void;
  close: () => void;
}) {
  const sources = parameters.filter((source) => p.id !== source.id);
  const newTest = () => ({ field: sources[0]?.name || '', op: 'eq', value: '' });
  const newRule = (): Rule => ({ action: 'show', join: 'AND', value: '', tests: [newTest()] });
  const [rules, setRules] = useState<Rule[]>(
    draft ? [...p.rules, draft] : p.rules.length ? structuredClone(p.rules) : [newRule()],
  );
  const change = (index: number, value: Partial<Rule>) =>
    setRules(rules.map((rule, i) => (i === index ? { ...rule, ...value } : rule)));
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => {
    if (draft)
      document
        .querySelector('.conditions-content .condition-card:last-of-type')
        ?.scrollIntoView({ block: 'nearest' });
  }, [draft]);
  async function saveRules() {
    try {
      const result = await api<{ errors: string[] }>('/validate', 'POST', {
        parameters: parameters.map((item) => (item.id === p.id ? { ...p, rules } : item)),
      });
      const blocking = result.errors.filter(
        (error) => error.includes('Dependency cycle') || error.startsWith(p.name + ':'),
      );
      if (blocking.length) {
        setErrors(blocking);
        return;
      }
      apply(rules);
    } catch (error) {
      setErrors([(error as Error).message]);
    }
  }
  return (
    <>
      <div className="dialog-content conditions-content">
        <p className="muted">
          Define when <code>{p.name}</code> changes. Rules run in the order shown.
        </p>
        {rules.some((r) => !supported({ ...p, rules }, r.action)) && (
          <div className="notice">
            Simulation only rules affect Preview. Jenkins cannot apply these actions to this field type.
          </div>
        )}
        {rules.some((r) => supported({ ...p, rules }, r.action)) && (
          <p className="rule-note">
            Jenkins will use {isChoice(p.type) ? 'Active Choices Reactive' : 'Reactive Reference'} for{' '}
            {p.name}.
          </p>
        )}
        {rules.map((rule, index) => (
          <section className="condition-card" key={index}>
            <div className="condition-head">
              <GitBranch size={17} />
              <h3>Rule {index + 1}</h3>
              <span
                className={`badge ${supported({ ...p, rules }, rule.action) ? 'green-badge' : 'rule-badge'}`}
              >
                {supported({ ...p, rules }, rule.action) ? 'Jenkins form' : 'Simulation only'}
              </span>
              <button
                className="icon-button danger"
                title="Delete rule"
                aria-label="Delete rule"
                onClick={() => setRules(rules.filter((_, i) => i !== index))}
              >
                <Trash2 size={16} />
              </button>
            </div>
            <div className="condition-label">
              <span>When</span>
              <div className="segment">
                <button
                  className={rule.join === 'AND' ? 'active' : ''}
                  onClick={() => change(index, { join: 'AND' })}
                >
                  All (AND)
                </button>
                <button
                  className={rule.join === 'OR' ? 'active' : ''}
                  onClick={() => change(index, { join: 'OR' })}
                >
                  Any (OR)
                </button>
              </div>
            </div>
            {rule.tests.map((test, testIndex) => {
              const changeTest = (value: Partial<typeof test>) =>
                change(index, {
                  tests: rule.tests.map((t, i) => (i === testIndex ? { ...t, ...value } : t)),
                });
              const source = sources.find((item) => item.name === test.field);
              const presets = source?.type === 'Boolean' ? ['true', 'false'] : source?.options || [];
              return (
                <div key={testIndex}>
                  <div className="condition-row">
                    <select
                      aria-label="Source parameter"
                      value={test.field}
                      onChange={(e) => changeTest({ field: e.target.value, op: 'eq', value: '' })}
                    >
                      <option value="">Choose a field</option>
                      {sources.map((source) => (
                        <option key={source.id}>{source.name}</option>
                      ))}
                    </select>
                    <select
                      aria-label="Comparison"
                      value={test.op}
                      onChange={(e) => changeTest({ op: e.target.value })}
                    >
                      {Object.entries(operators).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label="Compare with"
                      placeholder="Value"
                      value={test.value}
                      disabled={['empty', 'present'].includes(test.op)}
                      onChange={(e) => changeTest({ value: e.target.value })}
                    />
                    <button
                      className="icon-button"
                      aria-label="Remove comparison"
                      disabled={rule.tests.length === 1}
                      onClick={() => change(index, { tests: rule.tests.filter((_, i) => i !== testIndex) })}
                    >
                      <X size={15} />
                    </button>
                  </div>
                  {(source?.type === 'Git Parameter' || source?.type === 'List Git Branches') &&
                    source.gitType === 'PT_BRANCH_TAG' && (
                      <>
                        <div className="suggestions">
                          <button onClick={() => changeTest(gitTest(source, true))}>Branch</button>
                          <button onClick={() => changeTest(gitTest(source, false))}>Tag</button>
                        </div>
                        {source.branchFilter && source.branchFilter !== '.*' && (
                          <p className="muted">
                            Short names use the tag pattern <code>{source.tagPattern || releaseTags}</code>.
                            Other names count as branches.
                          </p>
                        )}
                      </>
                    )}
                  {presets.length > 0 && !['empty', 'present'].includes(test.op) && (
                    <div className="suggestions">
                      {presets.slice(0, 12).map((value, i) => (
                        <button
                          key={i}
                          onClick={() =>
                            changeTest({
                              value: test.op === 'in' && test.value ? test.value + ', ' + value : value,
                            })
                          }
                        >
                          {value}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            <button
              className="text-button"
              onClick={() => change(index, { tests: [...rule.tests, newTest()] })}
            >
              <Plus size={15} /> Add comparison
            </button>
            <div className="condition-then">
              <label htmlFor={`action-${index}`}>Then</label>
              <select
                id={`action-${index}`}
                value={rule.action}
                onChange={(e) => change(index, { action: e.target.value })}
              >
                {actionsFor(p).map((action) => (
                  <option key={action} value={action}>
                    {actionLabels[action]}
                  </option>
                ))}
              </select>
              {!['show', 'hide'].includes(rule.action) && (
                <input
                  aria-label="Action value"
                  placeholder={rule.action === 'options' ? 'Comma-separated options' : 'Enter a value'}
                  value={rule.value}
                  onChange={(e) => change(index, { value: e.target.value })}
                />
              )}
            </div>
          </section>
        ))}
        <button className="button secondary" onClick={() => setRules([...rules, newRule()])}>
          <Plus size={15} /> Add rule
        </button>
      </div>
      {errors.length > 0 && (
        <div role="alert" className="notice">
          {errors.join(' · ')}
        </div>
      )}
      <div className="dialog-footer">
        <button className="button secondary" onClick={close}>
          Cancel
        </button>
        <button className="button primary" onClick={saveRules}>
          Apply conditions
        </button>
      </div>
    </>
  );
}
