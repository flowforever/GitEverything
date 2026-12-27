"""Read-only candidate proof for Linux GE-MR-006, using exactly 3 historical
frozen native jobs. No ledger writes or formal admission. Full producer and
consumer provenance is mandatory in the live audit; verify_reports is also
exercised by negative tests, which do not represent actual evidence.
"""
import argparse
import hashlib
import importlib.util
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('historical_scope', HERE / 'e2e-historical-scope-audit.py')
scope = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scope)
req = scope.req
frozen = scope.frozen
HEAD = '8ab71402c47edbb9b2a54f38a72a17c11c1f4aa8'
TREE = '227020fdbfca6435cb91516d941225949c0f8713'
RUN = 52118199801
SCOPE_JOB = 161156668082
PINS = {
    'unique': (161156815481, 17980090337, 116334, '7aa198eeb8c3143ebc87698b2f195b352e8c6870b9022bbf537df62f332eaeeb'),
    'missing': (161156815382, 17978878857, 40689, '681b0aa3ae7b4317dde37d17bbcfcce6704c5dacba218697c331825e900caefc'),
    'ambiguous': (161156815267, 17979706784, 42176, 'b925b36ee901ce0a0bd4291cff22a705a9dd6da7482be9c54e89d6870e17b691'),
}
GL = 'gitlab.e2e.test'
GH = 'github.e2e.test'
ROUTE = '/api/v4/projects/team%2Fproject/merge_requests/4/changes'
ORIGIN = 'https://gitlab.e2e.test/team/project.git'
CLI_PIN = 'd642b6139f2d2e380b328ec95cb72034aae8513b464b0ec65cf667b8f224a4fc'
HEX40 = re.compile('[0-9a-f]{40}')
HEX64 = re.compile('[0-9a-f]{64}')


def journey(mode):
    req(mode in PINS, 'unknown MR local mode')
    return 'mr-local' if mode == 'unique' else 'mr-local-' + mode


def scenario(mode):
    return 'forge-gui-' + journey(mode)


def oid(value):
    return isinstance(value, str) and bool(HEX40.fullmatch(value))


def blob(value):
    payload = value.encode()
    return hashlib.sha1(b'blob ' + str(len(payload)).encode() + b'\0' + payload).hexdigest()


def verify_comparison(rows, mode, root, base, head):
    req(oid(base) and oid(head) and base != head, 'invalid exact base/head')
    names = ['FixtureCheckout', 'FixtureLinked']
    values = [(base, 'main', 'before\n', 'before\n', ''),
              (head, 'fixture/not-mr' if mode == 'missing' else 'fixture/change-4',
               'local-staged\n', 'local-unstaged\n', 'MM fixture.txt\n')]
    if mode == 'ambiguous':
        names += ['FixtureOtherCheckout', 'FixtureOtherLinked']
        values += [(base, 'main', 'before\n', 'before\n', ''),
                   (head, 'fixture/change-4', 'another-local-staged\n',
                    'another-local-unstaged\n', 'MM fixture.txt\n')]
    req(isinstance(rows, list) and len(rows) == len(names), 'wrong number of exact local roots')
    parents = set()
    for row, name, (rev, branch, staged, working, status) in zip(rows, names, values):
        path = Path(row['dir'])
        req(path.name == name and path.parent.parent == Path(root)
            and re.fullmatch(r'signed-forge-[A-Za-z0-9]+', path.parent.name), 'wrong private comparison path')
        parents.add(str(path.parent))
        req(row['head'] == rev and row['branch'] == branch and row['origin'] == ORIGIN
            and row['file'] == working and row['status'] == status
            and row['index'] == '100644 ' + blob(staged) + ' 0\tfixture.txt\n',
            'wrong branch, exact origin, HEAD, index or working bytes')
    req(len(parents) == 1 and len({r['dir'] for r in rows}) == len(rows), 'mixed comparison roots')


def verify_report(mode, q, network, processes):
    want = scenario(mode)
    req(q['schemaVersion'] == 1 and q['journey'] == journey(mode) and q['scenario'] == want
        and q['platform'] == 'linux' and q['layer'] == 'native-forge-gui-candidate'
        and q['sourceSha'] == HEAD and q['sourceTree'] == TREE and q['sourceIdentity'] == scope.ident(HEAD, TREE)
        and q['githubRunId'] == str(RUN) and q['pinsSha256'] == CLI_PIN and q['applicationSha256'] == frozen.BINARY
        and q['outcome'] == 'subchecks-passed' and q['caseAdmitted'] is False and q['realAccountUsed'] is False
        and q['remoteWrites'] is False and q['localGitUnchanged'] is True and 'error' not in q,
        'wrong exact report context or scope')
    checks = q['checks']
    req(len(checks) == 1, 'missing/extra MR local marker')
    check = checks[0]
    req(check['name'] == 'actual native MR Local Changes ' + mode + ' association and remote Diff isolation'
        and check['result'] == 'passed' and check['mode'] == mode, 'wrong exact mode marker')
    wanted = 'matched' if mode == 'unique' else mode
    diag = check['diagnostic']
    req(isinstance(diag, list) and diag and all(set(x) == {'at', 'event'} and type(x['at']) is int and x['at'] > 0 for x in diag) and [x['at'] for x in diag] == sorted(x['at'] for x in diag), 'missing persisted diagnostic events')
    starts = [i for i, x in enumerate(diag) if x['event'] == 'mr_local_association_started']
    req(starts, 'missing association start')
    events = [x['event'] for x in diag[starts[-1] + 1:] if x['event'].startswith('mr_local_association_')]
    req(events and set(events) == {'mr_local_association_' + wanted}, 'wrong/mixed terminal association outcome')
    req(q['comparisonBefore'] == q['comparisonAfter'] and q['beforeGit'] == q['afterGit'], 'local Git mutation')
    before = q['beforeGit']
    req(oid(before['head'].rstrip('\n')) and oid(before['index'].rstrip('\n')) and before['status'] == ' M e2e-file.txt\n'
        and before['remotes'] == '' and before['fileSha256'] == scope.sha(b'base\nchanged\n'),
        'wrong unrelated Git baseline')
    verify_comparison(q['comparisonBefore'], mode, network['fixtureRoot'], check['base'], check['head'])
    # Actual authenticated genuine app-child glab process on exact changes
    # route, distinct from the never-admitted command preflight.
    journal = q['appRequests']
    req(journal and all(r['host'] in (GL, GH) and
        r['account'] == 'fixture-user' and r['stage'] == 'released' and
        (r['method'] == 'GET' or r['method'] == 'POST' and r['path'] == '/api/graphql')
        and not r.get('mutation') for r in journal), 'remote write or foreign authority')
    req(any(r['host'] == GL and r['method'] == 'GET' and r['path'] == ROUTE
            and r['status'] == 200 and r['stage'] == 'released' and r['account'] == 'fixture-user' for r in journal), 'missing successful exact MR changes response')
    pids = {int(r['pid']) for r in processes['launches']}
    traces = [r for r in q['cliProcessTraces'] if r['host'] == GL and r['method'] == 'GET' and r['path'] == ROUTE]
    req(traces and all(r['account'] == 'fixture-user' and r['stage'] == 'received' and r['outcome'] == 'normal' and r['processes'] and all(p['uid'] == network['uid']
        and p['netns'] == network['privateNetns'] and p['mountns'] == network['privateMountns']
        and p['parentNetns'] == network['privateNetns'] and p['exe'] == '/opt/ge-e2e-forge-bin/glab'
        and p['parentExe'] == network['fixtureRoot'] + '/gitdesktop'
        and p['pid'] > 0 and p['ppid'] in pids for p in r['processes']) for r in traces),
        'missing exact app-owned private real glab process')
    checks = q['preflight']
    req(len(checks) == 6 and {(r['tool'], r['kind']) for r in checks} ==
        {(tool, kind) for tool in ('gh', 'glab') for kind in ('version', 'user', 'queue')}, 'wrong real CLI preflight')
    for r in checks:
        req(r['version'] == ('2.94.0' if r['tool'] == 'gh' else '1.105.0')
            and HEX64.fullmatch(r['stdoutSha256']) and r['verifiedRows'] == {'version': 0, 'user': 1, 'queue': 100}[r['kind']],
            'wrong CLI version/response')
        host = GH if r['tool'] == 'gh' else GL
        path = ('/api/v3/user' if host == GH else '/api/v4/user') if r['kind'] == 'user' else ('/api/graphql' if host == GH else '/api/v4/merge_requests')
        method = 'POST' if path == '/api/graphql' else 'GET'
        if r['kind'] == 'version':
            req(r['requests'] == [], 'version made unexpected remote request')
        else:
            req(r['requests'] and all(x['host'] == host and x['account'] == 'fixture-user' for x in r['requests'])
                and any(x['path'] == path and x['method'] == method and x['status'] == 200 for x in r['requests']),
                'wrong actual authenticated preflight response')
    return check['base'], check['head']


def verify_raw(mode, raw, producer):
    jid, aid, size, digest = PINS[mode]
    want = scenario(mode)
    with scope.open_zip(raw, size, digest) as z:
        j = lambda name: scope.parse(z.read(name))
        p = j('frozen-build-frozen-provenance.json')
        m = j('frozen-build-manifest.json')
        req(p['schemaVersion'] == 1 and p['scope'] == frozen.SCOPE and
            p['currentTest'] == {'run': RUN, 'attempt': 1, 'source': HEAD, 'tree': TREE,
                                 'sourceIdentity': scope.ident(HEAD, TREE), 'scenario': want}, 'wrong exact test context')
        req(p['caseResultsReused'] is False and p['signedReleaseClaim'] is False
            and p['currentBuildByteEquivalenceClaim'] is False, 'invalid proof scope')
        req(p['historicalBuild'] == {'context': frozen.PRIOR, 'tree': frozen.TREE,
            'job': producer['job'], 'artifact': producer['artifact'], 'manifestSha256': frozen.MANIFEST,
            'binarySha256': frozen.BINARY, 'driverSha256': frozen.DRIVER}, 'historical producer provenance differs')
        req(scope.sha(z.read('frozen-build-manifest.json')) == frozen.MANIFEST
            and scope.sha(z.read('frozen-build-test-config.json')) == scope.CONFIG
            and m == producer['manifest'] and p['consumerAbi'] == m['abi'], 'immutable manifest/config/ABI')
        n = j('network-isolation.json')
        r = j('shadow-process-summary.json')
        req(n['result'] == 'passed' and n['childExitCode'] == 0 and n['scenario'] == want and
            n['githubRunId'] == str(RUN) and n['sourceSha'] == HEAD and n['uid'] > 0 and n['gid'] > 0
            and n['supplementaryGroups'] == [] and n['parentNetns'] != n['privateNetns']
            and n['parentMountns'] != n['privateMountns'], 'actual private network/process identity')
        req(all(n[k] is True for k in ('capabilitiesDropped', 'noNewPrivileges', 'credentialEnvironmentAllowlistOnly',
            'freshGhConfig', 'freshGlabConfig', 'sysfsRemountedPrivate', 'loopbackOnly', 'noNonLoopbackRoutes'))
            and n['defaultRoute'] is False, 'private isolation flags')
        for k in ('networkBefore', 'networkAfter'):
            v = n[k]
            req(v['interfaces'] == v['sysfsInterfaces'] == ['lo'] and v['nonLoopbackRoutes'] == 0
                and v['defaultRoute'] is False, 'non-loopback route')
        host = j('forge-host-isolation-summary.json')
        req(host['schemaVersion'] == 1 and host['sourceSha'] == HEAD and host['githubRunId'] == str(RUN)
            and host['hostStateUnchanged'] is True and host['hostStateBefore'] == host['hostStateAfter']
            and host['childExitCode'] == 0 and n['forgeIsolation'] == {'privateHostsReadOnly': True,
                'hostsSha256': '2e17770ae006bf10ed8896d2a28c314cf86d19f95718e9994eccf1afa85c7c01',
                'unprivilegedPortStartBefore': 1024, 'unprivilegedPortStartAfter': 443},
            'private Forge namespace and unchanged outer host')
        root = n['fixtureRoot']
        req(re.fullmatch(r'/home/runner/work/_temp/ge-native-e2e\.[A-Za-z0-9]+', root)
            and r['fixtureRoot'] == root and r['allExited'] is True and r['binaryUnchanged'] is True
            and r['sha256'] == frozen.BINARY and len(r['launches']) == 1, 'actual process lifecycle')
        for v in r['launches']:
            e = j(f"shadow-exec-{v['pid']}-{v['start']}.json")
            l = j(f"shadow-launch-{v['pid']}-{v['start']}.json")
            req(e['actualProcExe'] is True and e['exactProfile'] is True and e['uid'] == n['uid']
                and e['fixtureRoot'] == root and e['binary'] == root + '/gitdesktop' and e['sha256'] == frozen.BINARY
                and e['pid'] == v['pid'] and e['start'] == v['start']
                and all(e[k] == l[k] for k in ('fixtureRoot', 'binary', 'sha256', 'pid', 'start')), 'exact process executable')
        req(j('shadow-driver-summary.json') == {'driverSha256': frozen.DRIVER} and
            j('shadow-cleanup.json') == {'removedExactFixture': True, 'childExitCode': 0}, 'driver/fixture cleanup')
        base, head = verify_report(mode, j('forge-gui-evidence.json'), n, r)
        expected = {'native-mr-local-' + mode + '.png'}
        if mode == 'unique':
            expected |= {'native-mr-local-staged.png', 'native-mr-local-unstaged.png'}
        pics = {a for a in z.namelist() if a.endswith('.png')}
        req(expected <= pics and 'forge-gui-failure.png' not in pics, 'missing named actual screenshot')
        for a in pics:
            scope.signed.q.png(z, a)
        return {'mode': mode, 'scenario': want, 'jobId': jid, 'artifactId': aid, 'sha256': digest,
                'base': base, 'head': head, 'rawVerified': True}


def audit(repo, get=scope.old.github_get):
    scope.exact_run(get, RUN, HEAD, TREE, 'test/e2e-native-functional-frozen')
    scope.local_source(repo, HEAD, TREE)
    req(scope.sha(scope.git(repo, 'show', HEAD + ':test/e2e/forge/cli-pins.json')) == CLI_PIN, 'exact source CLI pin')
    jobs, arts = scope.jobs_of(get, RUN), scope.arts_of(get, RUN)
    scope.exact_job(jobs, SCOPE_JOB, 'NON-ADMISSION frozen functional exact scope', RUN, HEAD)
    producer = scope.verify_producer(get, repo)
    rows = []
    for mode, (jid, aid, size, digest) in PINS.items():
        s = scenario(mode)
        scope.exact_job(jobs, jid, f'NON-ADMISSION native WebDriver functional E2E ({s})', RUN, HEAD,
            ('Authenticate immutable prior raw binary and current frozen test source, no build',
             'Actual new native WebDriver E2E in exact fresh isolated fixture'))
        name = f'nonadmission-frozen-native-functional-{s}-{RUN}-attempt-1'
        scope.exact_artifact(get, arts, RUN, HEAD, aid, name, size, digest)
        scope.upload_log(get, jid, name, digest, aid)
        rows.append(verify_raw(mode, get(f'actions/artifacts/{aid}/zip'), producer))
    req(len({(r['base'], r['head']) for r in rows}) == 1, 'modes differ in exact immutable comparison')
    return {'policy': 'native-frozen-historical-mr-local-v1', 'run': RUN, 'attempt': 1,
            'source': HEAD, 'tree': TREE, 'caseAdmitted': False, 'checks': rows,
            'eligible': [{'caseId': 'GE-MR-006', 'layer': 'native', 'platform': 'linux',
                          'scenarios': [scenario(mode) for mode in PINS]}]}


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('--repo', type=Path, required=True)
    args = cli.parse_args()
    print(json.dumps(audit(args.repo), sort_keys=True))
