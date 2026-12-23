import time, re, os, sys
from playwright.sync_api import sync_playwright
BASE='https://kbokhaf.github.io/kashkoul/'
SHOTS='/workspace/kashkoul-web/shots'
def log(m):
    print(m, flush=True)
def wait(fn, timeout=30, step=0.5):
    end=time.time()+timeout
    while time.time()<end:
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(step)
    return False
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    c1=b.new_context(viewport={'width':430,'height':860}, record_video_dir='/tmp/vid2', record_video_size={'width':430,'height':860})
    host=c1.new_page(); host.goto(BASE, wait_until='load')
    host.click('#create'); host.wait_for_selector('#name'); host.fill('#name','خالد'); host.click('#go')
    host.wait_for_selector('#share', timeout=25000)
    code=re.search(r'#/r/([A-Z0-9]+)', host.url).group(1)
    open('/tmp/xnet-code.txt','w').write(code)
    log('ROOM '+code)
    c2=b.new_context(viewport={'width':430,'height':860}, record_video_dir='/tmp/vid2', record_video_size={'width':430,'height':860})
    g=c2.new_page(); g.goto(BASE+'#/r/'+code, wait_until='load'); g.wait_for_selector('#name'); g.fill('#name','منة'); g.click('#go')
    host.wait_for_selector('.pl', timeout=25000); time.sleep(1)
    log('local ready: %d players' % host.locator('.pl').count())
    # wait for cloud-browser player to join
    ok=wait(lambda: host.locator('.pl').count()>=3, 420, 1)
    log('cloud player joined: %s count=%d' % (ok, host.locator('.pl').count()))
    if not ok:
        log('TIMEOUT waiting for cloud player'); b.close(); sys.exit(1)
    time.sleep(2); host.screenshot(path=SHOTS+'/xnet-01-lobby-3players.png')
    log('CLOUD_IN_LOBBY')
    host.click('#start'); time.sleep(2)
    actor = host if host.locator('.chip[data-d]').count()>0 else g
    if actor.locator('.chip[data-d]').count()>0:
        actor.click('.chip[data-d="متوسط"]'); actor.click('.chip[data-s="90"]'); actor.click('.pick #go')
        time.sleep(2); actor.click('.ready #go')
    log('ROUND_STARTED')
    time.sleep(3)
    if actor.locator('#board').count()>0:
        box=actor.locator('#board').bounding_box()
        actor.mouse.move(box['x']+70, box['y']+680); actor.mouse.down()
        for i in range(30): actor.mouse.move(box['x']+70+i*6, box['y']+680-((i%6)*14))
        actor.mouse.up()
    time.sleep(3)
    log('DRAWN')
    other = g if actor is host else host
    ok=wait(lambda: other.locator('.postit').count()>0, 300, 1)
    log('cloud guess seen locally: %s' % ok)
    other.screenshot(path=SHOTS+'/xnet-02-guess-from-cloud.png')
    if actor.locator('#skip').count()>0:
        actor.click('#skip')
    time.sleep(3)
    log('DONE')
    time.sleep(3)
    b.close()
