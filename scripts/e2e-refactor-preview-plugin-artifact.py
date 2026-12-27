"""Single exact V2 AppImage consumer, no product build or stable reinstallation."""
import importlib.util,json,os
from pathlib import Path
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('coexist',HERE/'e2e-refactor-coexistence-artifacts.py')
co=importlib.util.module_from_spec(spec);spec.loader.exec_module(co)
REF='refs/heads/test/e2e-refactor-preview-v2-plugin-ui'
# Dedicated branch only; no input/host/branch override.
co.REF=REF
def stage():
    ctx,ident=co.context('linux')
    pin=co.pins(json.loads((co.ROOT/'test/e2e/packaged/refactor-coexistence-pins.json').read_bytes()))
    co.require(pin['preview']['source']=='752f285af02d3e268664fa3895fd2b4a2c553ba2' and pin['preview']['version']=='3.33.1' and pin['platforms']['linux']['artifactId']==17994051550,'not the verified exact delivered V2 package')
    co.require(ctx['run'] not in (pin['preview']['run'],52157543131),'must execute independently of prior package and coexistence')
    temp=Path(os.environ['RUNNER_TEMP']).resolve(strict=True)
    out=Path(os.environ['GE_E2E_OUTPUT_DIR']).resolve(strict=True);preview=Path(os.environ['GE_PREVIEW_DIR'])
    co.require(out==temp/'ge-packaged-linux-evidence' and not list(out.iterdir()) and preview==temp/'ge-preview-input' and not preview.exists(),'fresh exact staging roots required')
    raw,data,proof=co.fetch_preview('linux',pin)
    preview.mkdir(mode=0o700)
    target=preview/proof['manifest']['installer']['filename'];target.write_bytes(data)
    co.require(co.shared.filehash(target)==proof['manifest']['installer']['sha256'],'staged V2 bytes differ')
    (preview/'gitdesktop-preview-build.json').write_bytes(raw)
    co.shared.jsonwrite(out/'plugin-ui-input-provenance.json',{'schemaVersion':1,'scope':'actual independent V2 local declarative extension UI only; nonadmission','consumer':ctx,'sourceIdentity':ident,'preview':proof,'packageBuildExecuted':False,'caseResultsReused':False,'stableAppLaunched':False})
if __name__=='__main__':stage()
