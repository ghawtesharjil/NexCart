import os
from pathlib import Path
import subprocess
import sys
import unittest


_LIFECYCLE_CHECK = r"""
import asyncio
import json
import signal
import threading
from urllib.request import urlopen
from unittest.mock import patch

from uvicorn import Config, Server

import app.main as main


application = main.app.app
request_started = threading.Event()
finish_request = threading.Event()


@application.get("/__test__/shutdown")
def active_request():
    request_started.set()
    if not finish_request.wait(timeout=10):
        raise TimeoutError("test request was not released")
    return {"completed": True}


def fetch(url):
    with urlopen(url, timeout=10) as response:
        return response.status, response.read()


async def wait_until(predicate):
    loop = asyncio.get_running_loop()
    deadline = loop.time() + 10
    while not predicate():
        if loop.time() >= deadline:
            raise TimeoutError("server did not reach the expected state")
        await asyncio.sleep(0.01)


async def check():
    config = Config(
        main.app,
        host="127.0.0.1",
        port=0,
        lifespan="on",
        log_level="info",
        timeout_graceful_shutdown=5,
    )
    server = Server(config)
    thread = threading.Thread(target=server.run, daemon=True)

    with patch.object(main.engine, "dispose", wraps=main.engine.dispose) as dispose:
        thread.start()
        await wait_until(lambda: server.started)
        port = server.servers[0].sockets[0].getsockname()[1]
        status, body = await asyncio.to_thread(
            fetch,
            f"http://127.0.0.1:{port}/health",
        )
        assert status == 200 and b'"Healthy"' in body

        request = asyncio.create_task(
            asyncio.to_thread(fetch, f"http://127.0.0.1:{port}/__test__/shutdown")
        )
        await asyncio.to_thread(request_started.wait, 5)
        assert request_started.is_set()

        server.handle_exit(signal.SIGINT, None)
        await asyncio.sleep(0.2)
        assert thread.is_alive(), "shutdown did not wait for the active request"

        finish_request.set()
        status, body = await request
        assert status == 200 and json.loads(body) == {"completed": True}
        await asyncio.to_thread(thread.join, 10)
        assert not thread.is_alive(), "server did not finish graceful shutdown"
        assert dispose.call_count == 1, "engine was not disposed exactly once"

    entered = asyncio.Event()

    async def hold_lifespan():
        async with application.router.lifespan_context(application):
            entered.set()
            await asyncio.Event().wait()

    with patch.object(main.engine, "dispose", wraps=main.engine.dispose) as dispose:
        task = asyncio.create_task(hold_lifespan())
        await entered.wait()
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
        else:
            raise AssertionError("lifespan swallowed cancellation")
        assert dispose.call_count == 1, "cancellation skipped engine disposal"

    with patch.object(main.engine, "dispose", side_effect=RuntimeError("dispose failed")):
        try:
            async with application.router.lifespan_context(application):
                pass
        except RuntimeError as error:
            assert str(error) == "dispose failed"
        else:
            raise AssertionError("lifespan swallowed an engine disposal failure")


asyncio.run(check())
"""


class ShutdownLifecycleTests(unittest.TestCase):
    def test_uvicorn_graceful_shutdown_and_lifespan_cleanup(self):
        backend_dir = Path(__file__).resolve().parents[1]
        environment = os.environ.copy()
        environment["DATABASE_URL"] = "sqlite:///?check_same_thread=false"
        environment["CORS_ALLOWED_ORIGINS"] = "http://localhost:3000"

        result = subprocess.run(
            [sys.executable, "-c", _LIFECYCLE_CHECK],
            cwd=backend_dir,
            env=environment,
            capture_output=True,
            text=True,
            timeout=30,
        )

        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Application startup complete.", result.stderr)
        self.assertIn("Application shutdown complete.", result.stderr)
        self.assertNotIn("Exception in ASGI application", result.stderr)
        self.assertNotIn("Exception in 'lifespan' protocol", result.stderr)


if __name__ == "__main__":
    unittest.main()
