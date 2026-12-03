#!/usr/bin/env python3
"""Drive a real OneShot deployment from an empty project to an exported film, through the browser UI.

Phases (each recorded with timing, result and a screenshot):
  setup       create a canvas and a project that contains it
  production  一句话成片 → screenplay, shot review, cast assets, keyframes, frame review,
              shot videos, per-shot review and the exported film (auto-continues review pauses)
  verify      count nodes and versions, check the film file, the cast saved to the asset library
  styling     character styling: automatic hair selection, expansion, protected generation
  assistant   one assistant round that reads the canvas and creates a text node
  voice       narration from the configured speech service, placed on the canvas as an audio node

Uses real models and keeps the project. Needs Playwright (`pip install playwright`) and a local
Google Chrome. Signs in through the normal login endpoint and signs out at the end; the password
is read from the environment only:

  ONESHOT_E2E_PASSWORD=... python scripts/e2e_project_flow.py --base http://host:8190 --user name --out /tmp/e2e
"""

import argparse
import asyncio
import json
import os
import time
from pathlib import Path
from urllib.parse import urlsplit

from playwright.async_api import async_playwright

IDEA = ("雨夜的城市天台，一个穿黄色雨衣的女孩把唯一的伞撑给一只淋湿的橘猫，"
        "猫跟着她走下楼梯，最后一起在便利店门口的灯下躲雨。")
NARRATION = "那天夜里雨下得很大，她把唯一的伞留给了一只猫。"
ASSISTANT_REQUEST = "看看画布上一共有几个镜头，然后新建一个文本节点，用一句话写这部短片的简介。"


class Run:
    def __init__(self, page, out: Path):
        self.page, self.out, self.started = page, out, time.time()
        self.report = {"started": time.strftime("%Y-%m-%d %H:%M:%S"), "phases": [], "console_errors": [],
                       "server_errors": []}

    def log(self, *parts):
        print(f"[{time.time() - self.started:7.1f}s]", *parts, flush=True)

    async def js(self, script: str, arg=None):
        return await self.page.evaluate(script, arg)

    async def until(self, script: str, what: str, timeout: float, interval: float = 1.0, arg=None):
        """Poll a page expression until it is truthy; return its value."""
        deadline = time.time() + timeout
        while time.time() < deadline:
            value = await self.js(script, arg)
            if value:
                return value
            await asyncio.sleep(interval)
        raise TimeoutError(f"超时：{what}（{timeout:.0f} 秒）")

    async def shot(self, name: str) -> str:
        path = self.out / f"{len(self.report['phases']):02d}-{name}.png"
        await self.page.screenshot(path=path)
        return path.name

    async def phase(self, name: str, step):
        self.log("▶", name)
        record = {"name": name, "started": round(time.time() - self.started, 1)}
        try:
            record["result"] = await step()
            record["ok"] = True
        except Exception as error:  # record and continue with the next independent phase
            record.update(ok=False, error=f"{type(error).__name__}: {error}")
            self.log("✗", name, record["error"])
        record["seconds"] = round(time.time() - self.started - record["started"], 1)
        try:
            record["screenshot"] = await self.shot(name)
        except Exception as error:
            record["screenshot_error"] = str(error)
        self.report["phases"].append(record)
        self.log("■", name, "ok" if record["ok"] else "failed", f"{record['seconds']}s")
        self.save()
        return record["ok"]

    def save(self):
        self.report["elapsed"] = round(time.time() - self.started, 1)
        (self.out / "report.json").write_text(json.dumps(self.report, ensure_ascii=False, indent=2))


async def setup(run: Run, base: str, name: str) -> dict:
    await run.page.goto(base + "/")
    await run.until("typeof B!=='undefined' && !!B && typeof boardId==='string'", "画布加载", 60)
    created = await run.js("""async name => {
      const id = "b" + Date.now().toString(36);
      const put = await fetch("/api/board/" + id, {method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({...emptyBoard(name)})});
      if (!put.ok) throw new Error("新建画布失败 " + put.status + " " + await put.text());
      const project = await fetch("/api/canvas-projects", {method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({name, board:id})});
      if (!project.ok) throw new Error("新建项目失败 " + project.status + " " + await project.text());
      return {board:id, project:(await project.json()).id};
    }""", name)
    run.report["board"], run.report["project"] = created["board"], created["project"]
    return created


async def production(run: Run, base: str, board: str, timeout: float) -> dict:
    await run.page.goto(f"{base}/?board={board}&wizard=1")
    await run.until("boardId===%s && document.querySelector('#wiz.on')" % json.dumps(board), "向导打开", 60)
    if await run.js("!!B.wiz?.production"):
        run.log("resuming production", await run.js("({stage:B.wiz.production.stage,status:B.wiz.production.status})"))
        return await follow_production(run, timeout, {"resumed": True})
    await run.page.fill("#wzIdea", IDEA)
    # Fastest settings that still exercise every stage: 15 s, lowest quality, one take, per-shot review on.
    for selector in ('[data-set="dur"][data-val="15"]', '[data-set="aspect"][data-val="16:9"]',
                     '[data-set="quality"]', '[data-set="quality_precheck"][data-val="false"]',
                     '[data-set="takes"][data-val="1"]', '[data-set="shot_review"][data-val="true"]'):
        chip = run.page.locator("#wiz " + selector).first
        if await chip.count():
            await chip.click()
    settings = await run.js("({idea:W.idea,dur:W.dur,aspect:W.aspect,quality:W.quality,takes:W.takes,"
                            "shot_review:W.shot_review,precheck:wizardQualityEnabled(),style:W.style})")
    run.log("settings", settings)
    await run.page.click('#wiz [data-go="produce"]')
    return await follow_production(run, timeout, {"settings": settings})


async def accept_shot_review(run: Run) -> int:
    """At the per-shot review pause, keep the current takes (the test does not reshoot) and continue."""
    accepted = 0
    pending = run.page.locator("#wiz [data-accept]:not([disabled])")
    # Each confirmation re-renders the review, so look the next button up again every time.
    while accepted < 20 and await pending.count():
        await pending.first.click()
        accepted += 1
        await asyncio.sleep(1.5)
    resume = run.page.locator("#wiz [data-resume-shot-review]")
    if accepted or await resume.count():
        await resume.first.click()
    return accepted


async def follow_production(run: Run, timeout: float, result: dict) -> dict:
    history, resumes, deadline, last = [], {"paused": 0, "error": 0, "uncertain": 0}, time.time() + timeout, None
    while time.time() < deadline:
        state = await run.js("""(() => { const r = B?.wiz?.production; if (!r) return null;
          const s = wizScript(); return {stage:r.stage, status:r.status, message:r.message || "",
            shots:s?.data.shots?.length || 0}; })()""")
        key = state and (state["stage"], state["status"], state["message"])
        if key != last:
            last = key
            entry = {"t": round(time.time() - run.started, 1), **(state or {})}
            history.append(entry)
            run.log("production", entry)
            if state and state["status"] != "running":
                entry["screenshot"] = await run.shot(f"production-stage{state['stage']}-{state['status']}")
        if state and state["status"] == "done":
            break
        if state and state["status"] in resumes:
            limit = {"paused": 8, "error": 2, "uncertain": 1}[state["status"]]
            if resumes[state["status"]] >= limit:
                raise RuntimeError(f"制作停在第 {state['stage']} 步：{state['message']}")
            resumes[state["status"]] += 1
            if state["status"] == "paused" and state["stage"] == 4 and await run.page.locator(
                    "#wiz [data-production-review]").count():
                await run.page.click("#wiz [data-production-review]")
                await asyncio.sleep(2)
            if state["status"] == "paused" and await run.page.locator("#wiz [data-accept]").count():
                accepted = await accept_shot_review(run)
                run.log("accepted current takes", accepted)
                result.setdefault("accepted_shots", []).append(accepted)
                last = None
                await asyncio.sleep(5)
                continue
            await run.js("W.production.showEditor=false; renderWiz()")
            button = run.page.locator("[data-production-resume]")
            await button.wait_for(timeout=30000)
            await run.until("!document.querySelector('[data-production-resume]')?.disabled", "继续按钮可用", 120)
            run.log("resume after", state["status"], state["message"])
            await button.click()
            last = None
        await asyncio.sleep(5)
    else:
        raise TimeoutError("制作超时")
    await run.js("flushSave()")
    return {**result, "history": history, "resumes": resumes}


async def verify(run: Run) -> dict:
    summary = await run.js("""async () => {
      if (!W && B.wiz) W = B.wiz;
      const s = wizScript(), film = s && wizardFilm(s), version = film && curV(film);
      const types = {}; for (const n of B.nodes) types[n.type] = (types[n.type] || 0) + 1;
      const media = B.nodes.filter(n => ["image","video","audio"].includes(n.type));
      let filmFile = null;
      if (version?.url) { const r = await fetch(version.url, {method:"GET", headers:{Range:"bytes=0-1023"}});
        filmFile = {status:r.status, type:r.headers.get("content-type"), range:r.headers.get("content-range")}; }
      const library = await (await fetch("/api/library")).json();
      // Wizard assets are scoped to the canvas's project when it has one, otherwise to the canvas.
      const project = boardDirectory.find(b => b.id === boardId)?.project || null;
      const items = (library.items || library || []).filter(x => x.board === boardId || project && x.project === project);
      return {title:s?.data.title, shots:(s?.data.shots || []).map(x => ({duration:x.duration, dialogue:x.dialogue})),
        characters:(s?.data.characters || []).map(c => c.name), nodes:types,
        empty_media:media.filter(n => !n.versions.length).map(n => n.name),
        film:version ? {ref:version.ref, w:version.w, h:version.h, seconds:version.seconds ?? version.duration} : null,
        film_file:filmFile, library_items:items.map(x => ({kind:x.kind, name:x.name}))};
    }""")
    problems = []
    if not summary["film"]:
        problems.append("没有成片版本")
    if summary["film_file"] and summary["film_file"]["status"] not in (200, 206):
        problems.append(f"成片文件无法读取：{summary['film_file']}")
    if not any(item["kind"] == "character" for item in summary["library_items"]):
        problems.append("角色没有存入资产库")
    if summary["empty_media"]:
        problems.append(f"有媒体节点没有结果：{summary['empty_media']}")
    if problems:
        raise AssertionError("；".join(problems) + " " + json.dumps(summary, ensure_ascii=False))
    return summary


async def styling(run: Run, timeout: float) -> dict:
    await run.js("if (document.querySelector('#wiz.on')) closeWizard()")
    picked = await run.js("""(() => {
      const images = B.nodes.filter(n => n.type === "image" && curV(n)?.ref && !n.job);
      const n = images.find(x => x.data?.asset?.kind === "character") || images[0];
      if (!n) return null;
      selectOnly(n.id); ctxMenu({target:els.get(n.id), clientX:120, clientY:120});
      return {id:n.id, name:n.name, versions:n.versions.length, ref:curV(n).ref};
    })()""")
    if not picked:
        raise RuntimeError("画布上没有可编辑的图片")
    await run.page.click('#ctxMenu [data-a="character-style"]')
    await run.until("IMAGE_EDITOR?.mode==='character-style' && !IMAGE_EDITOR.loading", "打开人物造型", 60)
    available = await run.until("IMAGE_EDITOR.capabilities && 'character_selection' in IMAGE_EDITOR.capabilities"
                                " && String(IMAGE_EDITOR.capabilities.character_selection)", "读取编辑能力", 30)
    if available != "true":
        raise RuntimeError("线上未启用人物自动选区")
    await run.js("$('#ieStyleKind').value='hair'; $('#ieStyleKind').dispatchEvent(new Event('change',{bubbles:true}))")
    await run.js("characterSelectionApply(false)")
    auto = await run.until("!IMAGE_EDITOR.busy && (IMAGE_EDITOR.strokes.at(-1)?.styleRegions ? 'ok' : "
                           "$('#ieStatusText')?.textContent || '')", "自动选头发", 120)
    if auto != "ok":
        raise RuntimeError(f"自动选区失败：{auto}")
    regions = await run.js("IMAGE_EDITOR.strokes.at(-1).styleRegions")
    await run.js("$('#ieStyleRadius').value=20; $('#ieStyleRadius').dispatchEvent(new Event('input'))")
    strokes = await run.js("IMAGE_EDITOR.strokes.length")
    await run.js("characterSelectionApply(true)")
    await run.until("!IMAGE_EDITOR.busy && IMAGE_EDITOR.strokes.length>%d" % strokes, "向外扩选", 120)
    await run.page.fill("#ieStyleDescription", "改成银白色齐肩短发，发尾微卷")
    await run.js("ieGenerate()")
    node_id = json.dumps(picked["id"])
    await run.until(f"node({node_id}).versions.length>{picked['versions']} && !node({node_id}).job", "造型结果", timeout, 5)
    result = await run.js(f"""(() => {{ const n = node({node_id}), v = curV(n);
      return {{versions:n.versions.length, ref:v.ref, recipe:v.extra?.edit?.recipe || v.edit?.recipe || null}}; }})()""")
    await run.js("closeImageEditor(); flushSave()")
    return {"node": picked, "regions": regions, "result": result}


async def assistant(run: Run, timeout: float) -> dict:
    before = await run.js("B.nodes.filter(n=>n.type==='text').length")
    await run.js("acOpen({focus:false})")
    await run.until("AC.session && !AC.loadingSessions", "打开创作助手", 60)
    await run.page.fill("#acInput", ASSISTANT_REQUEST)
    await run.js("acSend()")
    await run.until("AC.sending || acActive()", "助手开始运行", 60, .5)
    await run.until("!AC.sending && !acActive() && !AC.queue.length", "助手完成", timeout, 3)
    await asyncio.sleep(3)
    reply = await run.js("[...document.querySelectorAll('#acMessages > *')].slice(-3).map(x=>x.innerText.trim()).join('\\n---\\n')")
    after = await run.js("B.nodes.filter(n=>n.type==='text').length")
    error = await run.js("$('#acError').hidden ? '' : $('#acError').textContent")
    if error or after <= before:
        raise AssertionError(f"助手未完成请求：error={error!r} text_nodes {before}->{after} reply={reply[-400:]!r}")
    return {"text_nodes": [before, after], "reply": reply[-1200:]}


async def voice(run: Run) -> dict:
    return await run.js("""async text => {
      const voices = await (await fetch("/api/voices")).json();
      const list = Array.isArray(voices) ? voices : (voices.voices || []);
      const voice = list.find(v => /^z[fm]_/.test(v.id || ""))?.id || list[0]?.id;
      const r = await api("/api/tts", {text, ...(voice ? {voice} : {})});
      const at = freeSpot(0, 0, "audio");
      const n = addNode("audio", at.x, at.y, {}, {name:"E2E 旁白", versions:[{ref:r.ref, url:r.url, source:"tts",
        prompt:text, seconds:r.seconds}], cur:0});
      save(); await flushSave();
      const file = await fetch(r.url, {headers:{Range:"bytes=0-1023"}});
      return {voice, seconds:r.seconds, took:r.took, node:n.id, file_status:file.status};
    }""", NARRATION)


async def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base", required=True, help="Web address, for example http://10.10.10.66:8190")
    parser.add_argument("--out", type=Path, required=True, help="Directory for report.json and screenshots")
    parser.add_argument("--name", default="E2E 全流程 " + time.strftime("%m-%d %H:%M"))
    parser.add_argument("--user", required=True, help="Account to sign in with")
    parser.add_argument("--board", help="Reuse an existing canvas: skip setup and resume unfinished production")
    parser.add_argument("--production-timeout", type=float, default=7200)
    parser.add_argument("--headed", action="store_true")
    args = parser.parse_args()
    password = os.environ.get("ONESHOT_E2E_PASSWORD")
    if not password:
        parser.error("set ONESHOT_E2E_PASSWORD for --user")
    args.out.mkdir(parents=True, exist_ok=True)
    base = args.base.rstrip("/")
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(channel="chrome", headless=not args.headed)
        context = await browser.new_context(viewport={"width": 1600, "height": 1000}, locale="zh-CN")
        signed_in = await context.request.post(base + "/api/auth/login",
                                               data={"username": args.user, "password": password})
        if not signed_in.ok:
            raise SystemExit(f"login failed: {signed_in.status} {await signed_in.text()}")
        page = await context.new_page()
        run = Run(page, args.out)
        page.on("console", lambda m: m.type == "error" and run.report["console_errors"].append(m.text[:300]))
        page.on("pageerror", lambda e: run.report["console_errors"].append("pageerror: " + str(e)[:300]))
        page.on("response", lambda r: r.status >= 500 and run.report["server_errors"].append(
            f"{r.status} {r.request.method} {urlsplit(r.url).path}"))
        page.on("dialog", lambda d: asyncio.ensure_future(d.dismiss()))
        board = args.board
        if not board:
            if not await run.phase("setup", lambda: setup(run, base, args.name)):
                return 1
            board = run.report["board"]
            await run.phase("production", lambda: production(run, base, board, args.production_timeout))
        else:
            run.report["board"] = board
            await page.goto(f"{base}/?board={board}")
            await run.until("typeof B!=='undefined' && boardId===%s && !!B?.nodes" % json.dumps(board), "画布加载", 60)
            if await run.js("!!B.wiz?.production && B.wiz.production.status!=='done'"):
                await run.phase("production", lambda: production(run, base, board, args.production_timeout))
        await run.phase("verify", lambda: verify(run))
        await run.phase("styling", lambda: styling(run, 1800))
        await run.phase("assistant", lambda: assistant(run, 900))
        await run.phase("voice", lambda: voice(run))
        await run.js("flushSave()")
        run.report["url"] = f"{base}/?board={board}"
        run.save()
        await context.request.post(base + "/api/auth/logout")
        await browser.close()
    failed = [p["name"] for p in run.report["phases"] if not p["ok"]]
    print("RESULT", "all passed" if not failed else "failed: " + ", ".join(failed), run.report["url"], flush=True)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
