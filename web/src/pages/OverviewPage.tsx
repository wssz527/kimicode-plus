import { useMemo } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import { Icon } from "../components/Icon";
import {
  ActionButton,
  Badge,
  EmptyState,
  PageHeader,
  Panel,
  SkeletonRows,
  StateBadge,
  Unknown,
} from "../components/ui";
import { PageError } from "../AppShell";
import { useResource } from "../lib/useResource";
import {
  fmtDuration,
  fmtNumber,
  stateLabel,
  stateTone,
  truncate,
} from "../lib/format";
import { navigate } from "../routes";
import type { Gateway, QuotaSnapshot } from "../api";

type QuotaRow = { id: string; label: string; value: string; source: string; observedAt: string | null };

function toQuotaRows(quotas: QuotaSnapshot[], gateways: Gateway[]): QuotaRow[] {
  return [
    ...quotas.map((quota) => ({
      id: `quota-${quota.id}`,
      label: quota.providerId || quota.scope || quota.ledger,
      value: quota.remaining ?? "UNKNOWN",
      source: quota.source,
      observedAt: quota.observedAt,
    })),
    ...gateways.map((gateway) => ({
      id: `gateway-${gateway.id}`,
      label: gateway.name,
      value: typeof gateway.balance === "number" ? `${gateway.balance} ${gateway.currency ?? ""}`.trim() : "UNKNOWN",
      source: gateway.note,
      observedAt: gateway.checkedAt,
    })),
  ];
}

export function OverviewPage() {
  const { health, healthError, refreshHealth } = useAuth();
  const usage = useResource("overview/usage", () => api.usage.summary());
  const plugins = useResource("overview/plugins", () => api.plugins.list());
  const quotas = useResource("overview/quotas", () => api.usage.quotas());
  const gateways = useResource("overview/gateways", () => api.gateways());

  const visibleModules = useMemo(
    () => (health?.modules ?? []).filter((module) => module.id !== "bridge"),
    [health?.modules],
  );
  const pluginItems = plugins.data?.items ?? [];
  const enabledPlugins = pluginItems.filter((plugin) => plugin.state === "ENABLED").length;
  const enabledModules = health ? visibleModules.filter((module) => module.state === "READY").length : null;
  const summary = usage.data;

  const quotaRows = useMemo(
    () => toQuotaRows(quotas.data?.items ?? [], gateways.data?.items ?? []),
    [quotas.data, gateways.data],
  );

  return (
    <div className="page overview">
      <PageHeader
        title="诊断工作台"
        description="查看本地核心状态、用量汇总、增强插件与模块健康。所有数值都来自本地增强服务；未知值保持 UNKNOWN。"
        meta={
          <>
            <span>核心 {health ? `v${health.version}` : "读取中"}</span>
            <span>运行 {health?.uptimeMs !== undefined ? fmtDuration(health.uptimeMs) : "UNKNOWN"}</span>
            <span>
              安全模式 {health ? (health.safeMode ? "开启" : "关闭") : "UNKNOWN"}
            </span>
          </>
        }
        actions={
          <>
            <ActionButton variant="primary" icon="settings" onClick={() => navigate("/settings")}>
              核心设置
            </ActionButton>
            <ActionButton
              icon="refresh"
              onClick={() => {
                refreshHealth();
                usage.reload();
                plugins.reload();
                quotas.reload();
                gateways.reload();
              }}
            >
              刷新读数
            </ActionButton>
          </>
        }
      />

      {healthError ? <PageError error={new Error(healthError)} /> : null}

      <section className="overview-ledger" aria-label="核心读数">
        <div className="reading-strip">
          <div className="reading">
            <span className="reading-label">模块就绪</span>
            <span className="reading-value num">
              {enabledModules === null ? "UNKNOWN" : `${enabledModules}/${visibleModules.length}`}
            </span>
            <span className="reading-note">核心活跃模块</span>
          </div>
          <div className="reading">
            <span className="reading-label">用量请求</span>
            <span className="reading-value num">
              {usage.loading ? "…" : fmtNumber(summary?.requests ?? null)}
            </span>
            <span className="reading-note">
              {summary?.knownRequests !== undefined && summary?.knownRequests !== null
                ? `${fmtNumber(summary.knownRequests)} 条计数完整`
                : "计数完整性 UNKNOWN"}
            </span>
          </div>
          <div className="reading">
            <span className="reading-label">已启用插件</span>
            <span className="reading-value num">
              {plugins.loading ? "…" : `${enabledPlugins}/${plugins.data?.total ?? 0}`}
            </span>
            <span className="reading-note">本地受信增强插件</span>
          </div>
          <div className="reading">
            <span className="reading-label">额度快照</span>
            <span className="reading-value num">
              {quotas.loading || gateways.loading ? "…" : fmtNumber(quotaRows.length)}
            </span>
            <span className="reading-note">订阅与网关只读记录</span>
          </div>
        </div>

        <div className="overview-flow">
          <Panel
            title="增强插件"
            aside={
              <button type="button" className="link-btn link-btn-dark" onClick={() => navigate("/plugins")}>
                管理插件
              </button>
            }
          >
            {plugins.loading ? (
              <SkeletonRows rows={4} cols={3} />
            ) : plugins.error ? (
              <PageError error={plugins.error} />
            ) : pluginItems.length === 0 ? (
              <EmptyState
                title="还没有增强插件"
                icon="plugins"
                action={
                  <ActionButton icon="plugins" onClick={() => navigate("/plugins")}>
                    打开插件管理
                  </ActionButton>
                }
              >
                本地受信增强插件按清单申请能力；停用全部插件后核心仍完整可用。
              </EmptyState>
            ) : (
              <ol className="ledger-list">
                {pluginItems.slice(0, 6).map((plugin) => (
                  <li key={plugin.id} className="ledger-row">
                    <div className="ledger-main">
                      <div className="ledger-line">
                        <StateBadge
                          state={plugin.state}
                          tone={stateTone(plugin.state)}
                          label={stateLabel(plugin.state)}
                        />
                        <span className="ledger-goal">{plugin.name}</span>
                        {plugin.version ? <span className="ledger-direction num">v{plugin.version}</span> : null}
                      </div>
                      <div className="ledger-sub num">
                        <span>{plugin.id}</span>
                        {plugin.description ? <span>{truncate(plugin.description, 60)}</span> : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          <div className="flow-note">
            <Icon name="info" size={16} />
            <p>
              独立工作台仅用于本地核心诊断与管理；所有读数直接来自本地增强服务，未知值保持 UNKNOWN。
            </p>
          </div>
        </div>

        <aside className="overview-rail" aria-label="模块与适配器">
          <Panel title="核心与适配器">
            <div className="rail-block">
              <div className="rail-row">
                <span>服务状态</span>
                {health ? (
                  <StateBadge state={health.status} tone="success" label={`${health.status} · v${health.version}`} />
                ) : (
                  <Unknown />
                )}
              </div>
              <div className="rail-row">
                <span>Mock 适配器</span>
                <StateBadge
                  state={health?.adapter?.mode ?? "UNKNOWN"}
                  tone={stateTone(health?.adapter?.mode)}
                  label={stateLabel(health?.adapter?.mode)}
                />
              </div>
              <div className="rail-row">
                <span>压缩</span>
                <span className="rail-value">
                  {health?.compaction === "DISABLED_UNVERIFIED" ? "禁用 · 未验证" : (health?.compaction ?? "UNKNOWN")}
                </span>
              </div>
              <div className="rail-row">
                <span>凭据</span>
                <span className="rail-value">
                  {health?.credentials === "MEMORY_MOCK_ONLY" ? "仅内存 Mock" : (health?.credentials ?? "UNKNOWN")}
                </span>
              </div>
            </div>
          </Panel>

          <Panel title="模块" aside={<span className="num">{visibleModules.length}</span>}>
            {visibleModules.length ? (
              <ul className="module-list">
                {visibleModules.map((module) => (
                  <li key={module.id}>
                    <span className="module-name num">{module.id}</span>
                    <StateBadge state={module.state} tone={stateTone(module.state)} label={stateLabel(module.state)} />
                    {module.message ? <span className="module-message">{module.message}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <SkeletonRows rows={3} cols={2} />
            )}
          </Panel>

          <Panel title="额度与网关" aside={<Badge tone="warn">只读</Badge>}>
            {quotas.loading || gateways.loading ? (
              <SkeletonRows rows={3} cols={3} />
            ) : quotaRows.length === 0 ? (
              <EmptyState compact title="没有可读的余额快照" icon="database">
                订阅与网关余额分开记录；未提供时保持 UNKNOWN，不显示为 0。
              </EmptyState>
            ) : (
              <ul className="quota-list">
                {quotaRows.slice(0, 4).map((row) => (
                  <li key={row.id} title={row.source}>
                    <span>{row.label}</span>
                    <span className="num">{row.value}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </aside>
      </section>
    </div>
  );
}
