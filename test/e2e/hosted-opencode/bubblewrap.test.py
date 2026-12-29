#!/usr/bin/python3
"""Synthetic local guard tests, no package install or executable launch."""
import ast,datetime,fcntl,hashlib,io,os,shutil,stat,types,pathlib,subprocess,tarfile,tempfile,unittest
from unittest.mock import patch
import bubblewrap as b
class Tests(unittest.TestCase):
    def package(self):return f'Package: {b.PACKAGE}\nVersion: {b.VERSION}\nArchitecture: {b.ARCH}\nDepends: {b.DEPENDS}\nFilename: {b.FILENAME}\nSize: {b.DEB_SIZE}\nSHA256: {b.DEB_SHA}\nDescription: synthetic\n multiline\n\n'
    def release(self,raw):return f'Origin: Ubuntu\nSuite: noble-security\nCodename: noble\nArchitectures: amd64 arm64\nComponents: main universe\nSHA256:\n {b.sha(raw)} {len(raw)} main/binary-amd64/Packages\n'
    def test_signed_release_exact_packages_bytes_and_origin(self):
        raw=self.package().encode();r=self.release(raw);self.assertEqual(b.release_index(r,raw)['indexSha256'],b.sha(raw))
        for bad in (r.replace('Ubuntu','Other'),r.replace('noble-security','noble-updates'),r.replace('amd64 arm64','arm64'),r.replace('main/binary-amd64/Packages','main/binary-arm64/Packages'),r.replace(str(len(raw)),'1')):
            with self.assertRaises(RuntimeError):b.release_index(bad,raw)
        with self.assertRaises(RuntimeError):b.release_index(r,raw+b'x')
    def test_exact_pinned_package_tuple_digest_dependency(self):
        p=self.package();self.assertEqual(b.package_record(p)['sha256'],b.DEB_SHA);self.assertEqual(b.package_record(p+p)['matchingRecords'],2)
        for bad in (p.replace(b.DEB_SHA,'0'*64),p.replace(b.VERSION,'wrong'),p.replace('amd64','arm64'),p.replace(str(b.DEB_SIZE),'9'),p.replace('libcap2','foreign'),p.replace(b.FILENAME,'pool/untrusted.deb')):
            with self.assertRaises(RuntimeError):b.package_record(bad)
        with self.assertRaises(RuntimeError):b.package_record(p+p.replace(b.DEB_SHA,'1'*64))
    def test_control_continuation_and_duplicate(self):
        self.assertEqual(b.records(self.package())[0]['Description'],'synthetic\n multiline')
        with self.assertRaises(RuntimeError):b.records(' orphan\n')
        with self.assertRaises(RuntimeError):b.records('Package: bubblewrap\nPackage: other\n')
        self.assertEqual(b.exact_control(self.package())['Version'],b.VERSION)
        with self.assertRaises(RuntimeError):b.exact_control(self.package().replace('amd64','arm64'))
    def test_only_single_new_package_plan(self):
        prefix='0 upgraded, 1 newly installed, 0 to remove and 42 not upgraded.\n';pair=f'Inst bubblewrap ({b.VERSION} Ubuntu:24.04/noble-security [amd64])\nConf bubblewrap ({b.VERSION} Ubuntu:24.04/noble-security [amd64])\n';good=prefix+pair
        self.assertEqual(b.plan(good),['Inst','Conf']);self.assertEqual(b.plan('0 upgraded, 0 newly installed, 0 to remove and 42 not upgraded.\n',True),[])
        for bad in (good+'Inst other (1 Ubuntu:24.04/noble-security [amd64])\n',good+'Remv libc6 [2.38]\n',good.replace('Inst bubblewrap (','Inst bubblewrap [0.1] ('),good.replace('[amd64]','[arm64]'),good.replace('0 upgraded','1 upgraded'),good.replace('1 newly','2 newly'),good.replace('noble-security','noble-updates'),prefix,good+pair):
            with self.assertRaises(RuntimeError):b.plan(bad)
    def test_exact_package_roster_only_addition(self):
        before=b.roster('libc6:amd64\t2.39\tamd64\tinstalled\n');after={**before,('bubblewrap','amd64'):b.VERSION};b.compare_roster(before,after,False);b.compare_roster(after,after,True)
        for bad in ({**after,('other','amd64'):'1'},{('bubblewrap','amd64'):b.VERSION},{**after,('libc6:amd64','amd64'):'2.40'},{**after,('bubblewrap','amd64'):'0.1'}):
            with self.assertRaises(RuntimeError):b.compare_roster(before,bad,False)
    def test_exact_archive_binary_shape_and_mode(self):
        elf=b'\x7fELF\x02\x01'+b'\0'*12+b'\x3e\0'+b'\0'*60
        for mode,uid,name,ok in [(0o755,0,'./usr/bin/bwrap',True),(0o4755,0,'./usr/bin/bwrap',False),(0o755,1000,'./usr/bin/bwrap',False),(0o755,0,'../usr/bin/bwrap',False)]:
            stream=io.BytesIO()
            with tarfile.open(fileobj=stream,mode='w:') as tf:
                m=tarfile.TarInfo(name);m.mode=mode;m.uid=uid;m.gid=0;m.size=len(elf);tf.addfile(m,io.BytesIO(elf))
            with patch.object(b,'BINARY_SHA',b.sha(elf)),patch.object(b,'BINARY_SIZE',len(elf)):
                if ok:self.assertEqual(b.binary_entry(stream.getvalue())['sha256'],b.sha(elf))
                else:
                    with self.assertRaises(RuntimeError):b.binary_entry(stream.getvalue())
    def test_wrong_archive_digest_never_inspects_payload(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=pathlib.Path(tmp)/'wrong.deb';p.write_bytes(b'x')
            with patch.object(b,'cmd',side_effect=AssertionError('called package tools')):
                with self.assertRaisesRegex(RuntimeError,'wrong exact deb bytes'):b.archive_identity(p,pathlib.Path(tmp))
    def test_disabled_user_namespace_prevents_install_before_workdir(self):
        with patch.object(b,'security_policy',side_effect=RuntimeError('existing namespace security policy')),patch.object(b,'private_work',side_effect=AssertionError('touched workdir')):
            with self.assertRaisesRegex(RuntimeError,'security policy'):b.install({})
    def test_exact_fd_rejects_symlink_hardlink_wrong_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp);source=root/'source';source.write_bytes(b'good');link=root/'link';link.symlink_to(source)
            with patch.object(b,'DEB_SIZE',4),patch.object(b,'DEB_SHA',b.sha(b'good')):
                self.assertEqual(b.read_exact_deb(source),b'good')
                with self.assertRaises(OSError):b.read_exact_deb(link)
                link.unlink();os.link(source,link)
                with self.assertRaisesRegex(RuntimeError,'unsafe exact deb input'):b.read_exact_deb(source)
                link.unlink();source.write_bytes(b'evil')
                with self.assertRaisesRegex(RuntimeError,'wrong privileged deb bytes'):b.read_exact_deb(source)
    def test_verified_bytes_not_mutable_path_passed_to_sudo(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp);source=root/'source';source.write_bytes(b'good')
            def intercepted(argv,**kw):
                source.write_bytes(b'evil')
                self.assertEqual(kw['input'],b'good');self.assertNotIn(str(source),argv);self.assertEqual(argv[-3:],['-I','-c',b.ROOT_INSTALL]);self.assertEqual(kw['cwd'],'/var/lib')
                return subprocess.CompletedProcess(argv,0,b'',b'')
            with patch.object(b,'DEB_SIZE',4),patch.object(b,'DEB_SHA',b.sha(b'good')),patch.object(b.subprocess,'run',side_effect=intercepted):
                b.privileged_install(source,root)
                with self.assertRaisesRegex(RuntimeError,'wrong privileged deb bytes'):b.privileged_install(source,root)
    def test_actual_isolated_privileged_literal_rejects_bad_stdin_before_staging(self):
        for raw in (b'',b'x'*b.DEB_SIZE,b'x'*(b.DEB_SIZE+1)):
            p=subprocess.run(['/usr/bin/python3','-I','-c',b.ROOT_INSTALL],input=raw,capture_output=True,timeout=10)
            self.assertNotEqual(p.returncode,0);self.assertIn(b'wrong privileged stdin package bytes',p.stderr)
    def test_pinned_key_and_exact_fingerprint(self):
        self.assertEqual(b.sha(b.pinned_key_bytes()),b.KEYRING_SHA)
        valid=f'[GNUPG:] VALIDSIG {b.KEYRING_FPR} 2026-12-28 1 0 4 0 1 10 01 {b.KEYRING_FPR}\n'
        self.assertEqual(b.signed_fingerprint(valid),b.KEYRING_FPR)
        for bad in (valid.replace(b.KEYRING_FPR,'A'*40),valid+valid,valid+'[GNUPG:] REVKEYSIG bad\n',valid+'[GNUPG:] EXPKEYSIG bad\n',''):
            with self.assertRaises(RuntimeError):b.signed_fingerprint(bad)
        with patch.object(b,'KEYRING_BASE64','YWJj'):
            with self.assertRaisesRegex(RuntimeError,'anchor digest mismatch'):b.pinned_key_bytes()
    def test_anchor_file_refuses_substitution_and_ambient_ring_not_trusted(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp);key=b.anchor_file(root);b.confirm_anchor_file(key)
            key.write_bytes(b'foreign')
            with self.assertRaises(RuntimeError):b.confirm_anchor_file(key)
            key.unlink();local=root/'local';local.write_bytes(b.pinned_key_bytes());key.symlink_to(local)
            with self.assertRaises(OSError):b.confirm_anchor_file(key)
            with patch.object(b,'HOST_KEYRING',key):
                d=b.host_keyring_diagnostic();self.assertFalse(d['usedForTrust']);self.assertTrue(d['symlink']);self.assertNotIn('actualSha256',d)
    def test_independent_sealed_key_and_signature_body(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp);raw=self.package().encode();release=root/'InRelease';release.write_text('inert synthetic input')
            clear=self.release(raw)+'Date: Mon, 28 Dec 2026 13:30:21 UTC\n'
            valid=f'[GNUPG:] VALIDSIG {b.KEYRING_FPR} 2026-12-28 1 0 4 0 1 10 01 {b.KEYRING_FPR}\n'
            def fake(argv,**kw):
                fd=kw['pass_fds'][0];self.assertEqual(os.pread(fd,b.KEYRING_SIZE,0),b.pinned_key_bytes())
                self.assertEqual(fcntl.fcntl(fd,fcntl.F_GET_SEALS),fcntl.F_SEAL_SEAL|fcntl.F_SEAL_SHRINK|fcntl.F_SEAL_GROW|fcntl.F_SEAL_WRITE)
                self.assertIn(f'/proc/self/fd/{fd}',argv)
                with self.assertRaises(OSError):os.pwrite(fd,b'bad',0)
                return subprocess.CompletedProcess(argv,0,clear.encode(),valid.encode())
            with patch.object(b.subprocess,'run',side_effect=fake),patch.object(b,'release_age',return_value={'signedDate':'fixture'}):
                self.assertEqual(b.verify_signed_release(release,root,raw)['signerFingerprint'],b.KEYRING_FPR)
    def test_authenticated_release_age_and_expiry(self):
        now=datetime.datetime(2026,12,29,tzinfo=datetime.timezone.utc)
        row='Date: Mon, 28 Dec 2026 13:30:21 UTC\n'
        self.assertEqual(b.release_age(row,now)['maxAgeDays'],7)
        for bad in ('',row.replace('28 Dec','18 Dec'),row.replace('28 Dec','30 Dec'),row+'Valid-Until: Mon, 28 Dec 2026 14:00:00 UTC\n'):
            with self.assertRaises(RuntimeError):b.release_age(bad,now)
    def privileged_path_fixture(self,**overrides):
        # Execute the exact function extracted from the privileged literal
        # with a synthetic trusted ownership fixture, never invoking sudo or
        # executing a system tool. Real local cloud tools are not root-owned.
        tree=ast.parse(b.ROOT_INSTALL);fn=next(x for x in tree.body if isinstance(x,ast.FunctionDef) and x.name=='trusted_dpkg_path')
        class FakePath:
            def __init__(self,p):self.p=str(p)
            def __str__(self):return self.p
            def __eq__(self,other):return isinstance(other,FakePath) and self.p==other.p
            @property
            def parent(self):return FakePath(str(pathlib.PurePosixPath(self.p).parent))
            def is_absolute(self):return self.p.startswith('/')
            def __truediv__(self,p):return FakePath(str(pathlib.PurePosixPath(self.p)/str(p)))
            def resolve(self,strict=True):return FakePath(overrides.get('resolve',{}).get(self.p,self.p))
            def lstat(self):
                directories={'/','/usr','/usr/bin','/usr/sbin'}
                mode=(stat.S_IFDIR|0o755) if self.p in directories else (stat.S_IFREG|0o755)
                return types.SimpleNamespace(st_uid=overrides.get('uid',{}).get(self.p,0),st_gid=0,st_mode=overrides.get('mode',{}).get(self.p,mode))
        def which(name,path):
            self.assertEqual(path,'/usr/sbin:/usr/bin')
            return overrides.get('which',{}).get(name,('/usr/bin/' if name=='dpkg' else '/usr/sbin/')+name)
        def readlink(p):return overrides.get('link',{}).get(str(p),'')
        env={'pathlib':types.SimpleNamespace(Path=FakePath),'stat':stat,'os':types.SimpleNamespace(access=lambda p,mode:True,X_OK=os.X_OK,readlink=readlink),'shutil':types.SimpleNamespace(which=which),'need':b.need}
        exec(compile(ast.Module(body=[fn],type_ignores=[]),'<privileged-path-fixture>','exec'),env)
        return env['trusted_dpkg_path']()
    def test_privileged_path_exact_system_directories_and_tools(self):
        self.assertEqual(self.privileged_path_fixture(),'/usr/sbin:/usr/bin')
        good={'mode':{'/usr/sbin/ldconfig':stat.S_IFLNK|0o777},'resolve':{'/usr/sbin/ldconfig':'/usr/sbin/ldconfig.real'},'link':{'/usr/sbin/ldconfig':'ldconfig.real'}}
        self.assertEqual(self.privileged_path_fixture(**good),'/usr/sbin:/usr/bin')
        for variant in ({'uid':{'/usr/sbin':1001}},{'mode':{'/usr/sbin':stat.S_IFDIR|0o777}},{'uid':{'/usr/sbin/ldconfig':1001}},{'mode':{'/usr/sbin/sysctl':stat.S_IFREG|0o777}},{'which':{'start-stop-daemon':'/usr/local/sbin/start-stop-daemon'}},{'resolve':{'/usr/sbin/ldconfig':'/tmp/ldconfig'}},{'mode':{'/usr/sbin/ldconfig':stat.S_IFLNK|0o777},'resolve':{'/usr/sbin/ldconfig':'/usr/sbin/ldconfig.real'},'link':{'/usr/sbin/ldconfig':'/tmp/writable/ldconfig'}}):
            with self.assertRaises(RuntimeError):self.privileged_path_fixture(**variant)
        self.assertIn('trusted_path=trusted_dpkg_path()',b.ROOT_INSTALL)
        self.assertIn('env={"PATH":trusted_path,',b.ROOT_INSTALL)
        self.assertLess(b.ROOT_INSTALL.index('trusted_path=trusted_dpkg_path()'),b.ROOT_INSTALL.index('subprocess.run(["/usr/bin/dpkg"'))
if __name__=='__main__':unittest.main(verbosity=2)
