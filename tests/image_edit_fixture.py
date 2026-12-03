"""Isolated image editor HTTP app with temporary media, database and canvas storage."""

import asyncio
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import aiohttp
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from PIL import Image, ImageDraw

import server
from oneshot import config
from oneshot.canvas import routes as canvas_routes
from oneshot.editing import image_editor as editor
from oneshot.generation import jobs as generation_jobs
from oneshot.memory import legacy_routes


class ImageEditFixture(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.patchers = [patch.object(server.db, "DB_PATH", self.root / "memory.db"), patch.object(server.db, "_conn", None), patch.object(legacy_routes, "LIBRARY", self.root / "library.json"), patch.object(config, "COMFY_DIR", self.root), patch.object(generation_jobs, "EDIT_JOBS", self.root / "jobs"),
                         patch.object(config, "DATA_DIR", self.root / "data"), patch.object(canvas_routes, "BOARDS", self.root / "boards"),
                         patch.object(server.db, "task_start"), patch.object(server.db, "task_update"), patch.object(generation_jobs, "record")]
        for p in self.patchers:
            p.start()
        server.JOBS.clear()
        self.source = editor.save(self.root, Image.new("RGBA", (256, 192), (80, 120, 140, 255)), kind="input")["ref"]
        mask = Image.new("L", (256, 192))
        ImageDraw.Draw(mask).rectangle((50, 50, 100, 100), fill=255)
        self.mask = editor.save(self.root, mask, kind="input")["ref"]

        @web.middleware
        async def user(req, handler):
            req["user"] = {"id": int(req.headers.get("X-Test-Uid", "7")),
                           "role": req.headers.get("X-Test-Role", "admin")}
            return await handler(req)

        app = web.Application(middlewares=[user, server.media_input_guard])
        self.http = aiohttp.ClientSession()
        app["creative_memory"] = server.creative_memory.Store(server)
        app["http"] = self.http
        app["llm"] = SimpleNamespace(running=lambda: False, available=lambda: False)
        app.add_routes(server.routes)
        self.client = TestClient(TestServer(app))
        await self.client.start_server()

    async def asyncTearDown(self):
        for task in asyncio.all_tasks():
            if task.get_coro().__name__ == "follow_engine":
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass
        await self.client.close()
        await self.http.close()
        server.db.conn().close()
        for p in reversed(self.patchers):
            p.stop()
        server.JOBS.clear()
        self.tmp.cleanup()

    def payload(self):
        return {"ref": self.source, "mask": self.mask, "mode": "region", "prompt": "改为绿色", "feather": 0}
