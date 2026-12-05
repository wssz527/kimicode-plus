"""Synthetic business workflows for release-binary acceptance."""
import json
from pathlib import Path


def make_local_plugin(folder, plugin_id, name='Local acceptance plugin', capabilities=None, corrupt=False):
    """Write a real plugin package on disk for the local-install flow.

    The acceptance run installs this through the public endpoint, so the whole
    zip/folder validation path is exercised instead of a hardcoded builtin.
    """
    root = Path(folder) / ('acceptance-plugin-' + plugin_id.replace('.', '-'))
    root.mkdir(parents=True, exist_ok=True)
    manifest = {
        'id': plugin_id, 'name': name, 'version': '1.0.0', 'apiVersion': 1,
        'description': 'Acceptance fixture installed from a local folder.',
        'hostVersions': ['1.*'],
        'entry': {'renderer': 'renderer.js'},
        'capabilities': capabilities if capabilities is not None else ['ui:sidebar', 'storage'],
    }
    (root / 'plugin.json').write_text(json.dumps(manifest), encoding='utf-8')
    (root / 'renderer.js').write_text('export function activate(ctx) { ctx.log("info", "acceptance"); }\n', encoding='utf-8')
    (root / 'LICENSE').write_text('MIT\n', encoding='utf-8')
    if corrupt:
        (root / 'renderer.js').unlink()
    return str(root)


OFFICIAL_GUIDANCE = {
    'kimicode-plus.kct', 'kimicode-plus.monitor', 'kimicode-plus.planner', 'kimicode-plus.scheduler',
    'kimicode-plus.agent-config', 'kimicode-plus.accounts', 'kimicode-plus.cache-guard', 'kimicode-plus.model-config',
    'kimicode-plus.cockpit', 'kimicode-plus.guard', 'kimicode-plus.relay', 'kimicode-plus.ledger',
    'kimicode-plus.notifier', 'kimicode-plus.diagnostics', 'kimicode-plus.pet', 'kimicode-plus.pass',
    'kimicode-plus.profiles', 'kimicode-plus.tweaks', 'kimicode-plus.worktree', 'kimicode-plus.snippets',
}


DEFAULT_OFFICIAL = {
    'kimicode-plus.monitor', 'kimicode-plus.kct', 'kimicode-plus.model-config', 'kimicode-plus.agent-config',
}


def verify_plugins(core, results, folder):
    items = {v['id']: v for v in core.request('/plugins')['items']}
    assert items.keys() == DEFAULT_OFFICIAL, items
    for item in items.values():
        assert item['source'] == 'BUNDLED' and item['official'] and item['enabled'] and item['desired'], item
        assert item['capabilities'] == item['declaredCapabilities'], item
        assert item['defaultInstalled'] and item['category'] and item['entryHint'], item
        assert core.request('/plugins/' + item['id'] + '/token', {})['token']
    results.append('first run enables all four bundled plugins with their declared official capabilities')

    updates = core.request('/plugins/updates')
    offered = {v['pluginId'] for v in updates['items'].values()}
    assert offered == OFFICIAL_GUIDANCE - DEFAULT_OFFICIAL, offered
    for entry in updates['items'].values():
        assert entry['installed'] is False and entry['category'] and entry['entryHint'], entry
    results.append('offline official guidance offers the other 16 plugins for on-demand install')

    enabled_plugins = []
    local = 'acceptance.local'
    root = make_local_plugin(folder, local)
    # Installing requires a consent decision, so the flow is preview (no write),
    # then install with the confirmed list. A missing list is a refusal, not a
    # silent grant of everything the manifest asked for.
    preview = core.request('/plugins/preview', {'root': root})
    assert preview['id'] == local and preview['capabilities'] == ['storage', 'ui:sidebar'], preview
    core.request('/plugins/install', {'root': root}, expected=400)
    installed = core.request('/plugins/install', {'root': root, 'packageDigest': preview['packageDigest'], 'capabilities': preview['capabilities']}, expected=201)
    assert installed['id'] == local and installed['source'] == 'LOCAL'
    assert installed['capabilities'] == ['storage', 'ui:sidebar'], installed
    core.request('/plugins/' + local + '/enable', {})
    enabled_plugins.append(local)
    token = core.request('/plugins/' + local + '/action/runtime.info', {}, headers={'X-Plugin-Token': core.request('/plugins/' + local + '/token', {})['token']})['value']['id']
    assert token == local
    core.request('/plugins/' + local + '/action/config.save', {'params': {'patch': {'x': 1}}}, headers={'X-Plugin-Token': core.request('/plugins/' + local + '/token', {})['token']}, expected=403)
    core.request('/plugins/' + local + '/action/runtime.info', {}, expected=401)
    results.append('plugin identity token gates actions and an ungranted capability is refused')

    activity = core.request('/plugins/' + local + '/activity')['items']
    assert any(v['kind'] == 'ENABLE' for v in activity), activity
    results.append('system-initiated plugin actions land in the activity log')

    core.request('/plugins/' + local + '/disable', {})
    core.request('/plugins/' + local + '/uninstall', {})
    assert local not in {v['id'] for v in core.request('/plugins')['items']}
    results.append('preview, explicit capability consent, install, enable, disable and uninstall complete')

    # A narrower grant is accepted and stored as given.
    narrow_root = make_local_plugin(folder, 'acceptance.narrow', capabilities=['ui:sidebar', 'storage'])
    narrow_preview = core.request('/plugins/preview', {'root': narrow_root})
    assert narrow_preview['capabilities'] == ['storage', 'ui:sidebar'], narrow_preview
    narrow = core.request('/plugins/install', {'root': narrow_root, 'packageDigest': narrow_preview['packageDigest'], 'capabilities': ['ui:sidebar']}, expected=201)
    assert narrow['capabilities'] == ['ui:sidebar'], narrow
    # The capability the user did not confirm is not usable even though the
    # manifest declares it: enabling issues a token, but storage is still denied.
    narrow_token = core.request('/plugins/' + narrow['id'] + '/enable', {})['token']
    enabled_plugins.append(narrow['id'])
    core.request('/plugins/' + narrow['id'] + '/action/storage.set', {'key': 'k', 'value': 1}, headers={'X-Plugin-Token': narrow_token}, expected=403)
    core.request('/plugins/' + narrow['id'] + '/disable', {})
    core.request('/plugins/' + narrow['id'] + '/uninstall', {})
    results.append('a grant narrower than the manifest is stored exactly as confirmed')

    broken = make_local_plugin(folder, 'acceptance.broken', corrupt=True)
    core.request('/plugins/preview', {'root': broken}, expected=400)
    results.append('a package missing its declared entry file is refused before install')

    escaped = make_local_plugin(folder, 'acceptance.escape', capabilities=['root:everything'])
    core.request('/plugins/preview', {'root': escaped}, expected=400)
    results.append('an unknown capability is refused at install time')

    print('本次验收启用的插件:', ', '.join(enabled_plugins))
    # Leave the local plugin running: the safe-mode step below asserts that
    # turning safe mode on actually stops it, which requires it to be live.
    fresh = make_local_plugin(folder, 'acceptance.livemode')
    livemode_preview = core.request('/plugins/preview', {'root': fresh})
    core.request('/plugins/install', {'root': fresh, 'packageDigest': livemode_preview['packageDigest'], 'capabilities': livemode_preview['capabilities']}, expected=201)
    core.request('/plugins/acceptance.livemode/enable', {})
    enabled_plugins.append('acceptance.livemode')
    livemode_token = core.request('/plugins/acceptance.livemode/token', {})['token']
    return {'bundled': 'acceptance.livemode', 'token': livemode_token}


def verify_plugin_safe_mode(core, results, bundled, token):
    items = {v['id']: v for v in core.request('/plugins')['items']}
    assert items[bundled]['enabled'] is False and items[bundled]['state'] == 'BLOCKED', items[bundled]
    core.request('/plugins/' + bundled + '/enable', {}, expected=409)
    # The token issued before safe mode was switched on must no longer identify
    # the plugin. A 401 here is the proof that revocation is not cosmetic.
    core.request('/plugin-runtime/runtime.info', {'token': token}, expected=401)
    results.append('safe mode stops the running plugin, refuses activation and revokes its token')


def retired_route_404(core, path):
    try:
        core.request(path)
    except AssertionError as error:
        # core.request raises AssertionError with (path, status, data) — confirm
        # the status inside is 404 and re-raise anything else.
        payload = error.args[0] if error.args else None
        if isinstance(payload, tuple) and len(payload) >= 2 and payload[1] == 404:
            return
        raise
    raise AssertionError(f'{path} should have been retired with 404')


def verify_registry_usage(core, results):
    core.request('/models', expected=404)
    core.request('/providers', {'id': 'kimi', 'name': 'Kimi synthetic', 'protocol': 'openai', 'baseUrl': 'https://api.moonshot.cn/v1'}, expected=404)
    core.request('/models/preview', {'records': []}, expected=404)
    core.request('/model-changes', expected=404)
    # The old standalone workbench routes are retired: the ledger instance and
    # the provider tables stay (gateway and planner still write through them),
    # but their HTTP surface is gone.
    for retired in ('/gateways', '/usage', '/usage/summary', '/quotas'):
        retired_route_404(core, retired)
    results.append('standalone workbench routes (gateways, usage*, quotas) answer 404')

    core.request('/adapter', {'mode': 'UNAVAILABLE'}, method='PUT')
    core.request('/adapter', {'mode': 'AVAILABLE'}, method='PUT')
    results.append('adapter mode still toggles through its own route')
