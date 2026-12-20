import os
import unittest
from unittest.mock import patch

import httpx
from studio import main, extra, compatibility, parameters as xml


class StudioTests(unittest.TestCase):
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
