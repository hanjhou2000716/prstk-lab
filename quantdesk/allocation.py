"""Import a consistent revision of the sister site's published research NAVs."""
import csv, io, json, math, re, time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from urllib.request import urlopen, Request

IDS = """buy_hold_006208 buy_hold_00685L buy_hold_00631L fixed_beta_50_cash_50_00685L ma200_switch_00685L vix_switch_00685L pledge_006208_once pledge_006208_dynamic pledge_00685L_buy_006208 pledge_00685L_buy_00685L synthetic_2x_proxy_00685L synthetic_2x_proxy_00631L""".split()
REPO = 'hanjhou2000716/prstk-taiwan-etf-research'
PUBLISHED = 'https://hanjhou2000716.github.io/prstk-taiwan-etf-research/data/deployment.json'
def read(url):
    with urlopen(Request(url,headers={'User-Agent':'PRStK-QuantDesk','Cache-Control':'no-cache'}),timeout=15) as res:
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

def mount(root,days=()):
    from bridge import SEED,extend
    previous=root/'public/quantdesk/index.html'
    marker='const qdHistory='
    text=previous.read_text() if previous.exists() else ''
    prior=json.loads(text.split(marker,1)[1].split(';',1)[0]) if marker in text else json.loads((root/'quantdesk/snapshot.json').read_text())
    source='93464eaa4f0a3aedd26e35d1a01f131f1f74b80c'
    if marker in text:
        source=text.split('data-source-rev="',1)[1].split('"')[0]
    status=''
    cached=prior
    stamp=re.search(r'data-official="([0-9-]{10})"',text)
    if stamp: prior=[row for row in prior if row[0]<=stamp[1]]
    source_ledger=None
    try:
        # Only import the SHA that Pages has actually published, not a newer
        # main commit which might still be running its research/release tests.
        deployment=json.loads(read(PUBLISHED+'?verify='+str(time.time_ns())))
        sha, expected=deployment['commit_sha'], deployment['data_end_date']
        if not re.fullmatch(r'[a-f0-9]{40}',sha) or not re.fullmatch(r'\d{4}-\d\d-\d\d',expected):
            raise ValueError('invalid deployment metadata')
        if expected<prior[-1][0]:
            raise ValueError('published snapshot regressed')
        if sha!=source or expected!=prior[-1][0]:
            base=f'https://raw.githubusercontent.com/{REPO}/{sha}/site/data/'
            manifest=json.loads(read(base+'manifest.json'))
            if manifest['data_end_date']!=expected:
                raise ValueError('deployment and manifest disagree')
            ledgers={}
            def load(code):
                body=read(base+'backtests/'+code+'.csv')
                if code in IDS[6:10]:
                    ledgers[code]={r['date']:r for r in csv.DictReader(io.StringIO(body))}
                values=parse(body)
                if not values or max(values)!=expected:
                    raise ValueError('incomplete official strategy '+code)
                return values
            with ThreadPoolExecutor(max_workers=4) as pool:
                maps=list(pool.map(load,IDS))
            common=sorted(set.intersection(*map(set,maps)))
            if not common or common[-1]!=expected or not set(row[0] for row in prior).issubset(common):
                raise ValueError('missing dates')
            rows=[[d]+[m[d] for m in maps] for d in common]
            ledger=[[float(ledgers[c][expected][key]) for key in ('collateral_value','target_value','debt')] for c in IDS[6:10]]
            if not all(math.isfinite(v) and v>=0 for row in ledger for v in row):
                raise ValueError('invalid financing state')
            # Adopt the new snapshot only after all 12 histories and financing
            # ledgers have been validated together.
            prior,source,source_ledger=rows,sha,ledger
    except Exception as exc:
        status='本次未能同步，使用上次完整快照。'
        print('::warning::Allocation lab retained previous data',type(exc).__name__,str(exc)[:160])
    official=prior[-1][0]
    if source_ledger is None and source=='93464eaa4f0a3aedd26e35d1a01f131f1f74b80c':
        source_ledger=SEED
    prev=re.search(r'data-ledger="([0-9eE.,+\[\] -]+)"',text)
    if source_ledger is None and prev and stamp and stamp[1]==official:
        source_ledger=json.loads(prev[1])
    if days and official<days[-1]:
        try:
            if not source_ledger: raise ValueError('no financing state')
            prior=extend(prior,days,source_ledger)
        except Exception as exc:
            print('::warning::ETF extension unavailable',type(exc).__name__,str(exc)[:100])
            if cached[-1][0]>official: prior=cached
        if prior[-1][0]>official:
            status+=' ETF 原站至 '+official+'，後續由 QuantDesk 依收盤價與原站質押餘額暫算，原站更新後覆核替換。'
        if prior[-1][0]<days[-1]:
            status+=' 配置資料尚待來源補齊。'
    print('ETF NAV official',official,'display',prior[-1][0])
    extra='data-official="'+official+'" data-ledger="'+json.dumps(source_ledger or [],allow_nan=False)+'"'
    return (root/'quantdesk/allocation.html').read_text().replace('data-source-rev=',extra+' data-source-rev=').replace('ENGINE_JS',(root/'quantdesk/engine.js').read_text()).replace('HISTORY_JSON',json.dumps(prior,separators=(',',':'),allow_nan=False)).replace('SOURCE_SHA',source).replace('SYNC_NOTICE',status)
