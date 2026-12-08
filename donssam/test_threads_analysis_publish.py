import copy
import tempfile
import unittest
from pathlib import Path
from threads_analysis_publish import validate, build, publish, PublishError
from test_threads_publish import MemoryStore


def manifest():
    return {"schema_version":1,"id":"sample-analysis","account":"donssam1","approved":False,
            "parts":[{"text":"분석 예시입니다.","chart":{"kind":"bars","title":"수치 비교","subtitle":"개념 설명용",
               "rows":[{"label":"항목 A","value":"10억 달러","number":10},{"label":"항목 B","value":"5억 달러","number":5}],
               "source":"예시 수치. 실제 투자정보가 아님."},"alt_text":"항목 A 10억, B 5억 달러"},
              {"text":"두 번째 답글입니다."},{"text":"세 번째 답글입니다."}]}


class API:
    def __init__(self):
        self.containers={}
        self.posts={}
        self.calls=[]
        self.fail=False
    def post(self,path,**v):
        self.calls.append((path,v))
        if path=="me/threads":
            key="c"+str(len(self.containers))
            self.containers[key]=v
            return {"id":key}
        if self.fail:
            raise PublishError("Uncertain publication")
        key="p"+str(len(self.posts))
        p=self.containers[v["creation_id"]]
        self.posts[key]={"id":key,"text":p["text"],"media_type":p["media_type"],
                         "media_url":p.get("image_url"),"permalink":"https://www.threads.com/@donssam1/post/"+key}
        return {"id":key}
    def get(self,path,**v):
        return {"status":"FINISHED"} if path in self.containers else self.posts[path]


class Tests(unittest.TestCase):
    def test_length_duplicate_account_and_chart_validation(self):
        for mutation in (lambda q:q["parts"][0].update(text="a"*501),
                         lambda q:q["parts"][0].update(text="🙂"*251),
                         lambda q:q["parts"][1].update(text=q["parts"][0]["text"]),
                         lambda q:q.update(account="wrong"),
                         lambda q:q["parts"][0]["chart"]["rows"][0].update(number=-1)):
            q=manifest()
            mutation(q)
            with self.assertRaises(PublishError):
                validate(q,q["id"])

    def test_png_render(self):
        from PIL import Image
        q=manifest()
        with tempfile.TemporaryDirectory() as folder:
            images=build(q,validate(q,q["id"]),Path(folder))
            self.assertEqual(list(images),[0])
            with Image.open(images[0]) as img:
                self.assertEqual(img.width,1080)
                self.assertEqual(img.format,"PNG")
                self.assertGreater(img.height,500)

    def test_chain_and_rerun(self):
        q=manifest()
        api, store=API(),MemoryStore()
        profile={"id":"test","username":"donssam1"}
        urls={0:"https://example.com/chart.png"}
        publish(api,store,q,q["parts"],profile,urls)
        calls=[v for p,v in api.calls if p=="me/threads"]
        self.assertEqual(calls[0]["media_type"],"IMAGE")
        self.assertEqual(calls[0]["image_url"],urls[0])
        self.assertEqual([v["reply_to_id"] for v in calls[1:]],["p0","p1"])
        count=len(api.calls)
        publish(api,store,q,q["parts"],profile,urls)
        self.assertEqual(count,len(api.calls))
        q["parts"][1]["text"]="수정"
        with self.assertRaises(PublishError):
            publish(api,store,q,q["parts"],profile,urls)

    def test_uncertain_blocks_retry_and_persistence_failure(self):
        q=manifest()
        api,store=API(),MemoryStore()
        profile={"id":"test","username":"donssam1"}
        api.fail=True
        with self.assertRaises(PublishError):
            publish(api,store,q,q["parts"],profile,{})
        count=len(api.calls)
        api.fail=False
        with self.assertRaises(PublishError):
            publish(api,store,q,q["parts"],profile,{})
        self.assertEqual(count,len(api.calls))
        api,store=API(),MemoryStore()
        store.fail=True
        with self.assertRaises(PublishError):
            publish(api,store,q,q["parts"],profile,{})
        self.assertFalse(api.calls)

if __name__=="__main__":
    unittest.main()
