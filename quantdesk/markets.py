import json
from quotes import supplement,last_session
import pandas as pd
from datetime import timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
import numpy as np
import yfinance as yf

CODES=['2330.TW','006208.TW','00685L.TW','00679B.TWO','TSM','NVDA','QQQM','QLD','TWD=X']
def pack(raw,now):
    result=[]
    for i,code in enumerate(CODES):
        local=now if i<4 else now.astimezone(ZoneInfo('America/New_York'))
        cutoff=local.date()-timedelta(days=int(local.hour<(15 if i<4 else 17)))
        x=raw['Close'][code].dropna().loc[:str(cutoff)]
        y=raw['Adj Close'][code].reindex(x.index)
        if len(x)<260 or (cutoff-x.index[-1].date()).days>12 or not x.index.is_monotonic_increasing or x.index.has_duplicates or not all(np.isfinite(a).all() and a.min()>0 for a in (x,y)):
            raise ValueError('invalid market series '+code)
        result.append([str(x.index[-1].date()),float(x.iloc[-1]),float(x.iloc[-1]-x.iloc[-2]),float(x.iloc[-1]/x.iloc[-2]-1),dict(zip(y.index.strftime('%Y-%m-%d'),y.round(6).tolist()))])
    return json.dumps(result,separators=(',',':'),allow_nan=False)

def overview(root,now):
    page=(root/'quantdesk/overview.html').read_text()
    dest=root/'public/quantdesk/index.html'
    previous=dest.read_text() if dest.exists() else ''
    old=previous.split('const prices15=',1)[1].split(';',1)[0] if 'const prices15=' in previous else ''
    try:
        raw=yf.download(CODES,start=str((now.date()-timedelta(days=1900))),auto_adjust=False,ignore_tz=True,threads=False,progress=False,timeout=25)
        target=last_session(now)
        prior=json.loads(old) if old else []
        items=[]
        for i,code in enumerate(CODES):
            try:
                us=now.astimezone(ZoneInfo('America/New_York'))
                until=target if i<4 else pd.Timestamp(us.date()-timedelta(days=int(us.hour<17)))
                bars={f:supplement(raw[f][code],code,until,f) for f in ('Close','Adj Close')}
                if prior:
                    prev=prior[i]
                    d=pd.Timestamp(prev[0])
                    if d not in bars['Close'].index and d<=until:
                        bars['Close'].loc[d]=prev[1]
                        bars['Adj Close'].loc[d]=prev[4][prev[0]]
                    history=pd.Series(prev[4],dtype=float)
                    history.index=pd.to_datetime(history.index)
                    if len(history)>1 and history.index[-1]==d and d<=until and history.index[-2] not in bars["Close"].index:
                        bars["Close"].loc[history.index[-2]]=prev[1]-prev[2]
                    adj=bars['Adj Close']
                    holes=history.loc[adj.index.min():until].index.difference(adj.index)
                    for missing in holes:
                        anchors=history.index.intersection(adj.index)
                        anchors=anchors[anchors<missing][-3:]
                        if len(anchors)==3:
                            scale=adj.loc[anchors]/history.loc[anchors]
                            if scale.max()/scale.min()<1.0005:
                                adj.loc[missing]=history[missing]*scale.median()
                v=pd.DataFrame(bars).sort_index()
                # Historical chart gaps may have adjusted prices only.
                closes=v['Close'].dropna()
                v['Close']=v['Close'].fillna(v['Adj Close'])
                if i<4 and v.index[-1]!=target: raise ValueError('missing Taiwan close')
                if len(v)<260 or not np.isfinite(v.values).all() or v.min().min()<=0: raise ValueError('invalid bars')
                x=closes
                item=[str(x.index[-1].date()),float(x.iloc[-1]),float(x.iloc[-1]-x.iloc[-2]),float(x.iloc[-1]/x.iloc[-2]-1),dict(zip(v.index.strftime('%Y-%m-%d'),v['Adj Close'].round(6).tolist()))]
                if prior and item[0]<prev[0]: raise ValueError('regression')
                items.append(item)
            except Exception as exc:
                if not prior: raise
                print('::warning::retained symbol',code,str(exc))
                items.append(prior[i])
        data=json.dumps(items,separators=(',',':'),allow_nan=False)
        if old and any(a[0]<b[0] for a,b in zip(json.loads(data),json.loads(old))):
            raise ValueError('regression')
        notice=''
    except Exception:
        if not old: raise
        print('::warning::Using previous market snapshot')
        data=old
        notice='<aside>跨市場行情更新未完成，保留上次快照。請核對收盤日。</aside>'
    return page.replace('PRICES15',data).replace('NOTICE15',notice)

def sessions(now):
    import exchange_calendars as ec
    out=[]
    for code in ['XTAI','XNYS']:
        cal=ec.get_calendar(code,start=str(now.date()-timedelta(days=12)),end=str(now.date()+timedelta(days=42)))
        out.append([[int(r.open.timestamp()*1000),int(r.close.timestamp()*1000)] for r in cal.schedule.itertuples()])
    return json.dumps(out,separators=(',',':'))
