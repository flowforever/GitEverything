"""Append captured real 1440×900 PNG bytes directly into per-theme archives.
Creates one JPEG sheet per layout from the original ZIP; no duplicate PNG tree.
Writes line-delimited ack JSON, allowing a single browser to stream bounded data.
"""
import base64, io, json, sys, shutil
from pathlib import Path
from zipfile import ZipFile, ZIP_STORED
from PIL import Image, ImageDraw, ImageFont
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
font='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
bold='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
pages=[('My Works','01-my-works'),('Repositories','02-repositories'),('Repo / Changes','03-repo-changes'),('Repo / Merge Requests','04-repo-merge-requests'),('Repo / Worktrees','05-repo-worktrees'),('Repo / Tags','06-repo-tags'),('Repo / History','07-repo-history'),('MR / Conversation','08-mr-conversation'),('MR / Commits overview','09-mr-commits'),('MR / Commit changes','09a-mr-commit-changes'),('MR / Changes','10-mr-changes'),('MR / Review','11-mr-review'),('All Worktrees','12-all-worktrees'),('Settings','13-settings')]
extras=[('Help','14-help'),('Settings / General','15-settings-general'),('Settings / Keyboard','16-settings-keyboard'),('Settings / About','17-settings-about'),('Settings / AI','18-settings-ai'),('Settings / MCP servers','19-settings-mcp-servers'),('Settings / Slash commands','20-settings-commands'),('Settings / Automations','21-settings-automations'),('Settings / Agent integrations','22-settings-agent-integrations')]
def zpath(theme):
    assert theme and theme.replace("-","").isalnum()
    return out/f"{theme}-originals.zip"
def space(needed):
    if shutil.disk_usage(out).free < needed + 2*1024*1024:
        raise RuntimeError("STOP: insufficient safe disk reserve for streamed output")
def validate_png(data):
    with Image.open(io.BytesIO(data)) as im:
        assert im.format=="PNG" and im.size==(1440,900),(im.format,im.size)
        im.verify()
def save_image(theme,layout,name,data):
    validate_png(data)
    space(len(data)+64*1024)
    entry=f'{layout}/{name}.png'
    with ZipFile(zpath(theme),"a",compression=ZIP_STORED) as z:
        assert entry not in z.namelist(),f'duplicate capture {entry}'
        z.writestr(entry,data)
def sheet(theme,mode,layout,extra=False):
    space(2*1024*1024)
    bg,fg=("#e7e9eb","#41454a") if mode=="light" else ("#202224","#d4d7da")
    img=Image.new("RGB",(2952,3350),bg);d=ImageDraw.Draw(img)
    label={'horizontal':'Horizontal','vertical':'Expanded sidebar','compact':'Compact sidebar'}[layout]
    d.text((24,15),f"{theme.title()} · {label}"+(" · additional pages" if extra else ""),font=ImageFont.truetype(bold,42),fill=fg)
    subtitle="Actual shared compiled Renderer · 1440 × 900 synthetic fixtures"
    if layout=="compact": subtitle+=" · 46px rail, 8px body gutter target"
    d.text((24,68),subtitle,font=ImageFont.truetype(font,23),fill=fg)
    count=0
    results=json.loads((out/"results.json").read_text())
    verdicts={r["name"]:r for r in results if r["palette"]==theme and r["layout"]==layout}
    # If every capture failed, publish a sheet with explicit missing slots.
    with ZipFile(zpath(theme),"a",compression=ZIP_STORED) as z:
        names=set(z.namelist())
        for i,(title,page) in enumerate(extras if extra else pages):
            x=24+(i%3)*976;y=114+(i//3)*644
            verdict=verdicts.get(page,{})
            status=" · check failed" if not verdict.get("ok",False) else ""
            d.text((x,y),title+status,font=ImageFont.truetype(bold,24),fill=fg)
            entry=f"{layout}/{page}.png"
            if entry in names:
                with Image.open(io.BytesIO(z.read(entry))) as im:
                    assert im.size==(1440,900)
                    img.paste(im.convert("RGB").resize((960,600),Image.Resampling.LANCZOS),(x,y+33))
                count+=1
            else:
                d.rectangle((x,y+33,x+959,y+632),outline=fg)
                d.text((x+22,y+60),"Not validated in this run",font=ImageFont.truetype(font,22),fill=fg)
    img.save(out/(f"{theme}-{layout}"+("-extra" if extra else "")+".jpg"),quality=90,optimize=True)
    return count
def finish(theme,identity,caption):
    with ZipFile(zpath(theme),"a",compression=ZIP_STORED) as z:
        names=z.namelist()
        count=sum(n.endswith(".png") for n in names)
        assert count <= (69 if theme.startswith("apple-neutral-") else 42)
        assert "README.txt" not in names
        z.writestr("README.txt",f"Actual shared compiled Renderer, commit {identity}. {count} captured full-size 1440×900 PNGs; core 3 layouts ×13 routes + selected Commit changes per layout, Apple Neutral adds 9 additional pages per layout. Actual synthetic fixtures; no private data, no injected CSS/DOM projection. {caption}\nWeb Renderer design verification, not native macOS or signed package evidence.")
    return count
for line in sys.stdin:
    try:
        m=json.loads(line);op=m["op"]
        if op=="capture":save_image(m["theme"],m["layout"],m["name"],base64.b64decode(m["png"],validate=True));v=True
        elif op=="sheet":v=sheet(m["theme"],m["mode"],m["layout"],m.get("extra",False))
        elif op=="finish":v=finish(m["theme"],m["identity"],m["caption"])
        else:raise ValueError(op)
        print(json.dumps({"id":m["id"],"ok":True,"value":v}),flush=True)
    except Exception as err:
        print(json.dumps({"id":m.get("id"),"ok":False,"error":str(err)}),flush=True)
