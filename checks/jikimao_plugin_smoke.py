#!/usr/bin/env python3
"""Integration check: verify fielddeck-plugin-jikimao discovers, installs, and serves cleanly in Fielddeck."""
from __future__ import annotations

import argparse
import asyncio
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace

PLUGIN_REPO = Path(__file__).resolve().parents[1]


def find_core_repo(explicit: str | None = None) -> Path:
    candidates: list[Path] = []
    if explicit:
        candidates.append(Path(explicit))
    env_dir = os.environ.get('FIELDDECK_CORE_DIR')
    if env_dir:
        candidates.append(Path(env_dir))
    candidates.append(PLUGIN_REPO.parent / 'fielddeck')
    for candidate in candidates:
        if (candidate / 'server' / 'kernel.py').is_file():
            return candidate.resolve()
    raise SystemExit(
        'Fielddeck core checkout not found. Set FIELDDECK_CORE_DIR or pass --core-dir <path>.'
    )


async def run(core_repo: Path) -> None:
    sys.path.insert(0, str(core_repo / 'server'))
    sys.path.insert(0, str(core_repo))

    from aiohttp.test_utils import TestClient, TestServer
    from bridge import Gateway
    import identity
    from kernel import Kernel
    from manifest import discover_plugins

    discovered = discover_plugins(
        core_repo / 'plugins',
        core_repo / 'web' / 'plugins',
        extra_dirs=[PLUGIN_REPO],
    )
    assert 'jikimao' in discovered, f'jikimao not discovered: {sorted(discovered)}'
    manifest = discovered['jikimao']
    assert manifest.api_version == 2
    assert manifest.scope == 'client'
    assert manifest.server_entry is None
    assert manifest.client_dir == (PLUGIN_REPO / 'web').resolve()
    assert manifest.client_entry == 'index.js'

    with tempfile.TemporaryDirectory(prefix='jikimao-fd-smoke-') as tmp:
        identity.configure(Path(tmp))
        identity.create_user('tester', 'JikimaoSmoke#2026!', 'admin', initial=False)
        signed = identity.sign_in('tester', 'JikimaoSmoke#2026!')
        assert signed is not None
        session_key, _, _ = signed

        kernel = Kernel(
            SimpleNamespace(root=Path(tmp), theme_dirs=[]),
            register_transports=False,
        )
        kernel.install_all(['jikimao'], extra_dirs=[PLUGIN_REPO])
        assert 'jikimao' in kernel.plugins
        assert 'jikimao' in kernel.manifests

        app = Gateway(kernel).create_app()
        cookies = {identity.COOKIE: session_key}
        async with TestClient(TestServer(app)) as client:
            resp = await client.get('/api/bootstrap', cookies=cookies)
            assert resp.status == 200, f'/api/bootstrap failed: {resp.status}'
            boot = await resp.json()
            assert 'jikimao' in boot['plugins'], f'jikimao missing from bootstrap plugins: {boot["plugins"]}'
            meta = boot['pluginMeta']['jikimao']
            assert meta['scope'] == 'client'
            assert meta['clientEntry'] in ('./plugins/jikimao/index.js', '/plugins/jikimao/index.js'), meta

            asset_paths = [
                '/plugins/jikimao/index.js',
                '/plugins/jikimao/theme.css',
                '/plugins/jikimao/style.css',
                '/plugins/jikimao/longcat-border.js',
                '/plugins/jikimao/fluid-bg.js',
                '/plugins/jikimao/jikimao-pane.js',
                '/plugins/jikimao/assets/longcat_head.webp',
                '/plugins/jikimao/assets/longcat_mid.webp',
                '/plugins/jikimao/assets/longcat_tail.webp',
                '/plugins/jikimao/assets/corner_girl_front.webp',
                '/plugins/jikimao/assets/corner_girl_back.webp',
                '/plugins/jikimao/assets/sprites/idle.webp',
                '/plugins/jikimao/assets/sprites/xd.webp',
                '/plugins/jikimao/assets/sprites/grin.webp',
                '/plugins/jikimao/assets/sounds/boing_press.wav',
                '/plugins/jikimao/assets/sounds/combo_chime.wav',
            ]
            for path in asset_paths:
                r = await client.get(path, cookies=cookies)
                assert r.status == 200, f'Expected 200 for {path}, got {r.status}'
                body = await r.read()
                assert len(body) > 0, f'Empty asset response for {path}'

    print('ALL JIKIMAO FIELDDECK INTEGRATION CHECKS PASSED!')


def main() -> None:
    parser = argparse.ArgumentParser(description='Fielddeck integration smoke test for fielddeck-plugin-jikimao')
    parser.add_argument('--core-dir', default=None, help='Path to Fielddeck core repository')
    args = parser.parse_args()
    asyncio.run(run(find_core_repo(args.core_dir)))


if __name__ == '__main__':
    main()
