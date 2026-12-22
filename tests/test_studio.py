import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from studio import main, extra, compatibility, parameters as xml
from studio.access import protect_studio, studio_password


class StudioTests(unittest.TestCase):
    def test_artifactory_folders_round_trip_through_jenkins_config(self):
        parameter = main.ParameterInput(
            name='ARTIFACT_FOLDER', type='Artifactory Folders',
            serverUrl='https://artifactory.example.com/artifactory', projectKey='x',
            repoName='x-foo', folderPath='releases/helm charts', gitCredentials='artifactory-reader',
            choiceType='PT_MULTI_SELECT', artifactSort='desc',
        ).model_dump()
        config = xml.new_config('Freestyle', [parameter])
        node = xml.parse(config).find('.//org.biouno.unochoice.ChoiceParameter')
        source = xml.val(node, 'script/secureScript/script')
        self.assertEqual(xml.val(node, 'choiceType'), 'PT_MULTI_SELECT')
        self.assertEqual(xml.val(node, 'script/secureScript/sandbox'), 'false')
        self.assertEqual(xml.val(node, 'script/secureFallbackScript/sandbox'), 'true')
        imported, = xml.import_xml(config)
        for field in ('type', 'serverUrl', 'projectKey', 'repoName', 'folderPath',
                      'gitCredentials', 'choiceType', 'artifactSort'):
            self.assertEqual(imported[field], parameter[field])
        self.assertNotIn('script', xml.artifactory.read(source))
        self.assertIsNone(xml.artifactory.read(source + '\nreturn []'))
        required, unknown = compatibility.requirements(config)
        self.assertEqual(set(required), {'uno-choice', 'script-security', 'credentials'})
        self.assertFalse(unknown)
        edited = xml.update(config, [{**imported, 'folderPath': 'latest'}])
        self.assertEqual(xml.import_xml(edited)[0]['folderPath'], 'latest')

    def test_artifactory_folders_reject_invalid_source(self):
        parameter = {
            'type': 'Artifactory Folders', 'name': 'FOLDER',
            'serverUrl': 'https://reader@artifactory.example.com/artifactory',
            'repoName': 'foo/bar', 'folderPath': '../releases',
        }
        self.assertEqual(len(xml.validate([parameter])), 3)

    def test_artifactory_helm_round_trip_and_plugin_requirements(self):
        parameter = main.ParameterInput(
            name='APP_VERSION', type='Artifactory Helm', serverUrl='https://example.com/artifactory',
            repoName='foo', projectKey='x', helmChart='my-chart', helmField='appVersion',
            helmIndexPath='releases/helm charts/index.yaml', choiceType='PT_MULTI_SELECT',
        ).model_dump()
        config = xml.new_config('Pipeline', [parameter])
        imported, = xml.import_xml(config)
        for field in ('type', 'helmField', 'helmChart', 'helmIndexPath', 'choiceType', 'repoName', 'projectKey'):
            self.assertEqual(imported[field], parameter[field])
        required, unknown = compatibility.requirements(config)
        self.assertEqual(required['snakeyaml-api'], {'APP_VERSION'})
        self.assertFalse(unknown)
        self.assertEqual(xml.validate([{**imported, 'helmField': 'name', 'helmChart': ''}]), [])
        self.assertTrue(xml.validate([{**imported, 'helmChart': ''}]))
        self.assertTrue(xml.validate([{**imported, 'helmIndexPath': '../index.yaml'}]))

    def test_artifactory_cascading_configuration(self):
        base = {'serverUrl': 'https://example.com/artifactory', 'projectKey': 'x'}
        parameters = [
            {**base, 'type': 'Artifactory Repositories', 'name': 'REPO'},
            {**base, 'type': 'Artifactory Helm', 'name': 'CHART', 'helmField': 'name',
             'repositoryParameter': 'REPO'},
            {**base, 'type': 'Artifactory Helm', 'name': 'VERSION', 'helmField': 'combined',
             'repositoryParameter': 'REPO', 'chartParameter': 'CHART'},
            {**base, 'type': 'Artifactory Folders', 'name': 'FOLDER', 'repositoryParameter': 'REPO'},
            {**base, 'type': 'Artifactory Helm Packages', 'name': 'PACKAGE', 'repositoryParameter': 'REPO',
             'folderParameter': 'FOLDER'},
        ]
        config = xml.new_config('Freestyle', parameters)
        nodes = xml.parse(config).findall('.//org.biouno.unochoice.CascadeChoiceParameter')
        self.assertEqual([xml.val(n, 'referencedParameters') for n in nodes],
                         ['REPO', 'REPO,CHART', 'REPO', 'REPO,FOLDER'])
        for expected, imported in zip(parameters, xml.import_xml(config)):
            for key, value in expected.items():
                self.assertEqual(imported[key], value)
        self.assertTrue(xml.validate([{**parameters[2], 'chartParameter': 'VERSION'}, *parameters[:2]]))

    def test_artifactory_lookup_reports_values_and_http_status(self):
        def response(request):
            self.assertEqual(request.headers['Authorization'], 'Basic dXNlcjpwYXNz')
            if request.url.path == '/artifactory/api/repositories':
                self.assertEqual(request.url.params['project'], 'x')
                return httpx.Response(200, json=[{'key': 'foo'}])
            if request.url.path == '/artifactory/api/helm/foo/index.yaml':
                return httpx.Response(200, text='entries: {demo: [{version: 1.2.0, appVersion: "3.0"}]}')
            return httpx.Response(404)

        body = main.ArtifactoryLookup(
            parameter=main.ParameterInput(
                type='Artifactory Helm', name='VERSION', serverUrl='https://example.com/artifactory',
                projectKey='x', repositoryParameter='REPO', chartParameter='CHART', helmField='combined',
            ),
            samples={'REPO': 'foo', 'CHART': 'demo'}, username='user', password='pass',
        )
        client = httpx.Client(transport=httpx.MockTransport(response))
        with patch.object(main.httpx, 'Client', return_value=client):
            result = main.artifactory_lookup(body)
        self.assertEqual(result['choices'], [{'value': '1.2.0', 'label': 'Chart 1.2.0 · App 3.0'}])
        body.parameter.helmIndexPath = 'releases/index.yaml'
        client = httpx.Client(transport=httpx.MockTransport(response))
        with patch.object(main.httpx, 'Client', return_value=client), self.assertRaises(HTTPException) as raised:
            main.artifactory_lookup(body)
        self.assertIn('HTTP 404 at https://example.com/artifactory/foo/releases/index.yaml', raised.exception.detail)

    def test_local_access_checks_host_and_origin_without_password(self):
        app = FastAPI()
        app.middleware('http')(protect_studio(None))

        @app.api_route('/api/workspace', methods=['GET', 'PUT'])
        def workspace():
            return {'ok': True}

        with TestClient(app, base_url='http://localhost:8085') as client:
            self.assertEqual(client.get('/api/workspace').status_code, 200)
            self.assertEqual(client.get('/api/workspace', headers={'Host': 'other.example'}).status_code, 403)
            self.assertEqual(client.get('/api/workspace', headers={'X-Forwarded-Host': 'other.example'}).status_code, 403)
            self.assertEqual(client.get('/api/workspace', headers={'Sec-Fetch-Site': 'cross-site'}).status_code, 403)
            self.assertEqual(client.put('/api/workspace', headers={'Origin': 'http://localhost:4000'}).status_code, 403)
            self.assertEqual(client.put('/api/workspace', headers={'Origin': 'http://localhost:8085'}).status_code, 200)

    def test_studio_password_persists(self):
        with TemporaryDirectory() as directory, patch.dict(os.environ, {}, clear=True):
            path = Path(directory)
            password = studio_password(path)
            self.assertEqual(studio_password(path), password)
            self.assertGreaterEqual(len(password), 32)
            if os.name == 'posix':
                self.assertEqual((path / '.studio-password').stat().st_mode & 0o777, 0o600)

    def test_configured_password_is_used_without_creating_a_generated_password(self):
        with TemporaryDirectory() as directory, patch.dict(os.environ, {'STUDIO_PASSWORD': 'fixture'}):
            path = Path(directory)
            self.assertEqual(studio_password(path), 'fixture')
            self.assertFalse((path / '.studio-password').exists())

    def test_browser_sign_in_issues_secure_cookie_and_sign_out_revokes_it(self):
        app = FastAPI()
        app.middleware('http')(protect_studio('example-test-password', username='jenkins'))

        @app.get('/')
        def home():
            return {'ok': True}

        with TestClient(app, base_url='https://studio.example') as client:
            redirect = client.get('/', follow_redirects=False)
            self.assertEqual((redirect.status_code, redirect.headers['location']), (303, '/login'))
            self.assertIn('Sign in', client.get('/login').text)
            form = {'username': 'jenkins', 'password': 'example-test-password'}
            invalid = client.post('/login', data={**form, 'password': 'incorrect'})
            self.assertEqual(invalid.status_code, 401)
            denied = client.post('/login', data=form, headers={'Origin': 'https://other.example'})
            self.assertEqual(denied.status_code, 403)
            response = client.post('/login', data=form, follow_redirects=False)
            self.assertEqual(response.status_code, 303)
            cookie = response.headers['set-cookie']
            self.assertIn('HttpOnly', cookie)
            self.assertIn('Secure', cookie)
            self.assertIn('SameSite=lax', cookie)
            self.assertEqual(client.get('/api/session').json(), {'browserSession': True})
            token = client.cookies.get('studio_session')
            self.assertEqual(client.post('/logout', follow_redirects=False).headers['location'], '/login')
            self.assertEqual(client.get('/api/session', headers={'Cookie': f'studio_session={token}'}).status_code, 401)

    def test_form_and_basic_auth_share_attempt_limit(self):
        app = FastAPI()
        app.middleware('http')(protect_studio('fixture-pass', username='jenkins'))
        with TestClient(app) as client:
            for _ in range(8):
                response = client.get('/api/session', auth=('jenkins', 'incorrect'))
                self.assertEqual(response.status_code, 401)
            response = client.post('/login', data={'username': 'jenkins', 'password': 'fixture-pass'})
            self.assertEqual(response.status_code, 429)

    def test_browser_navigation_and_favicon_do_not_trigger_basic_auth(self):
        app = FastAPI()
        app.middleware('http')(protect_studio('fixture-pass', username='jenkins'))

        @app.get('/api/private')
        def private():
            return {'ok': True}

        with TestClient(app, base_url='https://studio.example', follow_redirects=False) as client:
            for method in ('GET', 'HEAD'):
                favicon = client.request(method, '/favicon.ico')
                self.assertEqual(favicon.status_code, 404)
                self.assertNotIn('www-authenticate', favicon.headers)
                navigation = client.request(method, '/workspace', headers={'Accept': 'text/html, */*'})
                self.assertEqual((navigation.status_code, navigation.headers['location']), (303, '/login'))
                self.assertNotIn('www-authenticate', navigation.headers)
            for headers in ({'Accept': 'text/html'}, {'Sec-Fetch-Mode': 'cors'}):
                response = client.get('/api/private', headers=headers)
                self.assertEqual(response.status_code, 401)
                self.assertNotIn('www-authenticate', response.headers)
            response = client.get('/api/private')
            self.assertEqual(response.status_code, 401)
            self.assertIn('Basic', response.headers['www-authenticate'])
            self.assertEqual(client.get('/api/private', auth=('jenkins', 'fixture-pass')).json(), {'ok': True})

    def test_studio_api_requires_authentication_and_same_origin(self):
        password = studio_password(main.db_path.parent)
        with TestClient(main.app) as client:
            self.assertEqual(client.get('/api/health').status_code, 200)
            anonymous = client.get('/api/profiles')
            self.assertEqual(anonymous.status_code, 401)
            self.assertIn('Basic', anonymous.headers['WWW-Authenticate'])
            self.assertEqual(client.get('/api/profiles', auth=('studio', 'wrong')).status_code, 401)
            self.assertEqual(client.post('/api/jenkins/create', json={}).status_code, 401)
            client.auth = ('studio', password)
            self.assertEqual(client.get('/api/profiles').status_code, 200)
            denied = client.post('/api/validate', json={}, headers={'Origin': 'https://other.example'})
            self.assertEqual(denied.status_code, 403)
            response = client.post('/api/validate', json={}, headers={'Origin': 'http://testserver'})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json(), {'errors': []})

    def test_tls_precedence(self):
        with patch.dict(os.environ, {}, clear=True), patch('ssl.create_default_context') as context:
            context.return_value.get_ca_certs.return_value = []
            self.assertIs(main.tls_verify(), True)
            context.return_value.get_ca_certs.return_value = [{}]
            self.assertIs(main.tls_verify(), context.return_value)
            for key, arg in [
                ('SSL_CERT_DIR', 'capath'),
                ('SSL_CERT_FILE', 'cafile'),
                ('STUDIO_CA_BUNDLE', 'cafile'),
            ]:
                os.environ[key] = key
                main.tls_verify()
                context.assert_called_with(**{arg: key})

    def test_paths(self):
        self.assertEqual(main.item('/team/a b'), '/job/team/job/a%20b')
        self.assertEqual(main.item(''), '')
        for path in ('team/', 'a//b', '../build'):
            with self.assertRaises(ValueError):
                main.parts(path)

    @patch('studio.main.test_connection')
    @patch('studio.main.profile_by_id')
    @patch('studio.main.send')
    def test_folder(self, send, profile, connection):
        body = main.Job(path='team/build')
        missing = httpx.Response(404)
        send.side_effect = [missing, httpx.Response(200, json={'_class': 'org.OrganizationFolder'})]
        with self.assertRaisesRegex(ValueError, 'regular Jenkins folder'):
            main.review(body)
        regular = httpx.Response(200, json={'_class': 'org.Folder'})
        send.side_effect = [missing, regular, regular, httpx.Response(200)]
        with patch('studio.main.check_plugins', return_value={}):
            profile.return_value = {'url': 'https://example.org'}
            main.review(body)
            main.create(body)
        posts = [c.args[2] for c in send.call_args_list if c.args[1] == 'POST']
        self.assertEqual(posts, ['/job/team/createItem'])

    def test_round_trip(self):
        self.assertEqual(len(extra.FIELDS), 16)
        for kind in extra.FIELDS:
            with self.subTest(kind=kind):
                values = {k: 'example' for k in extra.REQUIRED.get(kind, [])}
                values.update(
                    serverUrl='https://example.org',
                    restEndpoint='https://example.org/api',
                    options=['blue', 'red'],
                    defaultNodes='node1, node2',
                    gitCredentials='svc',
                    valueExpression='$.items[*]',
                    default='sample',
                    tagsDir='https://svn.example.org',
                )
                body = main.Job(parameters=[dict(type=kind, name='DEMO', **values)])
                config = body.new_config(None)
                self.assertIn(extra.TYPES[kind], config)
                imported = main.Job(parameters=xml.import_xml(config))
                self.assertEqual(imported.parameters[0]['type'], kind)
                self.assertEqual(imported.new_config(None), config)
                self.assertIn(extra.PROVIDERS[kind][0], compatibility.requirements(config)[0])
                if kind == 'Non-Stored Password':
                    self.assertNotIn('sample', body.model_dump_json())
                    self.assertNotIn('defaultValue', config)

    def test_tool_alias(self):
        tag = extra.CURRENT_TOOL
        data = f'<parameterDefinitions><{tag}><name>T</name><toolName>Maven</toolName></{tag}></parameterDefinitions>'
        body = main.Job(parameters=xml.import_xml(data))
        self.assertIn(tag, body.new_config(None))

    def test_required_fields(self):
        for kind in extra.REQUIRED:
            self.assertTrue(xml.validate([dict(name='FIELD', type=kind)]))

    @patch('studio.main.send')
    def test_fallback(self, send):
        config = main.Job(parameters=[dict(type='Hidden Parameter', name='PARAM')]).new_config(None)
        send.side_effect = [
            main.HTTPException(403),
            httpx.Response(200, json={'jobs': [{'name': 'team', '_class': 'org.Folder'}]}),
            httpx.Response(200, json={'jobs': [{'name': 'build', '_class': 'org.WorkflowJob'}]}),
            httpx.Response(
                200,
                text="""<a href="/plugin/git/help"></a>
            <div name="parameterDefinitions" descriptorid="com.wangyin.parameter.WHideParameterDefinition"></div>""",
            ),
        ]
        result = main.check_plugins({'url': 'https://example.org', 'name': 'lab'}, config, folders=True)
        self.assertFalse(result['available'])
        self.assertEqual({c['status'] for c in result['checks']}, {'Detected'})
        self.assertEqual(
            {c['plugin'] for c in result['checks']},
            {'workflow-cps', 'workflow-job', 'cloudbees-folder', 'hidden-parameter'},
        )
        self.assertEqual(compatibility.report(config, None)['checks'][0]['status'], 'Unverified')
        with patch('studio.main.detected_plugins') as fallback:
            send.side_effect = None
            send.return_value = httpx.Response(
                200, json={'plugins': [dict(shortName='hidden-parameter', active=False)]}
            )
            result = main.check_plugins({'name': 'lab', 'url': 'https://example.org'}, config)
            fallback.assert_not_called()
            self.assertIn('hidden-parameter', result['blocked'])
