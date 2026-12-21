from datetime import timedelta
from zoneinfo import ZoneInfo
import json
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
            if len(v)<252 or (cutoff-v.index[-1].date()).days>10 or not np.isfinite(v).all() or v.min()<=0:continue
            result.append([['加權指數','那斯達克','費城半導體','標普 500'][i],code,dict(zip(v.index.strftime('%Y-%m-%d'),v.round(3).tolist()))])
        return json.dumps(result,ensure_ascii=False,allow_nan=False)
    except Exception:
        print('::warning::Index data unavailable')
        return '[]'
