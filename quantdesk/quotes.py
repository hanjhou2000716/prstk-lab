"""Reconcile Yahoo daily bars against independently queried short histories."""
import json
from datetime import timedelta
from functools import lru_cache
import pandas as pd
import numpy as np

# Verified exchange closes for recovery of the December outage only.
# https://www.twse.com.tw/zh/trading/historical/stock-day.html
# https://tw.stock.yahoo.com/quote/00679B.TWO/history
RECOVERY={'2026-12-22':{'006208.TW':203.55,'00685L.TW':7.79,'00679B.TWO':26.35,
                        '2330.TW':2145.,'^TWII':38667.49,'00631L.TW':24.16}}

def last_session(now):
    import exchange_calendars as ec
    cutoff=now.date()-timedelta(days=int(now.hour<15))
    return ec.get_calendar('XTAI').date_to_session(str(cutoff),direction='previous').tz_localize(None)

@lru_cache(maxsize=32)
def recent(code):
    import yfinance as yf
    try:
        x=yf.Ticker(code).history(period='1mo',interval='1d',auto_adjust=False,timeout=12)
        x.index=x.index.tz_localize(None).normalize()
        return x[['Close','Adj Close']].dropna()
    except Exception as exc:
        print('::warning::short history unavailable',code,type(exc).__name__)
        return pd.DataFrame(columns=['Close','Adj Close'],index=pd.DatetimeIndex([]),dtype=float)

def supplement(x,code,target,field='Adj Close'):
    x=x.dropna().sort_index().loc[:target].copy()
    short=recent(code)[field].loc[:target]
    if len(short):
        x=short.combine_first(x).sort_index()
    for date,close in RECOVERY.items():
        d=pd.Timestamp(date)
        if d==target and code in close and d not in x.index:
            print('Verified outage recovery',code,date)
            x.loc[d]=close[code]
    return x

def reconcile(raw,prior,target):
    cols=list(raw.columns)
    out={}
    for j,code in enumerate(cols):
        v=supplement(raw[code],code,target)
        print(code,'download tail',raw[code].dropna().index[-3:].tolist(),'reconciled',v.tail(3).to_dict())
        if prior:
            old=pd.Series([r[j+1] for r in prior],index=pd.to_datetime([r[0] for r in prior]))
            missing=old.index.difference(v.index)
            if len(missing)>10: raise ValueError('excessive history loss '+code)
            for d in missing:
                # Rebase a saved adjusted close only against nearby overlapping sessions.
                overlap=old.index.intersection(v.index)
                ix=overlap[overlap<d][-3:]
                if len(ix)<3: raise ValueError('no adjustment anchor '+code)
                factors=v.loc[ix]/old.loc[ix]
                if not np.isfinite(factors).all() or factors.max()/factors.min()>1.0005:
                    raise ValueError('inconsistent adjustment '+code)
                v.loc[d]=old[d]*factors.median()
                print('Restored published bar',code,d)
        out[code]=v
    p=pd.DataFrame(out).sort_index()
    if p.empty or p.index[-1]!=target or p.isna().any().any():
        raise ValueError('incomplete ETF history through '+str(target))
    if prior and (target-pd.Timestamp(prior[-1][0])).days>1:
        import exchange_calendars as ec
        expected=ec.get_calendar('XTAI').sessions_in_range(prior[-1][0],target).tz_localize(None)
        if len(expected.difference(p.index)): raise ValueError('missing new session')
    return p
