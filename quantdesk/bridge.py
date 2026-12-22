"""Short continuation of the ETF Lab's daily NAVs while its release is pending."""
import math

# Last published collateral, target value and debt from the four sister-site
# backtests at 93464eaa4f0a3aedd26e35d1a01f131f1f74b80c.
SEED=[
 [4.762769580022702,2.857661748013621,.8095909228971876],
 [4.762769580022702,3.5569251072268675,1.8230305902397705],
 [19.629850746268655,0.,.0005866297231226651],
 [19.629850746268655,0.,.002451707551456816]]
# Exchange closing ratios, plus prior Cboe VIX from 2026-12-21.
RECOVER={'2026-12-22':(203.55/209.8,7.79/8.22,24.16/25.51,90.45/93.15,17.70)}

def advance(rows,ledger,date,inputs):
    a,b,c,tw,vix=inputs
    if not all(math.isfinite(x) and .79<x<1.21 for x in (a,b,c,tw)) or not 0<vix<200:
        raise ValueError('invalid continuation inputs')
    last=rows[-1]
    signal=last[2]>sum(r[2] for r in rows[-200:])/200
    values=[v*f for v,f in zip(last[1:7],(a,b,c,(1+b)/2,b if signal else 1,b if vix<25 else 1))]
    updated=[]
    for i,(coll,asset,debt) in enumerate(ledger):
        if abs(coll+asset-debt-last[7+i])>1e-6: raise ValueError('ledger mismatch')
        coll*=a if i<2 else b
        asset*=a if i<3 else b
        debt*=1+.033/252
        if i>=2 and (asset or debt<=0): raise ValueError('unsupported collateral change')
        if i<2:
            if (coll+asset)<1.30*debt: raise ValueError('wait for source margin repair')
            if i==1 and coll+asset>=1.66*debt:
                extra=max(0,.30*coll-debt)
                asset+=extra
                debt+=extra
        updated.append([coll,asset,debt])
        values.append(coll+asset-debt)
    values.extend(x*(2*tw-1) for x in last[11:13])
    if len(values)!=12 or min(values)<=0: raise ValueError('invalid extension')
    return [date,*map(lambda x:round(x,9),values)],updated

def quotes(prev,day):
    if day in RECOVER:return RECOVER[day]
    from quotes import recent
    import pandas as pd
    def ratio(code):
        prices=recent(code)['Close']
        return prices.at[pd.Timestamp(day)]/prices.at[pd.Timestamp(prev)]
    v=recent('^VIX')['Close'].loc[:prev]
    if (pd.Timestamp(prev)-v.index[-1]).days>4: raise ValueError('VIX stale')
    return *(ratio(c) for c in ['006208.TW','00685L.TW','00631L.TW','0050.TW']),v.iloc[-1]

def extend(rows,days,ledger):
    rows=list(rows)
    pending=[d for d in days if d>rows[-1][0]]
    if len(pending)>7: raise ValueError('wait for official history')
    for d in pending:
        row,ledger=advance(rows,ledger,d,quotes(rows[-1][0],d))
        rows.append(row)
    return rows
