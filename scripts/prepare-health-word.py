"""Prepare the Smart Renew Word master for in-browser binding. Never edit the source DOCX."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from hashlib import sha256
import json
import re
from docx import Document
from docx.text.paragraph import Paragraph
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from lxml import etree as E

assets = Path(__file__).resolve().parents[1] / 'assets'
master = assets / 'report-templates/report-template-v1.docx'
doc = Document(master)
body = doc._element.body
ns = body.nsmap
original = ZipFile(master)
xml = lambda root: E.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True)
blocks = []
slot = 0
pn = tn = 0
anchors = {}
std = json.loads((assets / 'data/health-standard.json').read_text(encoding='utf8'))
figures = json.loads((assets / 'data/health-layout.json').read_text(encoding='utf8'))['slots']
rels = E.fromstring(original.read('word/_rels/document.xml.rels'))
for rel in list(rels):
    if rel.get('Type').endswith('/image'):
        rels.remove(rel)


def pictures(el):
    global slot
    ids = []
    for blip in el.xpath('.//a:blip'):
        slot += 1
        ident = figures[slot-1]['id']
        ids.append(ident)
        blip.set(qn('r:embed'), 'rId'+ident)
        E.SubElement(rels, rels[0].tag, Id='rId'+ident, Target='media/'+ident+'.png',
                     Type='http://schemas.openxmlformats.org/officeDocument/2006/relationships/image')
    return ids


def fill(el, token):
    runs = el.xpath('.//w:t')
    if not runs:
        para = el if el.tag == qn('w:p') else el.xpath('.//w:p')[0]
        r = OxmlElement('w:r')
        para.append(r)
        t = OxmlElement('w:t')
        r.append(t)
        runs = [t]
    for pos, node in enumerate(runs):
        node.text = token if pos == 0 else ''
    for br in el.xpath('.//w:br'):
        if not br.get(qn('w:type')):
            br.getparent().remove(br)


def table_data(item, i):
    header_count = 2 if i in [20,25,27] else 1
    rows = item.rows
    icons = pictures(item._tbl)
    headers = [[cell.text for cell in row.cells] for row in rows[:header_count]]
    block = dict(table=i, heads=headers, figures=icons, widths=[c.width.twips for c in item.columns])
    if i in [12,15,16]:
        if i == 12:
            for n, cell in enumerate(rows[1].cells):
                fill(cell._tc, '图04-2-'+str(12+n)+' '+figures[22+n]['label'])
        return block
    # Header cells are retained, including their horizontal and vertical merges.
    for r in rows[:header_count]:
        for cell in r._tr.tc_lst:
            label=''.join(t.text or '' for t in cell.xpath('.//w:t'))
            if label.startswith('指标评价（'):
                fill(cell, '指标评价')
            if i == 10 and '得分占比' in label:
                fill(cell, label.split('（')[0])
    block['heads'] = [[cell.text for cell in row.cells] for row in rows[:header_count]]
    dynamic = i in [9,11,17,18,19,20] or i>=25
    if not dynamic:
        merges = {}
        for ri, row in enumerate(rows):
            for cell in row._tr.tc_lst:
                column = cell.grid_offset
                merge = cell.find('w:tcPr/w:vMerge',ns)
                if merge is not None and merge.get(qn('w:val'))!='restart':
                    continue
                height=1
                if merge is not None:
                    for following in list(rows)[ri+1:]:
                        matches=[x for x in following._tr.tc_lst if x.grid_offset==column]
                        vm=matches[0].find('w:tcPr/w:vMerge',ns) if matches else None
                        if vm is None or vm.get(qn('w:val'))=='restart':
                            break
                        height+=1
                if height>1 or cell.grid_span>1:
                    merges[f'{ri}-{column}']=[height,cell.grid_span]
        block['merges']=merges
    if dynamic:
        template = rows[header_count]._tr
        for row in list(rows)[header_count+1:]:
            item._tbl.remove(row._tr)
        for x in template.xpath('.//w:vMerge|.//w:bookmarkStart|.//w:bookmarkEnd|.//w:numPr'):
            x.getparent().remove(x)
        template.addprevious(E.Comment('ROWS'+str(i)))
        template.addnext(E.Comment('END'+str(i)))
    for n,row in enumerate(list(item.rows)[header_count:]):
        for cell in row._tr.tc_lst:
            merge=cell.find('w:tcPr/w:vMerge',ns)
            if merge is not None and merge.get(qn('w:val')) != 'restart':
                continue
            fill(cell,'@@T%d_%d_%d@@'%(i,n,cell.grid_offset))
    return block


for item in doc.iter_inner_content():
    if isinstance(item, Paragraph):
        pics = pictures(item._p)
        text = item.text.strip()
        if not text and not pics:
            continue
        pn+=1
        style=item.style.name
        for tag in item._p.xpath('.//w:bookmarkStart'):
            anchors[tag.get(qn('w:name'))]=pn
        b=dict(p=pn,style=style,figures=pics)
        if text:
            b['text']=text
            if item._p.xpath('.//w:instrText'):
                # Keep SEQ codes intact. Only the descriptive text after the number changes.
                if pn in (1094,1097,1100):
                    nodes=item._p.xpath('.//w:t')
                    field_end=item._p.xpath('.//w:fldChar')[-1]
                    after=field_end.xpath('following::w:t',namespaces=ns)
                    tail=[t for t in nodes if t in after]
                    for j,t in enumerate(tail):
                        t.text='@@P%d@@'%pn if j==0 else ''
                else:
                    b['static']=True
            else:
                fill(item._p,'@@P%d@@'%pn)
        blocks.append(b)
    else:
        tn+=1
        blocks.append(table_data(item,tn))
assert (pn,tn,slot)==(1133,33,68)
assert len(doc.sections)==6
# TOC field and all its links remain live. Avoid using cached conclusions and years.
for line in body.xpath('./w:sdt//w:p'):
    link = re.search(r'PAGEREF\s+(_Toc\d+)', ''.join(line.xpath('.//w:instrText/text()')))
    if not link:
        continue
    number=anchors.get(link[1],0)
    if not (89<=number<=117 or number in (1092,1095,1098,199) or 550<=number<=567):
        continue
    for j,t in enumerate(line.xpath('.//w:t')[:-1]):
        t.text='@@P%d@@'%number if j==0 else ''
for d in body.xpath('.//*[@descr or @title]'):
    for key in ('descr','title'):
        d.attrib.pop(key,None)
settings=E.fromstring(original.read('word/settings.xml'))
update=settings.find('w:updateFields',ns)
if update is None:
    update=E.SubElement(settings,qn('w:updateFields'))
update.set(qn('w:val'),'true')
# Keep formatting, section boundaries, font parts, page fields and numbering from the master.
replacements={'word/document.xml':xml(doc._element),'word/_rels/document.xml.rels':xml(rels),'word/settings.xml':xml(settings)}
for name in ['docProps/core.xml','docProps/custom.xml','docProps/app.xml']:
    meta=E.fromstring(original.read(name))
    for el in meta.iter():
        if E.QName(el).localname in ['creator','lastModifiedBy','title','subject','description','Company','Manager'] or re.search('绵阳|科技城新区',el.text or ''):
            el.text=''
    replacements[name]=xml(meta)
with ZipFile(assets/'data/health-word.zip','w',compression=ZIP_DEFLATED) as target:
    for name in original.namelist():
        if name.startswith('word/media/') or name.endswith('/'):
            continue
        target.writestr(name,replacements.get(name,original.read(name)))
    # Only keep fixed text necessary for the project-neutral preview.
    for b in blocks:
        if 'text' not in b:
            continue
        n=b['p']
        if n in [89,92,95,98,101,104,108,110,112,114,116,1092,1095,1098] or 550<=n<=567:
            b['text']=''
        elif b['style'].startswith('Heading') or b.get('static') or n in [5,8,9,14,17,19,21,23,40,42,48,50,51,52,53,55,63,68,72,76,80,887,1102,1104,1106,1108,1110,1112] or b['text'] in ['指标解释','计算方法','评价标准','评价结果'] or re.match(r'^[图表]\s*\d',b['text']):
            b['text']=re.sub(r'绵阳市|科技城新区重点片区|科技城新区|安昌河','',b['text'])
        else:
            b['text']=''
    target.writestr('slots.json',json.dumps(blocks,ensure_ascii=False,separators=(',',':')))
print('Bound Word slots:',pn,tn,slot,'Master:',sha256(master.read_bytes()).hexdigest())

