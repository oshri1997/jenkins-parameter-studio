import type { Kind } from './model';

export const textParameterKinds = [
  'Git Parameter',
  'List Git Branches',
  'String',
  'Multi-line String',
  'Boolean',
  'Choice',
  'Editable Choice',
  'Password',
  'File',
  'Credentials',
] as const satisfies readonly Kind[];

export type TextParameterKind = (typeof textParameterKinds)[number];
export const isGitParameter = (kind: TextParameterKind | '') =>
  kind === 'Git Parameter' || kind === 'List Git Branches';
export const hasTextOptions = (kind: TextParameterKind | '') =>
  kind === 'Choice' || kind === 'Editable Choice';

const types: [TextParameterKind, RegExp][] = [
  ['List Git Branches', /list git branches|רשימת ענפי גיט/iu],
  ['Editable Choice', /editable choice|בחירה ניתנת לעריכה/iu],
  ['Multi-line String', /multi[ -]?line (?:string|text)|טקסט רב[ -]?שורות/iu],
  ['Git Parameter', /\bgit\b|\brepo(?:sitory)?\b|גיט|ריפו|מאגר קוד/iu],
  ['Choice', /\b(?:choice|dropdown|options)\b|בחירה|אפשרויות/iu],
  ['Boolean', /\b(?:boolean|checkbox)\b|בוליאני|תיבת סימון|כן\/לא/iu],
  ['Password', /\bpassword\b|סיסמ[האת]/iu],
  ['File', /\bfile\b|קובץ/iu],
  ['Credentials', /\bcredentials\b|פרטי הזדהות/iu],
  ['String', /\b(?:string|text)\b|מחרוזת|טקסט/iu],
];

export function parseTextParameter(instruction: string) {
  const urls = instruction.match(/(?:https?|ssh|git):\/\/[^\s<>"'`]+/giu) || [];
  const words = instruction.replace(/(?:https?|ssh|git):\/\/[^\s<>"'`]+/giu, ' ');
  const kind: TextParameterKind | '' =
    types.find(([, pattern]) => pattern.test(words))?.[0] ||
    (urls.some((url) => /\.git[.,;!?)]*$/iu.test(url)) ? 'Git Parameter' : '');
  const name =
    words.match(
      /(?:\b(?:name\s*[:=]\s*|named\s+|called\s+)|בשם\s+|שם\s*[:=]\s*)["'`]?([^\s,:;"'`]+)/iu,
    )?.[1] || '';
  const branches = /\bbranches?\b|ענף|ענפים|בראנצ/iu.test(words);
  const tags = /\btags?\b|תגים|תגיות|תגית|(?:^|\s)תג(?=\s|$)/iu.test(words);
  return {
    kind,
    name: name.replace(/[.!?]+$/, ''),
    repository: urls.length === 1 ? urls[0].replace(/[.,;!?)]*$/, '') : '',
    multipleRepositories: urls.length > 1,
    gitType: tags && !branches ? 'PT_TAG' : branches && !tags ? 'PT_BRANCH' : 'PT_BRANCH_TAG',
    options: words.match(/(?:\boptions|אפשרויות)\s*[:=]\s*([^\r\n;]+)/iu)?.[1]?.trim() || '',
  };
}

export function isRepositoryUrl(value: string) {
  try {
    const url = new URL(value);
    return (
      ['https:', 'http:', 'ssh:', 'git:'].includes(url.protocol) &&
      !!url.hostname &&
      !!url.pathname &&
      url.pathname !== '/' &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (!url.username || url.protocol === 'ssh:') &&
      !/\s/.test(value)
    );
  } catch {
    return false;
  }
}
