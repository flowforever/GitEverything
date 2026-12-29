"""Exercise guard policies only. Never invokes sudo, unshare, ip link or mount."""
import copy
import importlib.util
import os
from pathlib import Path
import subprocess
import sys
import stat
from types import SimpleNamespace
import tempfile
import unittest
from unittest import mock

HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("netns",HERE/"e2e-native-network-namespace.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)


def synthetic_env():
    return {
        "GITHUB_ACTIONS":"true","RUNNER_OS":"Linux","RUNNER_ENVIRONMENT":"github-hosted",
        "GITHUB_REPOSITORY":m.REPO,"GITHUB_SHA":"b"*40,"GITHUB_RUN_ID":"123",
        "GITHUB_WORKSPACE":"/synthetic/source","GE_NATIVE_SCENARIO":"git-security",
    }


def good_net():
    links=[{"ifname":"lo","flags":["LOOPBACK","UP","LOWER_UP"]}]
    addr=[{"ifname":"lo","addr_info":[{"local":"127.0.0.1"},{"local":"::1"}]}]
    r4=[{"dst":"127.0.0.0/8","dev":"lo"},{"dst":"127.0.0.1","dev":"lo"}]
    r6=[{"dst":"::1","dev":"lo"}]
    return links,addr,r4,r6


class NetworkGuards(unittest.TestCase):
    def test_hosted_guard_and_scenario(self):
        env=synthetic_env()
        m.hosted_guard(env,1000,1000)
        for k,v in (("GITHUB_ACTIONS","false"),("RUNNER_OS","Windows"),("RUNNER_ENVIRONMENT","self-hosted"),
                    ("GITHUB_REPOSITORY","other/repo"),("GITHUB_SHA","bad"),("GITHUB_RUN_ID","0"),
                    ("GE_NATIVE_SCENARIO","; shell")):
            with self.subTest(k=k),self.assertRaises(ValueError):
                m.hosted_guard({**env,k:v},1000,1000)
        with self.assertRaises(ValueError):m.hosted_guard(env,0,0)

    def test_actual_network_shape_and_route_fail_closed(self):
        state=m.network_state(*good_net())
        self.assertEqual(state["interfaces"],["lo"])
        self.assertFalse(state["defaultRoute"])
        self.assertEqual(state["nonLoopbackRoutes"],0)
        for invalid in ("link","down","addr","default","gateway","route","IPv6","missing route"):
            l,a,r4,r6=copy.deepcopy(good_net())
            if invalid=="link":l.append({"ifname":"eth0","flags":["UP"]})
            elif invalid=="down":l[0]["flags"]=["LOOPBACK"]
            elif invalid=="addr":a[0]["addr_info"].append({"local":"10.0.0.1"})
            elif invalid=="default":r4.append({"dst":"default","dev":"lo"})
            elif invalid=="gateway":r4.append({"dst":"127.0.0.1","dev":"lo","gateway":"1.2.3.4"})
            elif invalid=="route":r4.append({"dst":"8.8.8.8","dev":"lo"})
            elif invalid=="IPv6":r6.append({"dst":"2001:db8::1","dev":"lo"})
            else:r4=[]
            with self.subTest(invalid=invalid),self.assertRaises(ValueError):
                m.network_state(l,a,r4,r6)

    def test_separate_parent_namespaces_and_mount_propagation(self):
        m.require_namespace_separated("net:[2]","net:[1]","net:[1]")
        m.require_namespace_separated("mnt:[2]","mnt:[1]","mnt:[1]","mnt")
        for vals in (("net:[1]","net:[1]","net:[1]"),("net:[2]","net:[1]","net:[3]"),("fake","net:[1]","net:[1]")):
            with self.assertRaises(ValueError):m.require_namespace_separated(*vals)
        m.verify_private_mounts("20 1 8:1 / / rw - ext4 /dev/root rw")
        for tag in ("shared:1","master:1","propagate_from:1"):
            with self.assertRaises(ValueError):m.verify_private_mounts("20 1 8:1 / / rw "+tag+" - ext4 /dev/root rw")

    def test_forge_command_only_and_exact_private_hosts_mount(self):
        self.assertEqual(m.approved_command("forge"),m.FORGE_COMMAND)
        self.assertEqual(m.approved_command("forge-gui"),m.FORGE_GUI_COMMAND)
        for mode in ("watch","mr","clipboard","security-clipboard","edge","mr-chat","mr-detach","queues","issues","mr-local","mr-local-missing","mr-local-ambiguous","mr-ai-review"):
            self.assertTrue(m.is_forge("forge-gui-"+mode));self.assertEqual(m.approved_command("forge-gui-"+mode),[*m.FORGE_GUI_COMMAND,mode])
        self.assertFalse(m.is_forge("forge-gui-mr-extra"));self.assertEqual(m.approved_command("forge-gui-mr-extra"),m.CHILD_COMMAND)
        self.assertTrue(m.is_forge("forge-gui"));self.assertFalse(m.is_forge("diagnostics"))
        self.assertEqual(m.approved_command("diagnostics"),m.CHILD_COMMAND)
        self.assertEqual(m.approved_command("diagnostics-export"),m.CHILD_COMMAND)
        inode=SimpleNamespace(st_mode=stat.S_IFREG|0o400,st_dev=10,st_ino=11)
        mount="12 2 0:2 /staged /etc/hosts ro - ext4 /dev/fixture rw"
        m.verify_forge_host_mount(mount,inode,inode)
        for bad in ("",mount.replace(" ro "," rw "),mount+"\n"+mount):
            with self.assertRaises(ValueError):m.verify_forge_host_mount(bad,inode,inode)
        with self.assertRaises(ValueError):m.verify_forge_host_mount(mount,inode,SimpleNamespace(st_mode=inode.st_mode,st_dev=10,st_ino=12))
        with self.assertRaises(ValueError):m.configure_forge_namespace({"env":{"GE_NATIVE_SCENARIO":"core"},"command":m.CHILD_COMMAND})

    def test_privilege_drop_is_checked(self):
        fields="NoNewPrivs:\t1\n"+"\n".join(k+":\t0000000000000000" for k in ("CapInh","CapPrm","CapEff","CapBnd","CapAmb"))
        with mock.patch.object(m.os,"getuid",return_value=1000),mock.patch.object(m.os,"geteuid",return_value=1000),mock.patch.object(m.os,"getgid",return_value=1000),mock.patch.object(m.os,"getegid",return_value=1000):
            m.privilege_proof(fields,1000,1000,[])
            for bad,groups in ((fields,[999]),(fields.replace("NoNewPrivs:\t1","NoNewPrivs:\t0"),[]),
                               (fields.replace("CapBnd:\t0000000000000000","CapBnd:\t0000000000000001"),[])):
                with self.assertRaises(ValueError):m.privilege_proof(bad,1000,1000,groups)


class FixtureGuards(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name).resolve()
        self.fixture=self.root/"ge-native-e2e.fixture"
        self.fixture.mkdir(mode=0o700)
        self.out=self.root/"ge-native-evidence"
        self.out.mkdir(mode=0o700)
        for d in ("home","cache","config","data","runtime"):(self.fixture/d).mkdir(mode=0o700)
        self.repo=self.fixture/"home"/"FixtureCheckout"
        self.repo.mkdir(mode=0o700);(self.repo/".git").mkdir(mode=0o700)
        self.bin=self.fixture/"gitdesktop"
        self.bin.write_text("synthetic; never execute")
        self.bin.chmod(0o700)
        self.env={**synthetic_env(),"RUNNER_TEMP":str(self.root),"GE_NATIVE_DIR":str(self.fixture),
            "GE_E2E_OUTPUT_DIR":str(self.out),"GE_NATIVE_REPO":str(self.repo),"GE_NATIVE_BIN":str(self.bin)}
        self.uid=os.getuid()

    def test_private_fixture_exact_paths_and_credentials(self):
        m.validate_paths(self.env,self.uid,require_fresh_credentials=True)
        for d in ("gh-config","glab-config","tmp"):(self.fixture/d).mkdir(mode=0o700)
        m.validate_paths(self.env,self.uid,require_fresh_credentials=False)
        with self.assertRaises(ValueError):m.validate_paths(self.env,self.uid,require_fresh_credentials=True)
        (self.fixture/"gh-config"/"hosts.yml").write_text("synthetic existing config")
        with self.assertRaises(ValueError):m.validate_paths(self.env,self.uid,require_fresh_credentials=False)

    def test_path_escape_nonprivate_and_old_credentials(self):
        for k in ("GE_NATIVE_DIR","GE_NATIVE_REPO","GE_NATIVE_BIN","GE_E2E_OUTPUT_DIR"):
            with self.subTest(k=k),self.assertRaises(ValueError):
                m.validate_paths({**self.env,k:str(self.root)},self.uid,require_fresh_credentials=True)
        symlink=self.root/"ge-native-e2e.link"
        symlink.symlink_to(self.fixture,target_is_directory=True)
        with self.assertRaises(ValueError):m.validate_paths({**self.env,"GE_NATIVE_DIR":str(symlink)},self.uid,require_fresh_credentials=True)
        self.fixture.chmod(0o755)
        with self.assertRaises(ValueError):m.validate_paths(self.env,self.uid,require_fresh_credentials=True)
        self.fixture.chmod(0o700)
        (self.fixture/"home"/".netrc").write_text("synthetic")
        with self.assertRaises(ValueError):m.validate_paths(self.env,self.uid,require_fresh_credentials=True)

    def test_forge_protocol_fixture_refuses_app_binary(self):
        env={**self.env,"GE_NATIVE_SCENARIO":"forge"}
        with self.assertRaises(ValueError):m.validate_paths(env,self.uid,require_fresh_credentials=True)
        self.bin.unlink();env.pop("GE_NATIVE_BIN")
        m.validate_paths(env,self.uid,require_fresh_credentials=True)
        child=m.child_env({**env,"GITLAB_TOKEN":"real-credential"},self.fixture,self.uid,"fixture-user",m.BASE_PATH)
        self.assertNotIn("GE_NATIVE_BIN",child)
        self.assertNotIn("GITLAB_TOKEN",child)

    def test_environment_allowlist_never_copies_auth_or_isolation_marker(self):
        secrets={k:"fake-secret" for k in ("GH_TOKEN","GITHUB_TOKEN","GITLAB_TOKEN","GLAB_TOKEN","CI_JOB_TOKEN",
            "GIT_CONFIG_COUNT","GIT_CONFIG_KEY_0","GIT_CONFIG_VALUE_0","SSH_AUTH_SOCK","HTTPS_PROXY","HTTP_PROXY",
            "ALL_PROXY","BASH_ENV","LD_PRELOAD","DISPLAY","DBUS_SESSION_BUS_ADDRESS","GE_NATIVE_NETWORK_ISOLATED")}
        env={**self.env,**secrets}
        result=m.child_env(env,self.fixture,self.uid,"fixture-user",m.BASE_PATH)
        self.assertFalse(set(secrets)&set(result))
        self.assertNotIn("fake-secret",result.values())
        self.assertEqual(result["GH_CONFIG_DIR"],str(self.fixture/"gh-config"))
        self.assertEqual(result["GLAB_CONFIG_DIR"],str(self.fixture/"glab-config"))
        self.assertEqual(result["GIT_CONFIG_GLOBAL"],"/dev/null")
        self.assertEqual(result["GIT_ALLOW_PROTOCOL"],"file")
        self.assertEqual(result["GE_NATIVE_SCENARIO"],"git-security")
        self.assertEqual(result["HOME"],str(self.fixture/"home"))

    def test_issue_diagnostic_only_flag_is_optional_preserved_and_refused_elsewhere(self):
        env={**self.env,"GE_NATIVE_SCENARIO":"forge-gui-issues"}
        key="GE_NATIVE_ISSUE_NEW_DIAGNOSTIC_ONLY"
        self.assertNotIn(key,m.child_env(env,self.fixture,self.uid,"fixture-user",m.BASE_PATH))
        for bad in ("0","true","", "1;anything"):
            with self.assertRaises(ValueError):m.child_env({**env,key:bad},self.fixture,self.uid,"fixture-user",m.BASE_PATH)
        plan=m.child_env({**env,key:"1","GH_TOKEN":"fake-secret"},self.fixture,self.uid,"fixture-user",m.BASE_PATH)
        self.assertEqual(plan[key],"1");self.assertNotIn("GH_TOKEN",plan)
        self.assertEqual(plan,m.child_env(plan,self.fixture,self.uid,"fixture-user",m.BASE_PATH))
        with self.assertRaises(ValueError):m.child_env({**self.env,key:"1"},self.fixture,self.uid,"fixture-user",m.BASE_PATH)
        for name in ("e2e-native-linux-frozen.sh","e2e-native-forge-gui-display.sh","e2e-native-forge-gui.mjs"):
            self.assertIn(key,(HERE/name).read_text())
        self.assertIn("writeComparison:journey==='mr',issueCreateOnly:journey==='issues'&&!issueDiagnosticOnly",(HERE/"e2e-native-forge-gui.mjs").read_text())

    def test_exact_clipboard_account_bracket_flag_only(self):
        env={**self.env,"GE_NATIVE_SCENARIO":"forge-gui-clipboard"}
        key="GE_NATIVE_CLIPBOARD_BRACKET_ONLY"
        self.assertNotIn(key,m.child_env(env,self.fixture,self.uid,"fixture-user",m.BASE_PATH))
        for bad in ("0","true","", "1;anything"):
            with self.assertRaises(ValueError):m.child_env({**env,key:bad},self.fixture,self.uid,"fixture-user",m.BASE_PATH)
        plan=m.child_env({**env,key:"1","GH_TOKEN":"fake-secret"},self.fixture,self.uid,"fixture-user",m.BASE_PATH)
        self.assertEqual(plan[key],"1");self.assertNotIn("GH_TOKEN",plan)
        self.assertEqual(plan,m.child_env(plan,self.fixture,self.uid,"fixture-user",m.BASE_PATH))
        with self.assertRaises(ValueError):m.child_env({**self.env,key:"1"},self.fixture,self.uid,"fixture-user",m.BASE_PATH)
        for name in ("e2e-native-linux-frozen.sh","e2e-native-forge-gui-display.sh","e2e-native-forge-gui.mjs"):
            self.assertIn(key,(HERE/name).read_text())

    def test_exact_split_security_phase_only(self):
        key="GE_NATIVE_SECURITY_PHASE"
        env={**self.env,"GE_NATIVE_SCENARIO":"forge-gui-security-clipboard"}
        self.assertNotIn(key,m.child_env(env,self.fixture,self.uid,"fixture-user",m.BASE_PATH))
        for phase in ("metadata","account","network"):
            plan=m.child_env({**env,key:phase,"GH_TOKEN":"fake-secret"},self.fixture,self.uid,"fixture-user",m.BASE_PATH)
            self.assertEqual(plan[key],phase)
            self.assertNotIn("GH_TOKEN",plan)
            self.assertEqual(plan,m.child_env(plan,self.fixture,self.uid,"fixture-user",m.BASE_PATH))
            with self.assertRaises(ValueError):m.child_env({**self.env,key:phase},self.fixture,self.uid,"fixture-user",m.BASE_PATH)
        for bad in ("","both","metadata;anything"):
            with self.assertRaises(ValueError):m.child_env({**env,key:bad},self.fixture,self.uid,"fixture-user",m.BASE_PATH)
        for name in ("e2e-native-linux-frozen.sh","e2e-native-forge-gui-display.sh","e2e-native-forge-gui.mjs"):
            self.assertIn(key,(HERE/name).read_text())

    def test_review_default_account_dispatch_scope_crosses_only_exact_scrub_boundary(self):
        env={**self.env,"GE_NATIVE_SCENARIO":"forge-gui-review-default-account","GITHUB_REF":"refs/heads/test/e2e-native-functional-frozen","GITHUB_EVENT_NAME":"workflow_dispatch"}
        cleaned=m.child_env(env,self.fixture,self.uid,"fixture-user",m.BASE_PATH)
        self.assertEqual(cleaned["GITHUB_REF"],env["GITHUB_REF"])
        self.assertEqual(cleaned["GITHUB_EVENT_NAME"],env["GITHUB_EVENT_NAME"])
        self.assertEqual(cleaned,m.child_env(cleaned,self.fixture,self.uid,"fixture-user",m.BASE_PATH))
        for key,value in (("GITHUB_REF","refs/heads/master"),("GITHUB_EVENT_NAME","pull_request"),("GITHUB_REF",None),("GITHUB_EVENT_NAME",None)):
            invalid={**env,key:value}
            with self.subTest(key=key,value=value),self.assertRaises(ValueError):
                m.child_env(invalid,self.fixture,self.uid,"fixture-user",m.BASE_PATH)
        ordinary=m.child_env({**env,"GE_NATIVE_SCENARIO":"forge-gui-mr"},self.fixture,self.uid,"fixture-user",m.BASE_PATH)
        self.assertNotIn("GITHUB_REF",ordinary);self.assertNotIn("GITHUB_EVENT_NAME",ordinary)

    def test_no_arbitrary_path_and_no_non_hosted_run(self):
        with self.assertRaises(ValueError):m.path_entries([str(self.fixture)],None,self.fixture)
        result=subprocess.run([sys.executable,"-B",str(HERE/"e2e-native-network-namespace.py"),
            "--","/bin/bash","scripts/e2e-native-linux-display.sh"],env={},capture_output=True,text=True)
        self.assertNotEqual(result.returncode,0)
        self.assertIn("only hosted Linux CI",result.stderr)
        self.assertFalse((self.fixture/"network-isolation.json").exists())


if __name__=="__main__":
    unittest.main()
