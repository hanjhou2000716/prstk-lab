"""Verify that ETF NAV imports follow the deployed revision, never a moving branch."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from allocation import IDS, PUBLISHED, mount

OLD='a'*40
NEW='b'*40
OLD_DAY='2026-12-23'
DAY='2026-12-24'


class AllocationPublicationTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        (self.root/'public/quantdesk').mkdir(parents=True)
        (self.root/'quantdesk').mkdir()
        prior=[[OLD_DAY]+[1]*len(IDS)]
        self.prior=prior
        (self.root/'public/quantdesk/index.html').write_text(
            '<div data-official="'+OLD_DAY+'" data-source-rev="'+OLD+
            '" data-ledger="[[1,1,0],[1,1,0],[1,1,0],[1,1,0]]"></div>'+
            'const qdHistory='+json.dumps(prior)+';',encoding='utf-8')
        (self.root/'quantdesk/allocation.html').write_text(
            '<div data-source-rev="SOURCE_SHA">SYNC_NOTICE</div>'
            'const qdHistory=HISTORY_JSON; ENGINE_JS',encoding='utf-8')
        (self.root/'quantdesk/engine.js').write_text('',encoding='utf-8')

    def source(self,sha=NEW,day=DAY,stale=None,manifest_day=None):
        def read(url):
            if url.startswith(PUBLISHED+'?verify='):
                return json.dumps({'commit_sha':sha,'data_end_date':day})
            self.assertIn('/'+sha+'/site/data/',url)
            if url.endswith('manifest.json'):
                return json.dumps({'data_end_date':manifest_day or day})
            code=url.rsplit('/',1)[-1].removesuffix('.csv')
            self.assertIn(code,IDS)
            rows='date,nav,collateral_value,target_value,debt\n'+OLD_DAY+',1,1,1,0\n'
            if code!=stale:
                rows+=DAY+',1.02,1,1,0\n'
            return rows
        return read

    def render(self,read):
        with patch('allocation.read',side_effect=read):
            return mount(self.root)

    def test_current_deployed_revision_reuses_verified_snapshot(self):
        def read(url):
            self.assertTrue(url.startswith(PUBLISHED+'?verify='))
            return json.dumps({'commit_sha':OLD,'data_end_date':OLD_DAY})
        page=self.render(read)
        self.assertIn('data-official="'+OLD_DAY+'"',page)
        self.assertIn('data-source-rev="'+OLD+'"',page)
        self.assertNotIn('未能同步',page)

    def test_all_12_histories_match_new_published_revision(self):
        page=self.render(self.source())
        self.assertIn('data-official="'+DAY+'"',page)
        self.assertIn('data-source-rev="'+NEW+'"',page)
        self.assertNotIn('未能同步',page)

    def test_one_stale_strategy_keeps_complete_previous_revision(self):
        page=self.render(self.source(stale=IDS[2]))
        self.assertIn('data-official="'+OLD_DAY+'"',page)
        self.assertIn('data-source-rev="'+OLD+'"',page)
        self.assertIn('未能同步',page)
        self.assertNotIn('data-source-rev="'+NEW+'"',page)

    def test_deployment_manifest_disagreement_is_not_adopted(self):
        page=self.render(self.source(manifest_day=OLD_DAY))
        self.assertIn('data-source-rev="'+OLD+'"',page)
        self.assertIn('未能同步',page)

    def test_unavailable_metadata_preserves_warning_and_date(self):
        def offline(_):
            raise OSError('unavailable')
        page=self.render(offline)
        self.assertIn('data-official="'+OLD_DAY+'"',page)
        self.assertIn('未能同步',page)


if __name__=='__main__':
    unittest.main()
