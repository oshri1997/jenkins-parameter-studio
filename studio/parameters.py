import re
import uuid
from html import escape
from urllib.parse import urlsplit

from lxml import etree as ET

from . import artifactory, extra

TYPES = {
    **extra.TYPES,
    'String': 'hudson.model.StringParameterDefinition',
    'Multi-line String': 'hudson.model.TextParameterDefinition',
    'Boolean': 'hudson.model.BooleanParameterDefinition',
    'Choice': 'hudson.model.ChoiceParameterDefinition',
    'Password': 'hudson.model.PasswordParameterDefinition',
    'File': 'hudson.model.FileParameterDefinition',
    'Base64 File': 'io.jenkins.plugins.file__parameters.Base64FileParameterDefinition',
    'Stashed File': 'io.jenkins.plugins.file__parameters.StashedFileParameterDefinition',
    'Active Choices': 'org.biouno.unochoice.ChoiceParameter',
    'Reactive': 'org.biouno.unochoice.CascadeChoiceParameter',
    'Reactive Reference': 'org.biouno.unochoice.DynamicReferenceParameter',
    'Git Parameter': 'net.uaznia.lukanus.hudson.plugins.gitparameter.GitParameterDefinition',
    'Credentials': 'com.cloudbees.plugins.credentials.CredentialsParameterDefinition',
    'Validating String': 'hudson.plugins.validating__string__parameter.ValidatingStringParameterDefinition',
    'Editable Choice': 'io.jenkins.plugins.editable__choice.EditableChoiceParameterDefinition',
}
ACTIVE = {'Active Choices', 'Reactive', 'Reactive Reference'}
OPS = {'eq', 'ne', 'contains', 'starts', 'ends', 'empty', 'present', 'in', 'regex', 'gt', 'lt'}
ACTIONS = {'show', 'hide', 'options', 'default', 'info', 'validate'}


def parse(xml):
    try:
        root = ET.fromstring(xml.encode() if isinstance(xml, str) else xml,
                             ET.XMLParser(resolve_entities=False, no_network=True, remove_blank_text=True))
    except (ET.XMLSyntaxError, ValueError) as exc:
        raise ValueError(f'Invalid XML: {exc}') from exc
    if root.getroottree().docinfo.doctype:
        raise ValueError('DOCTYPE is not supported')
    return root


def dump(root):
    return ET.tostring(root, encoding='UTF-8', xml_declaration=True, pretty_print=True).decode()


def val(node, key, default=''):
    return node.findtext(key, default=default) or default


def add(parent, key, value, **attributes):
    node = ET.SubElement(parent, key, **attributes)
    node.text = str(value).lower() if isinstance(value, bool) else str(value)
    return node


def dependencies(p):
    return list(dict.fromkeys([*artifactory.references(p), *[ref for ref in p.get('refs', []) if ref], *[
        test['field'] for rule in p.get('rules', []) for test in rule.get('tests', []) if test.get('field')
    ]]))


def validate(parameters):
    errors = []
    names = set()
    for p in parameters:
        name = p.get('name', '')
        if not isinstance(name, str) or not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', name):
            errors.append(f'{name or "Unnamed parameter"}: use letters, digits and underscores, starting with a letter or underscore')
        if name in names:
            errors.append(f'Duplicate parameter: {name}')
        names.add(name)
        if p.get('type') == 'Imported XML' and p.get('rawXml'):
            try:
                parse(p['rawXml'])
            except ValueError:
                errors.append(f'{name}: invalid plugin XML')
        if p.get('type') not in TYPES and p.get('type') not in artifactory.KINDS and not p.get('rawXml'):
            errors.append(f'{name}: unrecognized type')
        if p.get('type') in artifactory.KINDS:
            errors.extend(f'{name}: {msg}' for msg in artifactory.errors(p))
        if p.get('type') in extra.TYPES:
            errors.extend(f'{name}: {msg}' for msg in extra.errors(p, names))
        if p.get('type') in ('Git Parameter', 'List Git Branches'):
            try:
                re.compile(p.get('branchFilter') or '.*')
            except re.error as exc:
                errors.append(f'{name}: invalid branch filter ({exc})')
        if p.get('type') == 'Validating String' and p.get('regex'):
            try:
                re.compile(p['regex'])
            except re.error as exc:
                errors.append(f'{name}: invalid validation pattern ({exc})')
        for rule in p.get('rules', []):
            if rule.get('action') not in ACTIONS or rule.get('join') not in {'AND', 'OR'} or not rule.get('tests'):
                errors.append(f'{name}: incomplete rule')
            for test in rule.get('tests', []):
                if not test.get('field') or test.get('op') not in OPS:
                    errors.append(f'{name}: incomplete condition')
                if test.get('op') == 'regex':
                    try:
                        re.compile(test.get('value', ''))
                    except re.error as exc:
                        errors.append(f'{name}: invalid condition pattern ({exc})')
    graph = {p['name']: dependencies(p) for p in parameters if p.get('name')}
    visited, active = set(), set()

    def visit(name, path):
        if name in active:
            errors.append('Dependency cycle: ' + ' → '.join([*path, name]))
            return
        if name in visited:
            return
        active.add(name)
        for dependency in graph[name]:
            if dependency not in graph:
                errors.append(f'{name}: unknown dependency {dependency}')
            else:
                visit(dependency, [*path, name])
        active.remove(name)
        visited.add(name)

    for name in graph:
        visit(name, [])
    return errors


def groovy(value):
    return "'" + str(value).replace('\\', '\\\\').replace("'", "\\'").replace('\n', '\\n').replace('\r', '\\r').replace('\t', '\\t') + "'"


def groovy_list(values):
    return '[' + ', '.join(map(groovy, values)) + ']'


def split_values(value):
    return [item.strip() for item in re.split(r'[\n,]', value) if item.strip()]


def expression(test, refs):
    field = f'v{refs.index(test["field"])}'
    value = groovy(test.get('value', ''))
    return {
        'eq': f'{field} == {value}', 'ne': f'{field} != {value}',
        'contains': f'{field}.contains({value})', 'starts': f'{field}.startsWith({value})',
        'ends': f'{field}.endsWith({value})', 'empty': f'{field} == \'\'', 'present': f'{field} != \'\'',
        'in': f'{field} in {groovy_list(split_values(test.get("value", "")))}',
        'regex': f'{field}.matches({value})', 'gt': f'{field} > {value}', 'lt': f'{field} < {value}',
    }[test['op']]


def jenkins_actions(p):
    kind = p['type']
    if kind == 'Reactive Reference' or kind == 'String' and any(r['action'] in {'show', 'hide', 'default', 'info'} for r in p.get('rules', [])):
        return {'show', 'hide', 'default', 'info'}
    if kind in {'Reactive', 'Choice', 'Active Choices'}:
        return {'options', 'default'}
    return set()


def active_script(p, kind):
    refs = dependencies(p) if kind != 'Active Choices' else []
    rules = [r for r in p.get('rules', []) if r['action'] in jenkins_actions(p)]
    if not rules and p.get('script'):
        return p['script'], p.get('fallback') or ("return ''" if kind == 'Reactive Reference' else 'return []')
    options = p.get('options', [])
    default = p.get('default', '')
    fallback = "return ''" if kind == 'Reactive Reference' else f'return {groovy_list(options)}'
    code = [f"def v{i} = getBinding().hasVariable({groovy(name)}) ? (this.{groovy(name)}?.toString() ?: '') : ''" for i, name in enumerate(refs)]
    if kind == 'Reactive Reference':
        input_markup = "<input name='value' class='jenkins-input' type='text' value='"
        visible = not any(rule['action'] == 'show' for rule in rules)
        code += [f'def visible = {str(visible).lower()}', f'def value = {groovy(escape(str(default), quote=True))}', "def info = ''"]
        for rule in rules:
            test = (' && ' if rule['join'] == 'AND' else ' || ').join(expression(t, refs) for t in rule['tests'])
            statement = {'show': 'visible = true', 'hide': 'visible = false',
                         'default': 'value = ' + groovy(escape(rule.get('value', ''), quote=True)),
                         'info': 'info = ' + groovy('<p>' + escape(rule.get('value', '')) + '</p>')}[rule['action']]
            code.append(f'if ({test}) {{ {statement} }}')
        code.append(f"return visible ? {groovy(input_markup)} + value + {groovy(chr(39) + '>')} + info : ''")
    else:
        code += [f'def options = {groovy_list(options)}', f'def selected = {groovy(default)}']
        for rule in rules:
            test = (' && ' if rule['join'] == 'AND' else ' || ').join(expression(t, refs) for t in rule['tests'])
            statement = ('options = ' + groovy_list(split_values(rule.get('value', ''))) if rule['action'] == 'options'
                         else 'selected = ' + groovy(rule.get('value', '')))
            code.append(f'if ({test}) {{ {statement} }}')
        code.append("return options.collect { item -> item == selected ? item + ':selected' : item }")
    return '\n'.join(code), p.get('fallback') or fallback


def definition(p, pipeline=False):
    original_kind = p['type']
    name, description = p['name'], p.get('description', '')
    default, options = p.get('default', ''), p.get('options', [])
    artifactory_picker = original_kind in artifactory.KINDS
    kind = ('Reactive' if artifactory.references(p) else 'Active Choices') if artifactory_picker else original_kind
    if kind in {'Choice', 'Active Choices'} and any(rule['action'] in jenkins_actions(p) for rule in p.get('rules', [])):
        kind = 'Reactive'
    if kind == 'Choice' and p.get('filterable'):
        kind = 'Active Choices'
    if kind == 'String' and jenkins_actions(p):
        kind = 'Reactive Reference'
    if kind == 'File' and pipeline and not p.get('rawXml'):
        kind = 'Stashed File'
    raw = parse(p['rawXml']) if p.get('rawXml') else None
    if kind in extra.TYPES:
        return extra.build(p, raw)
    tag = TYPES.get(kind)
    generated_rules = any(rule['action'] in jenkins_actions(p) for rule in p.get('rules', []))
    if not artifactory_picker and raw is not None and (raw.tag == tag or tag is None):
        original = import_definition(raw)
        editable = ('default', 'options', 'refs', 'script', 'fallback', 'regex', 'message', 'gitType', 'repository', 'credentialType', 'branchFilter', 'tagFilter', 'sortMode', 'quickFilter', 'listSize', 'filterable', 'filterLength')
        changed = {key for key in editable if p.get(key, original.get(key)) != original.get(key)}
        if tag is None or not changed and not generated_rules:
            for key, value in [('name', name), ('description', description)]:
                node = raw.find(key)
                if node is None:
                    if value:
                        add(raw, key, value)
                else:
                    node.text = value
            return raw
    node = ET.Element(tag)
    add(node, 'name', name)
    add(node, 'description', description)
    if kind in {'String', 'Multi-line String', 'Boolean', 'Validating String', 'Credentials'}:
        add(node, 'defaultValue', str(default).lower() == 'true' if kind == 'Boolean' else default)
    if kind == 'Password' and raw is not None and raw.find('defaultValue') is not None:
        node.append(raw.find('defaultValue'))
    if kind == 'Choice':
        choices = add(add(node, 'choices', '', **{'class': 'java.util.Arrays$ArrayList'}), 'a', '', **{'class': 'string-array'})
        ordered_options = [default, *[option for option in options if option != default]] if default in options else options
        for option in ordered_options:
            add(choices, 'string', option)
    if kind == 'Validating String':
        add(node, 'regex', p.get('regex') or '.*')
        add(node, 'failedValidationMessage', p.get('message') or 'Invalid value')
    if kind == 'Credentials':
        add(node, 'credentialType', p.get('credentialType') or 'com.cloudbees.plugins.credentials.common.StandardCredentials')
        add(node, 'required', False)
    if kind == 'Editable Choice':
        choices = ET.SubElement(node, 'choices')
        for option in options:
            add(choices, 'string', option)
        add(node, 'defaultValue', default)
        add(node, 'restrict', False)
    if kind == 'Git Parameter':
        for key, value in {'type': p.get('gitType', 'PT_TAG'), 'defaultValue': default,
                           'branch': '', 'branchFilter': p.get('branchFilter') or '.*',
                           'tagFilter': p.get('tagFilter') or '*', 'sortMode': p.get('sortMode', 'DESCENDING_SMART'),
                           'selectedValue': 'DEFAULT', 'useRepository': p.get('repository', ''),
                           'quickFilterEnabled': p.get('quickFilter', True), 'listSize': p.get('listSize', 10), 'requiredParameter': False}.items():
            add(node, key, value)
    if kind in ACTIVE:
        primary, fallback = (artifactory.script(p), 'return []') if artifactory_picker else active_script(p, kind)
        prior_id = val(raw, 'randomName') if raw is not None else ''
        stable_id = uuid.uuid5(uuid.NAMESPACE_URL, str(p.get('id') or name))
        add(node, 'randomName', prior_id or f'choice-parameter-{stable_id.int % (10**16)}')
        script = add(node, 'script', '', **{'class': 'org.biouno.unochoice.model.GroovyScript'})
        for key, source in [('secureScript', primary), ('secureFallbackScript', fallback)]:
            secure = add(script, key, '')
            add(secure, 'script', source)
            # Approve the exact Artifactory script instead of granting network and
            # credential-access signatures to all scripts in the sandbox.
            add(secure, 'sandbox', not artifactory_picker or key == 'secureFallbackScript')
        choice_type = 'ET_FORMATTED_HTML' if kind == 'Reactive Reference' else 'PT_SINGLE_SELECT'
        add(node, 'choiceType', p.get('choiceType', choice_type) if artifactory_picker else choice_type)
        if kind != 'Active Choices':
            # XStream loads definitions without calling the constructor that initializes this map.
            add(node, 'parameters', '', **{'class': 'linked-hash-map'})
            add(node, 'referencedParameters', ','.join(artifactory.references(p) if artifactory_picker else dependencies(p)))
        if kind == 'Reactive Reference':
            add(node, 'omitValueField', True)
        else:
            add(node, 'filterable', p.get('filterable', False))
            add(node, 'filterLength', p.get('filterLength', 1))
    if not artifactory_picker and raw is not None and raw.tag == tag:
        # Patch only edited fields so plugin-specific settings survive a Studio edit.
        fields = {'name', 'description'}
        mapping = {'default': 'defaultValue', 'options': 'choices', 'refs': 'referencedParameters',
                   'script': 'script', 'fallback': 'script', 'regex': 'regex',
                   'message': 'failedValidationMessage', 'gitType': 'type',
                   'repository': 'useRepository', 'credentialType': 'credentialType',
                   'branchFilter': 'branchFilter', 'tagFilter': 'tagFilter', 'quickFilter': 'quickFilterEnabled',
                   'sortMode': 'sortMode', 'listSize': 'listSize', 'filterable':'filterable', 'filterLength':'filterLength'}
        fields.update(mapping[key] for key in changed)
        if kind == 'Choice' and 'default' in changed:
            fields.add('choices')
        if kind in ACTIVE and (generated_rules or changed & {'options', 'default'}):
            fields.update({'script', 'referencedParameters', 'choiceType', 'omitValueField'})
        for child in list(node):
            if child.tag not in fields:
                continue
            previous = raw.find(child.tag)
            if previous is None:
                if child.text or len(child):
                    raw.append(child)
            elif len(child):
                raw.replace(previous, child)
            else:
                previous.text = child.text
        return raw
    return node


def import_definition(node):
    kind = next((kind for kind, tag in TYPES.items() if tag == node.tag), 'Imported XML')
    if node.tag == extra.CURRENT_TOOL:
        kind = 'Tool Version'
    options = [child.text or '' for child in node.findall('choices//string')]
    if kind == 'Editable Choice' and not options:
        options = val(node, 'choices').splitlines()
    details = extra.read(node, kind)
    if details is None:
        kind, details = 'Imported XML', {}
    if kind in {'Active Choices', 'Reactive'} and val(node, 'script/secureScript/sandbox') == 'false':
        source = artifactory.read(val(node, 'script/secureScript/script'))
        if source is not None:
            kind, details = source['type'], {
                **source, 'choiceType': val(node, 'choiceType', 'PT_SINGLE_SELECT'),
                'script': '', 'fallback': '', 'refs': [],
            }
    return dict(id=uuid.uuid4().hex, type=kind, name=val(node, 'name'), description=val(node, 'description'),
                default='' if kind == 'Password' else val(node, 'defaultValue'), options=options,
                refs=split_values(val(node, 'referencedParameters')), rules=[],
                script=val(node, 'script/secureScript/script'), fallback=val(node, 'script/secureFallbackScript/script'),
                regex=val(node, 'regex'), message=val(node, 'failedValidationMessage'),
                branchFilter=val(node, 'branchFilter', '.*'), tagFilter=val(node, 'tagFilter', '*'),
                sortMode=val(node, 'sortMode', 'DESCENDING_SMART'),
                quickFilter=val(node, 'quickFilterEnabled', 'true') == 'true',
                filterable=val(node, 'filterable') == 'true',
                filterLength=int(val(node, 'filterLength', '1')) if val(node, 'filterLength').isdigit() else 1,
                listSize=int(val(node, 'listSize', '10')) if val(node, 'listSize').isdigit() else 10,
                gitType=val(node, 'type', 'PT_TAG'), repository=val(node, 'useRepository'),
                credentialType=val(node, 'credentialType'), rawXml='' if kind == 'Non-Stored Password' else dump(node)) | details


def import_xml(xml):
    root = parse(xml)
    if root.tag == 'parameterDefinitions':
        definitions = root
    elif root.tag == 'hudson.model.ParametersDefinitionProperty':
        definitions = root.find('parameterDefinitions')
    else:
        definitions = root.find('properties/hudson.model.ParametersDefinitionProperty/parameterDefinitions')
    return [import_definition(node) for node in definitions if isinstance(node.tag, str)] if definitions is not None else []


def section(parameters, pipeline=False):
    errors = validate(parameters)
    if errors:
        raise ValueError('\n'.join(errors))
    prop = ET.Element('hudson.model.ParametersDefinitionProperty')
    definitions = ET.SubElement(prop, 'parameterDefinitions')
    for p in parameters:
        definitions.append(definition(p, pipeline))
    return prop


def update(xml, parameters):
    root = parse(xml)
    if root.tag not in {'flow-definition', 'project'}:
        raise ValueError('Select a Pipeline or Freestyle job')
    properties = root.find('properties')
    if properties is None:
        properties = ET.SubElement(root, 'properties')
    prop = section(parameters, root.tag == 'flow-definition')
    current = properties.find(prop.tag)
    if current is None:
        properties.append(prop)
    else:
        properties.replace(current, prop)
    return dump(root)


def new_config(kind, parameters, template=None):
    tag = 'flow-definition' if kind == 'Pipeline' else 'project'
    if template:
        root = parse(template)
        if root.tag != tag:
            raise ValueError('Template type does not match the selected job type')
    else:
        root = ET.Element(tag)
        if tag == 'flow-definition':
            pipeline = ET.SubElement(root, 'definition', {'class': 'org.jenkinsci.plugins.workflow.cps.CpsFlowDefinition'})
            add(pipeline, 'script', "echo 'Parameter job'")
            add(pipeline, 'sandbox', True)
    disabled = root.find('disabled')
    if disabled is None:
        disabled = ET.SubElement(root, 'disabled')
    disabled.text = 'true'
    return update(dump(root), parameters)


def configure_git(config, parameters, url, credentials):
    remote = urlsplit(url)
    if (remote.scheme not in {'https', 'http', 'ssh', 'git'} or not remote.hostname
            or remote.password is not None or remote.query or remote.fragment
            or remote.username and remote.scheme != 'ssh' or any(c.isspace() for c in url)):
        raise ValueError('Enter an HTTPS, SSH or Git URL without embedded secrets. Use a Jenkins credential ID for authentication.')
    selectors = [p for p in parameters if p['type'] == 'Git Parameter']
    if len(selectors) != 1 or selectors[0].get('gitType') not in {'PT_BRANCH_TAG', 'PT_BRANCH', 'PT_TAG'}:
        raise ValueError('Choose one Git parameter for branches and tags')
    root = parse(config)
    scm = ET.SubElement(root, 'scm', {'class': 'hudson.plugins.git.GitSCM'})
    add(scm, 'configVersion', 2)
    remotes = ET.SubElement(scm, 'userRemoteConfigs')
    repo = ET.SubElement(remotes, 'hudson.plugins.git.UserRemoteConfig')
    add(repo, 'name', 'origin')
    add(repo, 'url', url)
    if credentials:
        add(repo, 'credentialsId', credentials)
    branches = ET.SubElement(scm, 'branches')
    branch = ET.SubElement(branches, 'hudson.plugins.git.BranchSpec')
    add(branch, 'name', '${' + selectors[0]['name'] + '}')
    ET.SubElement(scm, 'extensions')
    return dump(root)


def warnings(xml, parameters):
    warnings = []
    root = parse(xml)
    script = val(root, 'definition/script')
    if re.search(r'\b(?:parameters|properties)\s*[{(]', script) or root.find('definition/scriptPath') is not None:
        warnings.append('This Pipeline may declare parameters in a Jenkinsfile. A subsequent build may overwrite the job configuration.')
    for p in parameters:
        if p.get('type') in artifactory.KINDS:
            warnings.append(f'{p["name"]}: Jenkins may require an administrator to approve the generated Artifactory script.')
        if p.get('type') == 'Git Parameter' and p.get('gitType') == 'PT_BRANCH_TAG' and p.get('branchFilter') != '.*':
            warnings.append(f'{p["name"]}: short names can overlap. Verify tag naming rules against your repository.')
        unsupported = sorted({r['action'] for r in p.get('rules', [])} - jenkins_actions(p))
        if unsupported:
            warnings.append(f'{p["name"]}: simulation only ({", ".join(unsupported)})')
    return warnings


def dsl(name, kind, parameters):
    supported = {'String': 'stringParam', 'Boolean': 'booleanParam', 'Choice': 'choiceParam', 'Multi-line String': 'textParam'}
    lines = [f'{"pipelineJob" if kind == "Pipeline" else "freeStyleJob"}({groovy(name)}) {{', '  disabled(true)', '  parameters {']
    for p in parameters:
        method = supported.get(p['type'])
        if not method or p.get('filterable') or any(r['action'] in jenkins_actions(p) for r in p.get('rules', [])):
            lines.append(f'    // {p["name"]}: use config.xml for this parameter')
            continue
        value = groovy(p.get('default', ''))
        if p['type'] == 'Boolean':
            value = str(str(p.get('default', '')).lower() == 'true').lower()
        if p['type'] == 'Choice':
            value = groovy_list(p.get('options', []))
        lines.append(f'    {method}({groovy(p["name"])}, {value}, {groovy(p.get("description", ""))})')
    lines.extend(['  }', '}'])
    return '\n'.join(lines) + '\n'
