import type { PluginRecord, PluginUpdateItem } from "../api.js";

export interface PluginUpdateTarget {
  plugin: PluginRecord;
  update: PluginUpdateItem;
}

export interface PluginUpdateBatchFailure {
  id: string;
  name: string;
  message: string;
}

export interface PluginUpdateBatchResult {
  succeeded: PluginUpdateTarget[];
  failed: PluginUpdateBatchFailure[];
  total: number;
}

export function collectPluginUpdateTargets(
  plugins: readonly PluginRecord[],
  updates: Readonly<Record<string, PluginUpdateItem>>,
): PluginUpdateTarget[] {
  return plugins.flatMap(plugin => {
    const update = updates[plugin.id];
    return plugin.state !== "UNINSTALLED" && update?.updateAvailable && update.canApply
      ? [{ plugin, update }]
      : [];
  });
}

export async function updatePluginsSequentially(
  targets: readonly PluginUpdateTarget[],
  update: (target: PluginUpdateTarget) => Promise<void>,
  onProgress?: (completed: number, total: number, target: PluginUpdateTarget) => void,
): Promise<PluginUpdateBatchResult> {
  const succeeded: PluginUpdateTarget[] = [];
  const failed: PluginUpdateBatchFailure[] = [];
  for (const [index, target] of targets.entries()) {
    onProgress?.(index, targets.length, target);
    try {
      await update(target);
      succeeded.push(target);
    } catch (error) {
      failed.push({
        id: target.plugin.id,
        name: target.plugin.name || target.plugin.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { succeeded, failed, total: targets.length };
}
