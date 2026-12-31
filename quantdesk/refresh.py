from allocation import mount
from indices import indices
from markets import overview,sessions
"""Rebuild both copies only after every strategy and market check succeeds."""
import json
from quotes import reconcile_latest,last_session
from datetime import datetime,timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
import numpy as np
import pandas as pd
import yfinance as yf
from lab14 import study,investigate
from review import brief,MODES,LABELS
from desk import validate,run

ROOT=Path(__file__).resolve().parents[1]
NAMES=['006208.TW','00685L.TW','00679B.TWO']
OUT=[ROOT/d/'quantdesk/index.html' for d in ['public','docs']]

def branding(html):
    import base64
    root=ROOT/'quantdesk'
    mark=(root/'wordmark.svg').read_text().replace('<svg ', '<svg class="qdLogo" ')
    icon=base64.b64encode((root/'q.svg').read_bytes()).decode()
    if 'class="qdLogo"' not in html:
        html=html.replace('<span></span>QuantDesk</a>', '<span></span>'+mark+'</a>')
    if 'class="qdLogo"' not in html: raise ValueError('missing QuantDesk wordmark')
    if 'id="qdIcon"' not in html:
        html=html.replace('</title>',f'</title><link id="qdIcon" rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,{icon}">')
    return html.replace('V1.8.1</small></header>','V2.1.1</small></header>')

def library(html):
    html=branding(html)
    # Cached reports retain the legacy strategy script on incomplete quote days.
    hook="let key=0,desc=false;"
    ext="window.qdBook={book,market,render};"
    if ext not in html:
        if html.count(hook)!=1: raise ValueError('strategy library hook unavailable')
        html=html.replace(hook,hook+ext)
    return (html.replace('V1.7</small></header>','V2.1.1</small></header>')
            .replace('14 組策略比較','策略比較').replace('>14 組策略<','>策略比較<')
            .replace("(a,b)=>(desc?-1:1)*(key?", "(a,b)=>a[key]==null?+(b[key]!=null):b[key]==null?-1:(desc?-1:1)*(key?")
            .replace("parseFloat(b[k])-parseFloat(a[k])","(isNaN(parseFloat(b[k]))?-Infinity:parseFloat(b[k]))-(isNaN(parseFloat(a[k]))?-Infinity:parseFloat(a[k]))"))

def refresh(p,now):
    p=validate(p[NAMES].astype(float))
    last=p.index[-1].date()
    if last>now.date() or (now.date()-last).days>12 or str(p.index[504].date())!='2020-02-06':
        raise ValueError('stale or shifted history')
    if p.pct_change().abs().max().max()>.205:
        raise ValueError('check corporate actions')
    dates=p.index[504:].strftime('%Y-%m-%d').tolist()
    if OUT[0].exists():
        prior=json.loads(OUT[0].read_text().split('const data=',1)[1].split(';',1)[0])
        if not set(r[0] for r in prior).issubset(dates):
            raise ValueError('missing previously published date')
    frames,decisions=zip(*(run(p,m) for m in MODES))
    stress=[run(p,m,bps=20)[0] for m in MODES]
    report=brief(p,frames,stress,decisions,now)
    v=np.column_stack([f.nav for f in frames]+[frames[0].equal_hold])
    if not np.isfinite(v).all() or v.min()<=0 or not np.allclose(v[0],1):
        raise ValueError('invalid NAV')
    rows=[[date,*row] for date,row in zip(dates,v.round(10).tolist())]
    stops=[name+' 於 '+str(f.index[f.halt][0].date())+' 觸發停機' for name,f in zip(LABELS,frames) if f.halt.any()]
    status='、'.join(stops)+'。觸發後預定次一交易日收盤清倉，之後持有現金。' if stops else '本次回測未觸發停機。'
    html=(ROOT/'quantdesk/template.html').read_text().replace('DATASET',json.dumps(rows,separators=(',',':'),allow_nan=False)).replace('LASTDATE',str(last)).replace('BUILTAT',now.strftime('%Y-%m-%d %H:%M')).replace('STOPS',status).replace('REVIEW_BLOCK',report)
    from dataset import export
    paths=[]
    book=study(p,frames,paths)
    export(ROOT,now,p,paths)
    models,cards,note=investigate(p,frames,book,now)
    market=[[d,*pr] for d,pr in zip(dates,p.iloc[504:].to_numpy().round(8).tolist())]
    def encode(x):
        return json.dumps(x,allow_nan=False,ensure_ascii=False,separators=(',',':'))
    block=(ROOT/'quantdesk/workbench.html').read_text().replace('MARKET_JSON',encode(market)).replace('BOOK_JSON',encode(book)).replace('MODEL_ROWS',models).replace('MODEL_CARDS',cards)
    html=html.replace('BENCH_BLOCK',block).replace('OVERVIEW_BLOCK',overview(ROOT,now))
    html=html.replace('MOBILE16',(ROOT/'quantdesk/mobile.html').read_text().replace('SESSIONS16',sessions(now)))
    shell=(ROOT/'quantdesk/app.html').read_text().replace('INDEX17',indices(now))
    html=html.rsplit('</html>',1)[0]+mount(ROOT,dates)+shell+'<script defer src="research20.js?v='+now.strftime('%Y%m%d%H%M')+'"></script></html>'
    bundle='\n'.join((ROOT/'quantdesk'/f).read_text() for f in ['portfolio.js','studio.js'])
    (ROOT/'docs/quantdesk/research20.js').write_text(bundle)
    (ROOT/'report.txt').write_text(note)
    for dest in OUT:
        dest.parent.mkdir(exist_ok=True,parents=True)
        dest.write_text(library(html))
    print(last,len(rows),rows[-1],status)

if __name__=='__main__':
    now=datetime.now(ZoneInfo('Asia/Taipei'))
    end=now.date()+timedelta(days=int(now.hour>=15))
    p=yf.download(NAMES,start='2018-01-01',end=str(end),auto_adjust=True,threads=False,progress=False,timeout=30)['Close']
    prior=[]
    if OUT[0].exists():
        previous=OUT[0].read_text()
        prior=json.JSONDecoder().raw_decode(previous.split('const book=',1)[1].split(',market=',1)[1])[0]
    refresh(reconcile_latest(p[NAMES],prior,last_session(now)),now)
