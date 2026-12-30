#!/usr/bin/env python3
"""Private PDF editor using permissively licensed PDFium, pypdf, Pillow and ReportLab.
Rebuilds ONLY the edited page at print resolution, preserving other pages as PDFs.
The old page stream is replaced (not masked); searchable text is rebuilt outside
the selected area, as is the replacement. The operator must review the preview.
"""
import argparse, hashlib, io, json, math, os, unicodedata
from pathlib import Path
from contextlib import closing
import pypdfium2 as pdfium
from pypdf import PdfReader, PdfWriter
from pypdf.generic import NameObject
from PIL import Image, ImageDraw, ImageFont, features
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

MAX_BYTES=200*1024*1024
HERE=Path(__file__).resolve().parent
def font_path(name):
    for p in (HERE/'zz_editorial_fonts'/name,Path('/usr/share/fonts/truetype/dejavu')/name,Path('/usr/share/fonts/dejavu')/name):
        if p.is_file():return str(p)
    raise ValueError('Fonti i motorit PDF mungon.')
def digest(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()
def open_pdf(path):
    if not Path(path).is_file() or Path(path).stat().st_size>MAX_BYTES:raise ValueError('PDF mungon ose është mbi 200 MB.')
    try:doc=pdfium.PdfDocument(str(path))
    except Exception as e:raise ValueError('PDF i mbrojtur ose i pavlefshëm.') from e
    if not len(doc):doc.close();raise ValueError('PDF nuk ka faqe.')
    return doc
def page_at(doc,n):
    if not isinstance(n,int) or not 1<=n<=len(doc):raise ValueError('Numri i faqes nuk është i vlefshëm.')
    return doc[n-1]
def raster(page,target,maxscale):
    w,h=page.get_size()
    if not math.isfinite(w+h) or min(w,h)<=0:raise ValueError('Faqe e pavlefshme.')
    scale=min(maxscale,target/max(w,h))
    bitmap=page.render(scale=scale,draw_annots=True)
    try:return bitmap.to_pil().convert('RGB')
    finally:bitmap.close()
def inspect_pdf(source,number,output):
    with open_pdf(source) as doc:
        with closing(page_at(doc,number)) as page:
            with closing(page.get_textpage()) as text:has_text=bool(text.get_text_range().strip())
            im=raster(page,1200,2.5);im.save(output)
            w,h=page.get_size()
            return {'sha256':digest(source),'pages':len(doc),'width':w,'height':h,'rotation':page.get_rotation(),'has_text':has_text,'mode':'rebuild_page'}
def choose_direction(s,d):
    if d!='auto':return d
    return 'rtl' if any(unicodedata.bidirectional(c) in ('R','AL') for c in s) else 'ltr'
def invisible(c,text,x,y,w,h,font='ZZDejaVu'):
    if not text or not text.strip():return
    size=max(3,min(48,h*.8 if h>0 else 10))
    natural=pdfmetrics.stringWidth(text,font,size)
    if natural<=0:return
    # ActualText keeps the logical unicode text for readers supporting marked content.
    actual='FEFF'+text.encode('utf-16-be',errors='replace').hex().upper()
    c._code.append('/Span << /ActualText <'+actual+'> >> BDC')
    glyph_text=text
    bidi=[unicodedata.bidirectional(ch) for ch in text]
    if any(k in ('R','AL') for k in bidi) and not any(k in ('L','EN','AN') for k in bidi):
        glyph_text=text[::-1]
    obj=c.beginText(x,y+max(.1,h*.12));obj.setFont(font,size);obj.setTextRenderMode(3)
    obj.setHorizScale(max(10,min(1000,w/natural*100)))
    obj.textOut(glyph_text);c.drawText(obj);c._code.append('EMC')
def text_segments(page,removed):
    # PDFium boxes use PDF coordinates. Rebuild only characters outside all corrected areas.
    areas=removed if isinstance(removed,list) else [removed]
    with closing(page.get_textpage()) as tp:
        n=tp.count_chars()
        if n>100000:raise ValueError('Faqja ka tepër tekst për redaktim të sigurt.')
        run=[];out=[]
        def flush():
            if not run:return
            chars=''.join(t[0] for t in run)
            if chars.strip():
                boxes=[b for _,b in run]
                left=min(b[0] for b in boxes);bottom=min(b[1] for b in boxes);right=max(b[2] for b in boxes);top=max(b[3] for b in boxes)
                if right>left and top>bottom:out.append((chars,left,bottom,right-left,top-bottom))
            run.clear()
        for i in range(n):
            ch=tp.get_text_range(i,1)
            if not ch or '\n' in ch or '\r' in ch:flush();continue
            try:b=tp.get_charbox(i)
            except Exception:flush();continue
            if not all(math.isfinite(v) for v in b):flush();continue
            l,bt,r,t=b
            # Touching actual text is deliberately removed, including edge characters.
            if any(min(r,x1)>max(l,x0) and min(t,y1)>max(bt,y0) for x0,y0,x1,y1 in areas):
                flush();continue
            if run:
                prev=run[-1][1]
                if abs(bt-prev[1])>max(3,(t-bt)*.7) or min(abs(l-prev[2]),abs(r-prev[0]))>max(24,(t-bt)*3):flush()
            run.append((ch,b))
        flush();return out
def replacement_lines(im,rect,text,size,direction):
    if not text:return []
    if direction=='rtl' and not features.check('raqm'):raise ValueError('Mbështetja për formësimin arabisht mungon.')
    draw=ImageDraw.Draw(im)
    l,t,r,b=rect;span=r-l; margin=max(2,round(size*.12));font=ImageFont.truetype(font_path('DejaVuSans.ttf' if direction=='rtl' else 'DejaVuSerif.ttf'),size=size,layout_engine=ImageFont.Layout.RAQM if features.check('raqm') else ImageFont.Layout.BASIC)
    opts={'direction':direction} if features.check('raqm') else {}
    def measure(s):return draw.textbbox((0,0),s,font=font,**opts)
    def fits(s):
        a=measure(s);return a[2]-a[0]<=span-2*margin
    lines=[]
    for para in text.split('\n'):
        line=''
        for word in para.split():
            new=(line+' '+word).strip()
            if fits(new):line=new
            else:
                if line:lines.append(line)
                if not fits(word):raise ValueError('Teksti nuk përshtatet. Zgjero zonën ose zvogëlo fontin.')
                line=word
        lines.append(line)
    line_height=max(size,round(size*1.30))
    required=line_height*len(lines)
    if required>b-t-2*margin:raise ValueError('Teksti nuk përshtatet. Zgjero zonën ose zvogëlo fontin.')
    placed=[];y=t+margin
    for line in lines:
        if line:
            a=measure(line);wid=a[2]-a[0];ht=max(1,a[3]-a[1]);x=r-margin-wid if direction=='rtl' else l+margin
            if y+ht>b-margin:raise ValueError('Teksti nuk përshtatet.')
            draw.text((x-a[0],y-a[1]),line,fill='black',font=font,**opts);placed.append((line,x,y,wid,ht))
        y+=line_height
    return placed
def correct(source,output,image,data):
    if Path(source).resolve()==Path(output).resolve() or Path(output).exists():raise ValueError('Dalja duhet të jetë skedar i ri.')
    if digest(source)!=data['sha256']:raise ValueError('Versioni i PDF-së ka ndryshuar.')
    incoming=data.get('corrections',[data])
    if not isinstance(incoming,list) or not 1<=len(incoming)<=4:raise ValueError('Maksimumi katër korrigjime për faqe.')
    patches=[]
    for patch in incoming:
        bounds=patch['rect']
        if len(bounds)!=4 or not all(isinstance(v,(float,int)) and math.isfinite(v) and 0<=v<=1 for v in bounds):raise ValueError('Zona nuk është e vlefshme.')
        x0,y0,x1,y1=bounds
        if x1-x0<.002 or y1-y0<.002 or (x1-x0)*(y1-y0)>.5:raise ValueError('Përzgjidh vetëm zonën e gabimit.')
        for (u0,v0,u1,v1),*unused in patches:
            if min(x1,u1)>max(x0,u0) and min(y1,v1)>max(y0,v0):raise ValueError('Zonat mbivendosen.')
        text=patch['replacement'];size=float(patch.get('font_size',12));direction=patch.get('direction','auto')
        if not isinstance(text,str) or len(text)>2000 or not 5<=size<=48 or direction not in ('auto','ltr','rtl'):raise ValueError('Teksti ose fonti është i pavlefshëm.')
        patches.append((bounds,text,size,choose_direction(text,direction)))
    number=data['page']
    try:
        reader=PdfReader(str(source),strict=False)
        if reader.is_encrypted:raise ValueError('PDF i enkriptuar.')
        srcpage=reader.pages[number-1] if 1<=number<=len(reader.pages) else None
        if srcpage is None or int(srcpage.rotation)%360:raise ValueError('Faqet me rrotullim kërkojnë redaktim të veçantë.')
        mb=srcpage.mediabox;cb=srcpage.cropbox
        if any(abs(float(v))>.1 for v in [mb.left,mb.bottom,cb.left,cb.bottom]) or any(abs(float(a)-float(b))>.1 for a,b in [(mb.width,cb.width),(mb.height,cb.height)]):raise ValueError('Faqja ka prerje ose origjinë jo standarde.')
        if srcpage.get('/UserUnit',1)!=1:raise ValueError('Njësia jo standarde e faqes.')
        with open_pdf(source) as doc:
            count=len(doc)
            with closing(page_at(doc,number)) as page:
                w,h=page.get_size()
                if page.get_rotation() or abs(w-float(mb.width))>.1 or abs(h-float(mb.height))>.1:raise ValueError('Gjeometria e faqes nuk mbështetet.')
                seg=text_segments(page,[(x0*w,(1-y1)*h,x1*w,(1-y0)*h) for (x0,y0,x1,y1),*unused in patches])
                im=raster(page,4200,300/72)
        iw,ih=im.size
        placed=[]
        for (x0,y0,x1,y1),text,size,direction in patches:
            rect=(math.floor(x0*iw),math.floor(y0*ih),math.ceil(x1*iw),math.ceil(y1*ih))
            ImageDraw.Draw(im).rectangle(rect,fill='white')
            placed.extend(replacement_lines(im,rect,text,max(1,round(size*iw/w)),direction))
        if 'ZZDejaVu' not in pdfmetrics.getRegisteredFontNames():pdfmetrics.registerFont(TTFont('ZZDejaVu',font_path('DejaVuSans.ttf')))
        buf=io.BytesIO();can=canvas.Canvas(buf,pagesize=(w,h),pageCompression=1)
        can.drawImage(ImageReader(im),0,0,width=w,height=h)
        for st,x,y,sw,sh in seg:invisible(can,st,x,y,sw,sh)
        for st,x,y,sw,sh in placed:invisible(can,st,x*w/iw,h-(y+sh)*h/ih,sw*w/iw,sh*h/ih)
        can.showPage();can.save();buf.seek(0)
        # Replace stream and resources on the same page object so bookmarks/pages remain intact.
        writer=PdfWriter(clone_from=reader)
        p=writer.pages[number-1]
        replacement=PdfReader(buf).pages[0]
        for key in ('/Contents','/Resources'):
            p[NameObject(key)]=replacement.raw_get(key).clone(writer)
        # Annotations within original content can retain stale text; flatten this page's appearance.
        for key in ('/Annots','/StructParents','/Thumb'):
            if key in p:del p[key]
        writer.compress_identical_objects(remove_unreferenced=True,remove_duplicates=False)
        with open(output,'xb') as out:writer.write(out)
        if Path(output).stat().st_size>MAX_BYTES:raise ValueError('PDF i korrigjuar është mbi 200 MB.')
        with open_pdf(output) as doc:
            if len(doc)!=count:raise ValueError('Numri i faqeve ka ndryshuar.')
            with closing(page_at(doc,number)) as page:raster(page,1200,2.5).save(image)
        return {'sha256':digest(output),'pages':count,'mode':'rebuild_page'}
    except Exception:
        Path(output).unlink(missing_ok=True)
        raise
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('action',choices=['inspect','correct']);parser.add_argument('source');parser.add_argument('page',type=int);parser.add_argument('image');parser.add_argument('--output')
    args=parser.parse_args()
    try:
        r=inspect_pdf(args.source,args.page,args.image) if args.action=='inspect' else correct(args.source,args.output,args.image,{**json.load(__import__('sys').stdin),'page':args.page})
        print(json.dumps(r,ensure_ascii=False))
    except Exception as e:
        print(json.dumps({'error':str(e)},ensure_ascii=False));raise SystemExit(1)
if __name__=='__main__':main()
