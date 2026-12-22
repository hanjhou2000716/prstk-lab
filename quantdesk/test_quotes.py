import unittest
from unittest.mock import patch
import pandas as pd
from quotes import reconcile

class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.days=pd.bdate_range(end='2026-12-22',periods=6)
        self.raw=pd.DataFrame({'006208.TW':[10.,11.,12.,13.]},index=self.days[:4])
        self.old=[[str(d.date()),i+10] for i,d in enumerate(self.days[:5])]
    def test_missing_previous_and_latest(self):
        with patch('quotes.recent',return_value=self.raw.rename(columns={'006208.TW':'Adj Close'})):
            data=reconcile(self.raw,self.old,self.days[-1])
            self.assertEqual(list(data.iloc[-2:,0]),[14,203.55])
            with self.assertRaises(ValueError):
                reconcile(self.raw,self.old,pd.Timestamp('2026-12-23'))
    def test_no_regression(self):
        short=pd.DataFrame({'Adj Close':[14.,15.]},index=self.days[-2:])
        with patch('quotes.recent',return_value=short):
            self.assertEqual(reconcile(self.raw,self.old,self.days[-1]).iloc[-1,0],15)
