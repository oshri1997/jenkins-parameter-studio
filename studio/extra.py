"""Native Jenkins parameter definitions with plugin-specific configuration."""

import re
import uuid
from lxml import etree as ET

EXT = 'jp.ikedam.jenkins.plugins.extensible_choice_parameter.'
MULTI = 'de.westemeyer.plugins.multiselect.Multiselect'
ITEM = MULTI + 'DecisionItem'
CURRENT_TOOL = 'com.synopsys.arc.jenkinsci.plugins.customtools.versions.ToolVersionParameterDefinition'
TYPES = {
    'Extended Choice': 'com.cwctravel.hudson.plugins.extended__choice__parameter.ExtendedChoiceParameterDefinition',
    'Hidden Parameter': 'com.wangyin.parameter.WHideParameterDefinition',
    'Non-Stored Password': 'com.michelin.cio.hudson.plugins.passwordparam.PasswordParameterDefinition',
    'Label': 'org.jvnet.jenkins.plugins.nodelabelparameter.LabelParameterDefinition',
    'Node': 'org.jvnet.jenkins.plugins.nodelabelparameter.NodeParameterDefinition',
    'REST List Parameter': 'io.jenkins.plugins.restlistparam.RestListParameterDefinition',
    'REST Multi List': 'io.jenkins.plugins.restlistparam.RestMultiListParameterDefinition',
    'Jira Issue Parameter': 'hudson.plugins.jira.listissuesparameter.JiraIssueParameterDefinition',
    'Jira Release Version': 'hudson.plugins.jira.versionparameter.JiraVersionParameterDefinition',
    'Copy Artifact Selector': 'hudson.plugins.copyartifact.BuildSelectorParameter',
    'Promoted Build': 'hudson.plugins.promoted__builds.parameters.PromotedBuildParameterDefinition',
    'List Subversion Tags': 'hudson.scm.listtagsparameter.ListSubversionTagsParameterDefinition',
    'Matrix Combinations': 'hudson.plugins.matrix__configuration__parameter.MatrixCombinationsParameterDefinition',
    'Artifact Repository': 'io.jenkins.plugins.artifactrepo.ArtifactRepoParamDefinition',
    'JFrog Pipelines': 'org.jfrog.hudson.jfpipelines.JFrogPipelinesParameter',
    'Tool Version': 'com.cloudbees.jenkins.plugins.customtools.VersionsListDefinition',
    'Extensible Choice': EXT.replace('_', '__') + 'ExtensibleChoiceParameterDefinition',
    'Multiselect Parameter': MULTI + 'ParameterDefinition',
    'Parameter Separator': 'jenkins.plugins.parameter__separator.ParameterSeparatorDefinition',
    'List Git Branches': 'com.syhuang.hudson.plugins.listgitbranchesparameter.ListGitBranchesParameterDefinition',
    'Run Parameter': 'hudson.model.RunParameterDefinition',
}
PROVIDERS = {
    'Extended Choice': ('extended-choice-parameter',),
    'Hidden Parameter': ('hidden-parameter',),
    'Non-Stored Password': ('mask-passwords',),
    'Label': ('nodelabelparameter',),
    'Node': ('nodelabelparameter',),
    'REST List Parameter': ('rest-list-parameter',),
    'REST Multi List': ('rest-list-parameter',),
    'Jira Issue Parameter': ('jira',),
    'Jira Release Version': ('jira',),
    'Copy Artifact Selector': ('copyartifact',),
    'Promoted Build': ('promoted-builds',),
    'List Subversion Tags': ('subversion',),
    'Matrix Combinations': ('matrix-combinations-parameter',),
    'Artifact Repository': ('artifact-repository-parameter',),
    'JFrog Pipelines': ('artifactory',),
    'Tool Version': ('custom-tools-plugin',),
    'Extensible Choice': ('extensible-choice-parameter',),
    'Multiselect Parameter': ('multiselect-parameter',),
    'Parameter Separator': ('parameter-separator',),
    'List Git Branches': ('list-git-branches-parameter', 'git-client'),
}
# Studio field -> Jenkins XStream element. Only these fields are editable.
FIELDS = {
    'Extended Choice': {
        'choiceType': 'type',
        'multiSelectDelimiter': 'multiSelectDelimiter',
        'visibleItemCount': 'visibleItemCount',
        'quoteValue': 'quoteValue',
        'default': 'defaultValue',
    },
    'Hidden Parameter': {'default': 'defaultValue'},
    'Non-Stored Password': {},
    'Label': {
        'default': 'defaultValue',
        'allNodesMatchingLabel': 'allNodesMatchingLabel',
        'triggerIfResult': 'triggerIfResult',
    },
    'Node': {'triggerIfResult': 'triggerIfResult', 'ignoreOfflineNodes': 'ignoreOfflineNodes'},
    'REST List Parameter': {
        'restEndpoint': 'restEndpoint',
        'gitCredentials': 'credentialId',
        'mimeType': 'mimeType',
        'valueExpression': 'valueExpression',
        'displayExpression': 'displayExpression',
        'valueOrder': 'valueOrder',
        'filter': 'filter',
        'cacheTime': 'cacheTime',
        'allowEmptyValue': 'allowEmptyValue',
        'enableValidation': 'enableValidation',
        'default': 'defaultValue',
    },
    'REST Multi List': {
        'restEndpoint': 'restEndpoint',
        'gitCredentials': 'credentialId',
        'mimeType': 'mimeType',
        'valueExpression': 'valueExpression',
        'displayExpression': 'displayExpression',
        'valueOrder': 'valueOrder',
        'filter': 'filter',
        'cacheTime': 'cacheTime',
        'allowEmptyValue': 'allowEmptyValue',
        'enableValidation': 'enableValidation',
        'default': 'defaultValue',
    },
    'Jira Issue Parameter': {'jiraIssueFilter': 'jiraIssueFilter', 'altSummaryFields': 'altSummaryFields'},
    'Jira Release Version': {
        'projectKey': 'projectKey',
        'showReleased': 'showReleased',
        'showUnreleased': 'showUnreleased',
        'showArchived': 'showArchived',
    },
    'Copy Artifact Selector': {'selectorXml': 'defaultSelectorXml'},
    'Promoted Build': {'projectName': 'projectName', 'promotionProcessName': 'promotionProcessName'},
    'List Subversion Tags': {
        'tagsDir': 'tagsDir',
        'gitCredentials': 'credentialsId',
        'tagsFilter': 'tagsFilter',
        'reverseByDate': 'reverseByDate',
        'reverseByName': 'reverseByName',
        'maxTags': 'maxTags',
        'default': 'defaultValue',
    },
    'Matrix Combinations': {'defaultCombinationFilter': 'defaultCombinationFilter'},
    'Artifact Repository': {
        'serverType': 'serverType',
        'serverUrl': 'serverUrl',
        'gitCredentials': 'credentialsId',
        'paramType': 'paramType',
        'artifactName': 'artifactName',
        'repoName': 'repoName',
        'versionRegex': 'versionRegex',
        'resultsCount': 'resultsCount',
        'filterRegex': 'filterRegex',
        'multiSelection': 'multiSelection',
        'artifactSort': 'sortOrder',
        'selectEntry': 'selectEntry',
        'submitValue': 'submitValue',
    },
    'JFrog Pipelines': {'default': 'defaultValue', 'trim': 'trim'},
    'Tool Version': {'toolName': 'toolName'},
}
DEFAULTS = {
    'choiceType': 'PT_SINGLE_SELECT',
    'mimeType': 'APPLICATION_JSON',
    'valueOrder': 'NONE',
    'triggerIfResult': 'success',
    'serverType': 'artifactory',
    'paramType': 'version',
    'artifactSort': 'asc',
    'selectEntry': 'none',
    'submitValue': 'both',
    'multiSelectDelimiter': ',',
    'visibleItemCount': 5,
    'cacheTime': 0,
    'resultsCount': 10,
    'filterRegex': '.+',
    'selectorXml': '<StatusBuildSelector/>',
    'allowedNodes': 'ALL (no restriction)',
    'quoteValue': False,
    'allNodesMatchingLabel': False,
    'ignoreOfflineNodes': False,
    'allowEmptyValue': False,
    'enableValidation': True,
    'showReleased': False,
    'showUnreleased': True,
    'showArchived': False,
    'reverseByDate': False,
    'reverseByName': False,
    'multiSelection': False,
    'trim': True,
}
ENUMS = {
    'choiceType': ['PT_SINGLE_SELECT', 'PT_MULTI_SELECT', 'PT_RADIO', 'PT_CHECKBOX'],
    'mimeType': ['APPLICATION_JSON', 'APPLICATION_XML'],
    'valueOrder': ['NONE', 'ASC', 'DSC', 'REV'],
    'triggerIfResult': [
        'success',
        'unstable',
        'allCases',
        'multiSelectionDisallowed',
        'allowMultiSelectionForConcurrentBuilds',
    ],
    'serverType': ['artifactory', 'nexus'],
    'paramType': ['version', 'path', 'repository'],
    'artifactSort': ['asc', 'desc'],
    'selectEntry': ['none', 'first', 'last'],
    'submitValue': ['both', 'label', 'path'],
}

REQUIRED = {
    'REST List Parameter': ('restEndpoint', 'valueExpression'),
    'REST Multi List': ('restEndpoint', 'valueExpression'),
    'Jira Issue Parameter': ('jiraIssueFilter',),
    'Jira Release Version': ('projectKey',),
    'Promoted Build': ('projectName', 'promotionProcessName'),
    'List Subversion Tags': ('tagsDir',),
    'Artifact Repository': ('serverUrl',),
    'Tool Version': ('toolName',),
}
LOCAL = EXT + 'TextareaChoiceListProvider'
GLOBAL = EXT + 'GlobalTextareaChoiceListProvider'


def errors(p, names):
    kind = p['type']
    for field in REQUIRED.get(kind, ()):
        if not p.get(field, '').strip():
            yield f'Enter a value for {field}'
    for field in FIELDS.get(kind, {}):
        value = p.get(field, DEFAULTS.get(field))
        if field in ENUMS and value not in ENUMS[field]:
            yield f'Invalid {field}'
        if field in ('visibleItemCount', 'resultsCount', 'cacheTime') and value < (
            0 if field == 'cacheTime' else 1
        ):
            yield f'Invalid {field}'
        if field in ('restEndpoint', 'serverUrl') and value and not re.match(r'https?://[^/\s]+', value):
            yield f'Enter an HTTP or HTTPS URL for {field}'
    if kind == 'Extended Choice':
        if not any(p.get('options', [])) and not p.get('rawXml'):
            yield 'Add at least one choice'
        if any(',' in value for value in p.get('options', [])):
            yield 'Choices cannot contain commas'
        if not p.get('multiSelectDelimiter', ','):
            yield 'Enter a delimiter'
    if kind == 'Copy Artifact Selector':
        try:
            selector = ET.fromstring(
                p.get('selectorXml', DEFAULTS['selectorXml']).encode(),
                parser=ET.XMLParser(resolve_entities=False, no_network=True),
            )
            if not selector.tag.endswith('Selector') or selector.getroottree().docinfo.doctype:
                yield 'Choose a valid build selector'
        except ET.XMLSyntaxError:
            yield 'Invalid build selector XML'
    if kind == 'Jira Release Version' and not any(
        p.get(x, DEFAULTS[x]) for x in ('showReleased', 'showUnreleased', 'showArchived')
    ):
        yield 'Choose which Jira versions to show'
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
    if kind in FIELDS:
        result = {}
        if kind == 'Tool Version':
            result['currentTool'] = node.tag == CURRENT_TOOL
        if kind == 'Extended Choice' and any(
            node.findtext(tag) for tag in ('propertyFile', 'groovyScript', 'groovyScriptFile')
        ):
            return None
        for key, tag in FIELDS[kind].items():
            fallback = DEFAULTS.get(key, '')
            value = node.findtext(tag)
            if value is None:
                value = fallback
            elif isinstance(fallback, bool):
                value = value == 'true'
            elif isinstance(fallback, int):
                value = int(value) if value.isdigit() else fallback
            if key in ENUMS and value not in ENUMS[key]:
                return None  # preserve unsupported modes as imported XML
            result[key] = value
        if kind == 'Extended Choice':
            result['options'] = node.findtext('value', '').split(',') if node.findtext('value') else []
        if kind == 'Node':
            policy = node.find('nodeEligibility')
            if policy is not None:
                if policy.get('class', '').endswith('.IgnoreOfflineNodeEligibility'):
                    result['ignoreOfflineNodes'] = True
                elif not policy.get('class', '').endswith('.AllNodeEligibility'):
                    return None
            for key, tag in [('allowedNodes', 'allowedSlaves'), ('defaultNodes', 'defaultSlaves')]:
                result[key] = ', '.join(x.text or '' for x in node.findall(tag + '/string'))
        if kind == 'Non-Stored Password':
            result['default'] = ''
        return result
    if kind == 'Run Parameter':
        return dict(projectName=node.findtext('projectName', ''), runFilter=node.findtext('filter') or 'ALL')
    if kind == 'Parameter Separator':
        return {
            key: node.findtext(key, '') for key in ('sectionHeader', 'sectionHeaderStyle', 'separatorStyle')
        }
    if kind == 'Extensible Choice':
        src = node.find('choiceListProvider')
        if src is None or src.get('class') not in (LOCAL, GLOBAL):
            return None
        return dict(
            globalList=src.get('class') == GLOBAL,
            listName=src.findtext('name', ''),
            options=[x.text or '' for x in src.findall('choiceList/string')],
            default=src.findtext('defaultChoice', ''),
            editable=node.findtext('editable') == 'true',
            editableType=node.findtext('editableType') or 'NoFilter',
        )
    if kind == 'List Git Branches':
        return dict(
            gitUrl=node.findtext('remoteURL', ''),
            gitCredentials=node.findtext('credentialsId', ''),
            selectedValue=node.findtext('selectedValue') or 'DEFAULT',
        )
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
        if (
            not columns
            or not rows
            or any(len(row) != len(columns) for row in rows)
            or any(x.text for x in node.findall('decisionTree/itemList//label'))
        ):
            return None
        return dict(
            labels=[c.findtext('label', '') for c in columns],
            variables=[c.findtext('variableName', '') for c in columns],
            rows=rows,
        )
    return {}


def put(node, key, value):
    child = node.find(key)
    if child is None:
        child = ET.SubElement(node, key)
    child.text = (str(value).lower() if isinstance(value, bool) else str(value)) or None
    return child


def build(p, raw):
    kind = p['type']
    tag = CURRENT_TOOL if kind == 'Tool Version' and p.get('currentTool') else TYPES[kind]
    node = raw if raw is not None and raw.tag == tag else ET.Element(tag)
    uid = uuid.uuid5(uuid.NAMESPACE_URL, p['name'])
    put(node, 'name', p['name'])
    put(node, 'description', p.get('description', ''))
    if kind in FIELDS:
        for key, tag in FIELDS[kind].items():
            put(node, tag, p.get(key, DEFAULTS.get(key, '')))
        if kind == 'Non-Stored Password':
            for child in node.findall('defaultValue'):
                node.remove(child)
        if kind == 'Extended Choice':
            put(node, 'value', ','.join(p.get('options', [])))
        if kind == 'Node':
            for key, tag in [('allowedNodes', 'allowedSlaves'), ('defaultNodes', 'defaultSlaves')]:
                group = put(node, tag, '')
                group.clear()
                for name in p.get(key, DEFAULTS.get(key, '')).split(','):
                    if name.strip():
                        ET.SubElement(group, 'string').text = name.strip()
            trigger = p.get('triggerIfResult', 'success')
            put(node, 'allowMultiNodeSelection', trigger != 'multiSelectionDisallowed')
            put(node, 'triggerConcurrentBuilds', trigger == 'allowMultiSelectionForConcurrentBuilds')
            policy = put(node, 'nodeEligibility', '')
            policy.set(
                'class',
                'org.jvnet.jenkins.plugins.nodelabelparameter.node.'
                + ('IgnoreOfflineNodeEligibility' if p.get('ignoreOfflineNodes') else 'AllNodeEligibility'),
            )
        if kind == 'Label' and node.find('nodeEligibility') is None:
            ET.SubElement(
                node,
                'nodeEligibility',
                {'class': 'org.jvnet.jenkins.plugins.nodelabelparameter.node.AllNodeEligibility'},
            )
        if kind == 'Artifact Repository':
            for group, flags in [
                ('repoType', dict(local=True, remote=False, virtual=False)),
                ('formatType', dict(maven=True, npm=True, pypi=True, docker=True, other=True)),
            ]:
                if node.find(group) is None:
                    child = ET.SubElement(node, group)
                    for flag, value in flags.items():
                        put(child, flag, value)
        if kind == 'Matrix Combinations' and node.find('shortcutList') is None:
            ET.SubElement(node, 'shortcutList')
        return node
    if kind == 'Run Parameter':
        put(node, 'projectName', p['projectName'])
        put(node, 'filter', p.get('runFilter', 'ALL'))
    elif kind == 'Parameter Separator':
        for key in ('sectionHeader', 'sectionHeaderStyle', 'separatorStyle'):
            put(node, key, p.get(key, ''))
    elif kind == 'List Git Branches':
        if node.find('uuid') is None:
            put(node, 'uuid', uid)
        for field, value in dict(
            remoteURL=p['gitUrl'],
            credentialsId=p.get('gitCredentials', ''),
            defaultValue=p.get('default', ''),
            type=p['gitType'],
            branchFilter=p.get('branchFilter', '.*'),
            tagFilter=p.get('tagFilter', '*'),
            sortMode=p.get('sortMode', 'DESCENDING_SMART'),
            selectedValue=p.get('selectedValue', 'DEFAULT'),
            quickFilterEnabled=p.get('quickFilter', True),
            listSize=p.get('listSize', 10),
        ).items():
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
            ET.SubElement(
                col, 'initialValues', reference='../../../itemList' + ('/' + ITEM + '/children') * i
            )
    return node
