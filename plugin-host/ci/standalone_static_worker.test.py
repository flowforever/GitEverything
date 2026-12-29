"""Offline recipe/source/held-file negatives; not Worker or native parser execution."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

import standalone_static_worker_scope as scope

spec=importlib.util.spec_from_file_location("recipe",Path(__file__).with_name("standalone_static_worker.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

# Exact actual operation payloads from run 52411524346 / job 162124491606.
ACTUAL_254_PLAN='Inst libgprofng0 [2.42-4ubuntu2.11] (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) []\nInst libctf0 [2.42-4ubuntu2.11] (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) []\nInst libctf-nobfd0 [2.42-4ubuntu2.11] (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) []\nInst binutils-x86-64-linux-gnu [2.42-4ubuntu2.11] (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) [binutils:amd64 ]\nInst libbinutils [2.42-4ubuntu2.11] (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) [binutils:amd64 ]\nInst binutils [2.42-4ubuntu2.11] (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) []\nInst binutils-common [2.42-4ubuntu2.11] (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nInst libsframe1 [2.42-4ubuntu2.11] (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nInst gfortran-13-x86-64-linux-gnu [13.3.0-6ubuntu2~24.04.1] (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) [gfortran-13:amd64 ]\nInst gfortran-13 [13.3.0-6ubuntu2~24.04.1] (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) []\nInst libgfortran-13-dev [13.3.0-6ubuntu2~24.04.1] (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) []\nInst g++-13-x86-64-linux-gnu [13.3.0-6ubuntu2~24.04.1] (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) [g++-13:amd64 ]\nInst g++-13 [13.3.0-6ubuntu2~24.04.1] (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) []\nInst gcc-13-x86-64-linux-gnu [13.3.0-6ubuntu2~24.04.1] (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) [gcc-13:amd64 ]\nInst gcc-13 [13.3.0-6ubuntu2~24.04.1] (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) []\nInst cpp-13 [13.3.0-6ubuntu2~24.04.1] (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) []\nInst cpp-13-x86-64-linux-gnu [13.3.0-6ubuntu2~24.04.1] (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) []\nInst libobjc-13-dev [13.3.0-6ubuntu2~24.04.1] (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) []\nInst libstdc++-13-dev [13.3.0-6ubuntu2~24.04.1] (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) []\nInst libgcc-13-dev [13.3.0-6ubuntu2~24.04.1] (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]) []\nInst gcc-13-base [13.3.0-6ubuntu2~24.04.1] (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf libgprofng0 (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf libctf0 (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf libctf-nobfd0 (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf binutils-x86-64-linux-gnu (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf libbinutils (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf binutils (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf binutils-common (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf libsframe1 (2.42-4ubuntu2.12 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf gfortran-13-x86-64-linux-gnu (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf gfortran-13 (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf libgfortran-13-dev (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf g++-13-x86-64-linux-gnu (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf g++-13 (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf gcc-13-x86-64-linux-gnu (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf gcc-13 (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf cpp-13 (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf cpp-13-x86-64-linux-gnu (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf libobjc-13-dev (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf libstdc++-13-dev (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf libgcc-13-dev (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nConf gcc-13-base (13.3.0-6ubuntu2~24.04.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\n'

class Guards(unittest.TestCase):
    def test_exact_source_pins(self):
        self.assertEqual(m.git("rev-parse",m.SOURCE+"^{tree}"),m.TREE)
        self.assertEqual(m.digest(m.ROOT/"plugin-host/Cargo.lock"),m.LOCK)
        self.assertEqual(m.digest(m.ROOT/"plugin-host/Cargo.toml"),m.MANIFEST)
        self.assertEqual(m.digest(m.ROOT/m.PARSER),m.PARSER_SHA)
        self.assertEqual((m.ROOT/"plugin-host/Cargo.lock").stat().st_size,34071)
    def test_activation_exact_identity_and_negative_scope(self):
        current=scope.guard_activation()
        self.assertEqual(current["reviewedRecipeSha"],scope.git("show","-s","--format=%P",scope.PREVIOUS))
        self.assertEqual(current["correctionParentSha"],scope.PREVIOUS)
        self.assertEqual(current["aptCorrectionParentSha"],scope.APT_PREVIOUS)
        self.assertEqual(current["planCorrectionParentSha"],scope.PLAN_PREVIOUS)
        self.assertEqual(current["cohortCorrectionParentSha"],scope.COHORT_PREVIOUS)
        self.assertEqual(current["metadataCorrectionParentSha"],scope.METADATA_PREVIOUS)
        self.assertEqual(current["snapshotCorrectionParentSha"],scope.SNAPSHOT_PREVIOUS)
        self.assertEqual(current["independentlyReviewedRecipeSha"],scope.REVIEWED)
        self.assertEqual(current["frozenSourceSha"],scope.FROZEN)
        self.assertEqual(current["workerFreshBuilds"],2)
        self.assertFalse(current["workerLaunch"])
        self.assertFalse(current["productionAuthority"])
        self.assertEqual(m.source_identity()["activation"],current)
        original={"head":"1"*40,"tree":"2"*40,"parent":scope.REVIEWED,"parentTree":scope.REVIEWED_TREE,
                  "reviewedParent":scope.FROZEN,"frozenTree":scope.FROZEN_TREE,"reviewedPaths":set(scope.OLD),
                  "reviewedEntries":dict(scope.OLD),"delta":set(scope.CHANGED),"totalDelta":set(scope.OLD)|scope.CHANGED,
                  "currentEntries":dict(scope.NEW),"guard":"100644 blob "+"3"*40,"dirty":"","workflowExact":True}
        scope.validate(original)
        metadata_only=copy.deepcopy(original);metadata_only["parent"]="4"*40
        self.assertEqual(scope.validate(metadata_only)["reviewedRecipeSha"],"4"*40)
        for key,value in (("parent","wrong"),("parentTree","wrong"),("reviewedParent","wrong"),("frozenTree","wrong"),
                          ("reviewedPaths",set()),("reviewedEntries",{}),("delta",set(scope.CHANGED)|{"src-tauri/Cargo.lock"}),
                          ("totalDelta",set()),("currentEntries",{}),("guard","100755 blob "+"3"*40),("dirty"," M file"),
                          ("workflowExact",False)):
            changed=copy.deepcopy(original);changed[key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):scope.validate(changed)
    def test_exact_correction_scope_negatives(self):
        sample={"head":"1"*40,"tree":"2"*40,"parent":scope.PREVIOUS,"parentTree":scope.PREVIOUS_TREE,
                "delta":set(scope.CORRECTION_PATHS),"totalDelta":set(scope.OLD)|scope.CHANGED,
                "currentEntries":dict(scope.CORRECTION),"guard":"100644 blob "+"3"*40,
                "dirty":"","workflowExact":True}
        scope.validate_correction(sample)
        for key,value in (("parent","4"*40),("parentTree","5"*40),("delta",set(scope.CORRECTION_PATHS)|{"src-tauri/Cargo.lock"}),
                          ("totalDelta",set()),("currentEntries",{}),("guard","100755 blob "+"3"*40),("dirty"," M file"),("workflowExact",False)):
            changed=copy.deepcopy(sample);changed[key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):scope.validate_correction(changed)
    def test_apt_correction_scope_and_exact_package_metadata(self):
        sample={"head":"1"*40,"tree":"2"*40,"parent":scope.APT_PREVIOUS,"parentTree":scope.APT_PREVIOUS_TREE,
                "delta":set(scope.APT_CORRECTION_PATHS),"totalDelta":set(scope.OLD)|scope.CHANGED,
                "currentEntries":dict(scope.APT_CORRECTION),"guard":"100644 blob "+"3"*40,"dirty":"","workflowExact":True}
        scope.validate_apt_correction(sample)
        for key,value in (("parent","4"*40),("parentTree","5"*40),("delta",set(scope.APT_CORRECTION_PATHS)|{"src-tauri/Cargo.lock"}),
                          ("totalDelta",set()),("currentEntries",{}),("guard","100755 blob "+"3"*40),("dirty"," M file"),("workflowExact",False)):
            changed=copy.deepcopy(sample);changed[key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):scope.validate_apt_correction(changed)
        t=m.package_tuple("gcc-13\t13.2.0-1ubuntu1\tamd64\tinstalled","gcc-13:amd64")
        self.assertEqual(m.package_pin(t),"gcc-13:amd64=13.2.0-1ubuntu1")
        stanza="Package: gcc-13\nVersion: 13.2.0-1ubuntu1\nArchitecture: amd64\n"
        signed=stanza+"Filename: pool/main/g/gcc-13/gcc-13.deb\nSHA256: "+"a"*64+"\n"
        self.assertEqual(m.index_digest(signed+"\n"+signed,t)["matchingIndexRecords"],2)
        self.assertIsNone(m.index_digest(stanza,t,allow_missing=True))
        for bad in (stanza,signed+"\n"+signed.replace("a"*64,"b"*64),signed.replace("Architecture: amd64","Architecture: arm64"),
                    signed.replace("Filename: pool/main/","Filename: /foreign/"),signed.replace("SHA256:","MD5sum:"),signed+"SHA256: "+"a"*64):
            with self.subTest(bad=bad),self.assertRaises(ValueError):m.index_digest(bad,t)
        for bad in ("gcc-13\t13.2.0-1ubuntu1\tarm64\tinstalled","gcc-13\t13.2.0-1ubuntu1\tamd64\tunpacked","other\t13.2.0-1ubuntu1\tamd64\tinstalled"):
            with self.assertRaises(ValueError):m.package_tuple(bad,"gcc-13")
    def test_deb822_first_colon_optional_empty_and_reject_required_malformed(self):
        t=("gcc-13","13.2.0-1ubuntu1","amd64")
        valid="Package:gcc-13\nVersion:\t13.2.0-1ubuntu1  \nArchitecture: amd64\nRecommends:\nSuggests: \t\nDescription: folded: content\n continuation\nFilename: pool/main/g/gcc-13/gcc-13.deb\nSHA256: "+"a"*64+"\n"
        row=m.control_records(valid,m.package_pin(t))[0]
        self.assertEqual(row["Recommends"],"");self.assertEqual(row["Suggests"],"")
        self.assertEqual(row["Description"],"folded: content\n continuation")
        self.assertEqual(m.index_digest(valid,t)["sha256"],"a"*64)
        self.assertEqual(m.index_digest(valid.replace("Package:","package:"),t)["sha256"],"a"*64)
        for bad in (valid.replace("Package:gcc-13","Package:"),valid.replace("Architecture: amd64","Architecture:"),valid.replace("Version:\t13.2.0-1ubuntu1  ",""),valid.replace("SHA256: "+"a"*64,"SHA256:"),valid.replace("Filename: pool/main/g/gcc-13/gcc-13.deb","Filename:"),valid+"sHa256: "+"a"*64,valid.replace("Description:","Bad Field:"),valid+"#bad: value",valid+"-bad: value",valid+"BadFieldWithoutColon",valid+"\x00", " continuation\n"+valid, valid.replace("SHA256: ","SHA256:\n ") ):
            with self.subTest(bad=bad),self.assertRaisesRegex(ValueError,"candidate=gcc-13:amd64=13.2.0-1ubuntu1 field=.* type="):m.index_digest(bad,t)
    def test_actual_apt_cache_show_empty_optional_control_fields(self):
        with tempfile.TemporaryDirectory() as root:
            root=Path(root);(root/"lists").mkdir();(root/"lists/partial").mkdir();(root/"sources.list").write_text("")
            (root/"status").write_text("Package: democontrol\nStatus: install ok installed\nPriority: optional\nSection: misc\nInstalled-Size: 1\nMaintainer: Test <fixture@example.invalid>\nArchitecture: amd64\nVersion: 1.0\nRecommends:\nSuggests:    \nDescription: synthetic description\n continuation truth\nTag:\n")
            opts=["-o","Dir::Etc::sourcelist="+str(root/"sources.list"),"-o","Dir::Etc::sourceparts=-","-o","Dir::State::status="+str(root/"status"),"-o","Dir::State::lists="+str(root/"lists"),"-o","Dir::Cache::pkgcache=","-o","Dir::Cache::srcpkgcache="]
            result=subprocess.run([m.APT_CACHE,*opts,"show","democontrol:amd64"],env={"PATH":"/usr/bin:/bin","LC_ALL":"C"},capture_output=True,check=True,timeout=15).stdout.decode()
            # APT versions may omit empty optional fields, preserve them, or
            # normalize the spacing. The direct Deb822 fixture requires empty
            # fields; this smoke tests actual apt-cache output without requiring
            # one version's optional-field formatting.
            row=m.control_records(result,"democontrol:amd64=1.0")[0]
            self.assertEqual((row["Package"],row["Version"],row["Architecture"]),("democontrol","1.0","amd64"));self.assertIn("continuation truth",row["Description"])
            for key in ("Recommends","Suggests","Tag"):
                if key in row:self.assertEqual(row[key],"")
            self.assertIsNone(m.index_digest(result,("democontrol","1.0","amd64"),allow_missing=True))
    def test_narrow_refresh_plan_rejects_unsigned_or_general_os_expansion(self):
        line="Inst gcc-13 [13.2.0-1ubuntu1] (13.3.0-1ubuntu1 Ubuntu:24.04/noble-updates [amd64])"
        conf="Conf gcc-13 (13.3.0-1ubuntu1 Ubuntu:24.04/noble-updates [amd64])"
        self.assertEqual(m.parse_upgrade_plan(line+"\n"+conf,{"gcc-13":("13.2.0-1ubuntu1","13.3.0-1ubuntu1","amd64")}),{"gcc-13":("13.2.0-1ubuntu1","13.3.0-1ubuntu1","amd64")})
        for bad in ("",line.replace("[amd64]","[arm64]"),line.replace("gcc-13","libc6"),line.replace("gcc-13","libgcc-s1"),
                    line.replace(" [13.2.0-1ubuntu1]",""),line+"\nRemv gcc-13",line+"\n"+line):
            with self.subTest(bad=bad),self.assertRaises(ValueError):m.exact_upgrade_plan(bad)
        t=("gcc-13","13.2.0-1ubuntu1","amd64")
        with mock.patch.object(m,"signed_record",return_value={"sha256":"a"*64}),mock.patch.object(m.subprocess,"run") as run:
            self.assertEqual(m.refresh_missing_toolchain([t],{},[],[]),[]);run.assert_not_called()
        with mock.patch.object(m,"signed_record",return_value=None),mock.patch.object(m.subprocess,"run") as run:
            with self.assertRaises(ValueError):m.refresh_missing_toolchain([("musl","1.2.4-2","amd64")],{},[],[])
            run.assert_not_called()
    def test_apt_documented_transient_markers_and_exact_configure(self):
        # APT 2.7.14 RealInstall/ShortBreaks and RelStr documented output;
        # actual #251 versions below, simulation text is a constructed fixture.
        v0="13.3.0-6ubuntu2~24.04.1";v1="13.3.0-6ubuntu2~24.04.2"
        q="Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]"
        a="gcc-13-x86-64-linux-gnu";b="cpp-13-x86-64-linux-gnu"
        inst=lambda p:f"Inst {p} [{v0}] ({v1} {q})"
        conf=lambda p:f"Conf {p} ({v1} {q})"
        valid=inst(a)+" ["+b+":amd64 ]\n"+inst(b)+" []\n"+conf(a)+"\n"+conf(b)
        expected={p:(v0,v1,"amd64") for p in (a,b)}
        self.assertEqual(m.parse_upgrade_plan(valid,expected),expected)
        self.assertEqual(m.parse_upgrade_plan(valid.replace("["+b+":amd64 ]","["+a+":amd64 on "+b+":amd64] [ ]").replace(" [ ]"," []"),expected),expected)
        for bad in (valid.replace(b+":amd64 ]","libc6:amd64 ]"),valid.replace(b+":amd64 ]",b+":arm64 ]"),
                    valid.replace("[]","[foreign]"),valid+" [gcc-13-x86-64-linux-gnu:amd64 ]",
                    valid.replace(conf(b),"Conf "+b+" broken"),valid.replace(conf(b),conf(a)),
                    valid.replace(conf(b),f"Conf {b} ({v0} {q})"),valid.replace(conf(b),""),
                    valid.replace("Ubuntu:24.04/noble-updates","Foreign:24.04/noble-updates"),
                    valid+"\nPurg "+a,valid+"\nRemv "+a):
            with self.subTest(bad=bad),self.assertRaises(ValueError):m.parse_upgrade_plan(bad,expected)
        proc=mock.Mock(returncode=1,stdout=(valid+"\nE: Conf Broken "+a).encode())
        with mock.patch.object(m.subprocess,"run",return_value=proc):
            with self.assertRaises(ValueError):m.simulate_upgrade_plan(["apt"],{})
    def test_plan_correction_scope_negatives(self):
        sample={"head":"1"*40,"tree":"2"*40,"parent":scope.PLAN_PREVIOUS,"parentTree":scope.PLAN_PREVIOUS_TREE,
                "delta":set(scope.PLAN_CORRECTION_PATHS),"totalDelta":set(scope.OLD)|scope.CHANGED,
                "currentEntries":dict(scope.PLAN_CORRECTION),"guard":"100644 blob "+"3"*40,"dirty":"","workflowExact":True}
        scope.validate_plan_correction(sample)
        for key,value in (("parent","4"*40),("parentTree","5"*40),("delta",set(scope.PLAN_CORRECTION_PATHS)|{"src-tauri/Cargo.lock"}),
                          ("totalDelta",set()),("currentEntries",{}),("guard","100755 blob "+"3"*40),("dirty"," M file"),("workflowExact",False)):
            changed=copy.deepcopy(sample);changed[key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):scope.validate_plan_correction(changed)
    def test_cohort_scope_negatives(self):
        sample={"head":"1"*40,"tree":"2"*40,"parent":scope.COHORT_PREVIOUS,"parentTree":scope.COHORT_PREVIOUS_TREE,
                "delta":set(scope.COHORT_CORRECTION_PATHS),"totalDelta":set(scope.OLD)|scope.CHANGED,
                "currentEntries":dict(scope.COHORT_CORRECTION),"guard":"100644 blob "+"3"*40,"dirty":"","workflowExact":True}
        scope.validate_cohort_correction(sample)
        for key,value in (("parent","4"*40),("parentTree","5"*40),("delta",set(scope.COHORT_CORRECTION_PATHS)|{"src-tauri/Cargo.lock"}),
                          ("totalDelta",set()),("currentEntries",{}),("guard","100755 blob "+"3"*40),("dirty"," M file"),("workflowExact",False)):
            changed=copy.deepcopy(sample);changed[key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):scope.validate_cohort_correction(changed)
    def test_metadata_scope_negatives(self):
        sample={"head":"1"*40,"tree":"2"*40,"parent":scope.METADATA_PREVIOUS,"parentTree":scope.METADATA_PREVIOUS_TREE,"delta":set(scope.METADATA_CORRECTION_PATHS),"totalDelta":set(scope.OLD)|scope.CHANGED,"currentEntries":dict(scope.METADATA_CORRECTION),"guard":"100644 blob "+"3"*40,"dirty":"","workflowExact":True}
        scope.validate_metadata_correction(sample)
        for key,value in (("parent","4"*40),("parentTree","5"*40),("delta",set(scope.METADATA_CORRECTION_PATHS)|{"src-tauri/Cargo.lock"}),("totalDelta",set()),("currentEntries",{}),("guard","100755 blob "+"3"*40),("dirty"," M file"),("workflowExact",False)):
            changed=copy.deepcopy(sample);changed[key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):scope.validate_metadata_correction(changed)
    def test_actual_254_exact_full_version_locked_cohort(self):
        self.assertEqual(m.sha(ACTUAL_254_PLAN.encode()),"7877d99f241c63ecdef145dcda878a9f0255003d3c1350c08af3ffffb892c115")
        plan=m.exact_upgrade_plan(ACTUAL_254_PLAN)
        self.assertEqual(plan,m.OBSERVED_UPGRADE_PLAN)
        self.assertEqual(len(plan),21)
        self.assertEqual(len(m.BINUTILS_COHORT),8)
        self.assertEqual(len(m.GCC_COHORT),13)
        for bad in (ACTUAL_254_PLAN.replace("gfortran-13-x86-64-linux-gnu","gfortran-14-x86-64-linux-gnu"),
                    ACTUAL_254_PLAN.replace("libobjc-13-dev","libobjc-14-dev"),
                    ACTUAL_254_PLAN.replace("13.3.0-6ubuntu2~24.04.2","13.3.0-6ubuntu2~24.04.3"),
                    ACTUAL_254_PLAN.replace("2.42-4ubuntu2.11","2.42-4ubuntu2.10"),
                    ACTUAL_254_PLAN.replace("libgprofng0","libc6"),
                    "\n".join(l for l in ACTUAL_254_PLAN.splitlines() if "libobjc-13-dev" not in l),
                    ACTUAL_254_PLAN+"Remv gcc-13\n",ACTUAL_254_PLAN.replace("[amd64]","[arm64]")):
            with self.subTest(bad=bad[-80:]),self.assertRaises(ValueError):m.exact_upgrade_plan(bad)
    def test_cohort_download_checks_all_controls_and_digest_before_install(self):
        t=("gcc-13","13.3.0-6ubuntu2~24.04.2","amd64")
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);raw=b"synthetic Debian bytes";index={t:{"sha256":m.sha(raw)}}
            def download(argv,cwd,**kwargs):
                self.assertIn("download",argv);self.assertIn(m.package_pin(t),argv)
                (cwd/"fixture.deb").write_bytes(raw)
            def control(argv,env):return "Package: gcc-13\nVersion: 13.3.0-6ubuntu2~24.04.2\nArchitecture: amd64"
            with mock.patch.object(m.subprocess,"run",side_effect=download),mock.patch.object(m,"output",side_effect=control):
                r=m.download_verified_archives([t],index,root/"valid",{},[],[])
                self.assertEqual(r[t]["debSha256"],m.sha(raw))
                with self.assertRaises(ValueError):m.download_verified_archives([t],{t:{"sha256":"0"*64}},root/"wrongdigest",{},[],[])
            with mock.patch.object(m.subprocess,"run",side_effect=download),mock.patch.object(m,"output",return_value=control([],{}).replace("amd64","arm64")):
                with self.assertRaises(ValueError):m.download_verified_archives([t],index,root/"foreign",{},[],[])
    def test_actual_refresh_roster_must_match_exact_upgrade_plan(self):
        before=m.installed_roster("gcc-13\t13.2.0-1\tamd64\tinstalled\nlibc6\t2.39-1\tamd64\tinstalled")
        after={**before,("gcc-13","amd64"):"13.3.0-1"};plan={"gcc-13":("13.2.0-1","13.3.0-1","amd64")}
        self.assertEqual(m.validate_refresh_rosters(before,after,plan),[("gcc-13","amd64","13.2.0-1","13.3.0-1")])
        for altered in ({**after,("libc6","amd64"):"2.39-2"},{**after,("new","amd64"):"1"}, {("gcc-13","amd64"):"13.3.0-1"},before):
            with self.assertRaises(ValueError):m.validate_refresh_rosters(before,altered,plan)
    def test_hosted_route_strict_fixed_profile_and_identity(self):
        sha="1"*40
        env={"GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_ACTIONS":"true",
             "RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","RUNNER_ARCH":"X64","GITHUB_EVENT_NAME":"workflow_dispatch",
             "GITHUB_REF":scope.BRANCH,"GE_STATIC_WORKER_PROFILE":scope.PROFILE,
             "GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+scope.WORKFLOW+"@"+scope.BRANCH,
             "GITHUB_SHA":sha,"GITHUB_WORKFLOW_SHA":sha,"GITHUB_RUN_ID":"1","GITHUB_RUN_ATTEMPT":"1"}
        event={"repository":{"id":1460836179,"full_name":"flowforever/GitEverything"},"ref":scope.BRANCH,"inputs":{"profile":scope.DISPATCH_PROFILE}}
        scope.validate_hosted_environment(env,sha,event)
        for key in env:
            altered=dict(env);altered[key]="foreign"
            with self.subTest(key=key),self.assertRaises(ValueError):scope.validate_hosted_environment(altered,sha,event)
        for key,value in (("inputs",{}),("inputs",{"profile":"production"}),("inputs",{"profile":scope.DISPATCH_PROFILE,"extra":"1"}),
                          ("ref","master"),("repository",{"id":0,"full_name":"flowforever/GitEverything"})):
            altered=copy.deepcopy(event);altered[key]=value
            with self.subTest(key=key,value=value),self.assertRaises(ValueError):scope.validate_hosted_environment(env,sha,altered)
    def test_registered_workflow_only_dedicated_job_and_exact_exclusions(self):
        old=scope.git("show",scope.FROZEN+":"+scope.WORKFLOW)+"\n"
        proposal=(scope.ROOT/scope.PROPOSAL).read_text()
        active=(scope.ROOT/scope.WORKFLOW).read_text()
        self.assertEqual(active,scope.expected_workflow(old,proposal))
        self.assertEqual(active.count("github.ref != '"+scope.BRANCH+"'"),9)
        self.assertEqual(active.count("github.head_ref != '"+scope.BRANCH.removeprefix("refs/heads/")+"'"),9)
        self.assertEqual(active.count("  linux-static-worker:\n"),1)
        newjob=active.split("\n  linux-static-worker:\n",1)[1]
        self.assertIn("inputs.profile == 'refactor-baseline'",newjob)
        self.assertIn("GE_STATIC_WORKER_PROFILE: unsigned-static-worker",newjob)
        self.assertIn("runs-on: ubuntu-24.04",newjob)
        self.assertIn("python -B plugin-host/ci/standalone_static_worker_scope.py --hosted",newjob)
        self.assertNotIn("tauri build",newjob)
        self.assertNotIn("pnpm",newjob)
        self.assertEqual(active.split("\njobs:\n",1)[0],old.split("\njobs:\n",1)[0])
        for changed in (old.replace("if: github.ref !=", "if: github.ref ==",1),
                        old+"\n  linux-static-worker:\n"):
            with self.assertRaises(ValueError):scope.expected_workflow(changed,proposal)
    def test_exact_override_rejections(self):
        for key in ("RUSTFLAGS","CARGO_ENCODED_RUSTFLAGS","RUSTC_WRAPPER","RUSTC_WORKSPACE_WRAPPER","CARGO_BUILD_TARGET","CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER","CARGO_PROFILE_RELEASE_LTO","RUSTC_BOOTSTRAP","CC_x86_64_unknown_linux_musl","LD_PRELOAD","CFLAGS","RUSTUP_DIST_SERVER","TAURI_SIGNING_PRIVATE_KEY","REALGCC"):
            with self.subTest(key=key),self.assertRaises(ValueError):m.reject_overrides({key:"foreign"})
        m.reject_overrides({"HOME":"/home/runner","CARGO_HOME":"/ignored","RUSTUP_HOME":"/ignored"})
    def test_hold_identity_and_copy_negatives(self):
        with tempfile.TemporaryDirectory() as root:
            root=Path(root).resolve();p=root/"image";p.write_bytes(b"synthetic")
            fd,key=m.held(p)
            try:
                self.assertEqual(m.held_hash(fd,key),{"size":9,"sha256":m.sha(b"synthetic")})
                p.write_bytes(b"changed")
                with self.assertRaises(ValueError):m.held_hash(fd,key)
            finally:os.close(fd)
            link=root/"alias";link.symlink_to(p)
            with self.assertRaises(ValueError):m.held(link)
            link.unlink();os.link(p,link)
            with self.assertRaises(ValueError):m.held(p)
            with self.assertRaises(ValueError):m.held(root)
    def test_snapshot_cargo_output_independent_read_only_candidates(self):
        for variant in ("single","deps","build"):
            with self.subTest(variant=variant),tempfile.TemporaryDirectory() as name:
                root=Path(name).resolve();target=root/"fresh-target";release=target/m.TARGET/"release"
                release.mkdir(parents=True);image=release/"ge-plugin-host";image.write_bytes(b"inert Cargo fixture");image.chmod(0o755)
                if variant!="single":
                    alias=(release/"deps"/"ge_plugin_host-0123456789abcdef" if variant=="deps" else release/"build/ge-plugin-host/0123456789abcdef/out/ge_plugin_host")
                    alias.parent.mkdir(parents=True);os.link(image,alias)
                    with self.assertRaisesRegex(ValueError,"wrong exact regular owned image"):m.held(image)
                result=m.snapshot_cargo_output(root,target,root/"candidate-1.raw");stage=root/"candidate-1.raw"
                self.assertEqual(result,{"size":len(b"inert Cargo fixture"),"sha256":m.sha(b"inert Cargo fixture")})
                self.assertEqual(stage.read_bytes(),image.read_bytes());self.assertNotEqual(stage.stat().st_ino,image.stat().st_ino)
                self.assertEqual(stage.stat().st_nlink,1);self.assertEqual(stage.stat().st_mode&0o777,0o400)
                fd,key=m.held(stage)
                try:self.assertEqual(m.held_hash(fd,key),result)
                finally:os.close(fd)
                image.write_bytes(b"changed source bytes");self.assertEqual(stage.read_bytes(),b"inert Cargo fixture")
    def test_snapshot_cargo_output_refuses_foreign_alias_mode_owner_and_redirects(self):
        for variant in ("foreign-link","three-links","symlink","directory","writable","setuid","foreign-owner","no-exec","outside-target","bad-candidate","candidate-symlink","private-mode","symlinked-alias-ancestor"):
            with self.subTest(variant=variant),tempfile.TemporaryDirectory() as name:
                root=Path(name).resolve();target=root/"fresh-target";release=target/m.TARGET/"release"
                release.mkdir(parents=True);image=release/"ge-plugin-host";image.write_bytes(b"inert Cargo fixture");image.chmod(0o755)
                stage=root/"candidate-1.raw";uid=os.geteuid()
                if variant=="foreign-link":os.link(image,root/"foreign")
                elif variant=="three-links":
                    (release/"deps").mkdir();os.link(image,release/"deps/ge_plugin_host-0123");os.link(image,root/"third")
                elif variant=="symlink":
                    image.rename(root/"outside");image.symlink_to(root/"outside")
                elif variant=="directory":image.unlink();image.mkdir()
                elif variant=="writable":image.chmod(0o777)
                elif variant=="setuid":image.chmod(0o4755)
                elif variant=="foreign-owner":
                    # Test real OS-owned metadata, not a fabricated stat.
                    # A mismatched effective UID is sufficient to reject at the private scope;
                    # separate test below changes identity only at the source-open boundary.
                    uid+=1
                elif variant=="no-exec":image.chmod(0o644)
                elif variant=="outside-target":target=root/"foreign-target"
                elif variant=="bad-candidate":stage=root/"ordinary.raw"
                elif variant=="candidate-symlink":stage.symlink_to(image)
                elif variant=="private-mode":root.chmod(0o755)
                elif variant=="symlinked-alias-ancestor":
                    (root/"outside-deps").mkdir();os.link(image,root/"outside-deps/ge_plugin_host-0123");(release/"deps").symlink_to(root/"outside-deps")
                with mock.patch.object(m.os,"geteuid",return_value=uid),self.assertRaises((ValueError,FileExistsError,FileNotFoundError)):
                    m.snapshot_cargo_output(root,target,stage)
                self.assertFalse(stage.exists() and not stage.is_symlink())
    def test_snapshot_rejects_source_mutation_and_independent_candidate_substitution(self):
        for variant in ("mutate-source","substitute-candidate","foreign-file-owner"):
            with self.subTest(variant=variant),tempfile.TemporaryDirectory() as name:
                root=Path(name).resolve();target=root/"fresh-target";release=target/m.TARGET/"release"
                release.mkdir(parents=True);image=release/"ge-plugin-host";image.write_bytes(b"inert Cargo fixture");image.chmod(0o755)
                stage=root/"candidate-1.raw";original_copy=m.copy_held
                def altered(fd,key,out,**kwargs):
                    result=original_copy(fd,key,out,**kwargs)
                    if variant=="mutate-source":image.write_bytes(b"changed while holding")
                    else:
                        out.unlink();out.write_bytes(b"inert Cargo fixture");out.chmod(0o400)
                    return result
                if variant=="foreign-file-owner":
                    actual=os.geteuid()
                    with mock.patch.object(m.os,"geteuid",side_effect=[actual,actual,actual+1]),self.assertRaisesRegex(ValueError,"wrong regular owned Cargo build output"):
                        m.snapshot_cargo_output(root,target,stage)
                else:
                    with mock.patch.object(m,"copy_held",side_effect=altered),self.assertRaises(ValueError):m.snapshot_cargo_output(root,target,stage)
    def test_exact_snapshot_correction_scope_negatives(self):
        sample={"head":"1"*40,"tree":"2"*40,"parent":scope.SNAPSHOT_PREVIOUS,"parentTree":scope.SNAPSHOT_PREVIOUS_TREE,
                "delta":set(scope.SNAPSHOT_CORRECTION_PATHS),"totalDelta":set(scope.OLD)|scope.CHANGED,
                "currentEntries":dict(scope.SNAPSHOT_CORRECTION),"guard":"100644 blob "+"3"*40,
                "dirty":"","workflowExact":True}
        scope.validate_snapshot_correction(sample)
        for key,value in (("parent","4"*40),("parentTree","5"*40),("delta",set(scope.SNAPSHOT_CORRECTION_PATHS)|{"src-tauri/Cargo.lock"}),
                          ("totalDelta",set()),("currentEntries",{}),("guard","100755 blob "+"3"*40),("dirty"," M file"),("workflowExact",False)):
            changed=copy.deepcopy(sample);changed[key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):scope.validate_snapshot_correction(changed)
    def test_stage_copy_bounds_before_each_write(self):
        with tempfile.TemporaryDirectory() as root:
            root=Path(root).resolve();image=root/"image";image.write_bytes(b"1234")
            fd,key=m.held(image)
            try:
                stage=root/"exact";m.copy_held(fd,key,stage);self.assertEqual(stage.read_bytes(),b"1234")
                for name,reads,expected_prefix in (
                        ("growth_first",[b"12345"],b""),
                        ("growth_later",[b"12",b"345"],b"12"),
                        ("short",[b"12",b""],b"12")):
                    out=root/name
                    with self.subTest(name=name),mock.patch.object(m.os,"read",side_effect=reads):
                        with self.assertRaises(ValueError):m.copy_held(fd,key,out)
                    self.assertEqual(out.read_bytes(),expected_prefix)
            finally:os.close(fd)
    def test_no_build_without_hosted_dispatch(self):
        with self.assertRaises(ValueError):m.known_host_context({})
        untrusted={"PATH":"/usr/bin:/bin","LC_ALL":"C"}
        with mock.patch.dict(os.environ,untrusted,clear=True), \
             mock.patch.object(m,"source_identity",side_effect=AssertionError("source/tool route entered")), \
             mock.patch.object(m,"git",side_effect=AssertionError("git route entered")), \
             mock.patch.object(m,"download",side_effect=AssertionError("network route entered")), \
             mock.patch.object(m,"log_run",side_effect=AssertionError("tool route entered")), \
             mock.patch.object(m.tempfile,"mkdtemp",side_effect=AssertionError("output route entered")):
            with self.assertRaisesRegex(ValueError,"not exact hosted standalone manual route"):m.run()
        proc=subprocess.run([sys.executable,"-B",str(Path(m.__file__)), "--run"],env=untrusted,capture_output=True,timeout=10)
        self.assertNotEqual(proc.returncode,0)
        self.assertIn(b"not exact hosted standalone manual route",proc.stderr)
    def test_manager_is_not_compiler_and_never_updates_itself(self):
        self.assertEqual(m.rustup_install_command("/home/runner/.cargo/bin/rustup"),
            ["/home/runner/.cargo/bin/rustup","toolchain","install",m.TRIPLE,"--profile","minimal","--target",m.TARGET,"--no-self-update"])
        self.assertEqual(m.TRIPLE,"1.98.0-x86_64-unknown-linux-gnu")
    def test_fixed_musl_only_reproduction_recipe(self):
        fetch,tree,build,flags,target=m.build_commands("/rust/cargo","/rust/rustc",Path("/private"))
        self.assertIn("--locked",fetch);self.assertIn("--offline",tree)
        for x in ("--frozen","--locked","--offline","--release",m.TARGET,"ge-plugin-host"):
            self.assertIn(x,build)
        self.assertIn("-Ctarget-feature=+crt-static",flags);self.assertIn("-Crelocation-model=static",flags)
        self.assertIn("-Clink-arg=-static",flags);self.assertIn("-Clink-arg=-no-pie",flags)
        self.assertTrue(any("separate-code" in x and "noexecstack" in x and "relro" in x for x in flags))
        self.assertFalse(any("norelro" in x for x in flags))
        self.assertEqual(target,Path("/private/fresh-target"))
    def test_only_original_parser_and_unsigned_flags(self):
        shim=(m.ROOT/m.SHIM).read_text()
        self.assertEqual(shim.count("@PARSER@"),1)
        self.assertIn("static_elf::inspect(&mut file, bytes, Arch::X86_64, page)",shim)
        self.assertIn("File::from_raw_fd(fd)",shim)
        source=Path(m.__file__).read_text()
        for needed in ("pass_fds=(fd,)","records[0]==records[1]","range(", '"deploymentReceiptCreated":False','"workerLaunched":False','"baselineAdmission":False','"osConfinementVerified":False'):
            if needed=="range(":continue
            self.assertIn(needed,source)
        for forbidden in ("ldd","--no-lock","-z,norelro","generate-lockfile","cargo tauri"):
            self.assertNotIn(forbidden,source)
        workflow=(m.ROOT/"plugin-host/ci/standalone-static-worker.yml").read_text()
        self.assertEqual(workflow.count("runs-on:"),1)
        self.assertIn("workflow_dispatch:",workflow)
        self.assertNotIn("push:",workflow)
        self.assertNotIn("release:",workflow)
if __name__=="__main__":unittest.main(verbosity=2)
