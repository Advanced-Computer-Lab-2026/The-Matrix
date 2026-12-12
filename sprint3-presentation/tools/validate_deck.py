from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from PIL import Image, ImageOps, ImageDraw
import json
import re

root = Path(__file__).resolve().parents[1]
path = root / 'The_Matrix_Sprint3_Bonus_Features.pptx'
ns = {'a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
      'p': 'http://schemas.openxmlformats.org/presentationml/2006/main'}
with ZipFile(path) as archive:
    assert archive.testzip() is None
    slides = sorted((name for name in archive.namelist() if re.fullmatch(r'ppt/slides/slide\d+\.xml', name)), key=lambda x: int(re.search(r'slide(\d+)', x)[1]))
    notes = sorted((name for name in archive.namelist() if re.fullmatch(r'ppt/notesSlides/notesSlide\d+\.xml', name)), key=lambda x: int(re.search(r'notesSlide(\d+)', x)[1]))
    assert len(slides) == len(notes) == 9
    visible = []
    for index, (slide, note) in enumerate(zip(slides, notes), 1):
        xml = ET.fromstring(archive.read(slide))
        note_text = '\n'.join(ET.fromstring(archive.read(note)).itertext())
        assert 'PRESENTER SCRIPT' in note_text and 'ACCURACY NOTES' in note_text, index
        assert len(note_text) > 300, index
        if index in range(3, 8):
            assert xml.findall('.//p:pic', ns), f'Feature slide {index} lacks a real screenshot'
        text = ' '.join(t.text or '' for t in xml.findall('.//a:t', ns))
        visible.append(text)
    assert all(number in visible[7] for number in ['362', '107', '88', '14'])
    assert 'real SMTP' in archive.read(notes[2]).decode('utf-8')
    assert 'Graduation urgency' in archive.read(notes[6]).decode('utf-8')

layout = json.loads((root / 'previews/text-layout-check.json').read_text(encoding='utf-8-sig'))
assert layout == [], f'Text bounds need review: {layout}'
files = sorted((root / 'previews').glob('slide-*.png'))
assert len(files) == 9
canvas = Image.new('RGB', (1920, 1200), '#DDE3EC')
d = ImageDraw.Draw(canvas)
for i, file in enumerate(files):
    image = Image.open(file)
    assert image.size == (1920,1080)
    canvas.paste(ImageOps.contain(image, (616,347)), (12+(i%3)*640, 28+(i//3)*400))
    d.text((12+(i%3)*640, 7+(i//3)*400), file.stem, fill='#152641')
canvas.save(root / 'previews/contact-sheet.png')
for filename in ['Sprint3_Presenter_Script.md','Sprint3_Live_Demo_Guide.md']:
    assert (root / filename).stat().st_size > 1000
result = {'slides': 9, 'speaker_notes': 9, 'feature_slides_with_real_captures': 5,
          'text_overflows': 0, 'slide_preview_dimensions': [1920,1080],
          'reported_verification': {'backend_passed': 362, 'frontend_passed': 107, 'selected_database_api_passed': 88, 'default_opt_in_skipped': 14},
          'application_tests_rerun_for_this_presentation': False, 'database_changed': False,
          'checks': 'PPTX ZIP/XML integrity, nine notes pages, five screenshot slides, exact reported metrics, critical accuracy notes, text bounds and nine rendered slide previews'}
(root / 'previews/validation.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
print(json.dumps(result, indent=2))
