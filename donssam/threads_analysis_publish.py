"""Standalone reviewed analysis publishing. Daily news publisher is unchanged."""
import argparse
import base64
import hashlib
import json
import math
import os
import re
import sys
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from threads_publish import Threads, StateStore, PublishError

ROOT = Path("donssam/threads_analysis_queue")
ASSETS = "donssam/threads_analysis_assets/"
ACCOUNT = "donssam1"
FONT = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
BOLD = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
COLORS = {"neutral": "#8CA3BF", "orange": "#F5AB41", "green": "#62C997", "red": "#F08484"}


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def validate(q, filename):
    if q.get("schema_version") != 1 or q.get("id") != filename or not re.fullmatch(r"[a-z0-9][a-z0-9-]{2,79}", filename):
        raise PublishError("Invalid analysis manifest ID/schema")
    if q.get("account") != ACCOUNT:
        raise PublishError("Wrong target account")
    parts = q.get("parts")
    if not isinstance(parts, list) or not 1 <= len(parts) <= 25:
        raise PublishError("Expected 1–25 parts")
    seen = set()
    for p in parts:
        if not isinstance(p, dict):
            raise PublishError("Invalid part")
        t = p.get("text")
        if not isinstance(t, str) or not t.strip() or len(t.encode("utf-16-le")) // 2 > 500 or t in seen:
            raise PublishError("Empty, duplicate or >500-character part")
        if "**" in t or "\ue200" in t:
            raise PublishError("Remove internal formatting")
        seen.add(t)
        if "chart" not in p:
            continue
        c = p["chart"]
        if not isinstance(c, dict) or c.get("kind") not in ("table", "bars"):
            raise PublishError("Unknown chart kind")
        for k, limit in (("title", 100), ("subtitle", 180), ("source", 240)):
            s = c.get(k)
            if not isinstance(s, str) or not s.strip() or len(s) > limit:
                raise PublishError("Missing or oversized chart " + k)
        alt = p.get("alt_text")
        if not isinstance(alt, str) or not alt.strip() or len(alt) > 1000:
            raise PublishError("Image requires descriptive alt_text")
        rows = c.get("rows")
        if not isinstance(rows, list) or not 1 <= len(rows) <= 10:
            raise PublishError("Chart requires 1–10 rows")
        for row in rows:
            if not isinstance(row, dict) or not all(isinstance(row.get(k), str) and 0 < len(row[k]) <= 80 for k in ("label", "value")):
                raise PublishError("Invalid chart row")
            if row.get("color", "neutral") not in COLORS:
                raise PublishError("Invalid chart color")
            if c["kind"] == "bars":
                n = row.get("number")
                if type(n) not in (int, float) or not math.isfinite(n) or n < 0:
                    raise PublishError("Bars require finite nonnegative values")
    return parts


def render(chart, dest):
    from PIL import Image, ImageDraw, ImageFont
    width = 1080
    bg, fg, muted = "#181B22", "#F4F6FA", "#B6C1D0"
    canvas = Image.new("RGB", (width, 3000), bg)
    d = ImageDraw.Draw(canvas)
    def font(size, bold=False):
        return ImageFont.truetype(BOLD if bold else FONT, size)
    def wrap(text, f, maxwidth):
        lines = []
        for paragraph in text.splitlines() or [""]:
            line = ""
            for ch in paragraph:
                if line and d.textlength(line + ch, font=f) > maxwidth:
                    lines.append(line)
                    line = ch
                else:
                    line += ch
            lines.append(line)
        return lines
    def block(text, x, y, f, color, maxwidth, lineheight):
        for line in wrap(text, f, maxwidth):
            d.text((x, y), line, font=f, fill=color)
            y += lineheight
        return y
    y = block("DONSSAEM  |  RESEARCH", 58, 44, font(27, True), muted, 964, 44)
    y = block(chart["title"], 58, y+10, font(46, True), fg, 964, 66)
    y = block(chart["subtitle"], 58, y+8, font(28), muted, 964, 42) + 22
    d.line((58,y,1022,y), fill="#454B56", width=2)
    y += 25
    maximum = max((r.get("number", 0) for r in chart["rows"]), default=0) or 1
    for r in chart["rows"]:
        color = COLORS[r.get("color", "neutral")]
        label_lines = wrap(r["label"], font(32), 540)
        value_lines = wrap(r["value"], font(35, True), 380)
        for i,line in enumerate(label_lines):
            d.text((58,y+i*48), line, font=font(32), fill=fg)
        for i,line in enumerate(value_lines):
            d.text((1022,y+i*48), line, anchor="ra", font=font(35,True), fill=color)
        y += 48*max(len(label_lines),len(value_lines)) + 8
        if chart["kind"] == "bars":
            d.rounded_rectangle((58,y,1022,y+24), radius=8, fill="#303744")
            n = r["number"]
            if n > 0:
                d.rounded_rectangle((58,y,58+max(2,int(964*n/maximum)),y+24), radius=8, fill=color)
            y += 36
        y += 22
        d.line((58,y,1022,y), fill="#363B46", width=1)
        y += 22
    y = block(chart["source"], 58, y+8, font(25), muted, 964, 38) + 46
    if y > 2700:
        raise PublishError("Chart too tall; split it into separate posts")
    dest.parent.mkdir(parents=True, exist_ok=True)
    canvas.crop((0,0,width,max(540,y))).save(dest, "PNG", optimize=True)
    if dest.stat().st_size > 8*1024*1024:
        raise PublishError("Image exceeds size limit")
    return dest


def build(q, parts, out):
    images = {}
    for i,p in enumerate(parts):
        if "chart" in p:
            images[i] = render(p["chart"], out / (q["id"] + "-%02d.png" % (i+1)))
    return images


def github_json(method, url, token=None, payload=None):
    headers = {"User-Agent": "Donssaem-Analysis/1", "Accept": "application/vnd.github+json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    body = None
    if payload is not None:
        body = json.dumps(payload).encode()
        headers["Content-Type"] = "application/json"
    with urlopen(Request(url, data=body, headers=headers, method=method), timeout=35) as response:
        return json.load(response)


def host_images(q, images):
    if not images:
        return {}
    repo = os.environ["GITHUB_REPOSITORY"]
    token = os.environ["GITHUB_TOKEN"]
    base = "https://api.github.com/repos/" + repo
    if github_json("GET", base).get("private") is not False:
        raise PublishError("Image hosting requires a public repository; no upload")
    urls = {}
    for i,file in images.items():
        data = file.read_bytes()
        digest = sha(data)
        path = ASSETS + q["id"] + "/" + ("%02d-" % (i+1)) + digest + ".png"
        endpoint = base + "/contents/" + path
        try:
            obj = github_json("GET", endpoint + "?ref=main", token)
        except HTTPError as err:
            if err.code != 404:
                raise
            obj = github_json("PUT", endpoint, token, {"branch":"main","message":"Store reviewed Threads analysis chart","content":base64.b64encode(data).decode()})["content"]
        url = "https://raw.githubusercontent.com/" + repo + "/main/" + path
        for attempt in range(6):
            try:
                with urlopen(Request(url,headers={"User-Agent":"Donssaem-Analysis/1"}),timeout=30) as response:
                    if sha(response.read()) != digest:
                        raise PublishError("Hosted image hash mismatch")
                break
            except HTTPError as err:
                if err.code != 404 or attempt == 5:
                    raise
                time.sleep(5)
        urls[i] = url
    return urls


def publish(api, store, q, parts, profile, urls):
    if profile["username"].lower() != ACCOUNT:
        raise PublishError("Wrong Threads profile")
    path = "donssam/threads_analysis_state/" + q["id"] + ".json"
    digest = sha(canonical({"manifest":q, "urls":urls}))
    state, _ = store.read(path)
    if state is None:
        state = {"id":q["id"],"account_id":profile["id"],"sha256":digest,"posts":[{} for _ in parts]}
        store.write(path,state)
    if state["account_id"] != profile["id"] or state["sha256"] != digest:
        raise PublishError("Existing publication differs; use original manifest")
    def check(i, post):
        fields = "id,text,permalink,media_type,media_url"
        got = api.get(post["id"], fields=fields)
        if str(got.get("id")) != post["id"] or got.get("text") != parts[i]["text"]:
            raise PublishError("Published text readback mismatch")
        if i in urls and (got.get("media_type") != "IMAGE" or not got.get("media_url")):
            raise PublishError("Published image readback mismatch")
        post["permalink"] = got.get("permalink")
        post["verified"] = True
        store.write(path,state)
    for i,p in enumerate(parts):
        post = state["posts"][i]
        if post.get("id"):
            check(i,post)
            continue
        if post.get("publish_started"):
            raise PublishError("Uncertain prior publication; reconcile before retry")
        if not post.get("container_id"):
            values = {"media_type":"TEXT","text":p["text"]}
            if i in urls:
                values.update(media_type="IMAGE",image_url=urls[i],alt_text=p["alt_text"])
            if i:
                values["reply_to_id"] = state["posts"][i-1]["id"]
            post["container_id"] = str(api.post("me/threads", **values)["id"])
            store.write(path,state)
        for attempt in range(12):
            status = api.get(post["container_id"],fields="status").get("status")
            if status == "FINISHED":
                break
            if status != "IN_PROGRESS":
                raise PublishError("Container status not publishable: "+str(status))
            if attempt < 11:
                time.sleep(10)
        else:
            raise PublishError("Container still processing; resume later")
        post["publish_started"] = True
        store.write(path,state)
        post["id"] = str(api.post("me/threads_publish",creation_id=post["container_id"])["id"])
        store.write(path,state)
        check(i,post)
    state["completed"] = True
    state["root_url"] = state["posts"][0].get("permalink")
    store.write(path,state)
    print("Analysis publication complete:",state["root_url"])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--id")
    parser.add_argument("--publish",action="store_true")
    parser.add_argument("--verify-only",action="store_true")
    parser.add_argument("--output",default="analysis_preview")
    args = parser.parse_args()
    if args.verify_only or args.publish:
        api = Threads(os.environ["THREADS_ACCESS_TOKEN"])
        profile = api.verify()
        if profile["username"].lower() != ACCOUNT:
            raise PublishError("Wrong account")
        store = StateStore()
        binding,_ = store.read("donssam/threads_state/account.json")
        if not binding or binding["id"] != profile["id"]:
            raise PublishError("Account binding mismatch")
        print("Account and token scopes verified: @"+ACCOUNT)
        if args.verify_only:
            return
    if not args.id or not re.fullmatch(r"[a-z0-9][a-z0-9-]{2,79}",args.id):
        raise PublishError("Provide a valid analysis ID")
    q = json.loads((ROOT / (args.id+".json")).read_text(encoding="utf-8"))
    parts = validate(q,args.id)
    images = build(q,parts,Path(args.output))
    Path(args.output).mkdir(parents=True,exist_ok=True)
    (Path(args.output)/"manifest.json").write_bytes(canonical(q))
    print("Validated",len(parts),"parts and rendered",len(images),"images")
    if not args.publish:
        return
    if q.get("approved") is not True:
        raise PublishError("Manifest has not been approved for public posting")
    urls = host_images(q,images)
    publish(api,store,q,parts,profile,urls)


if __name__ == "__main__":
    try:
        main()
    except PublishError as error:
        print("ERROR:",error,file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("ERROR: unexpected failure; review saved progress before retry",file=sys.stderr)
        sys.exit(1)
