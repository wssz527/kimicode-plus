import {
  ACTION_LABELS,
  ACTIVITY_ICON_PATH,
  CLOSE_ICON_PATH,
  CODEX_11_ROWS,
  CODEX_9_ROWS,
  EYE_ICON_PATH,
  EYE_OFF_ICON_PATH,
  HELP_ICON_PATH,
  REFRESH_ICON_PATH,
  SMILE_ICON_PATH,
  SPARKLE_ICON_PATH,
  STORAGE_KEYS,
  THUMB_CACHE_LIMIT,
  TRASH_ICON_PATH,
  UPLOAD_ICON_PATH,
  baseName,
  clamp,
  clampInt,
  formatBytes,
  isImageBlob,
} from "../model/constants.js";
import {
  BUILTIN_PETS,
  drawBuiltinPet,
  inferColsForRows,
  inferSpriteGrid,
  normalizeBuiltinVariant,
} from "../model/sprite-grid.js";
import { el, observeHostTheme, svgIcon } from "./dom.js";

const MANUAL_THUMB_BATCH = 6;

export function createRightPanelRenderer(runtime, panelCss) {
  const { ctx, state, thumbnails } = runtime;

  return function renderRightPanel(element) {
    const doc = element.ownerDocument || document;
    const host = doc.createElement("div");
    host.style.cssText = "display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;height:100%;";
    host.classList.add("ekdp-pet-panel");
    const style = doc.createElement("style");
    style.textContent = panelCss;

    const panel = doc.createElement("div");
    panel.className = "pet-panel ekdp-p-root";

    const headEl = doc.createElement("header");
    headEl.className = "pet-head";

    const bodyEl = doc.createElement("div");
    bodyEl.className = "pet-body";

    const guideSlot = doc.createElement("div");
    const noticeSlot = doc.createElement("div");
    const previewCard = doc.createElement("section");
    previewCard.className = "pet-card ekdp-p-card";
    const behaviorCard = doc.createElement("section");
    behaviorCard.className = "pet-card ekdp-p-card";
    const libraryCard = doc.createElement("section");
    libraryCard.className = "pet-card ekdp-p-card";

    const previewCanvas = doc.createElement("canvas");
    previewCanvas.className = "pet-preview-canvas";
    let panelScheme = ctx.ui?.theme?.()?.scheme === "dark" ? "dark" : "light";
    const previewEntry = { canvas: previewCanvas, size: 64, getScheme: () => panelScheme, visible: true };
    runtime.previewCanvases.add(previewEntry);

    const fileInput = el(doc, "input", {
      type: "file",
      class: "pet-hidden-input",
      multiple: true,
      accept: ".zip,.webp,.png,.gif,.jpg,.jpeg,image/webp,image/png,image/gif,image/jpeg,application/zip",
      onChange: e => {
        const files = e.target?.files;
        if (files && files.length > 0) {
          void runtime.importFiles(files);
        }
        if (e.target) e.target.value = "";
      },
    });

    bodyEl.append(guideSlot, noticeSlot, previewCard, behaviorCard, libraryCard, fileInput);
    panel.append(headEl, bodyEl);
    host.append(style, panel);
    element.replaceChildren(host);

    let lastLibraryRenderKey = "";
    const manualThumbIds = new Set();
    const batchThumbLoadedIds = new Set();

    function buildThumbCanvas(blobId, variant = "classic") {
      const c = doc.createElement("canvas");
      const dpr = Math.max(1, Math.min(2, typeof window !== "undefined" ? (window.devicePixelRatio || 1) : 1));
      c.width = Math.round(34 * dpr);
      c.height = Math.round(34 * dpr);
      c.style.width = "34px";
      c.style.height = "34px";
      const c2d = c.getContext("2d");
      if (!c2d) return c;
      if (!blobId) {
        const art = runtime.getBuiltinArtwork(variant);
        const paint = () => drawBuiltinPet(c2d, c.width, c.height, {
          action: "idle", reducedMotion: true, scheme: panelScheme, variant, artwork: art?.image,
        });
        paint();
        if (art && !art.image && art.ready) {
          void art.ready.then(() => {
            if (c.isConnected && !runtime.isDisposed() && art.image) paint();
          });
        }
      } else {
        const thumb = thumbnails.peek(blobId);
        if (thumb?.canvas) {
          c2d.imageSmoothingEnabled = true;
          c2d.drawImage(thumb.canvas, 0, 0, c.width, c.height);
        }
      }
      return c;
    }

    function renderImportReportNode() {
      const report = state.importReport;
      if (!report || !Array.isArray(report.items) || report.items.length === 0) return null;

      const summaryTitle = report.inProgress
        ? `正在导入（${report.completed} / ${report.total}）：${report.currentFile}`
        : `导入结果：成功 ${report.importedCount}，未通过 ${report.failedCount}${report.preservedPrevious && report.importedCount === 0 ? "（已保留原有形象）" : ""}`;

      return el(doc, "div", { class: "pet-import-report", role: "status" }, [
        el(doc, "div", { class: "pet-import-report-head" }, [
          el(doc, "span", { text: summaryTitle }),
          !report.inProgress
            ? el(doc, "button", {
                type: "button",
                class: "pet-btn is-xs is-ghost",
                "aria-label": "关闭导入记录",
                onClick: () => {
                  state.importReport = null;
                  draw();
                },
              }, [svgIcon(doc, CLOSE_ICON_PATH, 12)])
            : null,
        ]),
        el(doc, "div", { class: "pet-import-list" }, report.items.map(item => {
          const badgeClass = item.status === "ok"
            ? "is-success"
            : (item.status === "error" ? "is-danger" : (item.status === "importing" ? "is-accent" : ""));
          const badgeText = item.status === "ok"
            ? "已导入"
            : (item.status === "error" ? "未通过" : (item.status === "importing" ? "处理中" : "等待中"));

          return el(doc, "div", {
            class: `pet-import-row${item.status === "error" ? " is-error" : (item.status === "ok" ? " is-ok" : "")}`,
          }, [
            el(doc, "div", { class: "pet-import-row-top" }, [
              el(doc, "span", { class: "pet-import-row-name", text: item.name, title: item.name }),
              el(doc, "span", { class: `pet-badge ${badgeClass}`, text: badgeText }),
              item.status === "ok" && item.blobId
                ? el(doc, "button", {
                    type: "button",
                    class: "pet-btn is-xs is-ghost",
                    text: "立即预览",
                    onClick: () => runtime.selectBlobPet(item.blobId),
                  })
                : null,
            ]),
            item.reason ? el(doc, "div", { class: "pet-import-row-reason", text: item.reason }) : null,
            item.detail ? el(doc, "div", { class: "pet-import-row-detail", text: item.detail }) : null,
          ]);
        })),
      ]);
    }

    function draw() {
      if (runtime.isDisposed() || !panel.isConnected) return;

      const reducedMotion = runtime.isReducedMotion();
      const currentAction = runtime.getCurrentAction();
      const moodText = ACTION_LABELS[currentAction] || "待机";
      const moodBadgeClass = currentAction === "approve"
        ? "is-warn"
        : (currentAction === "error" ? "is-danger" : (currentAction === "work" ? "is-accent" : "is-success"));

      headEl.replaceChildren(
        el(doc, "div", { class: "pet-head-left" }, [
          el(doc, "span", { class: "pet-head-icon" }, [svgIcon(doc, SMILE_ICON_PATH, 15)]),
          el(doc, "h2", { class: "pet-title", text: "桌面宠物" }),
          el(doc, "span", {
            class: `pet-badge ${state.settings.visible ? moodBadgeClass : ""}`,
            text: state.settings.visible ? moodText : "已隐藏",
          }),
        ]),
        el(doc, "div", { class: "pet-head-actions" }, [
          el(doc, "button", {
            type: "button",
            class: `pet-btn is-xs ${state.settings.visible ? "" : "is-primary"}`,
            onClick: () => void runtime.updateSettings({ visible: !state.settings.visible }),
          }, [
            svgIcon(doc, state.settings.visible ? EYE_OFF_ICON_PATH : EYE_ICON_PATH, 13),
            state.settings.visible ? "隐藏" : "唤出",
          ]),
          el(doc, "button", {
            type: "button",
            class: "pet-btn is-xs is-ghost",
            text: "重置位置",
            title: "将悬浮小宠恢复到窗口右下角",
            onClick: () => runtime.resetPetPosition(),
          }),
          el(doc, "button", {
            type: "button",
            class: "pet-btn is-xs is-ghost",
            title: state.showOnboardingGuide ? "收起上手提示" : "查看上手提示",
            "aria-label": "查看上手提示",
            onClick: () => runtime.toggleOnboardingGuide(),
          }, [svgIcon(doc, HELP_ICON_PATH, 13)]),
        ]),
      );

      // First-time onboarding card + hidden recovery callout
      const guideChildren = [];
      if (state.showOnboardingGuide) {
        guideChildren.push(
          el(doc, "div", { class: "pet-guide", role: "region", "aria-label": "桌面宠物上手引导" }, [
            el(doc, "div", { class: "pet-guide-head" }, [
              el(doc, "div", {}, [
                el(doc, "div", { class: "pet-guide-title", text: "小挂件会告诉你正在跑或等你确认的会话" }),
                el(doc, "div", {
                  class: "pet-guide-desc",
                  text: "离开聊天列表也能第一时间看到待审批或异常提醒，点击小宠气泡直达对应对话；不需要时可随时隐藏。",
                }),
              ]),
              el(doc, "button", {
                type: "button",
                class: "pet-btn is-xs is-ghost",
                "aria-label": "关闭上手引导",
                onClick: () => runtime.dismissOnboarding(true),
              }, [svgIcon(doc, CLOSE_ICON_PATH, 12)]),
            ]),
            el(doc, "div", { class: "pet-guide-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pet-btn is-xs is-primary",
                text: "预览形象动作",
                onClick: () => {
                  state.panelPreviewAction = "wave";
                  state.animFrame = 0;
                  runtime.triggerTempAction("wave", "嗨～有待审批我会举牌叫你！", 2200);
                  draw();
                },
              }),
              el(doc, "button", {
                type: "button",
                class: "pet-btn is-xs",
                text: state.settings.visible ? "暂时隐藏挂件" : "立即唤出挂件",
                onClick: () => void runtime.updateSettings({ visible: !state.settings.visible }),
              }),
              el(doc, "button", {
                type: "button",
                class: "pet-btn is-xs is-ghost",
                text: "知道了",
                onClick: () => runtime.dismissOnboarding(true),
              }),
            ]),
          ]),
        );
      }
      if (!state.settings.visible) {
        guideChildren.push(
          el(doc, "div", { class: "pet-hidden-banner", role: "status" }, [
            el(doc, "span", { text: "悬浮小宠已隐藏，点右上角「唤出」或执行「显示或隐藏桌面宠物」命令可随时恢复。" }),
            el(doc, "button", {
              type: "button",
              class: "pet-btn is-xs is-primary",
              text: "唤出",
              onClick: () => void runtime.updateSettings({ visible: true }),
            }),
          ]),
        );
      }
      guideSlot.replaceChildren(...guideChildren);

      // Notice banner
      if (state.notice) {
        noticeSlot.replaceChildren(
          el(doc, "div", {
            class: `pet-notice ${state.notice.tone === "error" ? "is-error" : (state.notice.tone === "success" ? "is-success" : "")}`,
            role: state.notice.tone === "error" ? "alert" : "status",
          }, [
            el(doc, "span", { text: state.notice.text }),
            el(doc, "button", {
              type: "button",
              class: "pet-btn is-xs is-ghost",
              "aria-label": "关闭提示",
              onClick: () => runtime.setNotice("", ""),
            }, [svgIcon(doc, CLOSE_ICON_PATH, 12)]),
          ]),
        );
      } else {
        noticeSlot.replaceChildren();
      }

      // Preview & action test card
      const activeBlob = state.activeSource.type === "blob"
        ? state.blobs.find(b => b.id === state.activeSource.blobId)
        : null;
      const activeCfg = activeBlob ? runtime.getActiveSheetConfig(activeBlob.id) : null;
      const activeThumb = activeBlob ? thumbnails.peek(activeBlob.id) : null;
      const activeVariant = normalizeBuiltinVariant(state.activeSource.variant);
      const activeBuiltin = BUILTIN_PETS.find(pet => pet.id === activeVariant) || BUILTIN_PETS[0];
      const activeLabel = activeBlob
        ? (activeCfg?.name || baseName(activeBlob.name))
        : `${activeBuiltin.name} · 内置形象`;
      const activeDesc = activeBlob && activeCfg
        ? `${activeCfg.spec === "codex-11" ? "11 行扩展图包" : (activeCfg.spec === "codex-9" ? "9 行标准图包" : `自定义 ${activeCfg.rows} 行`)} · ${activeCfg.cols} 帧/行 · ${activeCfg.fps} FPS${activeThumb?.origWidth ? ` · ${activeThumb.origWidth}×${activeThumb.origHeight}` : ""}`
        : `${activeBuiltin.description} · 自动适配深浅色主题`;

      const actionKeys = activeCfg
        ? ((activeCfg.spec === "codex-11" || activeCfg.rows >= 11) ? CODEX_11_ROWS : CODEX_9_ROWS)
        : [...CODEX_9_ROWS, "sleep"];

      const activePreviewLabel = state.panelPreviewAction
        ? (ACTION_LABELS[state.panelPreviewAction] || state.panelPreviewAction)
        : "";

      previewCard.replaceChildren(
        el(doc, "div", { class: "pet-card-head" }, [
          el(doc, "h3", { class: "pet-card-title", text: "当前形象与动作预览" }),
          el(doc, "button", {
            type: "button",
            class: `pet-motion-toggle${reducedMotion ? "" : " is-smooth"}`,
            "aria-pressed": String(!reducedMotion),
            title: reducedMotion ? "当前为静态省电模式，点击开启流畅动画" : "当前为流畅动画模式，点击切换静态省电",
            onClick: () => void runtime.toggleMotionMode(),
          }, [
            el(doc, "span", { class: "pet-motion-dot", "aria-hidden": "true" }),
            reducedMotion ? "省电静态" : "流畅动画",
          ]),
        ]),
        el(doc, "div", { class: "pet-preview-row" }, [
          el(doc, "div", { class: "pet-preview-box" }, [previewCanvas]),
          el(doc, "div", { class: "pet-preview-meta" }, [
            el(doc, "div", { class: "pet-preview-name", text: activeLabel, title: activeLabel }),
            el(doc, "div", { class: "pet-sub", text: activeDesc }),
            state.activeSheetError
              ? el(doc, "div", { class: "pet-sub", style: "color:var(--ekdp-danger)", text: `已回退内置小宠：${state.activeSheetError}` })
              : null,
            el(doc, "div", { class: "pet-chip-row", style: "margin-top:2px" }, [
              el(doc, "button", {
                type: "button",
                class: "pet-btn is-xs",
                onClick: () => {
                  state.panelPreviewAction = "";
                  runtime.triggerPlayfulInteraction(false);
                },
              }, [svgIcon(doc, SPARKLE_ICON_PATH, 12), "互动一下"]),
              activeBlob
                ? el(doc, "button", {
                    type: "button",
                    class: "pet-btn is-xs is-ghost",
                    text: "切回内置小宠",
                    onClick: () => runtime.selectBuiltinPet(state.activeSource.variant),
                  })
                : null,
            ]),
          ]),
        ]),
        el(doc, "div", { class: "pet-preview-hint" }, [
          el(doc, "span", {
            text: activePreviewLabel
              ? `正在演示「${activePreviewLabel}」${state.settings.visible ? "（已同步到悬浮小宠）" : ""}`
              : "点下面任意动作立即预览（关闭面板后自动恢复实时状态）：",
          }),
        ]),
        el(doc, "div", { class: "pet-chip-row" }, [
          el(doc, "button", {
            type: "button",
            class: `pet-chip${state.panelPreviewAction === "" ? " is-active" : ""}`,
            "aria-pressed": String(state.panelPreviewAction === ""),
            text: "跟随实时",
            onClick: () => {
              state.panelPreviewAction = "";
              draw();
              runtime.notifyFloating();
              runtime.syncAnimationLoop();
            },
          }),
          ...actionKeys.map(act => el(doc, "button", {
            type: "button",
            class: `pet-chip${state.panelPreviewAction === act ? " is-active" : ""}`,
            "aria-pressed": String(state.panelPreviewAction === act),
            text: ACTION_LABELS[act] || act,
            onClick: () => {
              state.panelPreviewAction = act;
              state.animFrame = 0;
              if (act === "run-left") state.facing = -1;
              else if (act === "run-right") state.facing = 1;
              if (runtime.isReducedMotion()) {
                state.motionMode = "smooth";
                runtime.syncReducedMotionFlag();
                void runtime.saveSettingKey(STORAGE_KEYS.motionMode, "smooth");
              }
              draw();
              runtime.notifyFloating();
              runtime.syncAnimationLoop();
            },
          })),
        ]),
      );

      // Behavior & session linkage card
      const sessionBarChildren = [
        el(doc, "div", { class: "pet-session-metrics" }, [
          el(doc, "span", {
            class: `pet-badge ${state.sessions.approvals.length > 0 ? "is-warn" : ""}`,
            text: `待审批 ${state.sessions.approvals.length}`,
          }),
          el(doc, "span", {
            class: `pet-badge ${state.sessions.errors.length > 0 ? "is-danger" : ""}`,
            text: `异常 ${state.sessions.errors.length}`,
          }),
          el(doc, "span", {
            class: `pet-badge ${state.sessions.running.length > 0 ? "is-accent" : ""}`,
            text: `运行中 ${state.sessions.running.length}`,
          }),
        ]),
      ];

      if (state.settings.linkSessions && state.syncHealth.mode === "polling") {
        const sec = Math.max(1, Math.round((state.syncHealth.backoffMs || 12000) / 1000));
        sessionBarChildren.push(
          el(doc, "div", { class: "pet-sync-banner", role: "status" }, [
            el(doc, "span", {
              text: `非实时连接 · 定时同步中（约每 ${sec} 秒回读一次${state.syncHealth.reason ? `，${state.syncHealth.reason}` : ""}）`,
            }),
          ]),
        );
      }

      const approvalItems = state.sessions.approvals;
      const errorItems = state.sessions.errors;
      const runningItems = state.sessions.running;
      const totalAttention = approvalItems.length + errorItems.length;

      if (state.settings.linkSessions && totalAttention === 0 && runningItems.length === 0) {
        sessionBarChildren.push(
          el(doc, "div", {
            class: "pet-idle-hint",
            text: state.sessions.scannedCount === 0
              ? "当前暂无活跃会话，小挂件保持闲置陪伴。"
              : "所有会话当前均空闲，有运行或待确认时会自动切换表情并提示。",
          }),
        );
      }

      const sessionActionBtns = [];
      if (approvalItems.length > 0) {
        const firstApproval = approvalItems[0];
        sessionActionBtns.push(
          el(doc, "button", {
            type: "button",
            class: "pet-btn is-xs is-primary",
            text: `前往待确认：${firstApproval.sessionTitle.slice(0, 14)}`,
            onClick: () => void runtime.openSessionById(firstApproval.sessionId),
          }),
        );
      }
      if (errorItems.length > 0) {
        const firstErr = errorItems[0];
        sessionActionBtns.push(
          el(doc, "button", {
            type: "button",
            class: "pet-btn is-xs is-danger",
            text: `查看异常对话：${firstErr.sessionTitle.slice(0, 14)}`,
            onClick: () => void runtime.openSessionById(firstErr.sessionId),
          }),
        );
      }
      if (totalAttention > 1) {
        sessionActionBtns.push(
          el(doc, "button", {
            type: "button",
            class: "pet-btn is-xs",
            text: state.showAllAttention ? "收起全部" : `查看全部 ${totalAttention} 条`,
            onClick: () => {
              state.showAllAttention = !state.showAllAttention;
              draw();
            },
          }),
        );
      }
      sessionActionBtns.push(
        el(doc, "button", {
          type: "button",
          class: "pet-btn is-xs",
          title: "打开「任务总览」查看所有对话",
          onClick: () => void runtime.openCockpit(),
        }, [svgIcon(doc, ACTIVITY_ICON_PATH, 12), "打开任务总览"]),
      );
      if (state.settings.linkSessions) {
        sessionActionBtns.push(
          el(doc, "button", {
            type: "button",
            class: "pet-btn is-xs is-ghost",
            title: "立即刷新对话状态",
            onClick: () => void runtime.refreshSessionStatus({ forceViews: true }),
          }, [svgIcon(doc, REFRESH_ICON_PATH, 12), "刷新"]),
        );
      }
      sessionBarChildren.push(el(doc, "div", { class: "pet-session-actions" }, sessionActionBtns));

      if (totalAttention > 1 && state.showAllAttention) {
        const attentionRows = [
          ...approvalItems.map(item => el(doc, "button", {
            type: "button",
            class: "pet-session-row",
            title: `前往待确认对话：${item.sessionTitle}`,
            onClick: () => void runtime.openSessionById(item.sessionId),
          }, [
            el(doc, "span", { class: "pet-badge is-warn", text: "待确认" }),
            el(doc, "span", { class: "pet-session-row-title", text: item.sessionTitle }),
          ])),
          ...errorItems.map(item => el(doc, "button", {
            type: "button",
            class: "pet-session-row",
            title: `查看异常对话：${item.sessionTitle}`,
            onClick: () => void runtime.openSessionById(item.sessionId),
          }, [
            el(doc, "span", { class: "pet-badge is-danger", text: "异常" }),
            el(doc, "span", { class: "pet-session-row-title", text: item.sessionTitle }),
          ])),
        ];
        sessionBarChildren.push(el(doc, "div", { class: "pet-session-list" }, attentionRows));
      }

      const makeSwitchRow = (label, checked, onToggle) => el(doc, "div", { class: "pet-pref-row" }, [
        el(doc, "span", { text: label }),
        el(doc, "button", {
          type: "button",
          role: "switch",
          "aria-checked": String(checked),
          "aria-label": label,
          class: `pet-switch${checked ? " is-on" : ""}`,
          onClick: onToggle,
        }, [el(doc, "span", { class: "pet-switch-thumb", "aria-hidden": "true" })]),
      ]);

      const sizeChoices = [
        { value: "sm", label: "小" },
        { value: "md", label: "中" },
        { value: "lg", label: "大" },
      ];

      behaviorCard.replaceChildren(
        el(doc, "div", { class: "pet-card-head" }, [
          el(doc, "h3", { class: "pet-card-title", text: "状态联动与快捷设置" }),
          ctx.ui?.openSettings ? el(doc, "button", {
            type: "button",
            class: "pet-btn is-xs is-ghost",
            text: "更多设置",
            onClick: () => void ctx.ui.openSettings("plugins"),
          }) : null,
        ]),
        el(doc, "div", { class: "pet-session-bar" }, sessionBarChildren),
        el(doc, "div", { class: "pet-quick-prefs" }, [
          el(doc, "div", { class: "pet-pref-row" }, [
            el(doc, "span", { text: "显示尺寸" }),
            el(doc, "div", { class: "pet-seg", role: "group", "aria-label": "宠物显示尺寸" }, sizeChoices.map(opt => el(doc, "button", {
              type: "button",
              class: `pet-seg-btn${state.settings.size === opt.value ? " is-active" : ""}`,
              "aria-pressed": String(state.settings.size === opt.value),
              text: opt.label,
              onClick: () => void runtime.updateSettings({ size: opt.value }),
            }))),
          ]),
          makeSwitchRow("拖拽后自动贴边停靠", state.settings.dockToEdge, () => void runtime.updateSettings({ dockToEdge: !state.settings.dockToEdge })),
          makeSwitchRow("跟着对话状态做表情", state.settings.linkSessions, () => void runtime.updateSettings({ linkSessions: !state.settings.linkSessions })),
          makeSwitchRow("空闲时轻缓巡逻与打盹", state.settings.patrolEnabled, () => void runtime.updateSettings({ patrolEnabled: !state.settings.patrolEnabled })),
        ]),
      );

      // Sprite sheet import, quota & library card
      const quotaRatio = state.blobQuotaBytes > 0
        ? clamp((state.blobTotalBytes / state.blobQuotaBytes) * 100, 0, 100)
        : 0;
      const quotaTone = quotaRatio >= 95 ? "is-danger" : (quotaRatio >= 80 ? "is-warn" : "");

      const dropzone = el(doc, "div", {
        class: "pet-dropzone",
        role: "button",
        tabindex: "0",
        "aria-label": "选择或拖入自定义宠物图片或 ZIP 图包",
        onClick: () => {
          if (!state.importing) fileInput.click();
        },
        onKeydown: e => {
          if ((e.key === "Enter" || e.key === " ") && !state.importing) {
            e.preventDefault();
            fileInput.click();
          }
        },
        onDragover: e => {
          e.preventDefault();
          dropzone.classList.add("is-dragover");
        },
        onDragleave: () => {
          dropzone.classList.remove("is-dragover");
        },
        onDrop: e => {
          e.preventDefault();
          dropzone.classList.remove("is-dragover");
          if (!state.importing && e.dataTransfer?.files?.length) {
            void runtime.importFiles(e.dataTransfer.files);
          }
        },
      }, [
        svgIcon(doc, UPLOAD_ICON_PATH, 18),
        el(doc, "div", {
          class: "pet-dropzone-title",
          text: state.importing ? "正在导入并解析形象…" : "导入自定义形象（支持 zip / png / webp / gif / jpg）",
        }),
        el(doc, "div", {
          class: "pet-dropzone-sub",
          text: "单图 ≤ 8 MB、ZIP ≤ 16 MB 且 ≤ 64 个文件、单图 ≤ 4096×4096；失败时保留原有形象",
        }),
      ]);

      let tuningNode = null;
      const activeDims = activeThumb?.origWidth
        ? { width: activeThumb.origWidth, height: activeThumb.origHeight }
        : (activeCfg && (activeCfg.spec === "codex-9" || activeCfg.spec === "codex-11")
          ? { width: activeCfg.cols * 192, height: activeCfg.rows * 208 }
          : null);
      if (activeBlob && activeCfg) {
        const updateSheetCfg = patch => {
          const base = runtime.getActiveSheetConfig(activeBlob.id);
          const next = { ...base, ...patch };
          if ("spec" in patch || "rows" in patch) {
            next.userLockedSpec = true;
          }
          if (patch.spec === "codex-9") {
            next.rows = 9;
            if (activeDims) next.cols = inferColsForRows(activeDims.width, activeDims.height, 9);
          } else if (patch.spec === "codex-11") {
            next.rows = 11;
            if (activeDims) next.cols = inferColsForRows(activeDims.width, activeDims.height, 11);
          }
          next.rows = clampInt(next.rows, 1, 24, 9);
          next.cols = clampInt(next.cols, 1, 32, 4);
          next.fps = clampInt(next.fps, 1, 24, 8);
          runtime.setSheetConfig(activeBlob.id, next);
          void runtime.persistSheetConfigs();
          runtime.notifyPanels();
          runtime.renderAllCanvases();
        };

        tuningNode = el(doc, "div", { class: "pet-grid-form" }, [
          el(doc, "div", { class: "pet-field" }, [
            el(doc, "label", { text: "图包规格（通常自动识别，无需改动）" }),
            el(doc, "select", {
              class: "pet-select",
              value: activeCfg.spec,
              onChange: e => updateSheetCfg({ spec: e.target.value }),
            }, [
              el(doc, "option", { value: "codex-9", text: "9 行标准图包", selected: activeCfg.spec === "codex-9" }),
              el(doc, "option", { value: "codex-11", text: "11 行扩展图包", selected: activeCfg.spec === "codex-11" }),
              el(doc, "option", { value: "custom", text: "自定义行列", selected: activeCfg.spec === "custom" }),
            ]),
          ]),
          el(doc, "div", { class: "pet-field" }, [
            el(doc, "label", { text: "行数（动作行）" }),
            el(doc, "input", {
              type: "number",
              class: "pet-input",
              min: "1",
              max: "24",
              value: String(activeCfg.rows),
              onChange: e => {
                const rows = clampInt(e.target.value, 1, 24, activeCfg.rows);
                const spec = rows === 9 ? "codex-9" : (rows === 11 ? "codex-11" : "custom");
                updateSheetCfg({ spec, rows });
              },
            }),
          ]),
          el(doc, "div", { class: "pet-field" }, [
            el(doc, "label", { text: "列数（每行帧数）" }),
            el(doc, "input", {
              type: "number",
              class: "pet-input",
              min: "1",
              max: "32",
              value: String(activeCfg.cols),
              onChange: e => updateSheetCfg({ cols: clampInt(e.target.value, 1, 32, activeCfg.cols) }),
            }),
          ]),
          el(doc, "div", { class: "pet-field" }, [
            el(doc, "label", { text: "播放帧率（FPS）" }),
            el(doc, "input", {
              type: "number",
              class: "pet-input",
              min: "1",
              max: "24",
              value: String(activeCfg.fps),
              onChange: e => updateSheetCfg({ fps: clampInt(e.target.value, 1, 24, activeCfg.fps) }),
            }),
          ]),
          activeDims
            ? el(doc, "div", { style: "grid-column:1 / -1;display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:2px" }, [
                el(doc, "span", {
                  class: "pet-sub",
                  text: `原图 ${activeDims.width}×${activeDims.height} · 单帧约 ${Math.round(activeDims.width / activeCfg.cols)}×${Math.round(activeDims.height / activeCfg.rows)} px`,
                }),
                el(doc, "button", {
                  type: "button",
                  class: "pet-btn is-xs is-ghost",
                  text: "自动识别行列",
                  onClick: () => {
                    const auto = inferSpriteGrid(activeDims.width, activeDims.height);
                    updateSheetCfg({ spec: auto.spec, rows: auto.rows, cols: auto.cols, fps: auto.fps });
                  },
                }),
              ])
            : null,
        ]);
      }

      const imageBlobs = state.blobs.filter(isImageBlob);
      const neverLoadedBlobs = imageBlobs.filter(b =>
        !thumbnails.has(b.id)
        && !thumbnails.isEvicted(b.id)
        && !manualThumbIds.has(b.id)
        && !batchThumbLoadedIds.has(b.id));

      const libraryRenderKey = JSON.stringify({
        loading: state.loadingBlobs,
        importing: state.importing,
        report: state.importReport,
        total: state.blobTotalBytes,
        quota: state.blobQuotaBytes,
        active: state.activeSource,
        confirm: state.deleteConfirmId,
        scheme: panelScheme,
        visible: previewEntry.visible,
        thumbs: imageBlobs.map(b => [b.id, b.size, Boolean(thumbnails.peek(b.id)), state.sheetConfigs[b.id] || null]),
        manualThumbs: manualThumbIds.size,
      });

      const focusedEl = host.contains(doc.activeElement) ? doc.activeElement : null;
      const editingLibraryControl = Boolean(
        focusedEl
        && libraryCard.contains(focusedEl)
        && (focusedEl.tagName === "INPUT" || focusedEl.tagName === "SELECT"),
      );

      if (libraryRenderKey !== lastLibraryRenderKey && !editingLibraryControl) {
        lastLibraryRenderKey = libraryRenderKey;
        const libItems = [
          ...BUILTIN_PETS.map(builtin => {
            const isActive = state.activeSource.type === "builtin" && activeVariant === builtin.id;
            return el(doc, "div", {
              class: `pet-lib-item${isActive ? " is-active" : ""}`,
            }, [
              el(doc, "div", { class: "pet-thumb" }, [buildThumbCanvas("", builtin.id)]),
              el(doc, "div", { class: "pet-lib-info" }, [
                el(doc, "div", { class: "pet-lib-name", text: builtin.name }),
                el(doc, "div", { class: "pet-lib-meta", text: `${builtin.description} · 不占图集配额` }),
              ]),
              el(doc, "div", { class: "pet-lib-actions" }, [
                isActive
                  ? el(doc, "span", { class: "pet-badge is-accent", text: "使用中" })
                  : el(doc, "button", {
                      type: "button",
                      class: "pet-btn is-xs",
                      text: "启用",
                      onClick: () => runtime.selectBuiltinPet(builtin.id),
                    }),
              ]),
            ]);
          }),
          ...imageBlobs.map((item, idx) => {
            const isActive = state.activeSource.type === "blob" && state.activeSource.blobId === item.id;
            const cfg = runtime.getActiveSheetConfig(item.id);
            if (previewEntry.visible && (isActive || idx < THUMB_CACHE_LIMIT)) {
              thumbnails.ensureLibraryThumbnail(item.id, draw, { allowEvicted: isActive });
            }
            const thumbEntry = thumbnails.peek(item.id);
            const thumbLoaded = Boolean(thumbEntry);
            const specBadge = cfg.spec === "codex-11" ? "11 行" : (cfg.spec === "codex-9" ? "9 行" : `${cfg.rows} 行`);
            const dims = thumbEntry?.origWidth ? ` · ${thumbEntry.origWidth}×${thumbEntry.origHeight}` : "";
            const confirmingDelete = state.deleteConfirmId === item.id;

            return el(doc, "div", {
              class: `pet-lib-item${isActive ? " is-active" : ""}`,
            }, [
              el(doc, "div", { class: "pet-thumb" }, [buildThumbCanvas(item.id)]),
              el(doc, "div", { class: "pet-lib-info" }, [
                el(doc, "div", {
                  class: "pet-lib-name",
                  text: cfg.name || baseName(item.name),
                  title: item.name,
                }),
                el(doc, "div", {
                  class: "pet-lib-meta",
                  text: `${specBadge} × ${cfg.cols} 帧 · ${formatBytes(item.size)}${dims}`,
                }),
              ]),
              el(doc, "div", { class: "pet-lib-actions" }, [
                isActive
                  ? el(doc, "span", { class: "pet-badge is-accent", text: "使用中" })
                  : (!thumbLoaded
                    ? el(doc, "button", {
                        type: "button",
                        class: "pet-btn is-xs is-ghost",
                        title: "按需加载该图集缩略图",
                        text: manualThumbIds.has(item.id) ? "加载中" : "加载缩略图",
                        onClick: () => {
                          thumbnails.ensureManualThumbnail(manualThumbIds, item.id, draw);
                          draw();
                        },
                      })
                    : null),
                isActive
                  ? null
                  : el(doc, "button", {
                      type: "button",
                      class: "pet-btn is-xs",
                      text: "启用",
                      onClick: () => runtime.selectBlobPet(item.id),
                    }),
                confirmingDelete
                  ? el(doc, "button", {
                      type: "button",
                      class: "pet-btn is-xs is-danger",
                      text: "确认删",
                      onClick: () => void runtime.deleteBlobItem(item.id),
                    })
                  : el(doc, "button", {
                      type: "button",
                      class: "pet-btn is-xs is-ghost",
                      title: "删除图集",
                      "aria-label": `删除图集 ${baseName(item.name)}`,
                      onClick: () => {
                        state.deleteConfirmId = item.id;
                        draw();
                        runtime.scheduleTimeout(() => {
                          if (state.deleteConfirmId === item.id) {
                            state.deleteConfirmId = "";
                            runtime.notifyPanels();
                          }
                        }, 4000);
                      },
                    }, [svgIcon(doc, TRASH_ICON_PATH, 13)]),
              ]),
            ]);
          }),
          neverLoadedBlobs.length > 0
            ? el(doc, "div", { class: "pet-lib-item", style: "justify-content:center" }, [
                el(doc, "button", {
                  type: "button",
                  class: "pet-btn is-xs is-ghost",
                  title: `分批加载剩余 ${neverLoadedBlobs.length} 张缩略图（每批 ${MANUAL_THUMB_BATCH} 张，受加载并发限制）`,
                  text: `加载更多缩略图（剩余 ${neverLoadedBlobs.length}）`,
                  onClick: () => {
                    for (const blob of neverLoadedBlobs.splice(0, MANUAL_THUMB_BATCH)) {
                      batchThumbLoadedIds.add(blob.id);
                      thumbnails.ensureLibraryThumbnail(blob.id, draw, { allowEvicted: false });
                    }
                    draw();
                  },
                }),
              ])
            : null,
        ];

        libraryCard.replaceChildren(...[
          el(doc, "div", { class: "pet-card-head" }, [
            el(doc, "h3", { class: "pet-card-title", text: "选择宠物形象" }),
            el(doc, "button", {
              type: "button",
              class: "pet-btn is-xs is-ghost",
              disabled: state.loadingBlobs,
              title: "刷新形象列表",
              onClick: () => void runtime.refreshBlobList(),
            }, [svgIcon(doc, REFRESH_ICON_PATH, 12), state.loadingBlobs ? "读取中" : "刷新"]),
          ]),
          el(doc, "div", { class: "pet-quota" }, [
            el(doc, "div", { class: "pet-quota-top" }, [
              el(doc, "span", { text: `存储配额 ${formatBytes(state.blobTotalBytes)} / ${formatBytes(state.blobQuotaBytes)}` }),
              el(doc, "span", { text: `${state.blobs.length} / ${state.blobMaxCount} 项` }),
            ]),
            el(doc, "div", { class: "pet-quota-track" }, [
              el(doc, "div", {
                class: `pet-quota-fill ${quotaTone}`,
                style: `width:${quotaRatio.toFixed(1)}%`,
              }),
            ]),
          ]),
          dropzone,
          renderImportReportNode(),
          tuningNode,
          el(doc, "div", { class: "pet-lib-list" }, libItems),
        ].filter(Boolean));
      }

      runtime.renderAllCanvases();
    }

    previewEntry.visible = Boolean(host.isConnected && !host.closest?.("[hidden]"));
    const visibility = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => {
      const wasVisible = previewEntry.visible;
      previewEntry.visible = Boolean(entry?.isIntersecting);
      if (
        !previewEntry.visible
        && state.panelPreviewAction
        && ![...runtime.previewCanvases].some(item => item.visible && item.canvas?.isConnected !== false)
      ) {
        state.panelPreviewAction = "";
        runtime.notifyFloating();
      }
      if (!previewEntry.visible) {
        runtime.releaseInvisibleResources();
      } else if (!wasVisible) {
        draw();
      }
      runtime.syncAnimationLoop();
    }) : null;
    visibility?.observe(host);

    runtime.panelRenderers.add(draw);
    const stopTheme = observeHostTheme(ctx, host, scheme => {
      panelScheme = scheme;
      host.setAttribute("data-scheme", scheme);
      draw();
    });
    runtime.syncAnimationLoop();

    return () => {
      visibility?.disconnect();
      runtime.panelRenderers.delete(draw);
      runtime.previewCanvases.delete(previewEntry);
      if (runtime.previewCanvases.size === 0 && state.panelPreviewAction) {
        state.panelPreviewAction = "";
        runtime.notifyFloating();
      }
      stopTheme();
      host.remove();
      runtime.releaseInvisibleResources();
      runtime.syncAnimationLoop();
    };
  };
}
