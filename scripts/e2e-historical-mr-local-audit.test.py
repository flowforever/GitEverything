"""Negative unit guards. Optional exact raw input exercises observed archives,
never manufactures an archive/result. The live audit always fetches the
independent pinned original producer itself.
"""
import copy
import importlib.util
import os
import unittest
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('mr_local', HERE / 'e2e-historical-mr-local-audit.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class ComparisonGuards(unittest.TestCase):
    def fixture(self):
        # Synthetic data for guard behavior only; never accepted as raw proof.
        root = '/home/runner/work/_temp/ge-native-e2e.UnitTest'
        base, head = '1' * 40, '2' * 40
        rows = []
        for name, rev, branch, staged, working, status in [
            ('FixtureCheckout', base, 'main', 'before\n', 'before\n', ''),
            ('FixtureLinked', head, 'fixture/change-4', 'local-staged\n', 'local-unstaged\n', 'MM fixture.txt\n'),
        ]:
            rows.append(dict(dir=root + '/signed-forge-Test/' + name, head=rev, branch=branch,
                index='100644 ' + m.blob(staged) + ' 0\tfixture.txt\n', file=working, status=status, origin=m.ORIGIN))
        return rows, root, base, head

    def test_branch_origin_git_scope_exact(self):
        rows, root, base, head = self.fixture()
        m.verify_comparison(rows, 'unique', root, base, head)
        for field, wrong in [('origin', 'https://github.e2e.test/team/project.git'), ('branch', 'other'),
                             ('head', base), ('file', 'unexpected'), ('index', 'unexpected'), ('status', ''),
                             ('dir', '/tmp/FixtureLinked')]:
            mutated = copy.deepcopy(rows)
            mutated[1][field] = wrong
            with self.subTest(field=field), self.assertRaises(ValueError):
                m.verify_comparison(mutated, 'unique', root, base, head)

    def test_missing_ambiguous_not_interchangeable(self):
        rows, root, base, head = self.fixture()
        for mode in ('missing', 'ambiguous'):
            with self.assertRaises(ValueError):
                m.verify_comparison(rows, mode, root, base, head)
        with self.assertRaises(ValueError):
            m.verify_comparison(rows + [rows[1]], 'unique', root, base, head)
        with self.assertRaises(ValueError):
            m.verify_comparison(rows, 'unique', root, base, base)

    def test_unknown_scenario_rejected(self):
        with self.assertRaises(ValueError):
            m.journey('dummy')


@unittest.skipUnless(os.environ.get('GE_MR_LOCAL_RAW_DIR'), 'optional exact authenticated archives unavailable')
class HistoricalRawReplay(unittest.TestCase):
    def artifacts(self):
        root = Path(os.environ['GE_MR_LOCAL_RAW_DIR'])
        for mode, (_, aid, _, _) in m.PINS.items():
            matches = list(root.glob(f'*/mr006-{aid}.zip'))
            self.assertEqual(len(matches), 1)
            yield mode, matches[0]

    def test_exact_raw_authenticated_replay(self):
        results = []
        producers = []
        for mode, path in self.artifacts():
            with zipfile.ZipFile(path) as z:
                p = m.scope.parse(z.read('frozen-build-frozen-provenance.json'))['historicalBuild']
                producer = {'job': p['job'], 'artifact': p['artifact'], 'manifest': m.scope.parse(z.read('frozen-build-manifest.json'))}
            # Offline actual consumer raw replay only: independent producer GET
            # is required in the live audit. Cross-check all three manifests.
            producers.append(producer)
            results.append(m.verify_raw(mode, path.read_bytes(), producer))
            raw = path.read_bytes()
            with self.assertRaises(ValueError):
                m.verify_raw(mode, raw + b'\x00', producer)
            with self.assertRaises(ValueError):
                m.verify_raw(mode, raw[:-1] + bytes([raw[-1] ^ 1]), producer)
            with self.assertRaises(ValueError):
                m.verify_raw(next(x for x in m.PINS if x != mode), raw, producer)
        self.assertTrue(all(p == producers[0] for p in producers))
        self.assertEqual(len({(x['base'], x['head']) for x in results}), 1)
        self.assertEqual(len(results), 3)

    def test_negative_actual_report_mutations(self):
        for mode, path in self.artifacts():
            with zipfile.ZipFile(path) as z:
                q = m.scope.parse(z.read('forge-gui-evidence.json'))
                n = m.scope.parse(z.read('network-isolation.json'))
                r = m.scope.parse(z.read('shadow-process-summary.json'))
            m.verify_report(mode, q, n, r)
            variants = [
                lambda q: q.update(caseAdmitted=True),
                lambda q: q.update(sourceSha='a'*40),
                lambda q: q.update(checks=[]),
                lambda q: q['checks'][0].update(result='failed'),
                lambda q: q['checks'][0].update(diagnostic=[]),
                lambda q: q['checks'][0]['diagnostic'].append({'at': 9999999999999, 'event':'mr_local_association_unavailable'}),
                lambda q: q['comparisonAfter'][0].update(file='changed'),
                lambda q: [x[0].update(origin='https://github.e2e.test/team/project.git') for x in [q['comparisonBefore'], q['comparisonAfter']]],
                lambda q: q['appRequests'].append({'host': m.GL, 'method':'POST', 'path':'/api/v4/projects/team%2Fproject/merge_requests/4/notes','account':'fixture-user','stage':'released'}),
                lambda q: [x.update(status=403) for x in q['appRequests'] if x['path']==m.ROUTE],
                lambda q: [p.update(ppid=-1) for x in q['cliProcessTraces'] if x['path']==m.ROUTE for p in x['processes']],
                lambda q: q['preflight'][0].update(version='99.0.0'),
            ]
            for index, mutate in enumerate(variants):
                bad = copy.deepcopy(q)
                mutate(bad)
                with self.subTest(mode=mode, mutation=index), self.assertRaises(ValueError):
                    m.verify_report(mode, bad, n, r)


if __name__ == '__main__':
    unittest.main()
