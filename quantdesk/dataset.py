"""Publish versioned-in-page, daily adjusted price series by region."""
import json
from datetime import timedelta
from zoneinfo import ZoneInfo
import numpy as np
import pandas as pd

GROUPS=[
 ['0050.TW','006208.TW','00685L.TW','00631L.TW','00662.TW','00679B.TWO','2330.TW'],
 ['QQQM','QQQ','QLD','TQQQ','VOO','SSO','UPRO'],
 ['VT','VTI','TLT','SGOV','BIL','TSM','NVDA'],
 ['^TWII','^NDX','^GSPC','TWD=X']]

def export(root,now,p,paths):
    import yfinance as yf
    dest=root/'docs/quantdesk'
    dest.mkdir(exist_ok=True,parents=True)
    def write(i,obj):
        out=dest/f'series{i}.json'
        out.write_text(json.dumps(obj,separators=(',',':'),allow_nan=False))
    write(0,dict(days=p.index[504:].strftime('%Y-%m-%d').tolist(),paths=np.round(paths,9).tolist()))
    for i,codes in enumerate(GROUPS,1):
        file=root/f'public/quantdesk/series{i}.json'
        old=json.loads(file.read_text()) if file.exists() else {}
        out={}
        try:
            batch=yf.download(codes,start='1998-01-01',threads=3,ignore_tz=True,auto_adjust=True,progress=False,timeout=15)['Close']
        except Exception:
            batch={}
        for code in codes:
            key=code.split('.')[0]
            us=now.astimezone(ZoneInfo('America/New_York'))
            cutoff=p.index[-1] if i==1 or code=='^TWII' else pd.Timestamp(us.date()-timedelta(days=int(us.hour<17)))
            try:
                v=batch[code].dropna().loc[:cutoff]
                if len(v)<240 or v.index[-1]<cutoff-pd.Timedelta(days=5):
                    raise ValueError('short/stale')
            except Exception:
                try:
                    v=yf.Ticker(code).history(start='1998-01-01',auto_adjust=True,timeout=15).Close.dropna()
                    v.index=v.index.tz_localize(None).normalize()
                    v=v.loc[:cutoff]
                except Exception:
                    v=pd.Series(dtype=float,index=pd.DatetimeIndex([]))
            if code not in p and (v.empty or v.index[-1]<cutoff):
                from quotes import supplement
                v=supplement(v,code,cutoff)
            if code in p:
                v=p[code].combine_first(v).sort_index()
            prior=old.get(key,[])
            if len(v)<240 or (prior and (len(v)<len(prior)*.98 or str(v.index[-1].date())<prior[-1][0])) or not np.isfinite(v).all() or v.min()<=0:
                print('::warning::Retain snapshot or disable',key)
                if prior:out[key]=prior
                continue
            out[key]=list(zip(v.index.strftime('%Y-%m-%d'),v.round(7).tolist()))
            print('Series',key,len(v),out[key][0][0],out[key][-1][0])
        write(i,out)
