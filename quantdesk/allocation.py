"""Import a consistent revision of the sister site's published research NAVs."""
import csv, io, json, math, re
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from urllib.request import urlopen, Request

IDS = """buy_hold_006208 buy_hold_00685L buy_hold_00631L fixed_beta_50_cash_50_00685L ma200_switch_00685L vix_switch_00685L pledge_006208_once pledge_006208_dynamic pledge_00685L_buy_006208 pledge_00685L_buy_00685L synthetic_2x_proxy_00685L synthetic_2x_proxy_00631L""".split()
REPO = 'hanjhou2000716/prstk-taiwan-etf-research'
def read(url):
    with urlopen(Request(url,headers={'User-Agent':'PRStK-QuantDesk'}),timeout=15) as res:
        return res.read().decode('utf-8-sig')

def parse(body):
    values={}
    for r in csv.DictReader(io.StringIO(body)):
        d=r['date']
        v=float(r['nav'])
        if not re.fullmatch(r'\d{4}-\d\d-\d\d',d) or d in values or not math.isfinite(v) or v<=0:
            raise ValueError('invalid NAV')
        values[d]=round(v,9)
    return values

def mount(root):
    previous=root/'public/quantdesk/index.html'
    marker='const qdHistory='
    text=previous.read_text() if previous.exists() else ''
    prior=json.loads(text.split(marker,1)[1].split(';',1)[0]) if marker in text else json.loads((root/'quantdesk/snapshot.json').read_text())
    source='93464eaa4f0a3aedd26e35d1a01f131f1f74b80c'
    if marker in text:
        source=text.split('data-source-rev="',1)[1].split('"')[0]
    status=''
    try:
        sha=json.loads(read('https://api.github.com/repos/'+REPO+'/commits/main'))['sha']
        if not re.fullmatch('[a-f0-9]{40}',sha):raise ValueError('sha')
        if sha!=source:
            def load(code):
                return parse(read(f'https://raw.githubusercontent.com/{REPO}/{sha}/site/data/backtests/{code}.csv'))
            with ThreadPoolExecutor(max_workers=4) as pool:
                maps=list(pool.map(load,IDS))
            common=sorted(set.intersection(*map(set,maps)))
            if not set(row[0] for row in prior).issubset(common): raise ValueError('missing dates')
            prior=[[d]+[m[d] for m in maps] for d in common]
            source=sha
    except Exception:
        status='本次未能同步，使用上次完整快照。'
        print('::warning::Allocation lab retained previous data')
    return (root/'quantdesk/allocation.html').read_text().replace('ENGINE_JS',(root/'quantdesk/engine.js').read_text()).replace('HISTORY_JSON',json.dumps(prior,separators=(',',':'),allow_nan=False)).replace('SOURCE_SHA',source).replace('SYNC_NOTICE',status)
