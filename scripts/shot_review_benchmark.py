"""Compare paired OneShot video outputs against four fixed shot briefs."""

import argparse
from collections import defaultdict
import json
from pathlib import Path
from statistics import mean
import time
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


CASES = {
    "gallery": {
        "brief": "固定中景，画市走廊保持空旷。画面只有乔纳和抱画女人。乔纳始终在门外等待，女人抱着牛皮纸包裹的画一次跨出门槛，停在乔纳身边。无人从背景经过。",
        "dialogue": [],
    },
    "fetch": {
        "brief": "一名女子和一只白狗在草坪上。女子手里只有一个球。向前投球，球离手并沿弧线下落到草地，狗在球离手后才朝落点跑。球不悬停，也不重复出现在手里。",
        "dialogue": [],
    },
    "cats": {
        "brief": "固定中景，桌旁只有猫爸、猫妈和小猫，三只猫保持各自位置。只有猫妈说台词，猫爸和小猫安静看她。不添加字幕。",
        "dialogue": ["猫妈：先尝一口。"],
    },
    "penguin": {
        "brief": "企鹅指挥官和一名水手在同一条摇晃的木船上。远处巨舰逐步靠近，指挥官举起扩音器后才开口。巨舰探照灯最后扫过甲板。保持两只企鹅和同一条木船，画面不跳切。",
        "dialogue": ["指挥官：相信奇迹！"],
    },
}
VERDICTS = {"passed", "needs_work", "unclear"}


def read_pairs(manifest, *, generate=False):
    rows = manifest.get("pairs")
    if not isinstance(rows,list) or not rows:
        raise ValueError("The manifest needs at least one baseline/candidate pair.")
    seen = set()
    for row in rows:
        key = row["case"], row["seed"]
        if key[0] not in CASES or type(key[1]) is not int or key in seen:
            raise ValueError("Use a known case and a unique integer seed per case.")
        seen.add(key)
        for version in ("baseline","candidate"):
            item = row[version]
            if item.get("truth","unclear") not in VERDICTS:
                raise ValueError("Invalid human verdict.")
            if generate:
                generation = item.get("generation")
                if (not isinstance(generation,dict) or not generation.get("node") or not generation.get("key")
                        or not isinstance(generation.get("payload"),dict)
                        or not generation["payload"].get("board") or generation["payload"].get("kind")!="video"):
                    raise ValueError("Generation needs a saved video node, board, and submission key.")
            elif not isinstance(item.get("ref"),str) or not item["ref"].startswith(("input:h3studio/","output:h3studio/")):
                raise ValueError("Each variant needs a pinned video ref.")
        if generate and row["baseline"]["generation"]["key"]==row["candidate"]["generation"]["key"]:
            raise ValueError("Use separate submission keys for the baseline and candidate.")
        if not generate and row["baseline"]["ref"]==row["candidate"]["ref"]:
            raise ValueError("Baseline and candidate must reference separate outputs.")
    return rows


def request_json(base, cookie, path, body=None, *, headers=None, timeout=35):
    data = json.dumps(body,ensure_ascii=False).encode() if body is not None else None
    request = Request(base.rstrip("/")+path,data=data,
                      headers={"Content-Type":"application/json","Cookie":cookie,**(headers or {})})
    with urlopen(request,timeout=timeout) as response:
        return json.load(response)


def evaluate(base,cookie,body,timeout):
    result = request_json(base,cookie,"/api/wizard/shot-review",body,timeout=timeout)
    if result.get("ref")!=body["ref"] or result.get("status") not in VERDICTS:
        raise ValueError("The server returned a review for a different video or an invalid verdict.")
    return result


def render_variant(base, cookie, item, seed, timeout):
    generation = item["generation"]
    node, key = generation["node"], generation["key"]
    payload = {**generation["payload"], "seed":seed, "count":1}
    receipt = "/api/generate/receipt?"+urlencode({"board":payload["board"],"node":node,"key":key})
    headers = {"X-OneShot-Submission":key,"X-OneShot-Node":node}
    start = time.monotonic()
    deadline = start+timeout
    try:
        submitted = request_json(base,cookie,"/api/generate",payload,headers=headers)
    except OSError as error:
        if isinstance(error,HTTPError) and error.code<500 and error.code!=409:
            raise
        submitted = {}
        while time.monotonic()<deadline:
            record = request_json(base,cookie,receipt)
            if record["state"]=="accepted":
                submitted = record["result"]
                break
            if record["state"]=="missing":
                raise error
            if record["state"]!="submitting":
                raise ValueError(f"Check submission {key}: {record['state']}") from error
            time.sleep(2)
    ids = submitted.get("ids") or []
    if len(ids)!=1:
        raise ValueError(f"No single job receipt for {key}")
    job, = ids
    query = "/api/jobs?"+urlencode({"ids":job})
    while time.monotonic()<deadline:
        result = request_json(base,cookie,query).get(job) or {}
        if result.get("state")=="done":
            outputs = [output["ref"] for output in result.get("outputs") or [] if output.get("ref")]
            if len(outputs)!=1:
                raise ValueError(f"No single video output for {job}")
            quality = (result.get("meta") or {}).get("quality_review") or {}
            return {"ref":outputs[0],"job":job,"generation_seconds":result.get("elapsed"),
                    "retries":max(0, quality.get("final_attempt",1)-1),
                    "int8_previews":quality.get("attempt",0)}
        if result.get("state") in {"error","failed","cancelled"}:
            raise ValueError(f"{job}: {result.get('error') or result['state']}")
        time.sleep(3)
    raise TimeoutError(f"Timed out waiting for {job}; rerun with the same submission key to resume.")



def summarize(results):
    groups = defaultdict(list)
    for row in results:
        groups["all",row["variant"]].append(row)
        groups[row["case"],row["variant"]].append(row)
    summary = {}
    for (case,variant), rows in sorted(groups.items()):
        labelled = [row for row in rows if row.get("truth") in {"needs_work","passed"}]
        timings = [row["generation_seconds"] for row in rows if row.get("generation_seconds") is not None]
        retries = [row["retries"] for row in rows if row.get("retries") is not None]
        previews = [row["int8_previews"] for row in rows if row.get("int8_previews") is not None]
        reviews = [row["review_seconds"] for row in rows if row["review_seconds"] is not None]
        summary.setdefault(case,{})[variant] = {
            "clips":len(rows),
            "passed":sum(row["review"]["status"]=="passed" for row in rows),
            "needs_work":sum(row["review"]["status"]=="needs_work" for row in rows),
            "unclear":sum(row["review"]["status"]=="unclear" for row in rows),
            "error":sum(row["review"]["status"]=="error" for row in rows),
            "human_labelled":len(labelled),
            "judge_agreement":sum(row["review"]["status"]==row["truth"] for row in labelled)/len(labelled) if labelled else None,
            "mean_review_seconds":round(mean(reviews),2) if reviews else None,
            "mean_generation_seconds":round(mean(timings),2) if timings else None,
            "mean_retries":round(mean(retries),2) if retries else None,
            "mean_int8_previews":round(mean(previews),2) if previews else None,
        }
    return summary


def run(pairs,review,generate=None):
    results = []
    for row in pairs:
        for variant in ("baseline","candidate"):
            item = row[variant]
            metadata = {key:value for key,value in item.items() if key!="generation"}
            elapsed = None
            try:
                if generate:
                    metadata.update(generate(item,row["seed"]))
                request = {**CASES[row["case"]],"ref":metadata["ref"],"frames":item.get("frames",[]),"english":False}
                started = time.monotonic()
                try:
                    report = review(request)
                finally:
                    elapsed = round(time.monotonic()-started,3)
            except (OSError,ValueError) as error:
                report = {"status":"error","error":str(error)}
            results.append({**metadata,"case":row["case"],"seed":row["seed"],"variant":variant,
                            "review_seconds":elapsed,"review":report})
    return {"results":results,"summary":summarize(results)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest",type=Path)
    parser.add_argument("--base-url",required=True)
    parser.add_argument("--cookie-file",type=Path,required=True,help="Private file containing the test session's Cookie header value.")
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--generate",action="store_true",help="Submit the pinned video settings before evaluating.")
    parser.add_argument("--generation-timeout",type=int,default=1800,help="Deadline in seconds per video.")
    args = parser.parse_args()
    pairs = read_pairs(json.loads(args.manifest.read_text()),generate=args.generate)
    cookie = args.cookie_file.read_text().strip()
    generate = lambda item,seed:render_variant(args.base_url,cookie,item,seed,args.generation_timeout)
    report = run(pairs,lambda body:evaluate(args.base_url,cookie,body,180),generate if args.generate else None)
    args.output.write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n")
    print(json.dumps(report["summary"],ensure_ascii=False,indent=2))
    return 1 if any(row["review"]["status"]=="error" for row in report["results"]) else 0


if __name__ == "__main__":
    raise SystemExit(main())
