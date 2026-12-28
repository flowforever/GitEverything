import runpy,unittest
from pathlib import Path
M=runpy.run_path(str(Path(__file__).with_name('e2e-native-app-optional-scope.py')))
class Guards(unittest.TestCase):
 def test_exact_three_scope_refuses_prior_case_or_extra_source(self):
  c={'source':'a'*40,'scenario':'app-optional-missing'}
  entries={p:f'100644 blob {b}\t{p}' for p,b in M['SOURCE_BLOBS'].items()};entries.update({p:f'100644 blob {"b"*40}\t{p}' for p in M['CI_PATHS']})
  args=[c,c['source'],M['PARENT'],M['TREE'],'',entries];M['validate_scope'](*args)
  for i,v in [(0,{**c,'scenario':'app-settings-damage'}),(1,'b'*40),(2,'b'*40),(3,'b'*40),(4,' M src/App.tsx'),(5,{**entries,'src/App.tsx':'unsafe'})]:
   with self.assertRaises(ValueError):M['validate_scope'](*(args[:i]+[v]+args[i+1:]))
 def test_real_memory_oracle_refuses_missing_and_foreign_malformed_or_valid_sibling(self):
  s={'identity':'id','repo':'repo','start':100,'sibling':None}
  row={'path':'repo','mainPath':'repo','at':101};data={'id':row};M['memory'](data,s,102,False)
  for v in [{},{'id':{**row,'at':99}},{'id':{**row,'path':'wrong'}},{**data,'other':{}}]:
   with self.assertRaises(ValueError):M['memory'](v,s,102,False)
  entry={'path':'linked','mainPath':'main','at':70};s['sibling']={'id':'sibling','main':'main','linked':'linked','entry':entry}
  data={**data,'sibling':entry,M['MALFORMED_KEY']:M['MALFORMED']};M['memory'](data,s,102,False)
  final={**data,'sibling':{**entry,'at':101}};M['memory'](final,s,102,True)
  for v in [{**final,M['MALFORMED_KEY']:{}},{**final,'sibling':{**entry,'path':'main','at':101}},data]:
   with self.assertRaises(ValueError):M['memory'](v,s,102,True)
if __name__=='__main__':unittest.main()
