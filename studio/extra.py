"""Native Jenkins parameter definitions with plugin-specific configuration."""
import re
import uuid
from lxml import etree as ET

EXT = 'jp.ikedam.jenkins.plugins.extensible_choice_parameter.'
MULTI = 'de.westemeyer.plugins.multiselect.Multiselect'
ITEM = MULTI + 'DecisionItem'
TYPES = {
    'Extensible Choice': EXT.replace('_', '__') + 'ExtensibleChoiceParameterDefinition',
    'Multiselect Parameter': MULTI + 'ParameterDefinition',
    'Parameter Separator': 'jenkins.plugins.parameter__separator.ParameterSeparatorDefinition',
    'List Git Branches': 'com.syhuang.hudson.plugins.listgitbranchesparameter.ListGitBranchesParameterDefinition',
    'Run Parameter': 'hudson.model.RunParameterDefinition',
}
PROVIDERS = {
    'Extensible Choice': ('extensible-choice-parameter',),
    'Multiselect Parameter': ('multiselect-parameter',),
    'Parameter Separator': ('parameter-separator',),
    'List Git Branches': ('list-git-branches-parameter', 'git-client'),
}
LOCAL = EXT + 'TextareaChoiceListProvider'
GLOBAL = EXT + 'GlobalTextareaChoiceListProvider'


def errors(p, names):
    kind = p['type']
    if kind == 'Run Parameter' and not p.get('projectName', '').strip():
        yield 'Enter the full job path for the build list'
    if kind == 'List Git Branches':
        if not p.get('gitUrl', '').strip():
            yield 'Enter a Git repository URL'
        if p.get('gitType') not in ('PT_BRANCH', 'PT_TAG', 'PT_BRANCH_TAG'):
            yield 'Select branches, tags or both'
    if kind == 'Extensible Choice':
        if p.get('globalList'):
            if not p.get('listName', '').strip():
                yield 'Enter the name of a Jenkins global list'
        elif not any(p.get('options', [])):
            yield 'Add a choice'
    if kind == 'Multiselect Parameter':
        variables, labels, rows = p.get('variables', []), p.get('labels', []), p.get('rows', [])
        if not variables or len(labels) != len(variables) or not all(x.strip() for x in labels):
            yield 'Enter a label for each level'
        for v in variables:
            if not re.fullmatch('[A-Za-z_][A-Za-z0-9_]*', v) or v in names:
                yield f'Invalid or duplicate output variable {v}'
            names.add(v)
        if not rows or any(len(r) != len(variables) or not all(c.strip() for c in r) for r in rows):
            yield 'Fill in every value in the cascading list'
        elif len(set(map(tuple, rows))) != len(rows):
            yield 'Remove duplicate paths'


def read(node, kind):
    if kind == 'Run Parameter':
        return dict(projectName=node.findtext('projectName', ''), runFilter=node.findtext('filter') or 'ALL')
    if kind == 'Parameter Separator':
        return {key: node.findtext(key, '') for key in ('sectionHeader', 'sectionHeaderStyle', 'separatorStyle')}
    if kind == 'Extensible Choice':
        src = node.find('choiceListProvider')
        if src is None or src.get('class') not in (LOCAL, GLOBAL):
            return None
        return dict(globalList=src.get('class') == GLOBAL, listName=src.findtext('name', ''),
                    options=[x.text or '' for x in src.findall('choiceList/string')],
                    default=src.findtext('defaultChoice', ''), editable=node.findtext('editable') == 'true',
                    editableType=node.findtext('editableType') or 'NoFilter')
    if kind == 'List Git Branches':
        return dict(gitUrl=node.findtext('remoteURL', ''), gitCredentials=node.findtext('credentialsId', ''),
                    selectedValue=node.findtext('selectedValue') or 'DEFAULT')
    if kind == 'Multiselect Parameter':
        columns = node.findall('decisionTree/variableDescriptions/*')
        rows = []
        def collect(item, path):
            path = path + [item.findtext('value', '')]
            children = item.findall('children/' + ITEM)
            if not children:
                rows.append(path)
            for child in children:
                collect(child, path)
        for item in node.findall('decisionTree/itemList/' + ITEM):
            collect(item, [])
        if (not columns or not rows or any(len(row) != len(columns) for row in rows)
                or any(x.text for x in node.findall('decisionTree/itemList//label'))):
            return None
        return dict(labels=[c.findtext('label', '') for c in columns],
                    variables=[c.findtext('variableName', '') for c in columns], rows=rows)
    return {}


def put(node, key, value):
    child = node.find(key)
    if child is None:
        child = ET.SubElement(node, key)
    child.text = (str(value).lower() if isinstance(value, bool) else str(value)) or None
    return child


def build(p, raw):
    kind = p['type']
    node = raw if raw is not None and raw.tag == TYPES[kind] else ET.Element(TYPES[kind])
    uid = uuid.uuid5(uuid.NAMESPACE_URL, p['name'])
    put(node, 'name', p['name'])
    put(node, 'description', p.get('description', ''))
    if kind == 'Run Parameter':
        put(node, 'projectName', p['projectName'])
        put(node, 'filter', p.get('runFilter', 'ALL'))
    elif kind == 'Parameter Separator':
        for key in ('sectionHeader', 'sectionHeaderStyle', 'separatorStyle'):
            put(node, key, p.get(key, ''))
    elif kind == 'List Git Branches':
        if node.find('uuid') is None:
            put(node, 'uuid', uid)
        for field, value in dict(remoteURL=p['gitUrl'], credentialsId=p.get('gitCredentials', ''),
                defaultValue=p.get('default', ''), type=p['gitType'], branchFilter=p.get('branchFilter', '.*'),
                tagFilter=p.get('tagFilter', '*'), sortMode=p.get('sortMode', 'DESCENDING_SMART'),
                selectedValue=p.get('selectedValue', 'DEFAULT'), quickFilterEnabled=p.get('quickFilter', True),
                listSize=p.get('listSize', 10)).items():
            put(node, field, value)
    elif kind == 'Extensible Choice':
        put(node, 'editable', p.get('editable', False))
        put(node, 'editableType', p.get('editableType', 'NoFilter'))
        provider = GLOBAL if p.get('globalList') else LOCAL
        src = node.find('choiceListProvider')
        if src is not None and src.get('class') != provider:
            node.remove(src)
            src = None
        if src is None:
            src = ET.SubElement(node, 'choiceListProvider', {'class': provider})
        if provider == GLOBAL:
            put(src, 'name', p['listName'])
        else:
            old = src.find('choiceList')
            if old is None or [c.text or '' for c in old] != p['options']:
                choices = ET.Element('choiceList')
                for value in p['options']:
                    ET.SubElement(choices, 'string').text = value
                if old is None:
                    src.append(choices)
                else:
                    src.replace(old, choices)
        default = p.get('default', '')
        if not default and provider == LOCAL and raw is None:
            default = p['options'][0]
        put(src, 'defaultChoice', default)
    elif kind == 'Multiselect Parameter':
        if node.find('uuid') is None:
            put(node, 'uuid', 'm' + uid.hex)
        put(node, 'format', 'CSV')
        old = node.find('decisionTree')
        if old is not None:
            original = read(node, kind)
            if original and all(p[k] == v for k, v in original.items()):
                return node
            node.remove(old)
        tree = ET.SubElement(node, 'decisionTree')
        root = ET.SubElement(tree, 'itemList')
        paths = {(): root}
        for row in p['rows']:
            prefix = ()
            for value in row:
                path = prefix + (value,)
                if path not in paths:
                    item = ET.SubElement(paths[prefix], ITEM)
                    put(item, 'label', '')
                    put(item, 'value', value)
                    paths[path] = ET.SubElement(item, 'children')
                    if prefix:
                        ET.SubElement(item, 'parent', reference='../../..')
                prefix = path
        columns = ET.SubElement(tree, 'variableDescriptions')
        for i, name in enumerate(p['variables']):
            col = ET.SubElement(columns, MULTI + 'VariableDescriptor')
            put(col, 'label', p['labels'][i])
            put(col, 'variableName', name)
            put(col, 'columnIndex', i)
            put(col, 'uuid', 'v' + uuid.uuid5(uid, name).hex)
            ET.SubElement(col, 'initialValues', reference='../../../itemList' + ('/' + ITEM + '/children') * i)
    return node
