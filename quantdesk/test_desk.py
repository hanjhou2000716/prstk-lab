import unittest
from desk import *
class Checks(unittest.TestCase):
    def setUp(self): self.p=demo()
    def test_future(self):
        a,_=run(self.p)
        self.p.iloc[800:]*=2
        b,_=run(self.p)
        pd.testing.assert_frame_equal(a.iloc[:296],b.iloc[:296])
    def test_cost(self):
        a,_=run(self.p)
        self.assertEqual(a.nav.iloc[0],1)
        self.assertGreater(a.fee_rate.iloc[1],0)
        self.assertAlmostEqual(a.nav.iloc[1],1-a.fee_rate.iloc[1])
    def test_bad(self):
        self.p.iloc[5,1]=np.nan
        with self.assertRaises(ValueError): run(self.p)
    def test_halt(self):
        self.p.iloc[506:]*=.01
        a,_=run(self.p)
        self.assertTrue(a.halt.iloc[2])
        self.assertTrue((a.cash.iloc[3:]==1).all())
    def test_risk(self):
        a,d=run(self.p,'risk')
        self.assertTrue(all(max(t['target'])<=.5 and sum(t['target'])<=.950001 for t in d))
    def test_ml(self):
        a,d=run(self.p.iloc[:550],'ml')
        for t in d:
            np.testing.assert_allclose(np.sum(t['shap'],axis=1)+t['base'],list(t['scores'].values()),atol=1e-6)

class ReviewTests(unittest.TestCase):
    def test_veto(self):
        p=demo().iloc[:550].copy()
        p.iloc[:,0]=np.linspace(1,2,len(p))
        p.iloc[-1,0]*=.90
        w,info=target(p,'trend')
        self.assertFalse(info['eligible'][0])
        self.assertEqual(w[0],0)

    def test_stop_before_twenty(self):
        p=demo().iloc[:550].copy()
        for i in range(3):
            p.iloc[:,i]=np.linspace(1,1.5,len(p))
        p.iloc[506:]*=.83
        f,_=run(p)
        self.assertTrue(-.20<f.dd.iloc[2]<=-.15 and f.halt.iloc[2])
        self.assertTrue((f.cash.iloc[3:]==1).all())

    def test_approval(self):
        from review import guard
        f=pd.DataFrame({'halt':[False]})
        def allowed(enabled=True,passed=True,age=0):
            return all(v for _,v in guard(f,[('test','',passed)]*7,np.array([True]),np.array([.4]),age,enabled))
        self.assertTrue(allowed())
        self.assertFalse(allowed(False))
        self.assertFalse(allowed(passed=False))
        self.assertFalse(allowed(age=5))
        f.iloc[0,0]=True
        self.assertFalse(allowed())
if __name__=='__main__': unittest.main()
