"""Starting the local Qwen server: fall back to the CPU when the GPU has no room."""

from unittest.mock import patch
import tempfile
import unittest
from pathlib import Path

from oneshot.generation import rewriter


class FakeProcess:
    """A llama-server that either exits at once (out of VRAM) or keeps running."""

    def __init__(self, args, exits):
        self.args, self.exits, self.pid = args, exits, 4242

    def poll(self):
        return 1 if self.exits else None

    def wait(self, timeout=None):
        return 0


class FakeResponse:
    status = 200

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


class FakeHttp:
    def get(self, url, **kwargs):
        return FakeResponse()

    def post(self, url, **kwargs):
        return FakeResponse()


class LocalModelStart(unittest.IsolatedAsyncioTestCase):
    async def start(self, gpu_fits: bool, cpu_fits: bool = True):
        launched = []

        def popen(args, **kwargs):
            gpu = args[args.index("-ngl") + 1] != "0"
            launched.append("GPU" if gpu else "CPU")
            return FakeProcess(args, exits=not (gpu_fits if gpu else cpu_fits))

        llm = rewriter.LLM("http://comfy.invalid", FakeHttp)
        with tempfile.TemporaryDirectory() as root, \
                patch.object(rewriter, "ROOT", Path(root)), \
                patch.object(rewriter.subprocess, "Popen", side_effect=popen), \
                patch.object(rewriter.LLM, "comfy_idle", return_value=True), \
                patch.object(rewriter.asyncio, "sleep", return_value=None):
            try:
                await llm.start()
            except rewriter.LocalModelStartError as error:
                return llm, launched, error
        return llm, launched, None

    async def test_uses_the_gpu_when_it_fits(self):
        llm, launched, error = await self.start(gpu_fits=True)
        self.assertIsNone(error)
        self.assertEqual((launched, llm.device), (["GPU"], "GPU"))

    async def test_falls_back_to_the_cpu_when_the_gpu_has_no_room(self):
        llm, launched, error = await self.start(gpu_fits=False)
        self.assertIsNone(error)
        self.assertEqual((launched, llm.device), (["GPU", "CPU"], "CPU"))
        self.assertTrue(llm.running())

    async def test_reports_when_neither_device_starts(self):
        llm, launched, error = await self.start(gpu_fits=False, cpu_fits=False)
        self.assertEqual(launched, ["GPU", "CPU"])
        self.assertEqual(str(error), "改写模型启动失败（见 h3studio/llm.log）")
        self.assertFalse(llm.running())


if __name__ == "__main__":
    unittest.main()
