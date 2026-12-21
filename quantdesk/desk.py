import numpy as np
import pandas as pd
from pathlib import Path
import argparse,json,hashlib
import research
from review import debate

def demo():
    rng=np.random.default_rng(23)
    r=rng.normal(.00022,[.009,.012,.005],(1260,3))
    r[:,1]+=r[:,0]*.6
    r[805:827,:2]-=.012
    return pd.DataFrame(100*(1+r).cumprod(0),index=pd.bdate_range('2020-01-01',periods=len(r)),columns=['SIM_A','SIM_B','SIM_C'])

def validate(p):
    if len(p)<550 or p.shape[1]<2 or p.index.has_duplicates or not p.index.is_monotonic_increasing or p.index.hasnans or not np.isfinite(p.values).all() or (p<=0).any().any():
        raise ValueError('需至少550日、兩標的、日期遞增且唯一、價格正值無缺漏')
    return p

def target(h,mode,macro=None):
    r=h.pct_change().dropna()
    vol=r.tail(63).std().clip(lower=.0001).values
    score=(h.iloc[-1]/h.iloc[-64]-1).values
    info={}
    if mode=='ml':
        score,info=research.predict(h,macro)
    evidence,votes,eligible=debate(h)
    if mode=='trend':
        score=evidence[:3].mean(axis=0)
    info['eligible']=eligible.tolist()
    active=((score>0)&eligible).astype(float)
    inv=active/vol
    w=np.minimum(.5,.95*inv/max(inv.sum(),1e-9))
    cov=r.tail(126).cov().values*252
    if mode not in ('base','trend') and active.any():
        import cvxpy as cp
        x=cp.Variable(len(w))
        problem=cp.Problem(cp.Minimize(cp.quad_form(x,cp.psd_wrap(cov))),
            [x>=0,x<=.5*active,cp.sum(x)==min(.95,.5*active.sum())])
        problem.solve(solver='CLARABEL')
        if problem.status!='optimal': raise RuntimeError(problem.status)
        w=np.clip(x.value,0,.5*active)
    w*=min(1,.12/max(np.sqrt(max(w@cov@w,0)),1e-9),.95/max(w.sum(),1e-9))
    if not np.isfinite(w).all(): raise ValueError('invalid allocation')
    return w,dict(scores=dict(zip(h.columns,score.tolist())),**info)

def run(p,mode='base',bps=10,macro=None):
    validate(p)
    if not 0<=bps<=500: raise ValueError('bps')
    nav=peak=bench=1.
    w=np.zeros(p.shape[1])
    b=w.copy()
    pending=None
    halt=False
    ledger=[]; decisions=[]
    for i in range(504,len(p)):
        ret=(p.iloc[i]/p.iloc[i-1]-1).values
        gain=w@ret
        nav*=1+gain
        w=w*(1+ret)/(1+gain)
        bench*=1+b@ret
        b=b*(1+ret)/(1+b@ret)
        delta=np.zeros_like(w); fee=0.
        if pending is not None:
            # Solve fee-inclusive order sizing in units of pretrade NAV.
            for _ in range(12):
                delta=(1-fee)*pending-w
                fee=abs(delta).sum()*bps/10000
            w=pending
            nav*=1-fee
            pending=None
        if i==505:
            b=np.ones(len(w))/len(w)
            bench/=1+bps/10000
        peak=max(peak,nav)
        dd=nav/peak-1
        if dd<=-.15 and not halt:
            halt=True
            pending=np.zeros_like(w)
            decisions.append(dict(date=str(p.index[i].date()),reason='drawdown halt',target=pending.tolist()))
        if not halt and (i-504)%21==0:
            pending,info=target(p.iloc[:i+1],mode,macro)
            decisions.append(dict(date=str(p.index[i].date()),target=pending.tolist(),**info))
        ledger.append([p.index[i],nav,bench,dd,fee,1-w.sum(),halt,*w,*delta])
    return pd.DataFrame(ledger,columns=['date','nav','equal_hold','dd','fee_rate','cash','halt',*['w_'+s for s in p],*['trade_'+s for s in p]]).set_index('date'),decisions

def stats(x):
    r=x.pct_change().dropna()
    return dict(CAGR=float(x.iloc[-1]**(365.25/(x.index[-1]-x.index[0]).days)-1),
        max_drawdown=float((x/x.cummax()-1).min()),Sharpe=float(r.mean()/r.std()*np.sqrt(252)) if r.std()>0 else None)

if __name__=='__main__':
    a=argparse.ArgumentParser()
    a.add_argument('--csv')
    a.add_argument('--macro')
    a.add_argument('--mode',choices=['base','risk','ml'],default='base')
    a.add_argument('--bps',type=float,default=10)
    a.add_argument('--out',default='output')
    args=a.parse_args()
    p=pd.read_csv(args.csv,index_col=0,parse_dates=True).astype(float) if args.csv else demo()
    if args.macro and args.mode!='ml': a.error('macro requires ml')
    macro=pd.read_csv(args.macro,index_col=0,parse_dates=True).iloc[:,0] if args.macro else None
    l,d=run(p,args.mode,args.bps,macro)
    out=Path(args.out);out.mkdir(parents=True,exist_ok=True)
    p.to_csv(out/'prices.csv',index_label='date')
    l.to_csv(out/'ledger.csv')
    summary=dict(source=args.csv or 'SYNTHETIC',mode=args.mode,bps=args.bps,
        sha256=hashlib.sha256((out/'prices.csv').read_bytes()).hexdigest(),
        strategy=stats(l.nav),equal_hold=stats(l.equal_hold),halt=bool(l.halt.iloc[-1]))
    for name,obj in [('summary',summary),('decisions',d)]:
        (out/(name+'.json')).write_text(json.dumps(obj,indent=2,allow_nan=False),encoding='utf8')
    print(summary)
