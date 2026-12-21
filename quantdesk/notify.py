import json,os,urllib.request
from pathlib import Path

def send(text):
    token=os.getenv('TELEGRAM_BOT_TOKEN')
    chat=os.getenv('TELEGRAM_CHAT_ID')
    if not token or not chat:
        print('::notice::Telegram not configured')
        return False
    try:
        req=urllib.request.Request('https://api.telegram.org/bot'+token+'/sendMessage',data=json.dumps({'chat_id':chat,'text':text,'link_preview_options':{'is_disabled':True}}).encode(),headers={'Content-Type':'application/json'})
        with urllib.request.urlopen(req,timeout=20) as res:
            if not json.load(res)['ok']: raise ValueError()
    except Exception:
        raise SystemExit('Telegram delivery unconfirmed') from None
    return True

if __name__=='__main__':
    send(Path('delivery/report.txt').read_text())
