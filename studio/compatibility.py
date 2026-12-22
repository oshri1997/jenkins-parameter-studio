"""Check the plugins required by the actual serialized job, including converted fields."""
from collections import defaultdict

from . import parameters as xml

PROVIDERS = {
    **xml.extra.PROVIDERS,
    'Git Parameter': ('git-parameter', 'git'),
    'Credentials': ('credentials',),
    'Validating String': ('validating-string-parameter',),
    'Editable Choice': ('editable-choice',),
    'Base64 File': ('file-parameters',),
    'Stashed File': ('file-parameters',),
    **{kind: ('uno-choice', 'script-security') for kind in xml.ACTIVE},
}


def requirements(config, folders=False):
    root = xml.parse(config)
    required = defaultdict(set)
    unknown = []
    if folders:
        required['cloudbees-folder'].add('New folders')
    if root.tag == 'flow-definition':
        required['workflow-job'].add('Pipeline')
        definition = root.find('definition')
        if definition is not None and 'workflow.cps.' in definition.get('class', ''):
            required['workflow-cps'].add('Pipeline script')
    if root.find('scm[@class="hudson.plugins.git.GitSCM"]') is not None:
        required['git'].add('Checkout')
    types = {tag: kind for kind, tag in xml.TYPES.items()}
    types[xml.extra.CURRENT_TOOL] = 'Tool Version'
    definitions = root.findall('properties/hudson.model.ParametersDefinitionProperty/parameterDefinitions/*')
    for node in definitions:
        name = xml.val(node, 'name', node.tag)
        kind = types.get(node.tag)
        if kind in {'Active Choices', 'Reactive'}:
            source = xml.artifactory.read(xml.val(node, 'script/secureScript/script'))
            if source:
                if source['gitCredentials']:
                    required['credentials'].add(name)
                if source['type'] == xml.artifactory.HELM:
                    required['snakeyaml-api'].add(name)
        if not kind and not node.get('plugin') and not node.tag.startswith('hudson.model.'):
            unknown.append(name)
        for plugin in PROVIDERS.get(kind, ()):
            required[plugin].add(name)
        for plugin in node.xpath('descendant-or-self::*/@plugin'):
            required[plugin.split('@')[0]].add(name)
    for plugin in root.xpath('descendant-or-self::*/@plugin'):
        key = plugin.split('@')[0]
        if key not in required:
            required[key].add('Job configuration')
    return required, unknown


def report(config, inventory, folders=False, detected=None):
    requirements_by_id, unknown = requirements(config, folders)
    installed = {p['shortName']: p for p in inventory or []}
    checks = []
    for key, uses in sorted(requirements_by_id.items()):
        plugin = installed.get(key)
        if inventory is None:
            status = 'Detected' if key in (detected or ()) else 'Unverified'
        elif plugin is None:
            status = 'Missing'
        elif plugin.get('active') is False or plugin.get('enabled') is False:
            status = 'Inactive'
        elif plugin.get('active') is True and plugin.get('enabled') is True:
            status = 'Active'
        else:
            status = 'Unverified'
        checks.append(dict(plugin=key, version=(plugin or {}).get('version'), status=status, uses=sorted(uses)))
    return dict(checks=checks, unknown=unknown,
                blocked=[c['plugin'] for c in checks if c['status'] in ('Inactive', 'Missing')])
