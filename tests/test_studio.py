import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient
from studio import main, extra, compatibility, parameters as xml
from studio.access import protect_studio, studio_password


class StudioTests(unittest.TestCase):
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
