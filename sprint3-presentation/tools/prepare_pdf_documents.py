from pathlib import Path
import html
import re

root = Path(__file__).resolve().parents[1]
out = root / 'tools/pdf-html'
out.mkdir(parents=True, exist_ok=True)

def inline(text):
    text = html.escape(text)
    text = re.sub(r'`([^`]+)`', r'<code>\1</code>', text)
    return re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', text)

def convert(source):
    output, paragraph, rows = [], [], []
    def flush():
        if paragraph:
            output.append('<p>' + inline(' '.join(paragraph)) + '</p>')
            paragraph.clear()
    def table():
        if rows:
            output.append('<table><thead><tr>' + ''.join('<th>'+inline(c)+'</th>' for c in rows[0]) + '</tr></thead><tbody>')
            for row in rows[1:]:
                output.append('<tr>' + ''.join('<td>'+inline(c)+'</td>' for c in row) + '</tr>')
            output.append('</tbody></table>')
            rows.clear()
    for line in source.splitlines():
        if line.startswith('|'):
            flush()
            cells = [c.strip() for c in line.strip('|').split('|')]
            if not all(re.fullmatch(r':?-+:?', c) for c in cells):
                rows.append(cells)
            continue
        table()
        if not line.strip():
            flush()
        elif line.startswith('#'):
            flush()
            level = len(line)-len(line.lstrip('#'))
            text = line[level:].strip()
            page = ' class="new-page"' if level == 2 and re.match(r'(Slide [2-9]|[1-5]\. |Technical evidence)', text) else ''
            output.append(f'<h{level}{page}>'+inline(text)+f'</h{level}>')
        elif line.startswith('- '):
            flush()
            output.append('<p class="bullet">&#8226; '+inline(line[2:])+'</p>')
        else:
            paragraph.append(line)
    flush(); table()
    return '\n'.join(output)

style = '''
@page { size:A4; margin:18mm 19mm; }
body {font-family:"Segoe UI",Arial,sans-serif; font-size:10.5pt; line-height:1.35; color:#26343e;}
h1 {font-size:24pt; line-height:1.15; color:#152641; border-bottom:3pt solid #bd9552; padding-bottom:12pt; margin-top:0;}
h2 {font-size:17pt; color:#152641; margin:18pt 0 10pt; page-break-after:avoid;}
h3 {font-size:13pt; color:#24766f; page-break-after:avoid;}
p {margin:0 0 8pt;} .bullet {margin-left:12pt; text-indent:-10pt; margin-bottom:5pt;}
.new-page {page-break-before:always; padding-top:6pt;}
strong {color:#152641;} code {font-family:Consolas,monospace; font-size:9pt;}
table {border-collapse:collapse; width:100%; margin:10pt 0 14pt; font-size:9pt;}
th {background:#e8edf5; color:#152641; text-align:left; font-weight:bold;}
td,th {border:0.5pt solid #dfded6; padding:6pt; vertical-align:top;}
tr {page-break-inside:avoid;} thead {display:table-header-group;}
.brand {font-size:8pt; color:#53616a; letter-spacing:1pt; margin-bottom:12pt;}
'''
for name in ['Sprint3_Presenter_Script', 'Sprint3_Live_Demo_Guide']:
    body = convert((root/(name+'.md')).read_text(encoding='utf-8'))
    document = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>'+name+'</title><style>'+style+'</style></head><body><p class="brand">THE MATRIX / ADVANCED COMPUTER LAB / SPRINT 03</p>'+body+'</body></html>'
    (out/(name+'.html')).write_text(document, encoding='utf-8')
print('Prepared printable script and demo guide from the existing Markdown deliverables.')
