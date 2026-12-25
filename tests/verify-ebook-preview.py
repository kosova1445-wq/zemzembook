#!/usr/bin/env python3
"""Production smoke test: Facebook can retrieve server-rendered eBook metadata and its public image."""
import json
import re
import struct
import time
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser

BASE = 'https://www.zemzem.al'
API = 'https://ysvtrhizgcioyycwlkrk.supabase.co/rest/v1/storefront_ebooks'
UA = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'
PUB = 'sb_publishable_HosI5ns0isB0FyQHrGbXwA_9LKzaFMD'
class Meta(HTMLParser):
    def __init__(self):
        super().__init__()
        self.props = {}
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'meta' and attrs.get('property'):
            self.props.setdefault(attrs['property'], []).append(attrs.get('content', ''))

def fetch(url, headers=None):
    for retry in range(3):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, **(headers or {})})
            with urllib.request.urlopen(req, timeout=20) as response:
                return response.headers, response.read(10 * 1024 * 1024)
        except Exception:
            if retry == 2:
                raise
            time.sleep(2)

def image_size(data):
    if data.startswith(b'\x89PNG\r\n\x1a\n'):
        return struct.unpack('>II', data[16:24])
    if data[:3] == b'GIF':
        return struct.unpack('<HH', data[6:10])
    if data.startswith(b'RIFF') and data[8:12] == b'WEBP':
        if data[12:16] == b'VP8X':
            return (1+int.from_bytes(data[24:27],'little'),1+int.from_bytes(data[27:30],'little'))
        if data[12:16] == b'VP8L' and data[20] == 0x2f:
            v=int.from_bytes(data[21:25],'little')
            return (1+(v&0x3fff),1+((v>>14)&0x3fff))
        if data[12:16] == b'VP8 ' and data[23:26] == b'\x9d\x01\x2a':
            w,h=struct.unpack('<HH',data[26:30])
            return w&0x3fff,h&0x3fff
    if data.startswith(b'\xff\xd8'):
        i=2
        while i+4<len(data):
            if data[i] != 0xff:
                i+=1
                continue
            while i<len(data) and data[i]==0xff:
                i+=1
            marker=data[i]
            i+=1
            if marker in (0xd8,0xd9,0x01) or 0xd0<=marker<=0xd7:
                continue
            length=int.from_bytes(data[i:i+2],'big')
            if marker in (0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf):
                h,w=struct.unpack('>HH',data[i+3:i+7])
                return w,h
            if length<2:
                break
            i+=length
    raise AssertionError('Unsupported or invalid public image')

_, raw = fetch(API+'?select=id,title,cover_url,social_image_url&cover_url=not.is.null&limit=100',
               {'apikey':PUB,'Accept':'application/json'})
books = json.loads(raw)
known = next((b for b in books if b['id']=='e318767f-0606-4d69-b44b-c5d869391a17'),None)
sample = []
for b in (known, next((b for b in books if not b.get('social_image_url')),None)):
    if b and b not in sample:
        sample.append(b)
if not sample and books:
    sample=[books[0]]
for book in sample:
    book_id = book['id']
    html_headers, html = fetch(BASE+'/ebook.html?id='+book_id)
    parser=Meta()
    parser.feed(html.decode('utf-8','replace'))
    props=parser.props
    assert props.get('og:title'), book_id
    assert props.get('og:url') == [BASE+'/ebook.html?id='+book_id],book_id
    image=props['og:image'][0]
    assert image.startswith(BASE+'/ebook-share.php?image=1&id='),image
    assert props['og:image:secure_url'][0]==image
    assert re.search(r'[&?]v=[a-f0-9]{20}',image)
    image_headers,data=fetch(image)
    assert image_headers.get_content_type().startswith('image/')
    w,h=image_size(data)
    assert w>=200 and h>=200,(w,h)
    assert int(props['og:image:width'][0])==w,(w,props['og:image:width'])
    assert int(props['og:image:height'][0])==h,(h,props['og:image:height'])
    assert props['og:image:type'][0]==image_headers.get_content_type()
    print(f'PASS {book["title"]}: {w}x{h}, {image_headers.get_content_type()}, same-domain OG image')
if not sample: print('No published eBook covers; no preview to test.')
