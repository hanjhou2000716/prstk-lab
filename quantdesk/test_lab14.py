import unittest,os,json
from unittest.mock import patch,MagicMock
from lab14 import *
from notify import send

def reply(value):
    m=MagicMock()
    m.__enter__.return_value.read.return_value=json.dumps(value).encode()
    return m

class LabTests(unittest.TestCase):
    def test_band(self):
        f=band(np.array([.6,.3,.1]))
        self.assertIsNone(f(None,np.array([.61,.31,.08]),5))
        self.assertIsNotNone(f(None,np.array([.62,.31,.07]),5))
        self.assertIsNotNone(f(None,np.array([.66,.24,.10]),5))
        self.assertEqual(len(rules())+len(LABELS),14)
    def test_next_day(self):
        prices=np.ones((507,3))
        prices[505:,0]=2
        x=simulate(prices,band(np.array([1.,0,0])))
        self.assertAlmostEqual(x[-1],1/1.001)
    @patch.dict(os.environ,{},clear=True)
    @patch('urllib.request.urlopen')
    def test_no_keys(self,api):
        self.assertEqual(ask('XAI','a'),'未設定金鑰')
        self.assertFalse(send('b'))
        api.assert_not_called()
    @patch.dict(os.environ,dict(OPENAI_API_KEY='a',XAI_API_KEY='b',TELEGRAM_CHAT_ID='c',TELEGRAM_BOT_TOKEN='d'))
    @patch('urllib.request.urlopen')
    def test_remote(self,api):
        api.return_value=reply(dict(status='completed',output=[dict(type='message',content=[dict(type='output_text',text='觀察')])]))
        for provider,host in [('XAI','api.x.ai'),('OPENAI','api.openai.com')]:
            self.assertIn('觀察',ask(provider,'test'))
            self.assertEqual(api.call_args.args[0].host,host)
        api.return_value=reply(dict(ok=True))
        self.assertTrue(send('test'))
        self.assertEqual(json.loads(api.call_args.args[0].data)['text'],'test')
        api.side_effect=TimeoutError()
        self.assertIn('未回應',ask('XAI','test'))
        with self.assertRaises(SystemExit):send('test')
