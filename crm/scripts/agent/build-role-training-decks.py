"""Create one PowerPoint training deck per role guide using python-pptx."""
from pathlib import Path
import re
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE
from pptx.util import Inches, Pt

ROOT = Path(__file__).resolve().parents[2]
GUIDES = ROOT / 'docs' / 'user-guides' / 'roles'
SE_GUIDE = ROOT / 'docs' / 'user-guides' / 'sales-engineer' / 'SALES_ENGINEER_USER_GUIDE.md'
OUT = ROOT / 'docs' / 'training-presentations'
NAVY = RGBColor(10, 34, 72)
BLUE = RGBColor(24, 105, 220)
TEAL = RGBColor(0, 176, 180)
PALE = RGBColor(239, 245, 251)
INK = RGBColor(32, 48, 70)
MUTED = RGBColor(93, 111, 136)
WHITE = RGBColor(255, 255, 255)

def clean(text):
    text = re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', text)
    text = re.sub(r'[*_`>#]', '', text)
    return re.sub(r'\s+', ' ', text).strip()

def extract(path):
    raw = path.read_text(encoding='utf-8-sig', errors='replace')
    title = next((clean(x[2:].strip()) for x in raw.splitlines() if x.startswith('# ')), path.stem.replace('_', ' ').title())
    sections, heading, items = [], 'Panel overview', []
    def flush():
        nonlocal items
        if items:
            sections.append((heading, items[:]))
            items = []
    for line in raw.splitlines():
        s = line.strip()
        if s.startswith('## '):
            flush(); heading = clean(s[3:]); continue
        if not s or s in ('---', '|---|---|') or re.match(r'^\|\s*:?-+', s):
            continue
        if s.startswith('|'):
            cells = [clean(x) for x in s.strip('|').split('|')]
            if cells and cells[0].lower() not in ('role', '#', 'when', 'screen / control'):
                text = ' — '.join(x for x in cells if x)
                if text and not text.startswith('---'):
                    items.append(text)
            continue
        if re.match(r'^(?:[-*+]\s+|\d+[.)]\s+|>\s*)', s):
            text = clean(re.sub(r'^(?:[-*+]\s+|\d+[.)]\s+|>\s*)', '', s))
            if text:
                items.append(text)
            continue
        if s.startswith('**') or s.startswith('*'):
            text = clean(s)
            if text:
                items.append(text)
    flush()
    return title, sections

def textbox(slide, x, y, w, h, text, size, color, bold=False, font='Aptos'):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame; tf.clear(); tf.word_wrap = True
    p = tf.paragraphs[0]; p.text = text; p.font.name = font; p.font.size = Pt(size); p.font.bold = bold; p.font.color.rgb = color
    return box

def footer(slide, role, page):
    line = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(.55), Inches(7.12), Inches(12.2), Inches(.018))
    line.fill.solid(); line.fill.fore_color.rgb = PALE; line.line.fill.background()
    textbox(slide, .62, 7.18, 10.9, .2, f'TECHNOPAC CRM  •  {role.upper()} TRAINING', 8, MUTED)
    textbox(slide, 11.75, 7.16, .9, .22, str(page), 9, BLUE, True)

def base_slide(prs, role, title, page):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.background.fill; bg.solid(); bg.fore_color.rgb = WHITE
    band = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, Inches(.16))
    band.fill.solid(); band.fill.fore_color.rgb = TEAL; band.line.fill.background()
    textbox(slide, .62, .38, 11.8, .55, title, 26, NAVY, True)
    footer(slide, role, page)
    return slide

def add_content_slide(prs, role, heading, bullets, page):
    slide = base_slide(prs, role, heading, page)
    # Numbered cards keep the text readable for live training and projection.
    y = 1.28
    for index, item in enumerate(bullets):
        h = .83 if len(item) < 115 else 1.02
        card = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(.72), Inches(y), Inches(11.9), Inches(h))
        card.fill.solid(); card.fill.fore_color.rgb = PALE; card.line.color.rgb = RGBColor(222, 232, 243)
        badge = slide.shapes.add_shape(MSO_SHAPE.OVAL, Inches(.9), Inches(y + .17), Inches(.4), Inches(.4))
        badge.fill.solid(); badge.fill.fore_color.rgb = BLUE; badge.line.fill.background()
        tf = badge.text_frame; tf.clear(); tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        p = tf.paragraphs[0]; p.text = str(index + 1); p.alignment = PP_ALIGN.CENTER; p.font.size = Pt(12); p.font.bold = True; p.font.color.rgb = WHITE
        box = textbox(slide, 1.52, y + .12, 10.78, h - .15, item, 15, INK)
        box.text_frame.vertical_anchor = MSO_ANCHOR.MIDDLE
        y += h + .15

def make_deck(guide, role_label, filename):
    title, sections = extract(guide)
    prs = Presentation(); prs.slide_width = Inches(13.333); prs.slide_height = Inches(7.5)
    prs.core_properties.title = f'{role_label} | Technopac CRM Training'
    prs.core_properties.subject = 'Plain-English role training for Technopac CRM'
    prs.core_properties.author = 'Technopac CRM Training'
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    slide.background.fill.solid(); slide.background.fill.fore_color.rgb = NAVY
    accent = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, Inches(.19), Inches(7.5))
    accent.fill.solid(); accent.fill.fore_color.rgb = TEAL; accent.line.fill.background()
    textbox(slide, .9, .8, 11.4, .35, 'TECHNOPAC CRM  /  ROLE PLAYBOOK', 12, RGBColor(125, 218, 222), True)
    textbox(slide, .9, 1.65, 11.3, 1.15, role_label, 34, WHITE, True)
    job = next((items[0] for name, items in sections if name.lower() in ('your job', 'what this panel is for') and items), 'Learn the daily work, key actions, and safe hand-offs for this CRM role.')
    textbox(slide, .93, 3.1, 10.8, 1.25, job, 21, RGBColor(222, 235, 249))
    textbox(slide, .95, 5.72, 10.7, .45, 'Trainer-led guide  •  Use your own role account  •  Practise with sample records', 13, RGBColor(174, 199, 224))
    page = 2
    for heading, items in sections:
        if heading.lower() in ('your job', 'what this panel is for'):
            continue
        # Four items keep longer instructions readable and avoid crowding the footer.
        for start in range(0, len(items), 4):
            group = items[start:start + 4]
            add_content_slide(prs, role_label, heading if start == 0 else f'{heading} (continued)', group, page)
            page += 1
    slide = base_slide(prs, role_label, 'Practice and trainer sign-off', page)
    checks = next((items for heading, items in sections if 'practice' in heading.lower()), [])
    if not checks:
        checks = ['Find your assigned work and show the next action.', 'Complete one sample record and explain when another role must review it.', 'Ask your trainer to confirm your role scope and any disabled options.']
    checks = checks[:5] + ['Trainer confirms the employee understands what must be handed to another authorized role.']
    y = 1.45
    for item in checks:
        box = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(.85), Inches(y), Inches(11.5), Inches(.7))
        box.fill.solid(); box.fill.fore_color.rgb = PALE; box.line.color.rgb = RGBColor(222, 232, 243)
        textbox(slide, 1.12, y + .13, 10.9, .44, '□  ' + item, 16, INK)
        y += .9
    prs.save(OUT / filename)
    return len(prs.slides)

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    entries = []
    for path in sorted(GUIDES.glob('*_TRAINING.md')):
        role = path.stem.replace('_TRAINING', '').replace('_', ' ').title()
        if role == 'It Admin': role = 'CRM / IT Administrator'
        elif role == 'Hr Attendance': role = 'HR / Attendance Administrator'
        elif role == 'Amc Coordinator': role = 'AMC Coordinator'
        elif role == 'Accounts Finance': role = 'Accounts / Finance'
        elif role == 'Purchase Stores': role = 'Purchase / Stores'
        elif role == 'Sales Executive': role = 'Sales Executive'
        elif role == 'Sales Head': role = 'Sales Head'
        elif role == 'Sales Manager': role = 'Sales Manager'
        elif role == 'Service Engineer': role = 'Service Engineer'
        elif role == 'Service Manager': role = 'Service Manager'
        elif role == 'Service Coordinator': role = 'Service Coordinator / Support'
        elif role == 'Marketing Executive': role = 'Digital Marketing Executive / Sub-Marketer'
        elif role == 'Marketing Manager': role = 'Marketing Manager'
        elif role == 'Management Viewer': role = 'Management Viewer'
        elif role == 'Super Admin': role = 'Super Admin'
        elif role == 'Branch Head': role = 'Branch Head'
        elif role == 'State Head': role = 'State Head'
        elif role == 'Production': role = 'Production / Project Team'
        elif role == 'Dealer Partner': role = 'Dealer Partner'
        elif role == 'Dealer': role = 'Dealer'
        filename = path.stem.lower().replace('_training', '') + '.pptx'
        slides = make_deck(path, role, filename)
        entries.append((role, filename, slides, f'../user-guides/roles/{path.name}'))
    entries.append(('Sales Engineer', 'sales_engineer.pptx', make_deck(SE_GUIDE, 'Sales Engineer', 'sales_engineer.pptx'), '../user-guides/sales-engineer/SALES_ENGINEER_USER_GUIDE.md'))
    lines = ['# Technopac CRM role training presentations', '', 'Each PowerPoint is an individual trainer-ready deck for one CRM role. Use it with the matching detailed written guide in `../user-guides/roles/README.md`. Practise only with sample records and the employee’s own role account.', '', '| Role | PowerPoint | Slides | Written guide |', '|---|---|---:|---|']
    lines += [f'| {role} | [{filename}]({filename}) | {slides} | [Guide]({guide}) |' for role, filename, slides, guide in entries]
    lines = [line.replace('\u00e2\u20ac\u2122', "'") for line in lines]
    lines += ['', 'These presentations describe the workflows documented in the role guides. Button visibility and available actions depend on each employee’s permissions and the company’s enabled integrations.', '']
    lines = [line.replace('\u00e2\u20ac\u2122', "'") for line in lines]
    (OUT / 'README.md').write_text('\n'.join(lines), encoding='utf-8')
    print(f'Created {len(entries)} role presentations in {OUT}')
    for role, filename, slides, _ in entries:
        print(f'{filename}: {slides} slides ({role})')

if __name__ == '__main__':
    main()
