"""Exercise hit testing and pointer cancellation in a real Chromium on loopback."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
SCENE = {"duration": 4, "aspect": "16:9", "objects": [], "camera": [
    {"t": 0, "x": 5, "y": 3.2, "z": 7, "tx": 0, "ty": 1, "tz": 0, "fov": 42, "ease": "linear"}
]}
STATIC_IMAGE = "/static/creative-examples/product.webp"
BOARD = {"name": "Browser regression", "rev": 1, "owner": 1, "nodes": [
    {"id": "frame", "type": "image", "name": "Middle frame", "x": 0, "y": 90,
     "data": {"aspect": "16:9"}, "cur": 0, "versions": [
        {"source": "previs-frame", "ref": "input:h3studio/browser-fixture.webp", "url": STATIC_IMAGE,
         "w": 720, "h": 405, "previs_frame": {"source_node": "blockout", "tick": 38}}
    ]},
    {"id": "blockout", "type": "video", "name": "Editable blockout", "x": 620, "y": 90,
     "data": {"previs": SCENE}, "versions": [], "cur": -1},
], "edges": [], "groups": [], "view": {"x": 205, "y": 105, "k": .7}}


class Fixture(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        url = urlsplit(self.path)
        path = url.path
        if path == "/":
            self.path = "/static/index.html"
        if not path.startswith("/api/"):
            return super().do_GET()
        if path == "/api/jobs":
            query = parse_qs(url.query)
            missing = query.get("board")==["browser-test"] and query.get("ids")==["lost-browser-job"]
            return self.reply({"lost-browser-job": {"state":"error", "unavailable":True,
                "error":"此画布的任务已不可用，请重试"}} if missing else {})
        responses = {
            "/api/me": {"id": 1, "role": "admin", "name": "Browser tests"},
            "/api/board/browser-test": BOARD,
            "/api/capabilities": {"image": [{"id":"local_h3","name":"H3","local":True}], "video": []},
            "/api/queue": {"jobs": [], "total": 0},
            "/api/status": {"comfy": True},
            "/api/assets": [],
            "/api/boards": [{"id": "browser-test", "name": BOARD["name"]}],
        }
        self.reply(responses.get(path, []))

    def do_PUT(self):
        self.rfile.read(int(self.headers["Content-Length"]))
        self.reply({"ok": True, "rev": 2})

    def do_POST(self):
        self.rfile.read(int(self.headers["Content-Length"]))
        if self.path == "/api/upload":
            self.reply({"ref": "input:h3studio/updated-frame.png", "url": STATIC_IMAGE})
        else:
            self.send_error(404)

    def reply(self, value):
        encoded = json.dumps(value).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)


def wait(check, expected):
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        try:
            if check():
                return
        except HTTPError:
            raise
        except (ConnectionError, URLError):
            pass
        time.sleep(.1)
    raise AssertionError(f"Chromium timed out waiting for {expected}")


def browser_test(site, driver_url, chrome):
    session = None

    def driver(route, body=None, method=None, timeout=15):
        data = None if body is None else json.dumps(body).encode()
        request = Request(driver_url + route, data=data, method=method, headers={"Content-Type": "application/json"})
        try:
            with urlopen(request, timeout=timeout) as response:
                return json.load(response)["value"]
        except HTTPError as error:
            details = json.load(error).get("value", {})
            raise AssertionError(f"WebDriver {route}: {details.get('message') or error.reason}") from error

    def command(route, body=None):
        return driver("/session/" + session + route, body)

    def js(code, *args):
        return command("/execute/sync", {"script": code, "args": args})

    def wait_js(expected, code, *args):
        wait(lambda: js(code, *args), expected)

    def pointer(*actions):
        command("/actions", {"actions": [{"type": "pointer", "id": "mouse", "parameters": {"pointerType": "mouse"},
                                        "actions": actions}]})

    def move(x, y):
        return {"type": "pointerMove", "x": x, "y": y, "duration": 0}

    def click(selector):
        element = command("/element", {"using": "css selector", "value": selector})
        command("/element/" + element["element-6066-11e4-a52e-4f735466cecf"] + "/click", {})

    def touch(event_type, *points):
        command("/goog/cdp/execute", {"cmd": "Input.dispatchTouchEvent", "params": {
            "type": event_type, "touchPoints": [{"x": x, "y": y} for x, y in points]
        }})

    try:
        # Creating the session launches Chrome, which can take longer than a command on a cold runner.
        session = driver("/session", {"capabilities": {"alwaysMatch": {
            "browserName": "chrome", "goog:chromeOptions": {"binary": chrome,
                "args": ["--headless", "--no-sandbox", "--disable-dev-shm-usage"]}
        }}}, timeout=60)["sessionId"]
        command("/window/rect", {"width": 1260, "height": 850})
        command("/url", {"url": site + "/?board=browser-test"})
        wait_js("the fixture canvas and its frame card", """return typeof B!=='undefined' && B?.nodes?.length &&
            els.get('frame')?.querySelector('.card');""")
        js("clearCanvasSelection();setPPPin({x:135,y:105});")
        x, y = js("""const r=els.get('frame').querySelector('.card').getBoundingClientRect();
                         return [Math.round(r.left+75),Math.round(r.top+85)];""")
        pointer(move(x,y), {"type":"pointerDown","button":0})
        assert js("return sel.has('frame') && !$('#pp').classList.contains('on');")
        pointer({"type":"pointerUp","button":0})
        wait_js("the prompt panel opening after pointer release", """const [x,y]=arguments, r=$('#pp').getBoundingClientRect();
            return sel.has('frame') && $('#pp').classList.contains('on') &&
              x>=r.left && x<r.right && y>=r.top && y<r.bottom;""", x, y)

        js("clearCanvasSelection();setPPPin(null);")
        click("[data-node-previs-edit]")
        assert js("return PV.editor?.tick===38 && $('#previsEditor').open;")
        click('[data-pv-view="plan"]')
        assert js("return !pvElement('[data-pv-live-camera]').hidden;")
        click('[data-pv-plan-scale="in"]')
        assert js("return pvElement('[data-pv-plan-zoom]').textContent==='150%';")
        click('[data-pv-plan-focus]')

        for width in (1260, 900):
            command("/window/rect", {"width": width, "height": 850})
            before = js("return JSON.stringify(PV.editor.scene.camera);")
            a,b = js("""const E=PV.editor,c=pvElement('[data-pv-viewport]'),r=c.getBoundingClientRect();
                const layout=pvPlanForEditor(E,c);
                return [[5,7],[4,6]].map(point=>{const [x,y]=layout.point(...point);
                  return [r.left+x*r.width/c.width,r.top+y*r.height/c.height];});""")
            touch("touchStart", a)
            touch("touchMove", b)
            wait_js(f"the new camera pose during dragging at {width}px", "return PV.editor.scene.camera.length===2;")
            touch("touchCancel")
            wait_js(f"camera pose rollback after touch cancel at {width}px",
                    "return !PV.editor.drag && JSON.stringify(PV.editor.scene.camera)===arguments[0];", before)
        click('[data-pv-plan-fit]')
        assert js("return pvElement('[data-pv-plan-zoom]').textContent==='100%';")
        js("""const make=(id,shape,x,h)=>({id,label:id,shape,width:.8,height:h,depth:.6,
          keys:[{t:0,x,y:0,z:0,yaw:0,ease:'linear'}]});
          PV.editor.scene.objects=[make('mother','figure',-1,1.8),make('father','figure',1.2,1.8),make('straw','box',2,.3)];
          pvRefreshTrack(PV.editor);""")
        click('[data-pv-object-id="mother"]')
        click('[data-pv-acting-pose] summary')
        a,b = js("""const c=pvElement('[data-pv-viewport]'), E=PV.editor;
          c.scrollIntoView({block:'center'});
          const r=c.getBoundingClientRect(),layout=pvPlanForEditor(E,c);
          const {point:[px,py]}=pvContactHandle(E,layout), [x,z]=layout.world(px,py);
          return [[px,py],layout.point(x+.22,z+.35)].map(([x,y])=>
            [Math.round(r.left+x*r.width/c.width),Math.round(r.top+y*r.height/c.height)]);""")
        pointer(move(*a),{"type":"pointerDown","button":0},move(*b),{"type":"pointerUp","button":0})
        wait_js("the contact handle committing a stance at frame 38",
                "return !PV.editor.contactDrag && pvActive(PV.editor).stances?.some(key=>key.t===38);")
        click('[data-pv-object-id="straw"]')
        click('[data-pv-acting-prop] summary')
        click('[data-pv-bind]')
        js("pvGoToTick(PV.editor,54);pvElement('[data-pv-carrier]').value='father';")
        click('[data-pv-bind]')
        assert js("""const E=PV.editor,item=pvActive(E);
          return item.attachments.map(e=>e.actor).join(',')==='mother,father' &&
            pvObjectAt(E.scene,item,54).x-pvObjectAt(E.scene,item,53).x>1;""")
        js("""const review=pvElement('[data-pv-review]'), deferred=review.ontoggle;
            review.ontoggle=event=>setTimeout(()=>deferred.call(review,event),100);""")
        click('[data-pv-review] summary')
        wait_js("all three timestamps in the blockout review", """const times=$$('[data-pv-review-jump] time');
            return times.length===3 && times.every(t=>!!t.textContent);""")
        js("pvGoToTick(PV.editor,38);pvSelectObject(PV.editor,'camera');pvRefreshTrack(PV.editor);")
        click('[data-pv-variant-copy]')
        assert js("return PV.editor.variant==='B' && pvElement('[data-pv-update-frame]').disabled;")
        js("pvChangePose(PV.editor,{x:4});")
        click('[data-pv-variant-adopt]')
        assert js("return PV.editor.variant==='A' && !pvElement('[data-pv-update-frame]').disabled;")
        click("[data-pv-update-frame]")
        wait_js("the uploaded composition to be saved in the original frame",
                "return !PV.editor.sending && !PV.editor.frameSave && node('frame').versions.length===2;")
        assert js("""const frame=node('frame'), updated=curV(frame);
            const {previs,previs_alternate:alternate}=PV.editor.n.data;
            return updated.previs_frame.tick===38 && updated.ref===frame.data.previs_composition.ref &&
                pvSample(previs.camera,38).x===4 && pvSample(alternate.camera,38).x===5 &&
                previs.objects[2].attachments.length===2;""")
        click("[data-pv-close]")
        js("const n=node('frame');n.job={ids:['lost-browser-job'],t0:Date.now()};renderJob(n);void poll();")
        wait_js("the missing job to clear and show a recoverable message", """return !node('frame').job &&
            $('.errbox',els.get('frame')).textContent.includes('任务已不可用');""")
        print("Chromium passed: prompt, zoomed dragging, contact handles, handover, review, and keyframe update.")
    finally:
        if session:
            driver("/session/" + session, method="DELETE")


def main():
    chrome = os.environ.get("CHROME_BIN") or shutil.which("google-chrome") or shutil.which("chromium")
    driver = os.environ.get("CHROMEDRIVER_BIN") or shutil.which("chromedriver")
    if not driver and os.environ.get("CHROMEWEBDRIVER"):
        driver = str(Path(os.environ["CHROMEWEBDRIVER"]) / "chromedriver")
    if not chrome or not driver:
        raise SystemExit("Set CHROME_BIN and CHROMEDRIVER_BIN to a matching Chromium and ChromeDriver.")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Fixture, directory=ROOT)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        driver_url = f"http://127.0.0.1:{port}"
        process = subprocess.Popen([driver, f"--port={port}", "--allowed-ips=127.0.0.1"],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            wait(lambda: urlopen(driver_url + "/status", timeout=1).close() is None, "ChromeDriver startup")
            browser_test(f"http://127.0.0.1:{server.server_port}", driver_url, chrome)
        finally:
            process.terminate()
            process.wait(timeout=8)
            server.shutdown()


if __name__ == "__main__":
    main()
