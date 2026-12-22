"""Generate Active Choices selectors for Artifactory folders and Helm metadata."""
import base64
import json
import re
from string import Template
from urllib.parse import quote, urlsplit


KIND = 'Artifactory Folders'
HELM = 'Artifactory Helm'
REPOSITORIES = 'Artifactory Repositories'
PACKAGES = 'Artifactory Helm Packages'
KINDS = {KIND, HELM, REPOSITORIES, PACKAGES}
REFERENCES = {
    KIND: ('repositoryParameter',),
    HELM: ('repositoryParameter', 'chartParameter'),
    PACKAGES: ('repositoryParameter', 'folderParameter'),
}
SETTINGS = {
    'serverUrl': '',
    'projectKey': '',
    'repoName': '',
    'folderPath': '',
    'gitCredentials': '',
    'artifactSort': 'asc',
}
SCRIPT_PREFIX = "def config = new groovy.json.JsonSlurperClassic().parseText(new String('"
SCRIPT_SUFFIX = "'.decodeBase64(), 'UTF-8'))"
HELM_SETTINGS = {key: value for key, value in SETTINGS.items() if key not in ('folderPath', 'artifactSort')} | {
    'helmField': 'version',
    'helmChart': '',
    'helmIndexPath': '',
}
AUTH = r"""
def auth = null
if (config.gitCredentials) {
    def scope = com.cloudbees.plugins.credentials.domains.URIRequirementBuilder.fromUri(config.storageUrl).build()
    def credential = com.cloudbees.plugins.credentials.CredentialsProvider.lookupCredentialsInItem(
        com.cloudbees.plugins.credentials.common.StandardUsernamePasswordCredentials.class,
        jenkinsProject, jenkins.model.Jenkins.getAuthentication2(), scope
    ).find { it.id == config.gitCredentials }
    if (!credential) throw new IOException('The Artifactory credential is unavailable to this job.')
    auth = 'Basic ' + (credential.username + ':' + credential.password.plainText)
        .getBytes('UTF-8').encodeBase64().toString()
}
"""
GET_RESPONSE = Template("""
def $method = { String address ->
    def connection = new URL(address).openConnection()
    connection.connectTimeout = 3000
    connection.readTimeout = 5000
    connection.instanceFollowRedirects = false
    connection.setRequestProperty('Accept', '$media_type')
    if (auth) connection.setRequestProperty('Authorization', auth)
    try {
        if (connection.responseCode != 200) {
            throw new IOException('Artifactory returned HTTP ' + connection.responseCode)
        }
        connection.inputStream.withReader('UTF-8') { reader ->
            $parser
        }
    } finally {
        connection.disconnect()
    }
}
""")
GET_JSON = GET_RESPONSE.substitute(
    method='getJson', media_type='application/json', parser='new groovy.json.JsonSlurperClassic().parse(reader)',
)
GET_YAML = GET_RESPONSE.substitute(
    method='getYaml', media_type='application/yaml, application/x-yaml, text/yaml, */*',
    parser='new org.yaml.snakeyaml.Yaml(new org.yaml.snakeyaml.constructor.SafeConstructor('
           'new org.yaml.snakeyaml.LoaderOptions())).load(reader)',
)
CHECK_PROJECT = r"""
if (config.projectUrl && !getJson(config.projectUrl).any { it.key == config.repoName }) {
    throw new IOException('The Artifactory repository was not found in the selected project.')
}
"""
FOLDERS = r"""def response = getJson(config.storageUrl)
def folders = (response.children ?: [])
    .findAll { it.folder == true && it.uri instanceof String && it.uri.startsWith('/') }
    .collect { it.uri.substring(1) }
    .findAll { it && !it.contains('/') && !it.endsWith(':selected') && !it.endsWith(':disabled') }
    .unique().sort()
return config.artifactSort == 'desc' ? folders.reverse() : folders
"""
VERSIONS = r"""def entries = getYaml(config.storageUrl)?.entries
if (!(entries instanceof Map)) throw new IOException('The Helm index is missing its entries map.')
if (config.helmField == 'name') {
    return entries.keySet().findAll { it instanceof String }.sort()
}
def releases = entries[config.helmChart] ?: []
return releases.collect { it[config.helmField]?.toString()?.trim() }
    .findAll { it && !it.endsWith(':selected') && !it.endsWith(':disabled') }
    .unique()
"""
REPOSITORY_CHOICES = r"""return getJson(config.storageUrl).collect { it.key }
    .findAll { it instanceof String && it ==~ /[A-Za-z0-9_.-]+/ && !(it in ['.', '..']) }
    .unique().sort()
"""
PACKAGE_CHOICES = r"""return (getJson(config.storageUrl).children ?: [])
    .findAll { it.folder == false && it.uri instanceof String && it.uri.startsWith('/') }
    .collect { it.uri.substring(1) }
    .findAll { it.endsWith('.tgz') && !it.contains('/') }
    .unique().sort()
"""
COMBINED_VERSIONS = r"""if (config.helmField == 'combined') {
    def choices = [:]
    releases.each { release ->
        def version = release.version?.toString()?.trim()
        def app = release.appVersion?.toString()?.trim()
        if (version && !choices.containsKey(version) && !(version =~ /:(selected|disabled)$/)) {
            choices[version] = app ? 'Chart ' + version + ' · App ' + app : 'Chart ' + version
        }
    }
    return choices
}
"""
RESOLVE_REFERENCES = r"""
def parentValue = { String key ->
    def name = config[key]
    name && binding.hasVariable(name) ? binding.getVariable(name)?.toString()?.trim() : null
}
def encodeSegment = { String segment -> java.net.URLEncoder.encode(segment, 'UTF-8').replace('+', '%20') }
if (config.repositoryParameter) {
    def repo = parentValue('repositoryParameter')
    if (!repo || !(repo ==~ /[A-Za-z0-9_.-]+/) || repo in ['.', '..']) return []
    config.repoName = repo
}
if (config.chartParameter && config.helmField != 'name') {
    config.helmChart = parentValue('chartParameter')
    if (!config.helmChart) return []
}
if (config.folderParameter) {
    def folder = parentValue('folderParameter')
    if (!folder || folder in ['.', '..'] || folder.find(/[\/\\\x00-\x1f\x7f]/)) return []
    config.folderPath = [config.folderPath, folder].findAll { it }.join('/')
}
def segments
if (config.helmField) {
    segments = config.helmIndexPath ? [config.repoName] + config.helmIndexPath.tokenize('/') :
        ['api', 'helm', config.repoName, 'index.yaml']
} else {
    segments = ['api', 'storage', config.repoName] + (config.folderPath ?: '').tokenize('/')
}
config.storageUrl = config.serverUrl.replaceAll('/+$', '') + '/' + segments.collect(encodeSegment).join('/')
"""


def references(p):
    fields = REFERENCES.get(p.get('type'), ())
    return [p[key].strip() for key in fields if p.get(key, '').strip()
            and not (key == 'chartParameter' and p.get('helmField') == 'name')]


def settings(p):
    kind = p.get('type')
    defaults = HELM_SETTINGS if kind == HELM else SETTINGS
    fields = {key: p.get(key, default).strip() for key, default in defaults.items()}
    for key in REFERENCES.get(kind, ()):
        value = p.get(key, '').strip()
        if value and not (key == 'chartParameter' and fields.get('helmField') == 'name'):
            fields[key] = value
    if kind in (REPOSITORIES, PACKAGES):
        fields['pickerType'] = kind
    return fields


def valid_repo(name):
    return bool(re.fullmatch(r'[A-Za-z0-9_.-]+', name)) and name not in ('.', '..')


def valid_folder_name(name):
    return bool(name) and name not in ('.', '..') and not re.search(r'[/\\\x00-\x1f\x7f]', name)


def errors(p):
    fields = settings(p)
    server = fields['serverUrl']
    try:
        url = urlsplit(server)
        valid = (url.scheme == 'https' and url.hostname and url.username is None
                 and not re.search(r'[\s\\?#]', server) and url.port != 0)
    except ValueError:
        valid = False
    if not valid:
        yield 'Enter an HTTPS Artifactory base URL without credentials, query, or fragment'
    if p.get('type') != REPOSITORIES and not fields.get('repositoryParameter') and not valid_repo(fields['repoName']):
        yield 'Enter the full Artifactory repository key'
    if any(not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', name) for name in references(p)):
        yield 'Use valid Jenkins parameter names for the Artifactory sources'
    if fields['projectKey'] and not re.fullmatch(r'[A-Za-z0-9_-]+', fields['projectKey']):
        yield 'Invalid Artifactory project key'
    helm = p.get('type') == HELM
    path = fields['helmIndexPath' if helm else 'folderPath']
    if re.search(r'[\\\x00-\x1f\x7f]', path) or any(
        segment in ('.', '..') for segment in path.split('/')
    ):
        yield 'Enter a path inside the repository'
    if helm:
        if fields['helmField'] not in ('name', 'version', 'appVersion', 'combined'):
            yield 'Choose which Helm value to list'
        elif fields['helmField'] != 'name' and not fields['helmChart'] and not fields.get('chartParameter'):
            yield 'Enter the Helm chart name as it appears in the index'
        if path and not path.endswith(('.yaml', '.yml')):
            yield 'Enter a repository-relative YAML index file path'
    elif fields['artifactSort'] not in ('asc', 'desc'):
        yield 'Invalid Artifactory folder sort order'
    if p.get('choiceType', 'PT_SINGLE_SELECT') not in ('PT_SINGLE_SELECT', 'PT_MULTI_SELECT'):
        yield 'Choose single or multiple selection'


def addresses(kind, fields):
    base = fields['serverUrl'].rstrip('/')
    project = base + '/api/repositories'
    if fields['projectKey']:
        project += '?project=' + quote(fields['projectKey'], safe='')
    if kind == REPOSITORIES:
        return project, ''
    if kind == HELM:
        if fields['helmIndexPath']:
            segments = [fields['repoName'], *filter(None, fields['helmIndexPath'].split('/'))]
        else:
            segments = ['api', 'helm', fields['repoName'], 'index.yaml']
    else:
        segments = ['api', 'storage', fields['repoName'], *filter(None, fields['folderPath'].split('/'))]
    return base + '/' + '/'.join(quote(segment, safe='') for segment in segments), project if fields['projectKey'] else ''


def script(p):
    kind = p.get('type', KIND)
    fields = settings(p)
    fields['storageUrl'], fields['projectUrl'] = addresses(kind, fields)
    encoded = base64.b64encode(json.dumps(fields, sort_keys=True).encode()).decode()
    helm = kind == HELM
    choices = {HELM: VERSIONS, REPOSITORIES: REPOSITORY_CHOICES, PACKAGES: PACKAGE_CHOICES}.get(kind, FOLDERS)
    if helm and fields['helmField'] == 'combined':
        choices = choices.replace('return releases.collect', COMBINED_VERSIONS + 'return releases.collect')
    resolve = RESOLVE_REFERENCES if references(p) else ''
    body = resolve + AUTH + GET_JSON + (GET_YAML if helm else '') + CHECK_PROJECT + choices
    return SCRIPT_PREFIX + encoded + SCRIPT_SUFFIX + body


def read(source):
    if not source.startswith(SCRIPT_PREFIX):
        return None
    encoded = source[len(SCRIPT_PREFIX):].split("'", 1)[0]
    try:
        data = json.loads(base64.b64decode(encoded, validate=True))
        kind = data.get('pickerType', HELM if 'helmField' in data else KIND)
        if kind not in KINDS:
            return None
        fields = settings({**data, 'type': kind})
        if not all(isinstance(value, str) for value in fields.values()):
            return None
        fields['type'] = kind
        if not list(errors(fields)) and script(fields) == source:
            return fields
    except (ValueError, KeyError, TypeError, AttributeError):
        pass
    return None


def lookup(p, samples, fetch):
    """Run a read-only lookup with explicit sample values for cascading fields."""
    fields = settings(p)
    kind = p['type']
    for key, target in (
        ('repositoryParameter', 'repoName'), ('chartParameter', 'helmChart'), ('folderParameter', 'folderPath'),
    ):
        reference = fields.get(key)
        if not reference:
            continue
        value = samples.get(reference, '').strip()
        if not value:
            raise ValueError(f'Enter a test value for {reference}')
        if (target == 'repoName' and not valid_repo(value)
                or target == 'folderPath' and not valid_folder_name(value)):
            raise ValueError(f'Invalid test value for {reference}')
        fields[target] = '/'.join(filter(None, (fields[target], value))) if target == 'folderPath' else value
    url, project_url = addresses(kind, fields)
    if project_url:
        repos = fetch(project_url, False)
        if not any(repo.get('key') == fields['repoName'] for repo in repos if isinstance(repo, dict)):
            raise ValueError(f'Repository {fields["repoName"]} was not found in the project at {project_url}')
    data = fetch(url, kind == HELM)
    choices = {}
    if kind == REPOSITORIES:
        values = sorted(repo['key'] for repo in data if isinstance(repo, dict)
                        and isinstance(repo.get('key'), str) and valid_repo(repo['key']))
    elif kind == HELM:
        entries = data.get('entries') if isinstance(data, dict) else None
        if not isinstance(entries, dict):
            raise ValueError(f'Helm index at {url} is missing its entries map')
        field = fields['helmField']
        if field == 'name':
            values = sorted(name for name in entries if isinstance(name, str))
        else:
            releases = entries.get(fields['helmChart'], [])
            for release in releases:
                version = str(release.get('version') or '').strip()
                app_version = str(release.get('appVersion') or '').strip()
                if field == 'combined' and version:
                    label = f'Chart {version}' + (f' · App {app_version}' if app_version else '')
                    choices.setdefault(version, label)
            values = (list(choices) if field == 'combined'
                      else [str(release.get(field) or '').strip() for release in releases])
    else:
        if not isinstance(data, dict):
            raise ValueError(f'Expected Artifactory storage data at {url}')
        folders = kind == KIND
        values = sorted(
            (child['uri'][1:] for child in data.get('children', [])
             if isinstance(child, dict) and child.get('folder') is folders
             and isinstance(child.get('uri'), str) and child['uri'].startswith('/')
             and valid_folder_name(child['uri'][1:]) and (folders or child['uri'].endswith('.tgz'))),
            reverse=folders and fields['artifactSort'] == 'desc',
        )
    values = dict.fromkeys(value for value in values if value and not value.endswith((':selected', ':disabled')))
    return {
        'url': url,
        'count': len(values),
        'choices': [{'value': value, 'label': choices.get(value, value)} for value in list(values)[:20]],
    }
