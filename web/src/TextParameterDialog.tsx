import { useState, type FormEvent } from 'react';
import { Field } from './Editor';
import { blank, type Parameter, valueList } from './model';
import {
  hasTextOptions,
  isGitParameter,
  isRepositoryUrl,
  parseTextParameter,
  textParameterKinds,
  type TextParameterKind,
} from './textParameter';

type Draft = ReturnType<typeof parseTextParameter> & { credentialId: string };

export function TextParameterDialog({
  names,
  suggestedName,
  add,
  close,
}: {
  names: string[];
  suggestedName: (kind: TextParameterKind) => string;
  add: (parameter: Parameter) => void;
  close: () => void;
}) {
  const [instruction, setInstruction] = useState('');
  const [draft, setDraft] = useState<Draft>();
  const update = (change: Partial<Draft>) => setDraft((value) => value && { ...value, ...change });
  const kind = draft?.kind || '';
  const name = draft?.name.trim() || '';
  const options = valueList(draft?.options || '');
  const git = isGitParameter(kind);
  const optionList = hasTextOptions(kind);
  let issue = '';
  if (draft) {
    if (!kind) issue = 'Choose the parameter type.';
    else if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
      issue =
        'Enter a parameter name using letters, digits or underscores, starting with a letter or underscore.';
    else if (names.includes(name)) issue = 'This parameter name is already in use.';
    else if (git && !isRepositoryUrl(draft.repository.trim())) {
      issue =
        draft.multipleRepositories && !draft.repository.trim()
          ? 'More than one URL was found. Enter the repository URL you want to use.'
          : 'Enter a Git repository URL without passwords, tokens or query parameters.';
    } else if (optionList && !options.length) issue = 'Enter at least one choice.';
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) {
      if (!instruction.trim()) return;
      const parsed = parseTextParameter(instruction);
      setDraft({
        ...parsed,
        name: parsed.name || (parsed.kind ? suggestedName(parsed.kind) : ''),
        credentialId: '',
      });
      return;
    }
    if (!kind || issue) return;
    add({
      ...blank(kind, name),
      ...(git
        ? {
            gitUrl: draft.repository.trim(),
            gitType: draft.gitType,
            gitCredentials: draft.credentialId.trim(),
          }
        : {}),
      ...(optionList ? { options } : {}),
    });
  }

  return (
    <form onSubmit={submit}>
      <div className="dialog-content">
        <Field
          label="Describe a parameter"
          hint="Write in Hebrew or English. Review the fields before adding it."
        >
          <textarea
            dir="auto"
            rows={3}
            maxLength={2000}
            placeholder="Create a Git parameter named GIT_REF with https://git.example.com/team/repo.git"
            value={instruction}
            onChange={(e) => {
              setInstruction(e.target.value);
              setDraft(undefined);
            }}
          />
        </Field>
        {draft && (
          <>
            <Field label="Parameter type">
              <select
                value={kind}
                onChange={(e) => {
                  const next = e.target.value as TextParameterKind;
                  update({
                    kind: next,
                    name: !name || (kind && name === suggestedName(kind)) ? suggestedName(next) : name,
                  });
                }}
              >
                <option value="" disabled>
                  Choose a type
                </option>
                {textParameterKinds.map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </Field>
            <Field label="Parameter name">
              <input className="mono" value={draft.name} onChange={(e) => update({ name: e.target.value })} />
            </Field>
            {git && (
              <>
                <Field label="Git repository URL">
                  <input
                    dir="ltr"
                    value={draft.repository}
                    onChange={(e) => update({ repository: e.target.value })}
                  />
                </Field>
                <Field label="Git selector">
                  <select value={draft.gitType} onChange={(e) => update({ gitType: e.target.value })}>
                    <option value="PT_BRANCH_TAG">Branches and tags</option>
                    <option value="PT_BRANCH">Branches</option>
                    <option value="PT_TAG">Tags</option>
                  </select>
                </Field>
                <Field
                  label="Jenkins credential ID"
                  hint="Optional. For a private repository, enter the ID of an existing Jenkins credential."
                >
                  <input
                    autoComplete="off"
                    value={draft.credentialId}
                    onChange={(e) => update({ credentialId: e.target.value })}
                  />
                </Field>
              </>
            )}
            {optionList && (
              <Field label="Options" hint="Separate options with commas or new lines.">
                <textarea
                  rows={3}
                  value={draft.options}
                  onChange={(e) => update({ options: e.target.value })}
                />
              </Field>
            )}
            {issue && <p role="status">{issue}</p>}
          </>
        )}
      </div>
      <div className="dialog-footer">
        <button type="button" className="button secondary" onClick={close}>
          Cancel
        </button>
        <button type="submit" className="button primary" disabled={!instruction.trim() || Boolean(issue)}>
          {draft ? 'Add parameter' : 'Read instruction'}
        </button>
      </div>
    </form>
  );
}
