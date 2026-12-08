import { READONLY_TEMPLATES } from '../model/schedule-rule.js';
import { REFRESH_ICON, BACK_ICON, el, makeSvg, mountShell, syncChildren } from './dom.js';
import { createGuardrails } from './guardrails.js';
import { renderTaskList } from './task-list.js';
import { renderRunCard } from './run-card.js';

export function renderMainArea(element, { ctx, state, notify, listeners, card, refreshSessions, refreshAll, closeMainArea, openTaskDialog }) {
  const doc = element.ownerDocument;
  const { shell, dispose } = mountShell(ctx, element);

  const heading = el(doc, "div", {});
  const bannersSlot = el(doc, "div", {});
  const body = el(doc, "div", { class: "sched-body" });
  shell.replaceChildren(heading, bannersSlot, body);
  const taskCards = new Map();
  const runCards = new Map();
  const guardrails = createGuardrails(doc, state, ctx, notify, refreshAll);
  const draw = () => {
    const head = el(doc, "div", { class: "sched-head" }, [
      el(doc, "div", { class: "sched-head-main" }, [
        el(doc, "div", { class: "sched-head-title-row" }, [
          el(doc, "h2", { class: "sched-title", text: "定时任务" }),
          el(doc, "span", {
            class: `sched-pill ${state.kapConnected ? "ok" : "warn"}`,
            text: state.kapConnected ? "KAP 已连接" : "KAP 未连接",
          }),
        ]),
        el(doc, "p", {
          class: "sched-subtitle",
          text: "让一件重复做的事每天或每周自己跑。",
        }),
      ]),
      el(doc, "div", { class: "sched-head-actions" }, [
        el(doc, "button", { type: "button", class: "sched-btn", onClick: () => void refreshAll() }, [
          makeSvg(doc, REFRESH_ICON, 13),
          "刷新",
        ]),
        el(doc, "button", { type: "button", class: "sched-btn primary", text: "+ 新建任务", onClick: () => openTaskDialog() }),
        el(doc, "button", {
          type: "button",
          class: "sched-btn quiet",
          "aria-label": "返回聊天",
          onClick: closeMainArea,
        }, [
          makeSvg(doc, BACK_ICON, 13),
          "返回聊天",
        ]),
      ]),
    ]);

    const tabs = el(doc, "div", { class: "sched-tabs", role: "tablist" }, [
      el(doc, "button", {
        type: "button",
        class: "sched-tab",
        role: "tab",
        "aria-selected": state.activeTab === "tasks" ? "true" : "false",
        onClick: () => { state.activeTab = "tasks"; draw(); },
      }, [
        "任务",
        el(doc, "span", { class: "sched-badge", text: String(state.tasks.length) }),
      ]),
      el(doc, "button", {
        type: "button",
        class: "sched-tab",
        role: "tab",
        "aria-selected": state.activeTab === "runs" ? "true" : "false",
        onClick: () => { state.activeTab = "runs"; draw(); },
      }, [
        "运行记录",
        state.unreadCount > 0 ? el(doc, "span", { class: "sched-badge unread", text: String(state.unreadCount) }) : null,
      ]),
    ]);

    const banners = [];
    if (!state.kapConnected) {
      banners.push(el(doc, "div", {
        class: "sched-banner warn",
        text: "官方客户端当前未连接。定时任务会在恢复连接后，按每个任务的「错过的运行」设置自动补跑一次或跳过。",
      }));
    }
    if (state.autoAttach && state.autoAttach.available !== false && !state.autoAttach.enabled) {
      banners.push(el(doc, "div", { class: "sched-banner warn", "data-ekd-autoattach-banner": "true" }, [
        el(doc, "div", { class: "sched-banner-row" }, [
          el(doc, "span", {
            text: "尚未开启「随 Kimi Code 自动接入」。Kimi Code 重启后，定时任务需要等您手动接入才会继续运行。",
          }),
          typeof ctx.ui?.openSettings === "function"
            ? el(doc, "button", {
                type: "button",
                class: "sched-btn",
                text: "前往设置开启",
                onClick: async () => {
                  try {
                    await ctx.ui.openSettings("");
                  } catch (error) {
                    state.error = error instanceof Error ? error.message : String(error);
                    notify();
                  }
                },
              })
            : null,
        ]),
      ]));
    }
    banners.push(el(doc, "div", { class: "sched-info-strip", "data-ekd-sleep-note": "true" }, [
      el(doc, "span", {
        text: "运行期间是否防止休眠，取决于官方设置里的「防止休眠」；系统通知遵循官方「通用 → 系统通知」开关（仅补发运行失败、校验失败与被跳过）。",
      }),
      typeof ctx.ui?.openSettings === "function"
        ? el(doc, "button", {
            type: "button",
            class: "sched-link-btn",
            text: "打开官方设置 →",
            onClick: async () => {
              try {
                await ctx.ui.openSettings("general");
              } catch (error) {
                state.error = error instanceof Error ? error.message : String(error);
                notify();
              }
            },
          })
        : null,
    ]));
    if (state.error) {
      banners.push(el(doc, "div", { class: "sched-banner error", role: "alert", text: state.error }));
    }

    const bodyChildren = [];
    const taskIds = new Set(state.tasks.map(task => task.id));
    for (const id of taskCards.keys()) if (!taskIds.has(id)) taskCards.delete(id);
    if (state.loading) {
      bodyChildren.push(el(doc, "div", { class: "sched-banner", text: "正在加载定时任务与运行记录…" }));
    } else if (state.activeTab === "tasks") {
      guardrails.update();
      bodyChildren.push(guardrails.node);

      if (state.tasks.length === 0) {
        bodyChildren.push(el(doc, "div", { class: "sched-empty" }, [
          el(doc, "strong", { text: "还没有定时任务" }),
          el(doc, "p", { text: "创建一个每天或按周期自动执行的任务，也可以先从只读分析模板开始，并先「立即试运行」一次。" }),
          el(doc, "div", { class: "sched-tpl-row" }, READONLY_TEMPLATES.map(tpl =>
            el(doc, "button", {
              type: "button",
              class: "sched-btn",
              text: tpl.label,
              onClick: () => openTaskDialog({ name: tpl.name, prompt: tpl.prompt, permissionMode: "manual" }),
            }),
          )),
          el(doc, "button", { type: "button", class: "sched-btn primary", text: "+ 新建定时任务", onClick: () => openTaskDialog() }),
        ]));
      } else {
        bodyChildren.push(...renderTaskList(taskCards, state.tasks, task => card(doc, task, {})));
      }
    } else {
      const filterSel = el(doc, "select", {
        class: "sched-select",
        "aria-label": "按任务筛选",
        onChange: e => { state.runFilterTaskId = e.target.value; void refreshAll(); },
      }, [
        el(doc, "option", { value: "", text: "全部任务" }),
        ...state.tasks.map(t => el(doc, "option", { value: t.id, text: t.name })),
      ]);
      filterSel.value = state.runFilterTaskId;

      const toolbar = el(doc, "div", { class: "sched-toolbar" }, [
        filterSel,
        el(doc, "label", { class: "sched-check" }, [
          el(doc, "input", {
            type: "checkbox",
            checked: Boolean(state.prefs?.autoMarkRead),
            onChange: async e => {
              try {
                await ctx.core.request("schedule.prefs", { autoMarkRead: e.target.checked });
                await refreshAll();
              } catch (error) {
                state.error = error instanceof Error ? error.message : String(error);
                notify();
              }
            },
          }),
          "完成后自动标为已读",
        ]),
        el(doc, "button", {
          type: "button",
          class: "sched-btn",
          disabled: state.unreadCount === 0,
          text: "全部标为已读",
          onClick: async () => {
            try {
              const res = await ctx.core.request("schedule.markAllRead", {});
              await refreshAll();
              if (res?.archiveError) {
                state.error = res.archiveError;
                notify();
              }
            } catch (error) {
              state.error = error instanceof Error ? error.message : String(error);
              notify();
            }
          },
        }),
      ]);
      bodyChildren.push(toolbar);
      if (state.runs.length === 0) {
        bodyChildren.push(el(doc, "div", { class: "sched-empty" }, [
          el(doc, "strong", { text: "暂无运行记录" }),
          el(doc, "p", { text: "任务到点执行或点击「立即运行一次」后，运行结果会按时间倒序出现在这里。" }),
        ]));
      } else {
        for (const run of state.runs) {
          bodyChildren.push(renderRunCard(doc, run, { ctx, state, refreshAll, notify, closeMainArea }));
        }
      }
    }

    heading.replaceChildren(head, tabs);
    bannersSlot.replaceChildren(...banners);
    syncChildren(body, bodyChildren);
  };

  listeners.add(draw);
  draw();
  void refreshSessions();
  void refreshAll();
  return () => {
    listeners.delete(draw);
    dispose();
  };
}

