"""ARM64 V5 Debian package inspection only, never install or execute payloads."""
import hashlib, json, os, pathlib, re, shutil, subprocess, sys, tarfile
import preview_worker_package as stage
import preview_worker_resources as resources

PACKAGE="git-everything-refactor-preview-v5"
MAX_DATA=512*1024*1024
DESKTOP="usr/share/applications/"+stage.NAME+".desktop"
ICONS={f"usr/share/icons/hicolor/{size}/apps/{stage.BIN}.png":name for size,name in
 (("32x32","32x32.png"),("128x128","128x128.png"),("256x256@2","128x128@2x.png"))}
RESOURCE_ROOT="usr/lib/"+stage.NAME
RESOURCE_FILES={RESOURCE_ROOT+"/"+x for x in ("LICENSE","NOTICE","app-identity.json","worker-manifest.json","workers/"+stage.fixed_name("linux","aarch64"))}
DATA_FILES={"usr/bin/"+stage.BIN,DESKTOP,*ICONS,*RESOURCE_FILES}
DATA_DIRS={a.as_posix() for name in DATA_FILES for a in pathlib.PurePosixPath(name).parents if a.as_posix()!="."}
def need(v,msg):
 if not v:raise ValueError(msg)

def tar_members(installer, control, out=None):
 command=["/usr/bin/dpkg-deb","--ctrl-tarfile" if control else "--fsys-tarfile",str(installer)]
 seen=set();total=0;control_data={}
 with subprocess.Popen(command,stdout=subprocess.PIPE,stderr=subprocess.PIPE) as proc:
  try:
   with tarfile.open(fileobj=proc.stdout,mode="r|") as archive:
    for member in archive:
     path=pathlib.PurePosixPath(member.name)
     if str(path)=="." and member.isdir():continue
     need(not path.is_absolute() and all(x not in (".","..") for x in path.parts) and "\\" not in member.name and (member.isfile() or member.isdir()),"noncanonical or linked Debian archive member")
     name=path.as_posix()
     need(name not in seen and len(seen)<10000 and not member.mode&0o7000,"duplicate or privileged Debian member")
     seen.add(name)
     if control:
      need(member.isfile() and name in ("control","md5sums") and 0<member.size<=1024*1024,"unexpected Debian control file/maintainer script")
      control_data[name]=archive.extractfile(member).read(member.size+1)
      need(len(control_data[name])==member.size,"truncated control metadata")
      continue
     # Exact filename roster from locked Tauri CLI v2.12.4 freedesktop
     # and Debian generators, no foreign desktop/icon/doc or nested file.
     need(name in (DATA_DIRS if member.isdir() else DATA_FILES),"foreign Debian installation path")
     target=out.joinpath(*path.parts)
     if member.isdir():
      target.mkdir(parents=True,exist_ok=True);continue
     total+=member.size;need(0<member.size and total<=MAX_DATA,"oversized or empty Debian payload")
     target.parent.mkdir(parents=True,exist_ok=True)
     with target.open("xb") as f,archive.extractfile(member) as stream:
      shutil.copyfileobj(stream,f,1024*1024)
     need(target.stat().st_size==member.size,"truncated Debian payload")
     target.chmod(0o755 if member.mode&0o111 else 0o644)
   need(proc.wait(timeout=120)==0 and not proc.stderr.read(65536),"Debian archive extraction error")
  except BaseException:
   proc.kill()
   raise
 return control_data if control else seen

def fields(text):
 values={};previous=None;ended=False
 for line in text.splitlines():
  if not line:
   ended=True;continue
  need(not ended,"multiple Debian control paragraphs")
  if line.startswith((" ","\t")):
   need(previous=="description","unexpected control continuation")
   continue
  key,sep,value=line.partition(":")
  key=key.lower()
  need(sep and re.fullmatch("[a-z0-9-]+",key) and key not in values,"duplicate or malformed Debian control field")
  values[key]=value.strip();previous=key
 return values

def inspect(installer,out,version):
 installer=stage.regular(installer.absolute())
 need(installer.suffix==".deb" and re.fullmatch(r"\d+\.\d+\.\d+",version),"wrong exact V5 Debian format")
 before=resources.held(installer,resources.INSTALLER_MAX)
 need(out.is_dir() and out.resolve(strict=True)==out and not any(out.iterdir()),"nonempty or aliased Debian inspection root")
 control=tar_members(installer,True)
 need(set(control)=={"control","md5sums"},"missing exact Debian control roster")
 values=fields(control["control"].decode("utf-8"))
 need(values.get("package")==PACKAGE and values.get("architecture")=="arm64" and values.get("version")==version and not set(values)&{"conflicts","breaks","replaces","provides","pre-depends"},"wrong Debian package identity or replacement relation")
 seen=tar_members(installer,False,out)
 need(DATA_FILES<=seen,"missing exact Debian V5 payload roster")
 for rel,source in ICONS.items():
  icon=resources.held(out/rel,1024*1024)
  need(icon["sha256"]==stage.file_sha(stage.ROOT/"src-tauri/icons"/source),"V5 desktop icon bytes differ")
 exe=out/"usr/bin"/stage.BIN
 binary=resources.held(exe,resources.INSTALLER_MAX)
 need(stage.header_ok("linux","aarch64",binary["header"]) and binary["mode"]&0o111,"not exact native ARM64 app")
 desktops=list((out/"usr/share/applications").glob("*.desktop"))
 need(desktops==[out/DESKTOP] and desktops[0].is_file() and not desktops[0].is_symlink(),"wrong Debian desktop roster")
 entry=desktops[0].read_text()
 need(entry.count("[Desktop Entry]")==1 and len(re.findall(r"(?m)^\[",entry))==1 and entry.count("Name="+stage.NAME+"\n")==1 and re.findall(r"(?m)^Exec=(.*)$",entry)==[stage.BIN] and re.findall(r"(?m)^Icon=(.*)$",entry)==[stage.BIN] and not re.search(r"(?mi)^(MimeType|DBusActivatable|Actions)=",entry),"wrong V5 desktop registration")
 need(set(p.name for p in (out/"usr/bin").iterdir())=={stage.BIN},"foreign binary in Debian package")
 after=resources.held(installer,resources.INSTALLER_MAX)
 need((after["sha256"],after["bytes"])==(before["sha256"],before["bytes"]),"Debian installer changed")
 return {"binary":stage.BIN,"stableExecutableAbsent":True,"packageFormat":"deb","package":PACKAGE,"architecture":"arm64","version":version,"appBinarySha256":binary["sha256"],"appBinaryBytes":binary["bytes"],"maintainerScriptsAbsent":True,"actualInstallNotTested":True,"dataEntries":len(seen)}
def main():
 need(len(sys.argv)==4 and os.environ.get("GE_V5_SOURCE_GATE")=="partial-linux-macos-52462601834" and os.environ.get("GE_V5_PLATFORM_SCOPE")=="linux-macos-partial" and stage.native_target()==("linux","aarch64"),"wrong exact ARM64 package inspector route")
 out=pathlib.Path(sys.argv[2]).absolute();temp=pathlib.Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
 need(out.parent==temp and out.name.startswith("refactor-preview-package-"),"wrong V5 Debian extraction directory")
 print(json.dumps(inspect(pathlib.Path(sys.argv[1]),out,sys.argv[3]),sort_keys=True))
if __name__=="__main__": main()
