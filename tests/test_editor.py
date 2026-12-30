import hashlib, tempfile, unittest, sys
from pathlib import Path
import fitz
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'editorial'))
from pdf_editor import digest, correct, inspect_pdf
class EditorTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.p=Path(self.tmp.name)
        self.source=self.p/'source.pdf'
        doc=fitz.open(); a=doc.new_page(width=400,height=500); a.insert_text((40,55),'GABIMI',fontsize=12); a.insert_text((40,130),'Keep this untouched',fontsize=12)
        doc.new_page().insert_text((40,50),'Second page');doc.save(self.source);doc.close()
        self.before=digest(self.source)
        self.data={'sha256':self.before,'rect':[.095,.07,.7,.13],'page':1,'replacement':'Përmirësimi i saktë','font_size':12,'direction':'ltr'}
    def tearDown(self): self.tmp.cleanup()
    def test_inspection(self):
        d=inspect_pdf(self.source,1,self.p/'before.png'); self.assertEqual(d['pages'],2); self.assertTrue(d['has_text']); self.assertEqual(d['sha256'],self.before)
    def test_true_edit_and_page_preservation(self):
        out=self.p/'new.pdf'; d=correct(self.source,out,self.p/'after.png',self.data)
        self.assertNotEqual(d['sha256'],self.before);self.assertEqual(digest(self.source),self.before)
        with fitz.open(out) as doc:
            self.assertEqual(doc.page_count,2); t=doc[0].get_text();self.assertNotIn('GABIMI',t);self.assertIn('Përmirësimi',t);self.assertIn('Keep this untouched',t);self.assertIn('Second page',doc[1].get_text())
            with fitz.open(self.source) as original:self.assertEqual(original[1].get_pixmap().samples,doc[1].get_pixmap().samples)
    def test_arabic(self):
        out=self.p/'arabic.pdf';correct(self.source,out,self.p/'arabic.png',{**self.data,'replacement':'السلام عليكم','direction':'rtl'})
        with fitz.open(out) as doc:self.assertNotIn('GABIMI',doc[0].get_text())
        import pypdfium2 as pdfium
        from contextlib import closing
        with pdfium.PdfDocument(str(out)) as doc:
            with closing(doc[0]) as page, closing(page.get_textpage()) as text:
                self.assertIn('السلام عليكم',text.get_text_range())
    def test_scanned_pdf(self):
        scan=self.p/'scan.pdf'; output=self.p/'scan-new.pdf'
        with fitz.open(self.source) as original:
            raster=original[0].get_pixmap(matrix=fitz.Matrix(2,2)); b=fitz.open(); page=b.new_page(width=400,height=500);page.insert_image(page.rect,pixmap=raster); b.save(scan);b.close()
        data={**self.data,'sha256':digest(scan)}
        self.assertFalse(inspect_pdf(scan,1,self.p/'scan-before.png')['has_text'])
        correct(scan,output,self.p/'scan-after.png',data)
        with fitz.open(scan) as a, fitz.open(output) as b:
            self.assertIn('Përmirësimi',b[0].get_text())
            # Re-rendering the edited page can alter antialiasing slightly; unaffected content must remain visually equivalent.
            from PIL import Image,ImageChops,ImageStat
            ap=a[0].get_pixmap(clip=fitz.Rect(0,95,400,200));bp=b[0].get_pixmap(clip=fitz.Rect(0,95,400,200))
            diff=ImageChops.difference(Image.frombytes('RGB',(ap.width,ap.height),ap.samples),Image.frombytes('RGB',(bp.width,bp.height),bp.samples))
            self.assertLess(max(ImageStat.Stat(diff).mean),1.0)
    def test_stale(self):
        with self.assertRaises(ValueError):correct(self.source,self.p/'new.pdf',self.p/'after.png',{**self.data,'sha256':'0'*64})
    def test_outside(self):
        with self.assertRaises(ValueError):correct(self.source,self.p/'new.pdf',self.p/'after.png',{**self.data,'rect':[0,0,1,1]})
    def test_no_overwrite(self):
        with self.assertRaises(ValueError):correct(self.source,self.source,self.p/'after.png',self.data)
    def test_invalid_page(self):
        with self.assertRaises(ValueError):inspect_pdf(self.source,3,self.p/'before.png')
    def test_overflow(self):
        with self.assertRaises(ValueError):correct(self.source,self.p/'new.pdf',self.p/'after.png',{**self.data,'replacement':'word '*300})
if __name__=='__main__':unittest.main()
