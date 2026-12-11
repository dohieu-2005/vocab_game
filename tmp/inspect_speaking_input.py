from docx import Document
from zipfile import ZipFile
import json
p=r'D:\full code\VOCAB_GAME\vocab_combat\form\Tu_vung_Tieng_Anh_Lop_1_CT2018-v2.docx'
d=Document(p)
out={'paragraphs':[x.text for x in d.paragraphs if x.text.strip()],'tables':[]}
for t in d.tables:
 out['tables'].append([[c.text for c in row.cells] for row in t.rows])
with ZipFile(p) as z:
 out['embedded_media']=[n for n in z.namelist() if n.startswith('word/media/')]
open(r'D:\full code\VOCAB_GAME\vocab_combat\tmp\speaking-input-inspect.json','w',encoding='utf-8').write(json.dumps(out,ensure_ascii=False,indent=2))
