from datetime import timedelta
from zoneinfo import ZoneInfo
import json
from quotes import supplement,last_session
import yfinance as yf
import numpy as np

def indices(now):
    codes=['^TWII','^IXIC','^SOX','^GSPC']
    try:
        x=yf.download(codes,start=str(now.date()-timedelta(days=450)),ignore_tz=True,progress=False,auto_adjust=False,threads=True,timeout=15)['Close']
        result=[]
        for i,code in enumerate(codes):
            local=now if i==0 else now.astimezone(ZoneInfo('America/New_York'))
            cutoff=local.date()-timedelta(days=int(local.hour<(15 if i==0 else 17)))
            v=x[code].dropna().loc[:str(cutoff)]
            if i==0: v=supplement(v,code,last_session(now),'Close')
            if len(v)<252 or (cutoff-v.index[-1].date()).days>10 or not np.isfinite(v).all() or v.min()<=0:continue
            result.append([['加權指數','那斯達克','費城半導體','標普 500'][i],code,dict(zip(v.index.strftime('%Y-%m-%d'),v.round(3).tolist()))])
        attach_sessions(result)
        return json.dumps(result,ensure_ascii=False,allow_nan=False)
    except Exception:
        print('::warning::Index data unavailable')
        return '[]'

def intraday(result):
    for _,code,prices in result:
        yield code,next(reversed(prices))

def attach_sessions(result):
    from concurrent.futures import ThreadPoolExecutor
    import exchange_calendars as ec
    def download(pair):
        code,date=pair
        try:
            cal=ec.get_calendar('XTAI' if code=='^TWII' else 'XNYS')
            start,end=cal.session_open(date),cal.session_close(date)
            bars=yf.Ticker(code).history(period='5d',interval='5m',auto_adjust=False,timeout=12)['Close'].dropna()
            bars=bars[(bars.index>=start)&(bars.index<end)].sort_index()
            if len(bars)<(end-start).total_seconds()/300*.8 or not np.isfinite(bars).all() or bars.min()<=0:
                return {}
            zone=ZoneInfo('Asia/Taipei' if code=='^TWII' else 'America/New_York')
            out=dict(zip(bars.index.tz_convert(zone).strftime('%H:%M'),bars.round(3).tolist()))
            out[end.astimezone(zone).strftime('%H:%M')]=next(reversed(dicts[code].values()))
            return out
        except Exception:
            print('::warning::No five-minute data for '+code)
            return {}
    dicts={code:prices for _,code,prices in result}
    with ThreadPoolExecutor(max_workers=4) as pool:
        sessions=list(pool.map(download,intraday(result)))
    for row,session in zip(result,sessions):
        row.append(session)
