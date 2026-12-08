# OneShot

[English](README.en.md) · [MIT 许可证](LICENSE)

OneShot 是可自部署的 AI 视频创作工作台。从一句想法、已有剧本或一组素材出发，在同一个项目里审稿、制作分镜、逐镜生成和剪辑，最后导出成片。

![OneShot 项目画布，展示参考图、产品镜头、白模预演和配音素材](docs/canvas-workspace.webp)

## 从想法到成片

1. **先定剧本。** 在「一句话成片」里输入想法或导入完整剧本。核对场次、时长和动作顺序，修改并确认后再拆分镜头。
2. **准备并复用素材。** 上传图片和视频，将已有图片用作角色、场景、道具或起始帧。把需要跨镜头使用的素材存入资产库，通过 `@` 在画布或创作助手中引用，也可固定使用某个版本。
3. **逐镜生成与审阅。** 按镜头设置关键帧、动作和对白。需要控制人物站位、道具或机位时，可以先做 3D 白模预演。生成后逐镜播放、对比版本，并重做需要修改的镜头。 [3D 白模操作指南](docs/previs.md)
4. **在时间线上完成剪辑。** 将镜头编排成可编辑的初稿，调整剪切点、字幕、标题、配音和配乐，再导出视频。

兼容的本地 H3 视频流程还可开启质量预检，先用量化模型试生成，再用完整模型生成定稿。

![OneShot 多轨时间线，展示画面、字幕、标题、配音和配乐轨道](docs/film-timeline.webp)

[完整功能与工作流](docs/features.md) · [资产库使用指南](docs/creative-memory.md) · [创作助手](docs/agent-chat.md)

## 安装与运行

### 启动 Web 工作台

在仓库根目录使用 Python 3.12 运行以下命令。

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements-web.txt
.venv/bin/python server.py
```

打开 `http://localhost:8190` 创建首个管理员。在「控制台 → 模型与服务」添加第三方服务并配置文本、看图、生图、视频、配音等能力的默认模型。图片、视频和音频节点也可从已配置的兼容模型中单独选择。使用第三方 API 时，Web 主机无需运行本地生成模型。

接入 Vidu 时，在「模型与服务」添加 **Vidu**，选择创建 API Key 的地域，填写密钥后保存。服务测试通过查询账户积分验证密钥。视频节点可选择 Vidu Q3 Pro 或 Q3 Turbo，支持文生视频、单图、首尾帧和最多 7 张参考图，分辨率可选 540p、720p 和 1080p。 [Vidu 开放平台](https://platform.vidu.cn/) · [国际平台](https://platform.vidu.com/)

登录页、控制台和画布均可切换中文和英文。语言偏好保存在当前浏览器。

### 在 Linux GPU 上部署本地模型

单独安装本地 H3 引擎和模型权重，再将 Web 服务连接到引擎。引擎负责 GPU 推理、队列和模型切换。环境依赖、权重下载和启动命令见部署指南。 [本地 GPU 部署](docs/deployment.md)

## 代码与贡献

| 入口或目录 | 职责 |
|---|---|
| `server.py`、[`oneshot/web/`](oneshot/web/) | Web 启动入口、账号、HTTP 路由和控制台 |
| [`oneshot/canvas/`](oneshot/canvas/)、[`oneshot/memory/`](oneshot/memory/) | 画布、协作和资产库 |
| [`oneshot/assistant/`](oneshot/assistant/)、[`oneshot/generation/`](oneshot/generation/) | 创作助手、提示词、素材引用与生成任务 |
| [`oneshot/providers/`](oneshot/providers/)、[`engine/`](engine/) | 模型服务适配和独立 GPU 引擎 |
| [`oneshot/editing/`](oneshot/editing/)、[`static/`](static/) | 媒体处理、成片渲染和浏览器界面 |

[代码规范与回归命令](AGENTS.md) · [验证记录](docs/verification.md)

## 许可

OneShot 的代码和文档采用 MIT 许可证。MiniMax-H3 与 H3-Image 的模型权重遵循 MiniMax H3 Community License。随仓库分发的第三方组件沿用各自的许可证。 [MIT 许可证](LICENSE) · [第三方组件](static/vendor/)
