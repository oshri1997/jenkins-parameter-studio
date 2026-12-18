import {
  AlignLeft,
  Columns3,
  GitFork,
  ListTree,
  SeparatorHorizontal,
  History,
  Braces,
  CaseSensitive,
  CircleCheck,
  FileUp,
  GitBranch,
  KeyRound,
  List,
  ListPlus,
  LockKeyhole,
  ScanEye,
  ToggleRight,
  Workflow,
} from 'lucide-react';

export const catalog = {
  String: CaseSensitive,
  'Multi-line String': AlignLeft,
  Boolean: ToggleRight,
  Choice: List,
  Password: LockKeyhole,
  File: FileUp,
  'Active Choices': Braces,
  Reactive: Workflow,
  'Reactive Reference': ScanEye,
  'Git Parameter': GitBranch,
  Credentials: KeyRound,
  'Validating String': CircleCheck,
  'Editable Choice': ListPlus,
  'Base64 File': FileUp,
  'Stashed File': FileUp,
  'Extensible Choice': Columns3,
  'Multiselect Parameter': ListTree,
  'List Git Branches': GitFork,
  'Parameter Separator': SeparatorHorizontal,
  'Run Parameter': History,
} as const;
export type Kind = keyof typeof catalog | 'Imported XML' | 'Stashed File';
export type Test = { field: string; op: string; value: string };
export type Rule = { action: string; join: 'AND' | 'OR'; value: string; tests: Test[] };
export type Parameter = {
  id: string;
  name: string;
  type: Kind;
  description: string;
  default: string;
  options: string[];
  refs: string[];
  rules: Rule[];
  group?: string;
  projectName?: string;
  runFilter?: string;
  sectionHeader?: string;
  sectionHeaderStyle?: string;
  separatorStyle?: string;
  globalList?: boolean;
  listName?: string;
  editable?: boolean;
  editableType?: string;
  selectedValue?: string;
  labels?: string[];
  variables?: string[];
  rows?: string[][];
  gitUrl?: string;
  gitCredentials?: string;
  pluginLabel?: string;
  regex?: string;
  message?: string;
  gitType?: string;
  branchFilter?: string;
  tagFilter?: string;
  sortMode?: string;
  quickFilter?: boolean;
  filterable?: boolean;
  filterLength?: number;
  listSize?: number;
  tagPattern?: string;
  repository?: string;
  credentialType?: string;
  script?: string;
  fallback?: string;
  rawXml?: string;
};
export type Workspace = { title: string; parameters: Parameter[]; groups: string[] };
export type Profile = { id: number; name: string; url: string; username: string };
export type Item = { path: string; name: string; folder: boolean };
export const operators: Record<string, string> = {
  eq: 'equals',
  ne: 'does not equal',
  contains: 'contains',
  starts: 'starts with',
  ends: 'ends with',
  empty: 'is empty',
  present: 'is not empty',
  in: 'is in list',
  regex: 'matches regex',
  gt: 'sorts after',
  lt: 'sorts before',
};
export const actionLabels: Record<string, string> = {
  show: 'Show field',
  hide: 'Hide field',
  options: 'Set options',
  default: 'Set default',
  info: 'Show contextual information',
  validate: 'Validate with regex',
};
const choices = ['Choice', 'Active Choices', 'Reactive', 'Editable Choice', 'Extensible Choice'];
export const isChoice = (kind: Kind) => choices.includes(kind);
export const valueList = (value: string) =>
  value
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
export const refs = (p: Parameter) => [
  ...new Set([...p.refs, ...p.rules.flatMap((r) => r.tests.map((t) => t.field)).filter(Boolean)]),
];
export const supported = (p: Parameter, action: string) => {
  if (
    p.type === 'Reactive Reference' ||
    (p.type === 'String' && ['show', 'hide', 'default', 'info'].includes(action))
  )
    return ['show', 'hide', 'default', 'info'].includes(action);
  return (
    ['Choice', 'Active Choices', 'Reactive'].includes(p.type) && ['options', 'default'].includes(action)
  );
};
export const actionsFor = (p: Parameter) =>
  Object.keys(actionLabels).filter((action) => {
    if (action === 'options') return isChoice(p.type);
    if (action === 'validate')
      return [
        'String',
        'Multi-line String',
        'Password',
        'Validating String',
        'Editable Choice',
        'Reactive Reference',
      ].includes(p.type);
    if (action === 'default')
      return !['File', 'Stashed File', 'Base64 File', 'Password', 'Imported XML'].includes(p.type);
    return true;
  });
export function blank(type: Kind, name: string): Parameter {
  return {
    id: crypto.randomUUID(),
    ...(type === 'Git Parameter' ? { gitType: 'PT_BRANCH_TAG', branchFilter: shortNames } : {}),
    ...(type === 'List Git Branches' ? { gitType: 'PT_BRANCH', branchFilter: listShortNames } : {}),
    ...(type === 'Parameter Separator' ? { sectionHeader: 'Build settings' } : {}),
    ...(type === 'Multiselect Parameter'
      ? {
          labels: ['Environment', 'Region'],
          variables: ['ENV', 'REGION'],
          rows: [
            ['Dev', 'East'],
            ['Dev', 'West'],
            ['Prod', 'South'],
          ],
        }
      : {}),
    name,
    type,
    default: '',
    description: '',
    options: isChoice(type) ? ['Option 1', 'Option 2'] : [],
    refs: [],
    rules: [],
  };
}
export type ServerType = { tag: string; label: string; kind: Kind | null };
export const listShortNames = 'refs/heads/(.*)';
export const shortNames = '[^/]+/(.*)';
export const releaseTags = 'v?[0-9]+[.][0-9]+.*';
export function gitTest(source: Parameter, branch: boolean): Pick<Test, 'op' | 'value'> {
  if ((source.branchFilter || '.*') === '.*') {
    if (source.type === 'List Git Branches')
      return branch
        ? { op: 'starts', value: 'refs/heads/' }
        : { op: 'regex', value: '^(?!refs/heads/).+' };
    return branch ? { op: 'starts', value: 'origin/' } : { op: 'regex', value: '^(?!origin/).+' };
  }
  const pattern = source.tagPattern || releaseTags;
  return { op: 'regex', value: branch ? '^(?!(?:' + pattern + ')$).+' : pattern };
}
export function labRefs(p: Parameter) {
  let list: string[] = [];
  try {
    const branchFilter = new RegExp('^(?:' + (p.branchFilter || '.*') + ')$');
    if (p.gitType !== 'PT_TAG') {
      for (const name of p.type === 'List Git Branches'
        ? ['refs/heads/main', 'refs/heads/feature/demo']
        : ['origin/main', 'origin/feature/demo']) {
        const match = branchFilter.exec(name);
        if (match) list.push(match.length === 2 ? match[1] : match[0]);
      }
    }
    const pattern = (p.tagFilter || '*')
      .split('*')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*');
    if (p.gitType !== 'PT_BRANCH' && matchesRegex(pattern, 'v1.2')) list.push('v1.2');
    const sort = p.sortMode || 'DESCENDING_SMART';
    if (sort !== 'NONE')
      list.sort((a, b) => a.localeCompare(b, 'en', { numeric: sort.includes('SMART') }));
    if (sort.startsWith('DESCENDING')) list.reverse();
  } catch {
    return [];
  }
  return list;
}
export function linkRule(source: Parameter, target: Parameter): Rule {
  const action = ['Choice', 'Reactive', 'Active Choices'].includes(target.type) ? 'options' : 'show';
  const git =
    ['Git Parameter', 'List Git Branches'].includes(source.type) && source.gitType === 'PT_BRANCH_TAG';
  return {
    action,
    join: 'AND',
    value: '',
    tests: [
      {
        field: source.name,
        ...(git
          ? gitTest(source, true)
          : { op: 'eq', value: source.type === 'Boolean' ? 'true' : source.options[0] || '' }),
      },
    ],
  };
}
export function demo(): Workspace {
  const group = 'Build configuration';
  const conditional = (name: string, description: string, value: string): Parameter => ({
    ...blank('String', name),
    description,
    group,
    rules: [
      { action: 'show', join: 'AND', value: '', tests: [{ field: 'BUILD_TYPE', op: 'eq', value }] },
    ],
  });
  return {
    title: 'Release build',
    groups: [group],
    parameters: [
      {
        ...blank('Choice', 'BUILD_TYPE'),
        description: 'Choose the source for this build.',
        default: 'DEV',
        options: ['DEV', 'TAG', 'BRANCH'],
        group,
      },
      conditional('DEV_SERVER', 'Development server hostname or address.', 'DEV'),
      conditional('GIT_TAG', 'Git tag to build, for example v1.2.', 'TAG'),
      conditional('GIT_BRANCH', 'Git branch to build, for example main.', 'BRANCH'),
    ],
  };
}
export async function api<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(`/api${url}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail));
  return data;
}
function testMatches(t: Test, values: Record<string, string>) {
  const a = values[t.field] ?? '',
    b = t.value;
  switch (t.op) {
    case 'eq':
      return a === b;
    case 'ne':
      return a !== b;
    case 'contains':
      return a.includes(b);
    case 'starts':
      return a.startsWith(b);
    case 'ends':
      return a.endsWith(b);
    case 'empty':
      return a === '';
    case 'present':
      return a !== '';
    case 'in':
      return valueList(b).includes(a);
    case 'regex':
      return matchesRegex(b, a);
    case 'gt':
      return a > b;
    case 'lt':
      return a < b;
    default:
      return false;
  }
}
function matchesRegex(pattern: string, value: string) {
  try {
    return new RegExp(`^(?:${pattern})$`).test(value);
  } catch {
    return false;
  }
}
type FieldState = {
  visible: boolean;
  options: string[];
  value: string;
  notes: string[];
  errors: string[];
};
export function simulate(parameters: Parameter[], inputs: Record<string, string>) {
  const values: Record<string, string> = {},
    fields = new Map<string, FieldState>(),
    visiting = new Set<string>();
  const byName = new Map(parameters.map((p) => [p.name, p]));
  function evaluate(p: Parameter) {
    if (fields.has(p.id) || visiting.has(p.id)) return;
    visiting.add(p.id);
    refs(p).forEach((ref) => {
      const source = byName.get(ref);
      if (source) evaluate(source);
    });
    let visible = !p.rules.some((r) => r.action === 'show'),
      options = p.options;
    let defaultValue = p.default || (p.type === 'Boolean' ? 'false' : '');
    const notes: string[] = [],
      patterns = p.type === 'Validating String' && p.regex ? [p.regex] : [];
    for (const r of p.rules) {
      const matches =
        r.join === 'AND'
          ? r.tests.every((t) => testMatches(t, values))
          : r.tests.some((t) => testMatches(t, values));
      if (!matches) continue;
      if (r.action === 'show') visible = true;
      if (r.action === 'hide') visible = false;
      if (r.action === 'options') options = valueList(r.value);
      if (r.action === 'default') defaultValue = r.value;
      if (r.action === 'info') notes.push(r.value);
      if (r.action === 'validate') patterns.push(r.value);
    }
    let value =
      inputs[p.id] ?? (defaultValue || (isChoice(p.type) && !p.globalList ? (options[0] ?? '') : ''));
    if (
      isChoice(p.type) &&
      p.type !== 'Editable Choice' &&
      !p.editable &&
      !p.globalList &&
      !options.includes(value)
    )
      value = options[0] ?? '';
    const errors =
      visible && patterns.some((pattern) => !matchesRegex(pattern, value))
        ? [p.message || 'Value does not match the validation pattern.']
        : [];
    fields.set(p.id, { visible, options, value, notes, errors });
    values[p.name] = visible ? value : '';
    visiting.delete(p.id);
  }
  parameters.forEach(evaluate);
  return fields;
}
