"""Control requests sent to the local generation engine."""

import asyncio

import aiohttp

from oneshot import config


async def cancel_engine_jobs(app, ids):
    if not ids:
        return
    try:
        async with app["http"].post(config.ENGINE + "/cancel", json={"ids": ids}, timeout=aiohttp.ClientTimeout(total=4)):
            pass
    except (aiohttp.ClientError, asyncio.TimeoutError):
        pass
