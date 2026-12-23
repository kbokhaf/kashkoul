import time, re
from playwright.sync_api import sync_playwright
BASE='https://kbokhaf.github.io/kashkoul/'
CODE='XR7K'; SHOTS='/workspace/kashkoul-web/shots'
def wait(fn, t=30, s=0.5):
    end=time.time()+t
    while time.time()<end:
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(s)
    return False
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    c1=b.new_context(viewport={'width':430,'height':860}, record_video_dir='/tmp/vid2', record_video_size={'width':430,'height':860})
    host=c1.new_page()
    host.goto(BASE+'#/r/'+CODE, wait_until='load')
    host.evaluate("localStorage.setItem('ksh_owner_%s','1')" % CODE)
    host.reload(wait_until='load')
    host.wait_for_selector('#name', timeout=20000)
    host.fill('#name','خالد'); host.click('#go')
    ok=host.wait_for_selector('#share', timeout=25000) and True
    print('HOST_UP', ok, flush=True)
    c2=b.new_context(viewport={'width':430,'height':860}, record_video_dir='/tmp/vid2', record_video_size={'width':430,'height':860})
    g=c2.new_page(); g.goto(BASE+'#/r/'+CODE, wait_until='load'); g.wait_for_selector('#name'); g.fill('#name','منة'); g.click('#go')
    ok=wait(lambda: host.locator('.pl').count()>=3, 60, 1)
    print('THREE_PLAYERS', ok, host.locator('.pl').count(), flush=True)
    time.sleep(2); host.screenshot(path=SHOTS+'/xnet-01-lobby-3players.png')
    if not ok:
        b.close(); raise SystemExit(1)
    host.click('#start'); time.sleep(2)
    actor = host if host.locator('.chip[data-d]').count()>0 else g
    actor.click('.chip[data-d="متوسط"]'); actor.click('.chip[data-s="90"]'); actor.click('.pick #go')
    time.sleep(2)
    actor.click('.ready #go')
    time.sleep(3)
    print('ROUND_UP', actor.locator('#board').count(), flush=True)
    if actor.locator('#board').count()>0:
        box=actor.locator('#board').bounding_box()
        actor.mouse.move(box['x']+70, box['y']+690); actor.mouse.down()
        for i in range(34): actor.mouse.move(box['x']+70+i*6, box['y']+690-((i%6)*16))
        actor.mouse.up()
    time.sleep(4)
    other = g if actor is host else host
    print('PAINTED_OTHER', other.evaluate("()=>{const c=document.getElementById('board');if(!c)return -1;const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4){if(d[i]<200)n++;}return n;}"), flush=True)
    host.screenshot(path=SHOTS+'/xnet-02-drawing-local.png')
    time.sleep(6)
    print('HANDING_OVER', flush=True)
    c2.close(); time.sleep(3); c1.close()
    print('LOCALS_CLOSED', flush=True)
    time.sleep(2)
    b.close()
