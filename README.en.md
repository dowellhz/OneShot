# OneShot

[简体中文](README.md) · [MIT License](LICENSE)

OneShot is a self-hosted AI video production workspace. Start with an idea, an existing script, or a set of assets. Review the script, storyboard and generate individual shots, then edit and export the film in the same project.

![OneShot project canvas with a reference image, a product shot, a 3D blockout, and a voiceover asset](docs/canvas-workspace.webp)

## From idea to film

1. **Review the script.** In Idea to Film, enter an idea or import a complete script. Review scenes, timing, and the order of actions before turning the script into shots.
2. **Prepare and reuse assets.** Upload images and videos. Use existing images for characters, locations, props, or opening frames. Save reusable assets to the library, insert them with `@` on the canvas or in the creative assistant, and pin a specific version when needed.
3. **Generate and review each shot.** Set keyframes, action, and dialogue per shot. Use an optional 3D blockout to plan actor positions, props, and camera placement. Play back shots, compare versions, and regenerate the ones that need work. [3D blockout guide (Chinese)](docs/previs.md)
4. **Finish on the timeline.** Assemble an editable draft, adjust cuts, subtitles, titles, voiceover, and music, then export the video.

Compatible local H3 workflows can also run a quality precheck with quantized previews before rendering the final shot with the full model.

![OneShot multitrack timeline with picture, subtitle, title, voiceover, and music tracks](docs/film-timeline.webp)

[Full feature and workflow guide](docs/features.en.md) · [Asset library (Chinese)](docs/creative-memory.md) · [Creative assistant (Chinese)](docs/agent-chat.md)

## Installation and setup

### Start the web workspace

Run these commands from the repository root with Python 3.12.

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements-web.txt
.venv/bin/python server.py
```

Open `http://localhost:8190` and create the first administrator. Go to **Console → Models and services** to connect third-party services and set the default models for text, vision, image, video, and voiceover. Image, video, and audio nodes can also select from compatible configured models. A web host using third-party APIs can run without local generation models.

To connect Vidu, add **Vidu** in **Models and services**, select the region where you created your API key, and save the key. The service test verifies the key by checking the account balance. Video nodes can use Vidu Q3 Pro or Q3 Turbo with text, one image, first and last frames, or up to seven reference images, at 540p, 720p, or 1080p. [Vidu international platform](https://platform.vidu.com/) · [China platform](https://platform.vidu.cn/)

Switch between Chinese and English on the sign-in page, in the console, or on the canvas. The preference is saved in the current browser.

### Deploy local models on a Linux GPU

Install the local H3 engine and model weights separately, then connect the web service to the engine. The engine handles GPU inference, queueing, and model switching. See the deployment guide for dependencies, model weights, and launch commands. [Local GPU deployment](docs/deployment.en.md)

## Code and contributing

| Entry point or directory | Responsibility |
|---|---|
| `server.py`, [`oneshot/web/`](oneshot/web/) | Web startup, accounts, HTTP routing, and the console |
| [`oneshot/canvas/`](oneshot/canvas/), [`oneshot/memory/`](oneshot/memory/) | Canvas, collaboration, and the asset library |
| [`oneshot/assistant/`](oneshot/assistant/), [`oneshot/generation/`](oneshot/generation/) | Creative assistant, prompts, asset references, and generation jobs |
| [`oneshot/providers/`](oneshot/providers/), [`engine/`](engine/) | Model service adapters and the standalone GPU engine |
| [`oneshot/editing/`](oneshot/editing/), [`static/`](static/) | Media processing, film rendering, and the browser interface |

[Code guidelines and regression commands](docs/agents.en.md) · [Verification records](docs/verification.en.md)

## License

OneShot code and documentation use the MIT License. MiniMax-H3 and H3-Image weights are subject to the MiniMax H3 Community License. Third-party components distributed with the repository retain their own licenses. [MIT License](LICENSE) · [Third-party components](static/vendor/)
