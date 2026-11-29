# 逐镜质检与成片回归

「一句话成片」的「成片前逐镜质检」会核对生成结果。画面检查从当前视频版本取样，并参考该版本提交时的关键帧。对白检查用语音转写比较实录和分镜台词。有实际取样证据时，结果显示对应时间。未能判断或缺少服务的镜头需要人工检查。

有问题的镜头可以修改重拍说明后单独生成新版，原版本仍可播放比较。选「送这一镜到剪辑台」会更新剪辑台里对应的片段。当前裁剪点能容纳新版时，保留字幕、声音轨道和其他片段。新素材太短时会提示检查剪辑点。

剪辑台「保存到项目」将当前画布的一份私有草稿存到服务器。同一账号换浏览器后，可从画布「镜头 → 打开项目草稿」继续。并行修改冲突时，界面会保留浏览器草稿。创作助手可直接修改已保存草稿的音轨。回到剪辑台重新打开项目草稿预览结果，多轨时间线可以撤销刚打开的版本变更。

## 固定配对实测

四个用例保存在 `scripts/shot_review_benchmark.py`。

| 用例 | 检查 |
| --- | --- |
| `gallery` 画市 | 仅两人，女子抱画出门一次，无路人 |
| `fetch` 草坪 | 只有一只狗和一个球，球离手后落地，狗在球离手后追 |
| `cats` 餐桌 | 三只猫保持身份和位置，核对猫妈的台词 |
| `penguin` 海战 | 同一条木船，动作按顺序发生，核对指挥官台词 |

每个用例固定起始图、分镜、模型、种子、时长和分辨率。生成原始版本及改进版本，每对只改变一个待验证因素。填写两条成品在 OneShot 里的素材引用以及各自实际使用的关键帧。记录生成耗时和重拍次数。人工审片后可补上 `truth`，取值为 `passed`、`needs_work` 或 `unclear`。

在仓库外保存输入清单。以下引用为格式示例，运行前换成自己的素材。

```json
{
  "pairs": [
    {
      "case": "fetch",
      "seed": 8273,
      "baseline": {
        "ref": "output:h3studio/fetch-before.mp4",
        "frames": [{"ref": "input:h3studio/fetch-first.png", "time": 0}],
        "generation_seconds": 48,
        "retries": 0,
        "truth": "needs_work"
      },
      "candidate": {
        "ref": "output:h3studio/fetch-after.mp4",
        "frames": [{"ref": "input:h3studio/fetch-first.png", "time": 0}],
        "generation_seconds": 53,
        "retries": 1,
        "truth": "passed"
      }
    }
  ]
}
```

把测试账号已登录的 Cookie 请求头值保存到权限为 `0600` 的私有文件中。运行评估时使用测试实例地址。

```sh
python scripts/shot_review_benchmark.py /tmp/oneshot-pairs.json \
  --base-url http://127.0.0.1:8190 \
  --cookie-file /tmp/oneshot-test-cookie \
  --output /tmp/oneshot-shot-review-report.json
```

报告逐条保留模型评分、证据和耗时，并汇总通过、失败、待确认、接口错误、与人工判定一致的比例及平均重拍次数。复评已有素材时，生成耗时由清单提供。历史素材的非配对复检只用于检查评估链路。

如需重新生成，在命令后加 `--generate`，并把每个版本的 `ref` 换成 `generation`：

- `node` 填测试画布中已保存的视频节点 ID。
- `key` 填此版本的独立提交编号。继续等待时沿用原编号，重新实验时使用新编号。
- `payload` 填 OneShot 视频生成请求，包含 `board`、`kind: "video"`、模型、提示词和固定素材。评估器使用该对的 `seed`，每个版本生成一条视频。
- `frames` 仍记录对应版本用于核对的实际关键帧。运行器会等待任务、记录生成耗时、正式重拍次数和 INT8 样片数，再评估输出。
