import type { NativeHost } from "../native";
import { PluginSettings } from "./PluginSettings";
import "../styles/native-settings-surface.css";

export function FallbackNotice({ label, reason }: { label: string; reason?: string }) {
  return (
    <p className="ekds-fallback-note" role="status" data-ekd-fallback-notice="true">
      <strong>官方页面结构已变，暂时显示在这里。</strong>
      <span>{reason ? `${label}：${reason}` : `当前无法定位官方「${label}」设置区，恢复后会自动回到原位置。`}</span>
    </p>
  );
}

export function PluginsSettingsSection({
  host,
  fallbackReason,
}: {
  host: NativeHost;
  fallbackReason?: string;
}) {
  return (
    <div className="ekds ekds-official-sec" data-ekd-official-content="plugins">
      {fallbackReason ? (
        <>
          <div className="ekds-sec-head">
            <h3 className="ekds-sec-title">KimiCode+ 增强插件</h3>
          </div>
          <FallbackNotice label="插件" reason={fallbackReason} />
        </>
      ) : null}
      <PluginSettings host={host} />
    </div>
  );
}
