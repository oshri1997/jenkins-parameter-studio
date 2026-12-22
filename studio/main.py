import difflib
import hashlib
import json
import os
import re
import shlex
import sqlite3
import ssl
import uuid
from contextlib import closing
from pathlib import Path
from threading import Lock
from urllib.parse import quote, urlsplit

import httpx
import yaml
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, SecretStr, field_validator

from . import parameters as xml
from . import artifactory, compatibility
from .access import protect_studio, studio_password

app = FastAPI(title='Jenkins Parameter Studio')
db_path = Path(os.environ.get('STUDIO_DB', '.local/studio.db'))
dist = Path(__file__).resolve().parents[1] / 'web' / 'dist'
mutation = Lock()
db_path.parent.mkdir(parents=True, exist_ok=True)
db_path.touch(mode=0o600, exist_ok=True)
db_path.chmod(0o600)
access = os.getenv('STUDIO_ACCESS', 'password')
if access not in {'local', 'password'}:
    raise ValueError('STUDIO_ACCESS must be local or password')
app.middleware('http')(protect_studio(
    studio_password(db_path.parent) if access == 'password' else None,
    username=os.getenv('STUDIO_USERNAME', 'studio'),
))


def db():
    connection = sqlite3.connect(db_path)
    connection.row_factory = sqlite3.Row
    return connection


with closing(db()) as connection, connection:
    connection.executescript('''
      CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS profiles (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
         url TEXT NOT NULL, username TEXT NOT NULL, token TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS backups (id INTEGER PRIMARY KEY AUTOINCREMENT, profile INTEGER NOT NULL,
         job TEXT NOT NULL, config TEXT NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    ''')


class ConditionInput(BaseModel):
    field: str = ''
    op: str = 'eq'
    value: str = ''


class RuleInput(BaseModel):
    action: str = 'show'
    join: str = 'AND'
    value: str = ''
    tests: list[ConditionInput] = Field(default_factory=list, max_length=100)


class ParameterInput(BaseModel):
    id: str = Field(default_factory=lambda: uuid.uuid4().hex)
    name: str = ''
    type: str = 'String'
    description: str = ''
    default: str = ''
    options: list[str] = Field(default_factory=list)
    refs: list[str] = Field(default_factory=list)
    rules: list[RuleInput] = Field(default_factory=list, max_length=100)
    group: str = ''
    regex: str = ''
    message: str = ''
    gitType: str = 'PT_TAG'
    branchFilter: str = '.*'
    tagFilter: str = '*'
    sortMode: str = 'DESCENDING_SMART'
    quickFilter: bool = True
    filterable: bool = False
    filterLength: int = Field(default=1, ge=0, le=100)
    listSize: int = Field(default=10, ge=0)
    tagPattern: str = 'v?[0-9]+[.][0-9]+.*'
    repository: str = ''
    credentialType: str = ''
    script: str = ''
    fallback: str = ''
    projectName: str = ''
    runFilter: str = 'ALL'
    sectionHeader: str = ''
    sectionHeaderStyle: str = ''
    separatorStyle: str = ''
    globalList: bool = False
    listName: str = ''
    editable: bool = False
    editableType: str = 'NoFilter'
    selectedValue: str = 'DEFAULT'
    variables: list[str] = Field(default_factory=list, max_length=32)
    labels: list[str] = Field(default_factory=list)
    rows: list[list[str]] = Field(default_factory=list)
    gitUrl: str = ''
    gitCredentials: str = ''
    choiceType: str = 'PT_SINGLE_SELECT'
    multiSelectDelimiter: str = ','
    visibleItemCount: int = 5
    quoteValue: bool = False
    allNodesMatchingLabel: bool = False
    triggerIfResult: str = 'success'
    ignoreOfflineNodes: bool = False
    restEndpoint: str = ''
    mimeType: str = 'APPLICATION_JSON'
    valueExpression: str = ''
    displayExpression: str = ''
    valueOrder: str = 'NONE'
    filter: str = ''
    cacheTime: int = 0
    allowEmptyValue: bool = False
    enableValidation: bool = True
    jiraIssueFilter: str = ''
    altSummaryFields: str = ''
    projectKey: str = ''
    showReleased: bool = False
    showUnreleased: bool = True
    showArchived: bool = False
    selectorXml: str = '<StatusBuildSelector/>'
    promotionProcessName: str = ''
    tagsDir: str = ''
    tagsFilter: str = ''
    reverseByDate: bool = False
    reverseByName: bool = False
    maxTags: str = ''
    defaultCombinationFilter: str = ''
    serverType: str = 'artifactory'
    serverUrl: str = ''
    paramType: str = 'version'
    artifactName: str = ''
    repoName: str = ''
    folderPath: str = ''
    helmField: str = 'version'
    helmChart: str = ''
    helmIndexPath: str = ''
    repositoryParameter: str = ''
    chartParameter: str = ''
    folderParameter: str = ''
    versionRegex: str = ''
    resultsCount: int = 10
    filterRegex: str = '.+'
    multiSelection: bool = False
    artifactSort: str = 'asc'
    selectEntry: str = 'none'
    submitValue: str = 'both'
    trim: bool = True
    currentTool: bool = False
    toolName: str = ''
    allowedNodes: str = 'ALL (no restriction)'
    defaultNodes: str = ''
    pluginLabel: str = ''
    rawXml: str = ''

    @field_validator('default', mode='before')
    @classmethod
    def normalize_default(cls, value):
        return str(value).lower() if isinstance(value, bool) else value


class Workspace(BaseModel):
    title: str = 'Build parameters'
    parameters: list[dict] = Field(default_factory=list, max_length=200)
    groups: list[str] = Field(default_factory=list, max_length=200)

    @field_validator('parameters')
    @classmethod
    def normalize_parameters(cls, value):
        result = [ParameterInput.model_validate(parameter).model_dump() for parameter in value]
        for parameter in result:
            if parameter['type'] == 'Non-Stored Password':
                parameter.update(default='', rawXml='')
        ids = set()
        for parameter in result:
            if not parameter['id'] or parameter['id'] in ids:
                parameter['id'] = uuid.uuid4().hex
            ids.add(parameter['id'])
        return result

    def ordered_parameters(self):
        positions = {group: position for position, group in enumerate(self.groups)}
        return sorted(self.parameters, key=lambda parameter: positions.get(parameter.get('group'), len(positions)))


class Profile(BaseModel):
    name: str = Field(min_length=1)
    url: str
    username: str = Field(min_length=1)
    token: str = Field(min_length=1)


class Job(Workspace):
    profile: int = 0
    path: str = ''
    kind: str = 'Pipeline'
    template: str = ''
    create_folders: bool = False
    confirmed: bool = False
    revision: str = ''
    git_url: str = ''
    git_credentials: str = ''

    def new_config(self, template):
        parameters = self.ordered_parameters()
        config = xml.new_config(self.kind, parameters, template)
        sources = [p for p in parameters if p.get('gitUrl') and p['type'] == 'Git Parameter']
        if len(sources) > 1:
            raise ValueError('Configure one Git checkout per Freestyle job')
        url = sources[0]['gitUrl'] if sources else self.git_url
        credentials = sources[0]['gitCredentials'] if sources else self.git_credentials
        if not url:
            return config
        if template or self.kind != 'Freestyle':
            raise ValueError('Git setup requires a new Freestyle job without a template')
        return xml.configure_git(config, parameters, url, credentials)


@app.exception_handler(ValueError)
async def bad_input(request: Request, exc: ValueError):
    return JSONResponse({'detail': str(exc)}, status_code=422)


@app.exception_handler(httpx.RequestError)
async def unreachable(request: Request, exc: httpx.RequestError):
    return JSONResponse({'detail': f'Could not reach Jenkins: {exc}'}, status_code=502)


@app.get('/api/health')
def health():
    return {'status': 'ok'}


@app.get('/api/session')
def session_status():
    return {'browserSession': False}


@app.get('/api/workspace')
def workspace():
    with closing(db()) as connection:
        row = connection.execute('SELECT payload FROM workspace WHERE id = 1').fetchone()
    return json.loads(row['payload']) if row else None


@app.put('/api/workspace')
def save_workspace(value: Workspace):
    with closing(db()) as connection, connection:
        connection.execute('INSERT OR REPLACE INTO workspace VALUES (1, ?)', (value.model_dump_json(),))
    return {'saved': True}


def lab():
    url = os.getenv('LAB_URL')
    token = os.getenv('LAB_TOKEN')
    if url and token:
        return {'id': 0, 'name': 'Jenkins Lab', 'url': os.getenv('LAB_PUBLIC_URL', url),
                'internal': url, 'username': 'studio', 'token': token}


@app.get('/api/profiles')
def profiles():
    with closing(db()) as connection:
        rows = [dict(row) for row in connection.execute('SELECT id, name, url, username FROM profiles ORDER BY id')]
    local = lab()
    if local:
        rows.insert(0, {key: local[key] for key in ('id', 'name', 'url', 'username')})
    return rows


@app.post('/api/profiles')
def save_profile(value: Profile):
    url = urlsplit(value.url)
    if url.scheme not in {'http', 'https'} or not url.hostname or url.username or url.password or url.query or url.fragment:
        raise ValueError('Use an HTTP(S) Jenkins base URL without credentials, query or fragment')
    with closing(db()) as connection, connection:
        cursor = connection.execute('INSERT INTO profiles (name,url,username,token) VALUES (?,?,?,?)',
                                    (value.name, value.url.rstrip('/'), value.username, value.token))
        return {'id': cursor.lastrowid}


def profile_by_id(profile):
    if profile == 0 and lab():
        return lab()
    with closing(db()) as connection:
        row = connection.execute('SELECT * FROM profiles WHERE id = ?', (profile,)).fetchone()
    if not row:
        raise HTTPException(404, 'Connection profile not found')
    return dict(row)


def tls_verify():
    for key in ('STUDIO_CA_BUNDLE', 'SSL_CERT_FILE', 'SSL_CERT_DIR'):
        path = os.getenv(key)
        if path:
            return ssl.create_default_context(capath=path) if key == 'SSL_CERT_DIR' else ssl.create_default_context(cafile=path)
    context = ssl.create_default_context()
    return context if context.get_ca_certs() else True


class ArtifactoryLookup(BaseModel):
    parameter: ParameterInput
    samples: dict[str, str] = Field(default_factory=dict)
    username: str = ''
    password: SecretStr = SecretStr('')


@app.post('/api/artifactory/lookup')
def artifactory_lookup(body: ArtifactoryLookup):
    parameter = body.parameter.model_dump()
    if parameter['type'] not in artifactory.KINDS:
        raise HTTPException(422, 'Choose an Artifactory parameter')
    errors = list(artifactory.errors(parameter))
    if errors:
        raise HTTPException(422, '. '.join(errors))
    password = body.password.get_secret_value()
    auth = (body.username, password) if body.username else None
    if password and not auth:
        raise HTTPException(422, 'Enter the Artifactory username for this test')
    with httpx.Client(timeout=8, follow_redirects=False, trust_env=False, verify=tls_verify()) as client:
        def fetch(url, is_yaml):
            headers = {'Accept': 'application/yaml, application/x-yaml, text/yaml, */*' if is_yaml else 'application/json'}
            try:
                with client.stream('GET', url, auth=auth, headers=headers) as response:
                    if response.status_code != 200:
                        raise HTTPException(502, f'Artifactory HTTP {response.status_code} at {url}')
                    content = bytearray()
                    for chunk in response.iter_bytes():
                        content.extend(chunk)
                        if len(content) > 3_000_000:
                            raise HTTPException(502, f'Artifactory response is too large to preview at {url}')
            except httpx.RequestError:
                raise HTTPException(502, f'Could not connect to {url}. Check connectivity and the trusted CA.') from None
            try:
                return yaml.safe_load(content.decode('utf-8')) if is_yaml else json.loads(content)
            except (ValueError, yaml.YAMLError):
                raise HTTPException(502, f'Unexpected Artifactory response format at {url}') from None

        try:
            return artifactory.lookup(parameter, body.samples, fetch)
        except (TypeError, AttributeError, ValueError) as error:
            detail = str(error) if isinstance(error, ValueError) else 'Unexpected Artifactory response structure'
            raise HTTPException(422, detail) from None


def send(profile, method, path, content=None, params=None, allowed=()):
    with httpx.Client(timeout=30, trust_env=False, verify=tls_verify()) as client:
        response = client.request(method, profile.get('internal', profile['url']).rstrip('/') + path,
                                  auth=(profile['username'], profile['token']), params=params, content=content,
                                  headers={'Content-Type': 'application/xml; charset=UTF-8'} if content else None)
    if 300 <= response.status_code < 400 and response.status_code not in allowed:
        raise HTTPException(502, 'Jenkins redirected the request. Check the base URL, context path and sign-in settings.')
    if response.status_code >= 400 and response.status_code not in allowed:
        raise HTTPException(response.status_code if response.status_code < 500 else 502,
                            f'Jenkins HTTP {response.status_code} at {path}. Check the profile, permissions and job path.')
    return response


def parts(path):
    if path.endswith('/'):
        raise ValueError('Enter a job name after the final slash')
    path = path.lstrip('/')
    segments = path.split('/') if path else []
    if any(not segment.strip() or segment in ('.', '..') or any(char in segment for char in '\\?#%') for segment in segments):
        raise ValueError('Enter a Jenkins item path such as team/releases/build')
    return segments


def item(path):
    return ''.join(f'/job/{quote(part, safe="")}' for part in parts(path))


def revision(config):
    return hashlib.sha256(config.encode()).hexdigest()


def backup(profile, path, config):
    with closing(db()) as connection, connection:
        return connection.execute('INSERT INTO backups (profile,job,config) VALUES (?,?,?)',
                                  (profile, path, config)).lastrowid


def saved_config(profile, path):
    if not path:
        raise ValueError('Select a job')
    config = send(profile, 'GET', item(path) + '/config.xml').text
    if '<secret-redacted' in config or '<password>********</password>' in config:
        raise HTTPException(403, 'Jenkins returned redacted configuration. Use a profile with Job/Configure access.')
    return config


@app.get('/api/jenkins/test')
def test_connection(profile: int = 0):
    response = send(profile_by_id(profile), 'GET', '/whoAmI/api/json')
    try:
        data = response.json()
    except ValueError:
        raise HTTPException(502, 'Expected Jenkins JSON. Check the URL, context path and SSO configuration.')
    if not isinstance(data, dict) or not data.get('authenticated'):
        raise HTTPException(401, 'Jenkins did not authenticate this profile')
    return {'user': data.get('name'), 'version': response.headers.get('X-Jenkins')}


def inventory(profile):
    try:
        response = send(profile, 'GET', '/pluginManager/api/json',
                        params={'tree': 'plugins[shortName,version,active,enabled]'})
        plugins = response.json().get('plugins')
        if not isinstance(plugins, list) or not plugins or not all(isinstance(p, dict) and p.get('shortName') for p in plugins):
            return None
        return [{key: plugin.get(key) for key in ('shortName', 'version', 'active', 'enabled')} for plugin in plugins]
    except (HTTPException, httpx.RequestError, ValueError, AttributeError):
        return None


@app.get('/api/jenkins/inventory')
def server_inventory(profile: int = 0):
    identity = test_connection(profile)
    return {**identity, 'plugins': inventory(profile_by_id(profile))}


def detected_plugins(profile):
    """Collect indirect evidence with a bounded number of read-only requests."""
    from lxml import html, etree
    detected = set()
    pending = ['']
    candidates = []
    failures = (HTTPException, httpx.RequestError, ValueError, etree.ParserError)
    for _ in range(8):
        if not pending:
            break
        parent = pending.pop(0)
        try:
            entries = send(profile, 'GET', item(parent) + '/api/json',
                           params={'tree': 'jobs[name,_class]'}).json().get('jobs', [])
        except failures:
            continue
        for entry in entries:
            cls = entry.get('_class', '')
            path = '/'.join(filter(None, (parent, entry.get('name'))))
            if cls.endswith('Folder'):
                detected.add('cloudbees-folder')
            if cls.endswith(('Folder', 'MultiBranchProject')):
                pending.append(path)
            elif cls.endswith(('.WorkflowJob', '.FreeStyleProject')):
                if cls.endswith('.WorkflowJob'):
                    detected.update(('workflow-job', 'workflow-cps'))
                candidates.append(path)
        if len(candidates) >= 3 and 'workflow-job' in detected:
            break

    tags = {tag: kind for kind, tag in xml.TYPES.items()}
    tags[xml.extra.CURRENT_TOOL] = 'Tool Version'
    for path in candidates[:3]:
        try:
            page = html.fromstring(send(profile, 'GET', item(path) + '/configure').text)
        except failures:
            continue
        for url in page.xpath('//@href | //@src'):
            detected.update(re.findall(r'/plugin/([A-Za-z0-9_.-]+)/', url))
        for node in page.xpath('//*[@descriptorid or @class or @value]'):
            descriptor = node.get('descriptorid', '')
            if node.get('name') == 'parameterDefinitions':
                tag = descriptor.replace('_', '__').replace('$', '_-')
                detected.update(compatibility.PROVIDERS.get(tags.get(tag) or tags.get(descriptor), ()))
            for value in (descriptor, node.get('class', ''), node.get('value', '')):
                if 'hudson.plugins.git.GitSCM' in value:
                    detected.add('git')
                if 'workflow.cps.Cps' in value:
                    detected.add('workflow-cps')
    return detected


def check_plugins(profile, config, folders=False, enforce=False):
    installed = inventory(profile)
    detected = detected_plugins(profile) if installed is None else None
    result = compatibility.report(config, installed, folders, detected=detected)
    if enforce and result['blocked']:
        raise HTTPException(409, 'Missing or inactive Jenkins plugins: ' + ', '.join(result['blocked']))
    return {**result, 'available': installed is not None, 'server': profile['name'], 'url': profile['url']}


@app.post('/api/jenkins/review')
def review(body: Job):
    profile = profile_by_id(body.profile)
    segments = parts(body.path)
    if not segments or body.kind not in ('Pipeline', 'Freestyle'):
        raise ValueError('Choose a job type and enter a job path')
    test_connection(body.profile)
    existing = send(profile, 'GET', item(body.path) + '/api/json', params={'tree': 'name'}, allowed=(404,))
    if existing.status_code == 200:
        raise HTTPException(409, 'This job path already exists. Choose another name or use Update job.')
    missing_folder = False
    if len(segments) > 1:
        parent = item('/'.join(segments[:-1]))
        response = send(profile, 'GET', parent + '/api/json', params={'tree': 'name,_class'}, allowed=(404,))
        missing_folder = response.status_code == 404
        if not missing_folder and not response.json().get('_class', '').endswith('.Folder'):
            raise ValueError('The destination must be a regular Jenkins folder')
        if missing_folder and not body.create_folders:
            raise ValueError('The destination folder is missing. Enable folder creation or choose another folder.')
    template = saved_config(profile, body.template) if body.template else None
    config = body.new_config(template)
    return {'warnings': xml.warnings(config, body.parameters),
            'compatibility': check_plugins(profile, config, missing_folder)}


@app.get('/api/jenkins/jobs')
def jobs(profile: int = 0, path: str = ''):
    response = send(profile_by_id(profile), 'GET', item(path) + '/api/json', params={'tree': 'jobs[name,fullName,_class]'})
    return [{'name': job['name'], 'path': job.get('fullName') or '/'.join(filter(None, [path, job['name']])),
             'regularFolder': job.get('_class', '').endswith('.Folder'),
             'folder': job.get('_class', '').endswith(('Folder', 'MultiBranchProject', 'OrganizationFolder')),
             'class': job.get('_class', '')} for job in response.json().get('jobs', [])]


@app.get('/api/jenkins/folder-credentials')
def folder_credentials(folder: str, profile: int = 0):
    segments = parts(folder.strip('/'))
    if not segments or len(segments) > 32:
        raise ValueError('Choose a Jenkins folder with up to 32 levels')
    server = profile_by_id(profile)
    found, unavailable = {}, []
    for end in range(len(segments), 0, -1):
        path = '/'.join(segments[:end])
        response = send(server, 'GET', item(path) + '/credentials/store/folder/api/json',
                        params={'tree': 'domains[credentials[id]]'}, allowed=(403, 404))
        if response.status_code != 200:
            unavailable.append(path)
            continue
        domains = response.json().get('domains')
        if not isinstance(domains, dict):
            unavailable.append(path)
            continue
        for domain in domains.values():
            for entry in domain.get('credentials', []):
                key = entry.get('id')
                if isinstance(key, str) and key:
                    found.setdefault(key, path)
    return {'credentials': [{'id': key, 'folder': found[key]} for key in sorted(found)],
            'unavailable': unavailable}


@app.get('/api/jenkins/types')
def parameter_types(profile: int = 0, path: str = ''):
    from lxml import html
    if not path:
        # Use an existing configuration form to read the server's Add Parameter menu.
        queue = ['']
        for _ in range(12):
            if not queue:
                break
            entries = jobs(profile, queue.pop(0))
            path = next((entry['path'] for entry in entries if entry['class'].endswith(
                ('.FreeStyleProject', '.WorkflowJob'))), '')
            if path:
                break
            queue.extend(entry['path'] for entry in entries if entry['folder'])
    if not path:
        raise ValueError('Open an existing job through Connections to discover more parameter types.')
    response = send(profile_by_id(profile), 'GET', item(path) + '/configure')
    page = html.fromstring(response.text)
    types = {}
    for node in page.xpath('//*[@descriptorid and @name="parameterDefinitions"]'):
        descriptor = node.get('descriptorid')
        if not re.fullmatch(r'[a-zA-Z][a-zA-Z0-9_.$]*', descriptor):
            continue
        tag = descriptor.replace('_', '__').replace('$', '_-')
        label = ' '.join(node.xpath('./div[1]//text()[not(ancestor::a or ancestor::button)]')).strip().splitlines()
        types[tag] = dict(tag=tag, label=label[0].strip() if label else descriptor.split('.')[-1],
                          kind='Tool Version' if tag == xml.extra.CURRENT_TOOL else next((k for k, v in xml.TYPES.items() if v == tag), None))
    if not types:
        raise ValueError('Jenkins did not expose its parameter menu for this job.')
    return list(types.values())


@app.get('/api/jenkins/import')
def import_job(path: str, profile: int = 0):
    config = saved_config(profile_by_id(profile), path)
    parameters = xml.import_xml(config)
    return {'title': path, 'parameters': parameters, 'groups': [], 'warnings': xml.warnings(config, parameters)}


@app.post('/api/import')
def import_file(body: dict):
    if body.get('format') == 'xml':
        return Workspace(title='Imported configuration', parameters=xml.import_xml(body.get('content', '')))
    data = json.loads(body.get('content', ''))
    return Workspace.model_validate({'parameters': data} if isinstance(data, list) else data)


@app.post('/api/validate')
def validate(body: Workspace):
    return {'errors': xml.validate(body.parameters)}


@app.post('/api/export')
def export(body: Job):
    if body.kind not in {'Pipeline', 'Freestyle'}:
        raise ValueError('Select Pipeline or Freestyle')
    template = saved_config(profile_by_id(body.profile), body.template) if body.template else None
    parameters = body.ordered_parameters()
    config = body.new_config(template)
    path = body.path or 'parameter-example'
    job_url = item(path)
    profile = lab() if body.profile == 0 else profile_by_id(body.profile)
    url = (profile or {}).get('url', 'http://localhost:8080')
    cli_base = f'java -jar jenkins-cli.jar -s {shlex.quote(url)} -auth @jenkins-auth.txt'
    cli = f'{cli_base} update-job {shlex.quote(path)} < config.xml'
    cli_create = f'{cli_base} create-job {shlex.quote(path)} < config.xml'
    rest_base = 'curl --netrc-file jenkins.netrc -X POST -H "Content-Type: application/xml" --data-binary @config.xml'
    rest = f'{rest_base} {shlex.quote(url + job_url + "/config.xml")}'
    parent, name = '/'.join(parts(path)[:-1]), parts(path)[-1]
    rest_create = f'{rest_base} {shlex.quote(url + item(parent) + "/createItem?name=" + quote(name, safe=""))}'
    return {'config.xml': config, 'parameters.xml': xml.dump(xml.section(parameters, body.kind == 'Pipeline')),
            'studio.json': json.dumps(Workspace(**body.model_dump()).model_dump(), indent=2),
            'commands.txt': f'{cli}\n\n{cli_create}\n\n{rest}\n\n{rest_create}\n', 'job.groovy': xml.dsl(path, body.kind, parameters),
            'warnings': xml.warnings(config, parameters)}


@app.post('/api/jenkins/create')
def create(body: Job):
    profile = profile_by_id(body.profile)
    segments = parts(body.path)
    if not segments or body.kind not in {'Pipeline', 'Freestyle'}:
        raise ValueError('Choose a job type and enter a job path')
    template = saved_config(profile, body.template) if body.template else None
    config = body.new_config(template)
    check_plugins(profile, config, enforce=True)
    with mutation:
        parent = ''
        for segment in segments[:-1]:
            folder = '/'.join(filter(None, (parent, segment)))
            response = send(profile, 'GET', item(folder) + '/api/json', allowed=(404,))
            if response.status_code == 404:
                if not body.create_folders:
                    raise HTTPException(404, f'Folder not found: {folder}')
                send(profile, 'POST', item(parent) + '/createItem', params={'name': segment},
                     content=b'<com.cloudbees.hudson.plugins.folder.Folder><properties/></com.cloudbees.hudson.plugins.folder.Folder>')
            elif not response.json().get('_class', '').endswith('.Folder'):
                raise ValueError(f'{folder} is not a regular Jenkins folder')
            parent = folder
        send(profile, 'POST', item(parent) + '/createItem', content=config.encode(), params={'name': segments[-1]})
    return {'url': profile['url'] + item(body.path) + '/', 'disabled': True, 'warnings': xml.warnings(config, body.parameters)}


@app.post('/api/jenkins/diff')
def diff(body: Job):
    current = saved_config(profile_by_id(body.profile), body.path)
    proposed = xml.update(current, body.ordered_parameters())
    difference = ''.join(difflib.unified_diff(xml.dump(xml.parse(current)).splitlines(True), proposed.splitlines(True),
                                              'Jenkins config.xml', 'Proposed config.xml'))
    return {'diff': difference, 'revision': revision(current), 'warnings': xml.warnings(proposed, body.parameters),
            'compatibility': check_plugins(profile_by_id(body.profile), proposed)}


@app.post('/api/jenkins/update')
def update(body: Job):
    if not body.confirmed:
        raise HTTPException(409, 'Review the XML diff and explicitly confirm the update')
    profile = profile_by_id(body.profile)
    with mutation:
        current = saved_config(profile, body.path)
        if revision(current) != body.revision:
            raise HTTPException(409, 'Jenkins configuration changed. Generate a new XML diff.')
        proposed = xml.update(current, body.ordered_parameters())
        check_plugins(profile, proposed, enforce=True)
        backup_id = backup(body.profile, body.path, current)
        send(profile, 'POST', item(body.path) + '/config.xml', content=proposed.encode())
    return {'backup': backup_id}


@app.get('/api/jenkins/backups')
def backups(path: str, profile: int = 0):
    with closing(db()) as connection:
        return [dict(row) for row in connection.execute('SELECT id, created FROM backups WHERE profile=? AND job=? ORDER BY id DESC', (profile, path))]


@app.post('/api/jenkins/rollback/{backup_id}')
def rollback(backup_id: int, body: Job):
    if not body.confirmed:
        raise HTTPException(409, 'Explicitly confirm rollback')
    profile = profile_by_id(body.profile)
    with mutation:
        with closing(db()) as connection:
            row = connection.execute('SELECT config FROM backups WHERE id=? AND profile=? AND job=?', (backup_id, body.profile, body.path)).fetchone()
        if not row:
            raise HTTPException(404, 'Backup not found for this job')
        current = saved_config(profile, body.path)
        if body.revision and revision(current) != body.revision:
            raise HTTPException(409, 'Jenkins configuration changed. Review the job before restoring a backup.')
        check_plugins(profile, row['config'], enforce=True)
        undo = backup(body.profile, body.path, current)
        send(profile, 'POST', item(body.path) + '/config.xml', content=row['config'].encode())
    return {'backup': undo}


if (dist / 'assets').is_dir():
    app.mount('/assets', StaticFiles(directory=dist / 'assets'), name='assets')


@app.get('/')
def index():
    if not (dist / 'index.html').exists():
        raise HTTPException(503, 'Build the frontend with npm run build in web/')
    return FileResponse(dist / 'index.html')
