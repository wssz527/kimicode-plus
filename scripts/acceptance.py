#!/usr/bin/env python3
"""Run isolated acceptance against the actual Go executable."""
import argparse
import http.client
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
from scenarios import verify_plugin_safe_mode, verify_plugins, verify_registry_usage

OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

def core_environment(folder=None):
    env = os.environ.copy()
    env['EKD_DISABLE_OS_KEYCHAIN'] = '1'
    env['EKD_DISABLE_AUTO_UPDATE_CHECK'] = '1'
    if folder is not None:
        root = Path(folder).resolve()
        home = root / 'kimi-home'
        (home / 'server' / 'instances').mkdir(parents=True, exist_ok=True)
        user_home = root / 'user-home'
        user_home.mkdir(exist_ok=True)
        env['KIMI_CODE_HOME'] = str(home)
        env['HOME'] = str(user_home)
        env['USERPROFILE'] = str(user_home)
    return env


def core_command(binary, folder):
    root = Path(folder).resolve()
    return [str(binary), '--data-dir', str(root), '--kimi-home', str(root / 'kimi-home'),
            '--host-profile', str(root / 'host-profile')]


class Core:
    def __init__(self, binary, folder):
        self.folder = Path(folder)
        self.connection = None
        self.stderr_path = self.folder / 'core.stderr.log'
        self.process = None
        try:
            with self.stderr_path.open('wb') as stderr:
                self.process = subprocess.Popen(core_command(binary, folder),
                                                stdout=subprocess.DEVNULL, stderr=stderr, env=core_environment(folder))
            runtime = self.folder / 'runtime.json'
            deadline = time.monotonic() + 15
            last_read_error = None
            while True:
                if self.process.poll() is not None:
                    raise AssertionError('core exited before readiness')
                try:
                    data = json.loads(runtime.read_text(encoding='utf-8'))
                    if data.get('pid') == self.process.pid:
                        break
                except (FileNotFoundError, PermissionError, json.JSONDecodeError) as error:
                    last_read_error = error
                if time.monotonic() > deadline:
                    raise AssertionError('core readiness timeout') from last_read_error
                time.sleep(.01)
            self.base, self.token = data['url'], data['pairingToken']
            address = urllib.parse.urlsplit(self.base)
            self.connection = http.client.HTTPConnection(address.hostname, address.port, timeout=15)
        except BaseException as error:
            if self.process is None:
                raise
            try:
                diagnostics = self.diagnostics() if isinstance(error, Exception) else None
            finally:
                self.stop(hard=True)
            if diagnostics is None:
                raise
            raise AssertionError(f'{error}\n{diagnostics}') from error

    def diagnostics(self):
        status = self.process.poll()
        with self.stderr_path.open('rb') as stderr:
            stderr.seek(max(0, os.fstat(stderr.fileno()).st_size - 4096))
            output = stderr.read(4096).decode('utf-8', errors='replace').strip()
        return f'core pid={self.process.pid} exit={status}\ncore stderr: {output or "(empty)"}'

    def request(self, path, body=None, method=None, token=True, headers=None, expected=200):
        values = {'Content-Type': 'application/json'}
        if token:
            values['Authorization'] = 'Bearer ' + self.token
        values.update(headers or {})
        method = method or ('GET' if body is None else 'POST')
        payload = None if body is None else json.dumps(body).encode('utf-8')
        try:
            self.connection.request(method, '/enhance/v1' + path, body=payload, headers=values)
            with self.connection.getresponse() as response:
                data = json.loads(response.read())
        except (OSError, http.client.HTTPException, json.JSONDecodeError) as error:
            raise AssertionError(f'{method} {path}: {error}\n{self.diagnostics()}') from error
        assert response.status == expected, (path, response.status, data)
        return data

    def stop(self, hard=False):
        report_timeout = not hard and sys.exc_info()[0] is None
        try:
            if self.process.poll() is None:
                if hard:
                    self.process.kill()
                elif os.name == 'nt':
                    self.process.terminate()
                else:
                    self.process.send_signal(signal.SIGTERM)
            try:
                self.process.wait(timeout=15)
            except subprocess.TimeoutExpired as error:
                self.process.kill()
                self.process.wait()
                if report_timeout:
                    raise AssertionError("core did not exit cleanly before timeout") from error
        finally:
            if self.connection is not None:
                self.connection.close()

def remove_tree_with_retry(path):
    for attempt in range(15):
        try:
            shutil.rmtree(path)
            return
        except FileNotFoundError:
            return
        except OSError:
            if attempt == 14:
                shutil.rmtree(path, ignore_errors=True)
                return
            time.sleep(0.2)

def run(binary):
    Path('work').mkdir(exist_ok=True)
    results = []
    folder = tempfile.mkdtemp(prefix='acceptance-', dir='work')
    try:
        core = Core(binary, folder)
        try:
            health = core.request('/health')
            assert health['status'] == 'OK'
            assert all(v['state'] == 'READY' for v in health['modules']), health
            # The v0.2.14 supervisor red line: every one of these 11 module ids
            # must stay READY or the updater rolls the upgrade back.
            ready = {v['id']: v['state'] for v in health['modules']}
            for module_id in ('registry', 'usage', 'bridge', 'plugins', 'browser-store', 'workspace',
                              'gateway', 'chat', 'native-host', 'planner', 'scheduler'):
                assert ready.get(module_id) == 'READY', (module_id, ready)
            results.append('core independent readiness with all 11 upgrade red-line modules READY')
            core.request('/tasks', expected=404)
            core.request('/web-targets', expected=404)
            results.append('retired task-bridge routes answer 404')
            with OPENER.open(core.base + '/', timeout=10) as response:
                html = response.read().decode()
                assert '核心状态' in html and '<script type="module"' not in html, html
                assert "frame-ancestors 'none'" in response.headers['Content-Security-Policy']
            results.append('minimal core status page and browser security headers')
            core.request('/health', token=False, expected=401)
            core.request('/health', headers={'Origin': 'https://foreign.example'}, expected=403)
            core.request('/health', headers={'Host': 'foreign.example'}, expected=403)
            pair = core.request('/pair', {'pairingToken': core.token, 'permissions': ['models:read']}, token=False)
            core.request('/gateways', headers={'Authorization': 'Bearer ' + pair['sessionToken']}, expected=404)
            results.append('pairing / Host / Origin enforcement and retired workbench routes answer 404')
            second = subprocess.run(core_command(binary, folder), capture_output=True, text=True,
                                    encoding='utf-8', errors='replace',
                                    timeout=10, env=core_environment(folder))
            second_output = second.stderr + second.stdout
            assert second.returncode != 0, second_output
            assert 'already owns this data directory' in second_output, second_output
            results.append('second process cannot acquire owned data directory')
            sources = core.request('/chat/sources')['items']
            assert sources[0]['id'] == 'kimi'
            thread = core.request('/chat/threads', {'title': 'Acceptance mock chat', 'sourceId': 'custom-model', 'model': 'synthetic'}, expected=201)
            message_path = '/chat/threads/' + thread['id'] + '/messages'
            for _ in range(2):
                messages = core.request(message_path, {'text': 'Selected synthetic discussion'}, headers={'Idempotency-Key': 'acceptance-chat'})
            assert len(messages['messages']) == 2
            results.append('independent lightweight Mock chat and durable message idempotency')
            verify_registry_usage(core, results)
            plugins = verify_plugins(core, results, folder)
            settings = core.request('/settings')
            settings['safeMode'] = True
            core.request('/settings', settings, method='PUT')
            core.request('/settings', settings, method='PUT', expected=409)
            assert core.request('/health')['safeMode'] is True
            verify_plugin_safe_mode(core, results, plugins['bundled'], plugins['token'])
            results.append('settings CAS and safe mode stop plugins and prevent activation')
            core.stop()
            core = Core(binary, folder)
            assert core.request('/health')['safeMode'] is True
            assert len(core.request('/chat/threads/' + thread['id'])['messages']) == 2
            results.append('SQLite chat and safe mode recover after restart')
            settings = core.request('/settings')
            settings['safeMode'] = False
            core.request('/settings', settings, method='PUT')
            assert core.request('/plugins/' + plugins['bundled'] + '/enable', {})['state'] == 'ENABLED'
            results.append('leaving safe mode permits a fresh plugin activation')
            previous_token = core.token
            core.stop(hard=True)
            core = Core(binary, folder)
            assert core.token != previous_token
            assert core.request('/tasks/' + 'retired' + '/reconcile', {}, expected=404)
            assert core.request('/health')['safeMode'] is False
            results.append('hard process termination releases ownership, recovers history and rotates pairing credentials')
            health = core.request('/health')
            # With the native host attached the compaction pipeline runs on the
            # native scheduler; the old policy-only label only applies to a bare
            # core without the official client connected.
            assert health['compaction'] == 'NATIVE_SCHEDULER_WITH_RECEIPTS', health['compaction']
            assert core.request('/workspace/compaction')['nativeConnected'] is False
            results.append('compaction runs on the native scheduler and workspace policies persist')
        finally:
            core.stop()
    finally:
        remove_tree_with_retry(folder)
    for text in results:
        print('PASS ' + text)
    print(json.dumps({'passed': len(results), 'failed': 0, 'binary': binary.name}, ensure_ascii=False))

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    parser = argparse.ArgumentParser()
    parser.add_argument('--binary', required=True)
    args = parser.parse_args()
    run(Path(args.binary).resolve())
