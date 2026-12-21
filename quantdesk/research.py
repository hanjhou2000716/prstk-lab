import numpy as np
import pandas as pd

def predict(p,macro):
    import shap,optuna,quantecon as qe
    from lightgbm import LGBMRegressor
    optuna.logging.set_verbosity(optuna.logging.WARNING)
    r=p.pct_change()
    panels=[]
    for s in p:
        f=pd.DataFrame(dict(m21=p[s].pct_change(21),m63=p[s].pct_change(63),
             vol=r[s].rolling(21).std(),market=r.mean(axis=1).rolling(21).sum(),
             y=p[s].shift(-22)/p[s].shift(-1)-1))
        if macro is not None:
            f['unemployment']=macro.sort_index().reindex(p.index,method='ffill',tolerance=pd.Timedelta(days=65))
        panels.append(f)
    data=pd.concat(panels).sort_index(kind='stable')
    cols=data.columns.drop('y')
    train=data.dropna()
    early=train.loc[:p.index[-127]]
    valid=train.loc[p.index[-104]:]
    latest=data.iloc[-len(p.columns):][cols]
    if len(early)<150 or len(valid)<50 or latest.isna().any().any(): raise ValueError('insufficient dated features')
    def fit(df,leaves):
        return LGBMRegressor(n_estimators=45,num_leaves=leaves,random_state=7,n_jobs=1,verbosity=-1).fit(df[cols],df.y)
    def loss(t):
        model=fit(early,t.suggest_categorical('leaves',[4,8,16]))
        return float(np.mean((model.predict(valid[cols])-valid.y)**2))
    study=optuna.create_study(sampler=optuna.samplers.GridSampler({'leaves':[4,8,16]},seed=7))
    study.optimize(loss,n_trials=3)
    model=fit(train,study.best_params['leaves'])
    exp=shap.TreeExplainer(model)(latest)
    z=(r.mean(axis=1).dropna().values>0).astype(int)
    counts=np.ones((2,2))
    np.add.at(counts,(z[:-1],z[1:]),1)
    mc=qe.MarkovChain(counts/counts.sum(1,keepdims=True))
    return model.predict(latest),dict(leaves=study.best_params['leaves'],validation_mse=study.best_value,
        p_up=float(mc.P[z[-1],1]),features=list(cols),shap=exp.values.tolist(),base=exp.base_values.tolist())
