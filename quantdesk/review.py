"""Point-in-time screens and post-replay checks. Never submits orders."""
import os
import numpy as np
import pandas as pd

LABELS=['動能＋反波動率','動能＋最低變異','LightGBM','多週期趨勢']
MODES=['base','risk','ml','trend']

def debate(h):
    last=h.iloc[-1]
    momentum=np.stack([(last/h.iloc[-n-1]-1).values for n in (21,63,252)])
    risk=np.stack([(last/h.tail(63).max()-1).values,
                   h.pct_change().tail(21).std().values*np.sqrt(252),
                   (last/h.iloc[-6]-1).values])
    votes=np.vstack([momentum>0,risk[0]>-.10,risk[1]<.60,risk[2]>-.08])
    return np.vstack([momentum,risk]),votes,(votes[:3].sum(axis=0)>=2)&votes[3:].all(axis=0)

def sharpe(x):
    r=x.pct_change().dropna()
    return float(r.mean()/r.std()*np.sqrt(252)) if r.std()>1e-12 else 0.

def gates(f,stress):
    x=f.nav
    train=x[x.index<'2024-01-01']
    test=x.loc[train.index[-1]:]
    bench=f.equal_hold.loc[test.index]
    trades=int((f.filter(like='trade_').abs().sum(axis=1)>1e-6).sum())
    wins=[v.iloc[-1]>v.iloc[0] for v in [x.iloc[j:j+253] for j in range(len(x)-253,-1,-252)]]
    return [('交易日數 ≥ 20',str(trades),trades>=20),
            ('2024 年前夏普 > 0',f'{sharpe(train):.2f}',sharpe(train)>0),
            ('2024 年起夏普 > 0',f'{sharpe(test):.2f}',sharpe(test)>0),
            ('最大回撤淺於 15%',f'{f.dd.min():.2%}',f.dd.min()>-.15),
            ('完整 252 日區段過半獲利',f'{sum(wins)}/{len(wins)}',sum(wins)>len(wins)/2),
            ('雙倍成本後累積報酬 > 0',f'{stress.nav.iloc[-1]-1:.2%}',stress.nav.iloc[-1]>1),
            ('全期及 2024 年起均勝等權持有',f'{x.iloc[-1]-f.equal_hold.iloc[-1]:+.2%} ／ {test.iloc[-1]/test.iloc[0]-bench.iloc[-1]/bench.iloc[0]:+.2%}',x.iloc[-1]>f.equal_hold.iloc[-1] and test.iloc[-1]/test.iloc[0]>bench.iloc[-1]/bench.iloc[0])]

def guard(f,checks,eligible,w,age,enabled):
    return [('七項全過',all(x[2] for x in checks)),('未停機',not f.halt.iloc[-1]),
            ('行情 ≤ 4 日',0<=age<=4),('決策日有合格標的',bool(np.any(w>0)) and np.all(eligible[w>0])),
            ('單檔 0–50%',np.isfinite(w).all() and w.min()>=0 and w.max()<=.500001),
            ('總配置 ≤ 95%',w.sum()<=.950001),('模擬開關',enabled)]

def brief(p,frames,stress,decisions,now):
    values,votes,eligible=debate(p)
    tags=['21 日報酬 > 0','63 日報酬 > 0','252 日報酬 > 0','距 63 日高點 > −10%','21 日年化波動 < 60%','5 日報酬 > −8%']
    symbols=[c.split('.')[0] for c in p]
    def mark(ok): return '<b class="yes">通過</b>' if ok else '<b class="no">未過</b>'
    def card(i):
        lines=''.join(f'<section>{tag}<span>{values[j,i]:+.2%}　{mark(votes[j,i])}</span></section>' for j,tag in enumerate(tags))
        return f'<details><summary>{symbols[i]}　{"可評估" if eligible[i] else "否決"}</summary>{lines}</details>'
    age=(now.date()-p.index[-1].date()).days
    enabled=os.getenv('QUANTDESK_PAPER')=='enabled'
    reports=[]
    accepted=0
    for name,f,s,ds in zip(LABELS,frames,stress,decisions):
        checks=gates(f,s)
        today=ds[-1] if ds and ds[-1]['date']==str(p.index[-1].date()) else {}
        w=np.array(today.get('target',[0.]*len(symbols)))
        rules=guard(f,checks,eligible,w,age,enabled)
        approved=all(ok for _,ok in rules)
        accepted+=int(approved)
        lines=''.join(f'<section>{k}<span>{v}　{mark(ok)}</span></section>' for k,v,ok in checks)
        block='、'.join(k for k,ok in rules if not ok)
        outcome='模擬目標 '+ '、'.join(f'{k} {v:.1%}' for k,v in zip(symbols,w)) if approved else '暫停提案。未通過項目包括 '+block
        reports.append(f'<details><summary>{name}　{sum(int(c[2]) for c in checks)}/7</summary>{lines}<p>研究組合最新回撤 {f.dd.iloc[-1]:.2%}，現金 {f.cash.iloc[-1]:.1%}。</p><aside>{outcome}</aside></details>')
    title='盤前報告' if now.hour<12 else '盤後報告'
    return f"""<article class="review"><small>DESK REVIEW　/　{title}</small>
    <section><h2>{accepted} 組模擬提案 · {int(eligible.sum())} 檔通過多空審查</h2><b>實盤未連接</b></section>
    <p>模擬開關{"已啟用" if enabled else "已關閉"}　·　行情距今 {age} 天（以計算時間為準）　·　回撤停機線 15%</p>
    <h3>多空審查</h3>三段動能至少兩段為正，且三項風險檢查全過，才進入配置評估。
    {''.join(card(i) for i in range(len(symbols)))}
    <h3>策略審查</h3>點開查看七項測試。最後一列為相對等權基準的累積報酬差，依序為全期與 2024 年起。
    {''.join(reports)}
    <details><summary>20 項規則與開關說明</summary>6 項多空條件、7 項策略測試及 7 項提案檢查。提案須全數通過策略測試、未停機、資料不超過 4 天、當日有合格配置、單檔與總額合規且模擬開關開啟。只有儲存庫管理者設定 QUANTDESK_PAPER 為 enabled 才能在下次執行產生模擬目標。沒有券商接口。下方為研究回測，保留未通過的策略，未套用事後績效篩選。2024 年分段是歷史檢驗，不能視為未見過的新資料。</details></article>"""
