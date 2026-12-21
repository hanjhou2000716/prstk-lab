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
