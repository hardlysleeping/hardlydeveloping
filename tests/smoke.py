"""Run after npm run build and npm run demo. Requires Python Playwright and Chromium."""
from pathlib import Path
import os, threading, functools, http.server, shutil, zipfile, tempfile
from playwright.sync_api import sync_playwright
with tempfile.TemporaryDirectory() as temp:
    root=Path(temp)
    shutil.copytree('apps/game/dist',root,dirs_exist_ok=True)
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=temp))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),headless=True)
        page=browser.new_page(viewport={'width':375,'height':812})
        page.set_default_timeout(4000)
        origin='http://127.0.0.1:'+str(server.server_port)
        page.goto(origin+'/')
        page.get_by_text('First commissions').wait_for()
        stats = page.locator('.hd-stats')
        before = stats.inner_text()
        assert 'Day 1 · Bedroom' in before
        assert '$2,500' in before
        assert '1 on floor · Avery Chen' in before
        assert page.locator('.hd-person').count() == 1
        page.get_by_text('Night theme').click()
        assert page.locator('main').get_attribute('data-theme') == 'night'
        assert stats.inner_text() == before
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        for name in ['Early Bird','Shift Notes','Beacon Tap','Bread Club']:
            row=page.locator('article').filter(has_text=name)
            row.get_by_text('Accept').click()
            for _ in range(2 if name in ('Early Bird','Bread Club') else 3):
                row.get_by_text('Work a day').click()
            with page.expect_download() as dl:row.get_by_text('Deliver & get ZIP').click()
            d=dl.value
            target=root/Path(d.suggested_filename).stem
            with zipfile.ZipFile(d.path()) as f:
                assert set(f.namelist())=={'app.js','index.html','style.css'}
                f.extractall(target)
        assert page.get_by_text('$6,450').count()==1
        page.goto(origin+'/base.cafe/')
        page.get_by_text('Drinks').click()
        assert page.locator('li').count()==1
        page.goto(origin+'/base.tasks/')
        page.get_by_label('Task').fill('Close till')
        page.get_by_text('Add').click()
        page.get_by_role('checkbox').check()
        page.reload()
        assert page.get_by_role('checkbox').is_checked()
        page.get_by_text('Remove').click()
        assert page.locator('li').count()==0
        page.goto(origin+'/base.arcade/')
        for _ in range(5):page.get_by_role('button',name='Hit').click()
        page.get_by_text('You win!').wait_for()
        page.get_by_text('Restart').click()
        page.get_by_text('0 / 5').wait_for()
        page.goto(origin+'/weekend.bakery/')
        page.get_by_text('Pastry').click()
        assert page.locator('li').count()==1
        browser.close()
    server.shutdown()
print('Browser + four exports passed')
