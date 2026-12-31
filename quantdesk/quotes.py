"""Reconcile Yahoo daily bars against independently queried short histories."""
import json
from datetime import timedelta
from functools import lru_cache
import pandas as pd
import numpy as np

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

def reconcile_latest(raw,prior,target,attempts=3):
    """Reconcile through target, falling back to earlier sessions if the
    newest bar has not been published yet (Yahoo sometimes lags a day for
    TW ETFs, which previously failed the whole daily workflow). The report
    is dated by its last bar, so publishing the previous complete session
    with a warning is honest; older gaps still raise."""
    import exchange_calendars as ec
    cal=ec.get_calendar('XTAI')
    session=pd.Timestamp(target)
    for attempt in range(attempts):
        try:
            return reconcile(raw,prior,session)
        except ValueError as exc:
            if attempt==attempts-1 or not str(exc).startswith(('incomplete ETF history','missing new session')):
                raise
            previous=cal.date_to_session(str((session-timedelta(days=1)).date()),direction='previous').tz_localize(None)
            print('::warning::latest session incomplete, falling back',str(session.date()),'->',str(previous.date()),str(exc)[:120])
            session=pd.Timestamp(previous)
