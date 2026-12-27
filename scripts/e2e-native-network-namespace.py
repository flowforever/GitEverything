"""Hosted Linux supplemental native tests: disposable loopback-only netns.

Run AFTER dependency install/build and fixture setup. Never on a personal,
self-hosted or local machine. No host firewall, route, DNS or credential changes.
Fail closed if sudo/unshare/ip/setpriv or namespace verification is unavailable.
The command runs only after full UID/GID/capability drop and environment scrub.
This is network isolation, not a general filesystem sandbox.
"""
import argparse
import ipaddress
import json
import os
import pathlib
import pwd
import re
import stat
import subprocess
import sys

REPO = "flowforever/GitEverything"
BASE_PATH = "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
SCRIPT = pathlib.Path(__file__).resolve()
NETNS = re.compile(r"^net:\[\d+\]$")
MOUNTNS = re.compile(r"^mnt:\[\d+\]$")
SHA = re.compile(r"^[a-f0-9]{40}$")
FIXTURE_NAME = re.compile(r"^ge-native-[A-Za-z0-9._-]+$")
SCENARIO = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
CHILD_COMMAND = ["/bin/bash","scripts/e2e-native-linux-display.sh"]
ALLOWED_ROUTES = (ipaddress.ip_network("127.0.0.0/8"), ipaddress.ip_network("::1/128"))
# Known credential locations in the new fixture dirs must not already exist.
CREDENTIAL_PATHS = (
    "home/.netrc", "home/_netrc", "home/.git-credentials", "home/.gitconfig",
    "home/.ssh", "home/.config/gh", "home/.config/glab-cli", "home/.config/git",
    "home/.config/keyring", "config/gh", "config/glab-cli", "config/git",
    "config/keyring", "data/keyrings",
)
MIN_ENV = {"PATH":BASE_PATH,"LANG":"C.UTF-8","LC_ALL":"C.UTF-8"}


def require(ok,message):
    if not ok:
        raise ValueError(message)


def namespace(pid="self",kind="net"):
    require(kind in ("net","mnt"),"unsupported namespace type")
    value=os.readlink(f"/proc/{pid}/ns/{kind}")
    require((NETNS if kind=="net" else MOUNTNS).fullmatch(value),"invalid kernel namespace identity")
    return value


def verified_program(*paths):
    """Root setup uses absolute OS-owned executables; never runner PATH."""
    for name in paths:
        path=pathlib.Path(name)
        if not path.exists():
            continue
        real=path.resolve(strict=True)
        mode=real.stat()
        require(stat.S_ISREG(mode.st_mode) and mode.st_uid==0 and not mode.st_mode&0o022,
                f"untrusted system executable: {name}")
        require(os.access(real,os.X_OK),"non-executable system tool")
        return str(real)
    raise ValueError("required system executable unavailable: "+"/".join(paths))


def hosted_guard(env,uid,gid):
    require(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_OS")=="Linux",
            "only hosted Linux CI")
    require(env.get("RUNNER_ENVIRONMENT")=="github-hosted","self-hosted or unknown runner forbidden")
    require(env.get("GITHUB_REPOSITORY")==REPO,"wrong owner repository")
    require(env.get("GITHUB_SHA") and SHA.fullmatch(env["GITHUB_SHA"]),"missing exact tested source SHA")
    require(env.get("GITHUB_RUN_ID","").isdecimal() and int(env["GITHUB_RUN_ID"])>0,"missing workflow identity")
    require(SCENARIO.fullmatch(env.get("GE_NATIVE_SCENARIO","")),"missing/invalid exact supplemental scenario")
    require(type(uid) is int and uid>0 and type(gid) is int and gid>0,"outer process must be non-root runner user")


def owned_path(value,uid,*,directory=True,executable=False):
    path=pathlib.Path(value)
    require(path.is_absolute() and path.resolve(strict=True)==path,"path must be absolute, canonical and not a symlink: "+str(path))
    st=path.stat()
    require(st.st_uid==uid and not st.st_mode&0o022,"path not runner-owned or writable by others: "+str(path))
    require(stat.S_ISDIR(st.st_mode) if directory else stat.S_ISREG(st.st_mode),"unexpected fixture path type")
    if executable:
        require(st.st_mode&0o100,"fixture executable not runnable")
    return path


def validate_paths(env,uid,*,require_fresh_credentials):
    temp=owned_path(env["RUNNER_TEMP"],uid)
    fixture=owned_path(env["GE_NATIVE_DIR"],uid)
    require(fixture.parent==temp and FIXTURE_NAME.fullmatch(fixture.name),"fixture not an exact direct runner-temp child")
    require(fixture.stat().st_mode&0o077==0,"fixture root must be private (0700)")
    out=owned_path(env["GE_E2E_OUTPUT_DIR"],uid)
    require(out.parent==temp and out!=fixture and FIXTURE_NAME.fullmatch(out.name),"evidence must be a distinct runner-temp child")
    for name in ("home","cache","config","data","runtime"):
        owned_path(fixture/name,uid)
    repo=owned_path(env["GE_NATIVE_REPO"],uid)
    require(repo==fixture/"home"/"FixtureCheckout","wrong disposable checkout")
    owned_path(repo/".git",uid)
    binary=owned_path(env["GE_NATIVE_BIN"],uid,directory=False,executable=True)
    require(binary==fixture/"gitdesktop","wrong disposable application executable")
    for name in CREDENTIAL_PATHS:
        p=fixture/name
        require(not p.exists() and not p.is_symlink(),"existing fixture credential location forbidden: "+name)
    for name in ("gh-config","glab-config","tmp"):
        p=fixture/name
        if require_fresh_credentials:
            require(not p.exists() and not p.is_symlink(),"credential config must be newly created")
        else:
            owned_path(p,uid)
            require(p.stat().st_mode&0o077==0 and not any(p.iterdir()),"credential config not private/empty")
    return temp,fixture,out


def path_entries(entries,toolcache,user_home):
    """Only explicit setup-node/Cargo bin dirs, never the full inherited PATH."""
    result=[]
    cache=pathlib.Path(toolcache).resolve(strict=True) if toolcache else None
    if cache:
        require(cache in (pathlib.Path("/opt/hostedtoolcache"),),"unexpected hosted tool cache")
    for entry in entries:
        p=pathlib.Path(entry)
        require(p.is_absolute() and p.resolve(strict=True)==p and p.is_dir(),"noncanonical tool PATH entry")
        is_cargo=p==pathlib.Path(user_home)/".cargo"/"bin"
        is_node=cache is not None and cache in p.parents and p.name=="bin"
        require(is_node or is_cargo,"unexpected additional PATH entry")
        require(":" not in str(p),"invalid PATH separator")
        if str(p) not in result:
            result.append(str(p))
    return ":".join(result+[BASE_PATH])


def child_env(env,fixture,uid,name,extra_paths):
    """No inherited auth, proxy, agent, X11 or D-Bus variables; allowlist only."""
    output={
        "GITHUB_ACTIONS":"true","RUNNER_OS":"Linux","RUNNER_ENVIRONMENT":"github-hosted",
        "GITHUB_REPOSITORY":REPO,"GITHUB_SHA":env["GITHUB_SHA"],"GITHUB_RUN_ID":env["GITHUB_RUN_ID"],
        "GITHUB_WORKSPACE":env["GITHUB_WORKSPACE"],"GE_NATIVE_SCENARIO":env["GE_NATIVE_SCENARIO"],
        "RUNNER_TEMP":env["RUNNER_TEMP"],"GE_NATIVE_DIR":str(fixture),
        "GE_NATIVE_REPO":env["GE_NATIVE_REPO"],"GE_NATIVE_BIN":env["GE_NATIVE_BIN"],
        "GE_E2E_OUTPUT_DIR":env["GE_E2E_OUTPUT_DIR"],
        "PATH":extra_paths,"USER":name,"LOGNAME":name,"SHELL":"/bin/bash",
        "HOME":str(fixture/"home"),"XDG_CONFIG_HOME":str(fixture/"config"),
        "XDG_CACHE_HOME":str(fixture/"cache"),"XDG_DATA_HOME":str(fixture/"data"),
        "XDG_RUNTIME_DIR":str(fixture/"runtime"),"GH_CONFIG_DIR":str(fixture/"gh-config"),
        "GLAB_CONFIG_DIR":str(fixture/"glab-config"),"TMPDIR":str(fixture/"tmp"),
        "GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_SYSTEM":"/dev/null","GIT_CONFIG_GLOBAL":"/dev/null",
        "GIT_ALLOW_PROTOCOL":"file","GIT_TERMINAL_PROMPT":"0","GIT_ASKPASS":"/bin/false",
        "SSH_ASKPASS":"/bin/false","GCM_INTERACTIVE":"never","GH_PROMPT_DISABLED":"1",
        "GH_NO_UPDATE_NOTIFIER":"1","GLAB_CHECK_UPDATE":"false","NO_AT_BRIDGE":"0",
        "LANG":"C.UTF-8","LC_ALL":"C.UTF-8","VITE_POSTHOG_KEY":"","VITE_POSTHOG_HOST":"",
    }
    # This helper deliberately needs no tokens, secret or proxy even if present
    # in the runner environment. Do not log the incoming environment.
    return output


def validate_plan(plan):
    uid,gid=plan["uid"],plan["gid"]
    user=pwd.getpwuid(uid)
    require(user.pw_name==plan["user"],"runner identity differs")
    env=plan["env"]
    hosted_guard(env,uid,gid)
    _,fixture,out=validate_paths(env,uid,require_fresh_credentials=False)
    workspace=owned_path(env["GITHUB_WORKSPACE"],uid)
    require(str(workspace)==plan["cwd"],"wrong checkout working directory")
    require(SCRIPT==workspace/"scripts"/"e2e-native-network-namespace.py","wrapper not from exact checkout")
    owned_path(workspace/"scripts"/"e2e-native-linux-display.sh",uid,directory=False)
    require(plan["command"]==CHILD_COMMAND,"only approved supplemental display script allowed")
    path=path_entries(plan["pathEntries"],plan.get("toolCache"),user.pw_dir)
    require(env==child_env(env,fixture,uid,user.pw_name,path),"unexpected child environment; no inherited credentials allowed")
    return fixture,out


def network_state(links,addresses,routes4,routes6):
    """Inspect actual kernel-derived JSON from ip; unknown results fail closed."""
    require(isinstance(links,list) and len(links)==1,"unexpected network interface count")
    lo=links[0]
    require(lo.get("ifname")=="lo" and {"LOOPBACK","UP"}<=set(lo.get("flags",[])),"loopback not exclusively up")
    require(isinstance(addresses,list) and len(addresses)==1 and addresses[0].get("ifname")=="lo",
            "non-loopback address/interface present")
    locals_=[]
    for a in addresses[0].get("addr_info",[]):
        address=ipaddress.ip_address(a["local"])
        require(address.is_loopback,"non-loopback IP address")
        locals_.append(str(address))
    require("127.0.0.1" in locals_,"IPv4 loopback missing")
    routes=[]
    for rows,family in ((routes4,4),(routes6,6)):
        require(isinstance(rows,list),"invalid route table")
        for row in rows:
            require(row.get("dev")=="lo" and "gateway" not in row and "nexthops" not in row,
                    "non-loopback or routed gateway present")
            destination=ipaddress.ip_network(row["dst"],strict=False)
            require(destination.version==family and any(destination.version==allowed.version and destination.subnet_of(allowed) for allowed in ALLOWED_ROUTES),
                    "non-loopback route present")
            routes.append(str(destination))
    require(any(ipaddress.ip_address("127.0.0.1") in ipaddress.ip_network(r) for r in routes),
            "IPv4 loopback route missing")
    return {"interfaces":["lo"],"loopbackAddresses":sorted(locals_),"allRoutes":sorted(routes),
            "nonLoopbackRoutes":0,"defaultRoute":False}


def inspect_network(ip):
    def read(*args):
        return json.loads(subprocess.check_output([ip,"-j",*args],env=MIN_ENV,timeout=10))
    return network_state(read("link","show"),read("addr","show"),
                         read("-4","route","show","table","all"),read("-6","route","show","table","all"))


def require_namespace_separated(current,host,parent,kind="net"):
    require(kind in ("net","mnt"),"unsupported namespace type")
    pattern=NETNS if kind=="net" else MOUNTNS
    require(all(pattern.fullmatch(n) for n in (current,host,parent)),"invalid namespace proof")
    require(parent==host,"sudo parent is not the observed original namespace")
    require(current!=host,"refusing to configure original host namespace")


def verify_private_mounts(mountinfo):
    """No shared/slave propagation may carry an inner mount change to host."""
    lines=mountinfo.splitlines()
    require(lines,"missing kernel mount table")
    for line in lines:
        require(" - " in line,"malformed mount table")
        fields=line.split(" - ",1)[0].split()
        require(len(fields)>=6,"malformed mount table fields")
        require(not any(f.startswith(("shared:","master:","propagate_from:")) for f in fields[6:]),
                "mount propagation not private")


def sysfs_interfaces():
    return sorted(os.listdir("/sys/class/net"))


def checked_network(ip):
    state=inspect_network(ip)
    names=sysfs_interfaces()
    require(names==["lo"],"sysfs network view is not loopback-only")
    state["sysfsInterfaces"]=names
    return state


def privilege_proof(status,uid,gid,groups):
    require(os.getuid()==uid and os.geteuid()==uid and os.getgid()==gid and os.getegid()==gid,
            "wrong actual runner UID/GID after drop")
    require(groups==[],"supplementary groups retained")
    fields=dict(line.split(":",1) for line in status.splitlines() if ":" in line)
    require(fields.get("NoNewPrivs","").strip()=="1","no-new-privs not enforced")
    for key in ("CapInh","CapPrm","CapEff","CapBnd","CapAmb"):
        require(key in fields and int(fields[key].strip(),16)==0,"capabilities retained: "+key)


def run_inner(plan):
    # sudo may be passwordless on the disposable hosted runner only. Refuse
    # ordinary root invocations and never configure a namespace matching
    # either the observed outer namespace or the actual sudo parent.
    require(os.getuid()==0 and os.geteuid()==0,"inner setup must be sudo root")
    uid,gid=plan["uid"],plan["gid"]
    require(os.environ.get("SUDO_UID")==str(uid) and os.environ.get("SUDO_GID")==str(gid),
            "sudo caller identity differs")
    require(pwd.getpwuid(uid).pw_name==plan["user"] and os.environ.get("SUDO_USER")==plan["user"],
            "sudo caller user differs")
    validate_plan(plan)
    current=namespace()
    require_namespace_separated(current,plan["hostNetns"],namespace(os.getppid()))
    current_mount=namespace(kind="mnt")
    require_namespace_separated(current_mount,plan["hostMountns"],namespace(os.getppid(),"mnt"),"mnt")
    verify_private_mounts(pathlib.Path("/proc/self/mountinfo").read_text())
    ip=verified_program("/usr/sbin/ip","/usr/bin/ip")
    setpriv=verified_program("/usr/bin/setpriv")
    python=verified_program("/usr/bin/python3")
    # Check the new namespace before configuring anything. No links, routes,
    # veth setup or DNS changes except enabling its own loopback.
    links=json.loads(subprocess.check_output([ip,"-j","link","show"],env=MIN_ENV,timeout=10))
    require(len(links)==1 and links[0].get("ifname")=="lo","new namespace unexpectedly has non-loopback link")
    subprocess.run([ip,"link","set","dev","lo","up"],env=MIN_ENV,check=True,timeout=10)
    before=inspect_network(ip)
    remounted=False
    if sysfs_interfaces()!=["lo"]:
        # Some sysfs views remain tied to the original mount's netns. A
        # read-only sysfs mount is allowed only AFTER proving separate mount
        # namespace + private propagation; it never changes the host mount.
        mount=verified_program("/usr/bin/mount","/bin/mount")
        subprocess.run([mount,"-t","sysfs","-o","ro,nosuid,nodev,noexec","sysfs","/sys"],
                       env=MIN_ENV,check=True,timeout=10)
        remounted=True
    before=checked_network(ip)
    plan.update(netns=current,mountns=current_mount,sysfsRemountedPrivate=remounted,networkBefore=before)
    # Exec system Python under exact original UID/GID, no ambient/permitted/
    # inheritable/bounding capabilities, no supplementary groups and NNP.
    cmd=[setpriv,"--reuid",str(uid),"--regid",str(gid),"--clear-groups","--no-new-privs",
         "--inh-caps=-all","--ambient-caps=-all","--bounding-set=-all",
         python,"-I",str(SCRIPT),"--post-drop",json.dumps(plan,separators=(",",":"))]
    os.execve(setpriv,cmd,MIN_ENV)


def run_unprivileged(plan):
    uid,gid=plan["uid"],plan["gid"]
    privilege_proof(pathlib.Path("/proc/self/status").read_text(),uid,gid,os.getgroups())
    env=plan["env"]
    fixture,out=validate_plan(plan)
    require(namespace()==plan["netns"] and plan["netns"]!=plan["hostNetns"],"lost separate namespace")
    require(namespace(kind="mnt")==plan["mountns"] and plan["mountns"]!=plan["hostMountns"],"lost separate mount namespace")
    verify_private_mounts(pathlib.Path("/proc/self/mountinfo").read_text())
    ip=verified_program("/usr/sbin/ip","/usr/bin/ip")
    before=checked_network(ip)
    require(before==plan["networkBefore"],"namespace state changed after drop")
    # Both evidence and child command are run as the unprivileged original
    # runner user; never hand a root shell the test command or its PATH.
    proof={"schemaVersion":1,"scope":"disposable hosted Linux loopback-only network namespace",
           "sourceSha":env["GITHUB_SHA"],"githubRunId":env["GITHUB_RUN_ID"],"scenario":env["GE_NATIVE_SCENARIO"],
           "fixtureRoot":str(fixture),"parentNetns":plan["hostNetns"],"privateNetns":plan["netns"],
           "parentMountns":plan["hostMountns"],"privateMountns":plan["mountns"],
           "sysfsRemountedPrivate":plan["sysfsRemountedPrivate"],
           "uid":uid,"gid":gid,"supplementaryGroups":[],"capabilitiesDropped":True,
           "noNewPrivileges":True,"credentialEnvironmentAllowlistOnly":True,
           "freshGhConfig":True,"freshGlabConfig":True,"loopbackOnly":True,
           "noNonLoopbackRoutes":True,"defaultRoute":False,"networkBefore":before,
           "result":"running"}
    proof_paths=[fixture/"network-isolation.json",out/"network-isolation.json"]
    # Keep exact original file descriptors so no end-of-run path replacement
    # can cause a write through a new symlink. Any replaced path fails.
    handles=[]
    try:
        for proof_path in proof_paths:
            f=proof_path.open("x+",encoding="utf-8")
            handles.append((proof_path,f))
            json.dump(proof,f,indent=2);f.write("\n");f.flush()
        # Set this marker only after kernel-derived isolation and privilege checks.
        env={**env,"GE_NATIVE_NETWORK_ISOLATED":"1"}
        result=subprocess.run(plan["command"],env=env,cwd=plan["cwd"],close_fds=True)
        proof["childExitCode"]=result.returncode
        require(namespace()==plan["netns"],"namespace changed")
        require(namespace(kind="mnt")==plan["mountns"],"mount namespace changed")
        proof["networkAfter"]=checked_network(ip)
        proof["result"]="passed" if result.returncode==0 else "failed"
        return result.returncode if result.returncode>=0 else 128-result.returncode
    except BaseException:
        proof["result"]="failed"
        raise
    finally:
        for proof_path,f in handles:
            try:
                current=proof_path.lstat()
                original=os.fstat(f.fileno())
                require((current.st_dev,current.st_ino)==(original.st_dev,original.st_ino),"isolation evidence path was replaced")
                f.seek(0);f.truncate();json.dump(proof,f,indent=2);f.write("\n");f.flush()
            finally:
                f.close()

def outer(argv):
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--path-entry",action="append",default=[],help="explicit setup-node or Cargo bin dir")
    cli.add_argument("command",nargs=argparse.REMAINDER)
    args=cli.parse_args(argv)
    command=args.command
    if command and command[0]=="--":
        command=command[1:]
    # Explicit exact command; do not accept arbitrary bash -c or user scripts.
    if command==["bash","scripts/e2e-native-linux-display.sh"]:
        command=CHILD_COMMAND
    require(command==CHILD_COMMAND,"only /bin/bash scripts/e2e-native-linux-display.sh is allowed")
    uid,gid=os.getuid(),os.getgid()
    require(uid==os.geteuid() and gid==os.getegid(),"outer identity differs")
    hosted_guard(os.environ,uid,gid)
    _,fixture,_=validate_paths(os.environ,uid,require_fresh_credentials=True)
    workspace=owned_path(os.environ["GITHUB_WORKSPACE"],uid)
    require(pathlib.Path.cwd().resolve()==workspace,"enter exact checked-out GITHUB_WORKSPACE")
    require(SCRIPT==workspace/"scripts"/"e2e-native-network-namespace.py","wrapper not from exact checkout")
    owned_path(workspace/"scripts"/"e2e-native-linux-display.sh",uid,directory=False)
    git=verified_program("/usr/bin/git")
    safe_git_env={**MIN_ENV,"HOME":str(fixture/"home"),"XDG_CONFIG_HOME":str(fixture/"config"),
                  "GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_SYSTEM":"/dev/null","GIT_CONFIG_GLOBAL":"/dev/null",
                  "GIT_ALLOW_PROTOCOL":"file","GIT_TERMINAL_PROMPT":"0"}
    source=subprocess.check_output([git,"-C",str(workspace),"rev-parse","HEAD"],env=safe_git_env,text=True).strip()
    require(source==os.environ["GITHUB_SHA"],"wrong actual source checkout")
    subprocess.run([git,"-C",str(workspace),"ls-files","--error-unmatch","--",
                    "scripts/e2e-native-network-namespace.py","scripts/e2e-native-linux-display.sh"],
                   env=safe_git_env,check=True,stdout=subprocess.DEVNULL)
    subprocess.run([git,"-C",str(workspace),"diff","--quiet","HEAD","--",
                    "scripts/e2e-native-network-namespace.py","scripts/e2e-native-linux-display.sh"],
                   env=safe_git_env,check=True)
    user=pwd.getpwuid(uid)
    extra=path_entries(args.path_entry,os.environ.get("RUNNER_TOOL_CACHE"),user.pw_dir)
    env=child_env(os.environ,fixture,uid,user.pw_name,extra)
    # The known fixture starts without a remote or credential configuration.
    # Do not consult the runner's global Git config.
    local_git=subprocess.run([git,"-C",env["GE_NATIVE_REPO"],"config","--local","--no-includes","--get-regexp",
                   r"^(remote\.|credential\.|http\.|core\.sshcommand$|include\.|includeif\.)"],
                   env=safe_git_env,capture_output=True,text=True)
    require(local_git.returncode==1 and local_git.stdout=="","fixture has remote, credential, or included Git config")
    # Fail before creating credential dirs if the required hosted mechanisms
    # are missing. This is not a software-only/offline environment fallback.
    sudo=verified_program("/usr/bin/sudo")
    unshare=verified_program("/usr/bin/unshare")
    python=verified_program("/usr/bin/python3")
    verified_program("/usr/sbin/ip","/usr/bin/ip")
    verified_program("/usr/bin/setpriv")
    verified_program("/usr/bin/mount","/bin/mount")
    for name in ("gh-config","glab-config","tmp"):
        (fixture/name).mkdir(mode=0o700)
    plan={"uid":uid,"gid":gid,"user":user.pw_name,"hostNetns":namespace(),"hostMountns":namespace(kind="mnt"),"env":env,
          "cwd":str(workspace),"command":command,"pathEntries":args.path_entry,
          "toolCache":os.environ.get("RUNNER_TOOL_CACHE")}
    # -n refuses interactive sudo. Root code uses only fixed trusted tools.
    # unshare --net creates a transient namespace; no persistent named netns.
    result=subprocess.run([sudo,"-n",unshare,"--net","--mount","--propagation","private","--",python,"-I",str(SCRIPT),
                           "--inner",json.dumps(plan,separators=(",",":"))],
                          env=MIN_ENV,close_fds=True)
    return result.returncode if result.returncode>=0 else 128-result.returncode


def main(argv):
    try:
        if len(argv)==2 and argv[0]=="--inner":
            run_inner(json.loads(argv[1]))
            return 1
        if len(argv)==2 and argv[0]=="--post-drop":
            return run_unprivileged(json.loads(argv[1]))
        return outer(argv)
    except (ValueError,OSError,KeyError,subprocess.SubprocessError) as exc:
        print("Native network namespace FAILED/blocked:",exc,file=sys.stderr)
        return 1


if __name__=="__main__":
    raise SystemExit(main(sys.argv[1:]))
