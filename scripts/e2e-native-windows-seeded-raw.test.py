import hashlib,json,runpy,unittest
from pathlib import Path
r=runpy.run_path(str(Path(__file__).with_name("e2e-native-windows-seeded-raw.py")))
validate=r["validate_seed"]
class Tests(unittest.TestCase):
    def fixture(self):
        c={"source":"a"*40,"run":42,"attempt":1};root="D:/a/_temp/ge-native-e2e-"+"b"*32;profile=root+"/profile"
        s={"root":root,"profile":profile,"mode":"missing","start":10,"otherHashes":{n:"c"*64 for n in ("settings.json","pr-review-drafts.json","mr-chats.json")}}
        m={"schemaVersion":1,"variant":"windows-seeded-profile-v1","mode":"missing","root":root,"profile":profile,"source":c["source"],"run":"42","attempt":"1","createdMs":20,"expiresMs":120020,"files":{n:{"size":1,"sha256":h} for n,h in s["otherHashes"].items()}}
        b=json.dumps(m).encode();sha=hashlib.sha256(b).hexdigest();g={"mode":"missing","sha256":sha,"positiveExit":0,"negativeExit":101,"positivePid":10,"negativePid":11}
        pos=("GE_NATIVE_SEEDED_PROFILE_VERIFIED="+sha+"\n").encode();neg=("assertion `left == right` failed "+sha+" "+"0"*64).encode()
        return [c,"missing",m,s,g,b,pos,neg,pos]
    def test_exact(self):validate(*self.fixture())
    def test_wrong_scope_hash_marker_or_guard_reason(self):
        for index,change in [(0,{"run":43}),(2,{"expiresMs":20}),(2,{"root":"C:/Users/real"}),(4,{"negativeExit":0}),(4,{"sha256":"0"*64})]:
            f=self.fixture();f[index]={**f[index],**change}
            with self.assertRaises(ValueError):validate(*f)
        for index in (6,7,8):
            f=self.fixture();f[index]=b"generic failure"
            with self.assertRaises(ValueError):validate(*f)
if __name__=="__main__":unittest.main()
