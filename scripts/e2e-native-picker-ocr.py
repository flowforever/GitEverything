"""Read-only OCR of the exact live GTK picker sidebar.

Full-screen Tesseract can group a background app button and the picker icon
into one low-confidence word (tenth valid retry: "AMO" instead of "Home").
Crop *before* OCR, never substitute a guessed coordinate or a fuzzy label.
"""
import csv
import io
import math
import struct
import subprocess

def region_box(geometry,region,screen):
    """Pixel crop strictly inside the current native dialog and screenshot."""
    x,y,w,h=geometry; sw,sh=screen
    assert all(type(n) is int for n in (x,y,w,h,sw,sh))
    assert w>0 and h>0 and sw>0 and sh>0 and x>=0 and y>=0
    assert x+w<=sw and y+h<=sh
    l,t,r,b=region
    assert 0<=l<r<=1 and 0<=t<b<=1
    left=x+math.ceil(l*w);top=y+math.ceil(t*h)
    right=x+math.floor(r*w);bottom=y+math.floor(b*h)
    assert left<right and top<bottom
    return left,top,right-left,bottom-top

def exact_scaled_center(rows, label, box, scale=2):
    """Unique exact, high-confidence label, reprojected to root coordinates."""
    assert scale==2
    left,top,w,h=box; matches=[]
    for row in rows:
        if row.get("text","").casefold()!=label.casefold() or float(row.get("conf","-1"))<50:
            continue
        x,y,rw,rh=(int(row[k]) for k in ("left","top","width","height"))
        assert rw>0 and rh>0 and 0<=x and 0<=y and x+rw<=w*scale and y+rh<=h*scale
        cx=left+(x+rw//2)//scale;cy=top+(y+rh//2)//scale
        assert left<=cx<left+w and top<=cy<top+h
        matches.append((cx,cy))
    return matches[0] if len(matches)==1 else None

def sidebar_home(screenshot,geometry,region):
    """OCR a dynamically bounded crop, retaining the full native screenshot."""
    with open(screenshot,"rb") as f: header=f.read(24)
    assert header[:8]==b"\x89PNG\r\n\x1a\n" and header[12:16]==b"IHDR"
    screen=struct.unpack(">II",header[16:24])
    box=region_box(geometry,region,screen)
    left,top,w,h=box
    crop=subprocess.run(["convert",screenshot,"-crop",f"{w}x{h}+{left}+{top}","+repage","-resize","200%","png:-"],capture_output=True,check=True,timeout=10).stdout
    assert crop[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",crop[16:24])==(w*2,h*2)
    raw=subprocess.run(["tesseract","stdin","stdout","--psm","11","tsv"],input=crop,capture_output=True,check=True,timeout=12).stdout.decode("utf-8")
    rows=list(csv.DictReader(io.StringIO(raw),delimiter="\t"))
    return exact_scaled_center(rows,"Home",box)
