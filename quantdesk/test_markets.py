import unittest,json
from datetime import datetime
from zoneinfo import ZoneInfo
import pandas as pd
from markets import CODES,pack
class QuoteTests(unittest.TestCase):
    def setUp(self):
        ix=pd.bdate_range(end='2026-12-21',periods=300)
        a=pd.DataFrame(10.,index=ix,columns=CODES)
        a.iloc[-1]=11.
        self.raw={'Close':a,'Adj Close':a.copy()}
        self.now=datetime(2026,12,21,21,tzinfo=ZoneInfo('Asia/Taipei'))
    def test_dates(self):
        a=json.loads(pack(self.raw,self.now))
        self.assertEqual(a[0][0],'2026-12-21')
        self.assertEqual(a[4][0],'2026-12-18')
        self.assertAlmostEqual(a[0][3],.1)
        self.assertEqual(len(a),9)
    def test_invalid(self):
        self.raw['Adj Close'].iloc[-10,0]=0
        with self.assertRaises(ValueError):pack(self.raw,self.now)
    def test_market_hours(self):
        from markets import sessions
        tw,us=json.loads(sessions(self.now))
        for market,day,start,end in [(tw,24,9,13.5),(us,24,22.5,26),(us,23,22.5,29)]:
            t=self.now.replace(day=day,hour=0).timestamp()*1000
            self.assertIn([t+start*3600000,t+end*3600000],market)
            if day==24: self.assertFalse(any(t+86400000<=a<t+172800000 for a,b in market))
