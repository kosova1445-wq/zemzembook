#!/usr/bin/env python3
"""Local-only PDF correction engine. Never modifies the source."""
import argparse, hashlib, html, json, os, math
from pathlib import Path
import fitz

MAX_BYTES = 200 * 1024 * 1024

def digest(path):
    h = hashlib.sha256()
    with open(path, 'rb') as src:
        for chunk in iter(lambda: src.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()

def open_pdf(path):
    if not Path(path).is_file() or Path(path).stat().st_size > MAX_BYTES:
        raise ValueError('PDF mungon ose është më i madh se 200 MB.')
    doc = fitz.open(path)
    if not doc.is_pdf or doc.needs_pass or not doc.page_count:
        doc.close()
        raise ValueError('PDF i mbrojtur ose i pavlefshëm.')
    return doc

def page_at(doc, number):
    if not isinstance(number, int) or not 1 <= number <= doc.page_count:
        raise ValueError('Numri i faqes nuk është i vlefshëm.')
    return doc[number - 1]

def preview(page, output):
    # Render at approximately 1200 px, bounding unusually sized pages.
    scale = min(2.5, 1200 / max(page.rect.width, page.rect.height))
    page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False).save(output)

def inspect_pdf(source, number, output):
    with open_pdf(source) as doc:
        page = page_at(doc, number)
        preview(page, output)
        return {'sha256': digest(source), 'pages': doc.page_count, 'width': page.rect.width,
                'height': page.rect.height, 'rotation': page.rotation, 'has_text': bool(page.get_text().strip())}

def correct(source, output, image, data):
    if Path(source).resolve() == Path(output).resolve() or Path(output).exists():
        raise ValueError('Dalja duhet të jetë skedar i ri.')
    if digest(source) != data['sha256']:
        raise ValueError('Versioni i PDF-së ka ndryshuar.')
    bounds = data['rect']
    if len(bounds) != 4 or not all(isinstance(v,(float,int)) and math.isfinite(v) and 0 <= v <= 1 for v in bounds):
        raise ValueError('Zona nuk është e vlefshme.')
    x0,y0,x1,y1 = bounds
    if x1-x0 < .002 or y1-y0 < .002 or (x1-x0)*(y1-y0) > .5:
        raise ValueError('Përzgjidh vetëm zonën e gabimit.')
    replacement = data['replacement']
    if not isinstance(replacement,str) or len(replacement) > 2000:
        raise ValueError('Teksti është shumë i gjatë.')
    size = float(data.get('font_size', 12))
    if not 5 <= size <= 48:
        raise ValueError('Madhësia duhet të jetë 5–48 pt.')
    direction = data.get('direction','auto')
    if direction not in ('auto','ltr','rtl'):
        raise ValueError('Drejtimi nuk është i vlefshëm.')
    if direction == 'auto':
        import unicodedata
        direction = 'rtl' if any(unicodedata.bidirectional(c) in ('R','AL') for c in replacement) else 'ltr'
    with open_pdf(source) as doc:
        page = page_at(doc, data['page'])
        if page.rotation:
            raise ValueError('Faqet me rrotullim kërkojnë redaktim të veçantë.')
        rect = fitz.Rect(x0*page.rect.width,y0*page.rect.height,x1*page.rect.width,y1*page.rect.height)
        # Remove old text and image pixels within the chosen area, not just cover it.
        page.add_redact_annot(rect, fill=(1,1,1), cross_out=False)
        page.apply_redactions(images=2, graphics=0, text=0)
        if replacement:
            alignment='right' if direction=='rtl' else 'left'
            content = '<div dir="'+direction+'">'+html.escape(replacement).replace('\n','<br>')+'</div>'
            css=f'div {{ font-family: serif; font-size: {size}pt; text-align:{alignment}; color:#000; line-height:1.05; }}'
            spare, scale = page.insert_htmlbox(rect, content, css=css, scale_low=1)
            if spare < 0 or scale < 1:
                raise ValueError('Teksti nuk përshtatet. Zgjero zonën ose zvogëlo fontin.')
        # Garbage collection removes obsolete streams from the new document.
        doc.save(output, garbage=4, deflate=True)
        count=doc.page_count
    try:
        with open_pdf(output) as check:
            if check.page_count != count:
                raise ValueError('Numri i faqeve ka ndryshuar.')
            preview(page_at(check, data['page']), image)
        return {'sha256':digest(output),'pages':count}
    except Exception:
        Path(output).unlink(missing_ok=True)
        raise

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('action',choices=['inspect','correct'])
    parser.add_argument('source')
    parser.add_argument('page',type=int)
    parser.add_argument('image')
    parser.add_argument('--output')
    args=parser.parse_args()
    try:
        result=inspect_pdf(args.source,args.page,args.image) if args.action=='inspect' else correct(args.source,args.output,args.image,{**json.load(__import__('sys').stdin),'page':args.page})
        print(json.dumps(result,ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({'error':str(exc)},ensure_ascii=False))
        raise SystemExit(1)

if __name__=='__main__':
    main()
