"""Read source evidence from the actual HTML script element, without execution."""
from html.parser import HTMLParser
import hashlib,json,re,sys

class Scripts(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.active=False
        self.parts=[]
        self.scripts=[]
    def handle_starttag(self,tag,attrs):
        if tag=='script' and dict(attrs).get('id')=='twine-user-script':
            if self.active:raise ValueError('nested-user-script')
            self.active=True
            self.parts=[]
    def handle_data(self,data):
        if self.active:self.parts.append(data)
    def handle_endtag(self,tag):
        if tag=='script' and self.active:
            self.scripts.append(''.join(self.parts))
            self.active=False

def inspect(text):
    parser=Scripts()
    parser.feed(text)
    parser.close()
    if parser.active or len(parser.scripts)!=1:raise ValueError('ambiguous-user-script')
    script=parser.scripts[0].replace('\r\n','\n').replace('\r','\n').strip()
    headers=list(re.finditer(r'/\* twine-user-script #\d+: "(.*?)" \*/',script))
    if not headers:raise ValueError('missing-module-headers')
    modules=[]
    seen=set()
    for i,h in enumerate(headers):
        name=re.sub(r'\\+','/',h[1])
        if name in seen:raise ValueError('duplicate-module-header')
        seen.add(name)
        source=script[h.end():headers[i+1].start() if i+1<len(headers) else len(script)].strip()
        modules.append(dict(sourcePath=name,sha256=hashlib.sha256(source.encode()).hexdigest(),characters=len(source),length=len(source.encode('utf-16-le'))//2))
    return dict(userScriptSha256=hashlib.sha256(script.encode()).hexdigest(),userScriptLength=len(script),modules=modules)

if __name__=='__main__':
    print(json.dumps(inspect(sys.stdin.buffer.read().decode('utf-8-sig')),ensure_ascii=True))
