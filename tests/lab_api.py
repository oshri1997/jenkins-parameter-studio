"""Integration checks against the live Compose Lab. Run from the project root."""
import json
import sys
from pathlib import Path

import httpx
from lxml import etree


ROOT = Path(__file__).resolve().parents[1]
SETTINGS = dict(line.split('=', 1) for line in (ROOT / '.env').read_text().splitlines() if line and not line.startswith('#'))
STUDIO = 'http://localhost:' + SETTINGS['STUDIO_PORT']
JENKINS = 'http://localhost:' + SETTINGS['JENKINS_PORT']
FIXTURES = ROOT / 'tests' / 'fixtures'


def parameter(kind, name, **settings):
    return dict(id=name, type=kind, name=name, rules=[], **settings)


def run():
    FIXTURES.mkdir(exist_ok=True)
    with httpx.Client(base_url=STUDIO, timeout=35) as studio, httpx.Client(
        base_url=JENKINS, auth=('studio', SETTINGS['LAB_TOKEN']), timeout=35
    ) as jenkins:
        def api(route, payload=None, status=200):
            response = studio.get('/api' + route) if payload is None else studio.post('/api' + route, json=payload)
            assert response.status_code == status, (route, response.status_code, response.text[:600])
            return response.json()

        def jen(method, path, **kwargs):
            response = jenkins.request(method, path, **kwargs)
            assert response.status_code < 400, (path, response.status_code, response.text[:600])
            return response

        version = api('/jenkins/test')['version']
        assert 'token' not in api('/profiles')[0]
        plugins = jen('GET', '/pluginManager/api/json', params={'tree': 'plugins[shortName,version,active,enabled]'}).json()['plugins']
        plugin_set = {p['shortName'] for p in plugins if p['active'] and p['enabled']}
        required = set((ROOT / 'tests' / 'lab' / 'plugins.txt').read_text().split()) | {'script-security'}
        assert required <= plugin_set, required - plugin_set
        assert all(p['active'] and p['enabled'] for p in plugins), [p['shortName'] for p in plugins if not p['active'] or not p['enabled']]
        (FIXTURES / 'jenkins-installed-plugins.json').write_text(json.dumps({'jenkins': version, 'plugins': sorted(plugins, key=lambda p: p['shortName'])}, indent=2) + '\n')
        print(f'Jenkins {version}: all {len(plugins)} plugins active, including every requested plugin and Script Security.')

        path = 'studio-lab/releases/parameter-demo'
        job = '/job/studio-lab/job/releases/job/parameter-demo'
        assert any(p['folder'] and p['name'] == 'releases' for p in api('/jenkins/jobs?path=studio-lab'))
        original = jen('GET', job + '/config.xml').content
        imported = api('/jenkins/import?path=' + path)
        from_fixture = api('/import', {'format': 'xml', 'content': (FIXTURES / 'jenkins-parameter-demo.xml').read_text()})
        expected = ['BUILD_TYPE', 'DEV_SERVER', 'GIT_TAG', 'GIT_BRANCH']
        assert [p['name'] for p in imported['parameters']] == expected == [p['name'] for p in from_fixture['parameters']]
        assert [p['type'] for p in imported['parameters']] == ['Choice'] + ['Reactive Reference'] * 3
        warning_template = {'kind': 'Pipeline', 'path': 'studio-lab/releases/jenkinsfile-warning',
                            'parameters': [parameter('String', 'DECLARED')], 'create_folders': True}
        warning_path = '/job/studio-lab/job/releases/job/jenkinsfile-warning'
        if jenkins.get(warning_path + '/config.xml').status_code == 404:
            api('/jenkins/create', warning_template)
            warning_config = etree.fromstring(jen('GET', warning_path + '/config.xml').content)
            warning_config.find('definition/script').text = "pipeline { agent any; parameters { string(name: 'DECLARED', defaultValue: 'value') }; stages { stage('Lab') { steps { echo 'Lab' } } } }"
            jen('POST', warning_path + '/config.xml', content=etree.tostring(warning_config), headers={'Content-Type': 'application/xml'})
        assert any('Jenkinsfile' in warning for warning in api('/jenkins/diff', warning_template)['warnings'])
        prepared = {'path': path, 'parameters': [*imported['parameters'], parameter('String', 'INTEGRATION_NOTE', default='checked')]}
        exported = api('/export', prepared)
        assert all(key in exported for key in ('config.xml', 'parameters.xml', 'studio.json', 'job.groovy', 'commands.txt'))
        assert len(api('/import', {'format': 'json', 'content': exported['studio.json']})['parameters']) == 5
        diff = api('/jenkins/diff', prepared)
        assert 'INTEGRATION_NOTE' in diff['diff'] and 'echo' not in diff['diff']
        api('/jenkins/update', prepared, 409)
        api('/jenkins/update', {**prepared, 'confirmed': True, 'revision': 'stale'}, 409)
        updated = api('/jenkins/update', {**prepared, 'confirmed': True, 'revision': diff['revision']})
        current = etree.fromstring(jen('GET', job + '/config.xml').content)
        assert current.findtext('definition/script') == etree.fromstring(original).findtext('definition/script')
        assert current.findtext('disabled') == 'true'
        assert len(current.xpath(".//parameterDefinitions/*[name='INTEGRATION_NOTE']")) == 1
        api(f'/jenkins/rollback/{updated["backup"]}', prepared, 409)
        api(f'/jenkins/rollback/{updated["backup"]}', {**prepared, 'confirmed': True})
        restored = jen('GET', job + '/config.xml').content
        assert original == restored, 'Jenkins returned different XML after rollback'
        print('Nested browsing, XML and JSON import/export, diff, confirmation, stale revision, backup, Jenkinsfile warning and byte-for-byte rollback passed. Pipeline script unchanged.')

        duplicate = [parameter('String', 'A'), parameter('String', 'A')]
        cyclic = [parameter('Reactive', 'A', refs=['B']), parameter('Reactive', 'B', refs=['A'])]
        assert 'Duplicate parameter' in api('/validate', {'parameters': duplicate})['errors'][0]
        assert 'Dependency cycle' in api('/validate', {'parameters': cyclic})['errors'][0]
        print('Duplicate names and dependency cycles rejected.')

        # The template supplies the SCM. The parameter itself only selects from the configured remote.
        template = 'studio-lab/releases/git-template'
        template_job = '/job/studio-lab/job/releases/job/git-template'
        parent = '/job/studio-lab/job/releases'
        if jenkins.get(template_job + '/config.xml').status_code == 404:
            config = b'''<project><properties/><scm class="hudson.plugins.git.GitSCM">
                <configVersion>2</configVersion><userRemoteConfigs><hudson.plugins.git.UserRemoteConfig>
                <url>git://127.0.0.1/demo.git</url></hudson.plugins.git.UserRemoteConfig></userRemoteConfigs>
                <branches><hudson.plugins.git.BranchSpec><name>*/main</name></hudson.plugins.git.BranchSpec></branches>
                <extensions/></scm><disabled>true</disabled><builders/><publishers/><buildWrappers/></project>'''
            jen('POST', parent + '/createItem', params={'name': 'git-template'}, content=config,
                headers={'Content-Type': 'application/xml'})

        rules = [{'action': 'options', 'join': 'AND', 'value': 'tag-a,tag-b', 'tests': [{'field': 'MODE', 'op': 'eq', 'value': 'TAG'}]}]
        dynamic = [parameter('Active Choices', 'MODE', options=['DEV', 'TAG'], default='DEV'),
                   {**parameter('Reactive', 'ARTIFACT', options=['dev-a', 'dev-b']), 'rules': rules},
                   parameter('Active Choices', 'FALLBACK', script="throw new Exception('fallback check')", fallback="return ['safe-value']"),
                   parameter('Git Parameter', 'REPO_TAG', gitType='PT_TAG', repository='.*demo[.]git'),
                   parameter('Credentials', 'KEY'), parameter('Editable Choice', 'TARGET', options=['alpha','beta'], default='beta'),
                   parameter('Validating String', 'VERSION', regex=r'v\d+[.]\d+', default='v1.2'),
                   parameter('File', 'UPLOAD'), parameter('Multi-line String', 'NOTES'), parameter('Boolean', 'DRY_RUN'),
                   parameter('Password', 'PASSWORD')]
        dynamic_path = 'studio-lab/releases/plugin-test'
        dynamic_job = '/job/studio-lab/job/releases/job/plugin-test'
        body = {'path': dynamic_path, 'kind': 'Freestyle', 'template': template, 'parameters': dynamic}
        if jenkins.get(dynamic_job + '/config.xml').status_code == 404:
            assert api('/jenkins/create', body)['disabled'] is True
        else:
            review = api('/jenkins/diff', body)
            api('/jenkins/update', {**body, 'confirmed': True, 'revision': review['revision']})
        actual = jen('GET', dynamic_job + '/config.xml').content
        (FIXTURES / 'jenkins-plugin-test.xml').write_bytes(actual)
        root = etree.fromstring(actual)
        assert root.findtext('scm/userRemoteConfigs/hudson.plugins.git.UserRemoteConfig/url') == 'git://127.0.0.1/demo.git'
        assert root.findtext('disabled') == 'true'
        imported_dynamic = api('/jenkins/import?path=' + dynamic_path)['parameters']
        assert [(p['type'],p['name']) for p in imported_dynamic] == [(p['type'],p['name']) for p in dynamic], [(p['type'],p['name']) for p in imported_dynamic]
        print('Freestyle created from existing SCM template; Jenkins retained every plugin test parameter type.')


if __name__ == '__main__':
    try:
        run()
    except AssertionError as error:
        print(f'Lab check failed: {error}', file=sys.stderr)
        raise
