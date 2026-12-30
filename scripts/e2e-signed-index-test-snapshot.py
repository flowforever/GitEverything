"""Exact historical signed test snapshot, not a production ledger reader."""
import hashlib,json,pathlib,subprocess
BASE="c93e12e7f69605f8c0b6f54a551969469971a1ce"
TREE="eb666eefccda6119383b02f05f05236fba5480eb"
SHA="b26646153f22b3b1682c6ea8e4cd4453dd8500eb57f8ac355c34bd9252718afb"
FILE="test/e2e/catalog/signed-core.json"
def prior_bytes(root,audit=None):
    def git(*args):return subprocess.check_output(["git","-C",str(root),*args],timeout=30)
    if git("rev-parse",BASE+"^{tree}").decode().strip()!=TREE:raise ValueError("wrong immutable pre-Mac index tree")
    raw=git("show",BASE+":"+FILE)
    if hashlib.sha256(raw).hexdigest()!=SHA:raise ValueError("wrong previous exact signed snapshot")
    if audit is not None:
        current=json.loads((root/FILE).read_bytes())
        if any((x['id'],r['platform']) in audit.signed_mac_beta_cancel.KEYS for x in current['cells'] for r in x['verifiedResults']):
            previous=git("show","c329954d38b851d22cd8e932d3fbde5263aef755:"+FILE)
            if git("rev-parse","c329954d38b851d22cd8e932d3fbde5263aef755^{tree}").decode().strip()!="cefacad67a1a5b572d1fd0b8a76071b7e03c6392" or hashlib.sha256(previous).hexdigest()!="77be53c26ab641fc180e925f4b2025ffd4eae4ffd77a3b8ed9afb5b095b4579b":raise ValueError("wrong exact pre-composite signed snapshot")
            audit.require_mac_beta_cancel_append(root,json.loads(previous),current);current=json.loads(previous)
        if current!=json.loads(raw):audit.require_mac_index_append(root,json.loads(raw),current)
    return raw
