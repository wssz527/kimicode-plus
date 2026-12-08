import petCssText from "../styles/pet.css";
import {
  BLOB_IMPORT_ZIP_MAX_BYTES,
  BLOB_IMPORT_ZIP_MAX_FILES,
  BLOB_MAX_COUNT,
  BLOB_MAX_FILE_BYTES,
  BLOB_MAX_PLUGIN_BYTES,
  COCKPIT_COMMAND_OPEN,
  CODEX_11_ROWS,
  CODEX_9_ROWS,
  CODEX_ACTIVE_FRAMES,
  CODEX_STANDARD_COLS,
  CODEX_TILE_RATIO_MAX,
  CODEX_TILE_RATIO_MIN,
  COMMAND_OPEN,
  COMMAND_TOGGLE,
  DECODE_BUDGET,
  IMPORT_BUDGET,
  PET_SIZES,
  PLUGIN_ID,
  SMILE_ICON_PATH,
  errorText,
  normalizeSettings,
} from "../model/constants.js";
import {
  BUILTIN_PETS,
  createGridConfigCache,
  detectStandardCodexLayout,
  drawBuiltinPet,
  drawSpriteFrame,
  inferSpriteGrid,
  normalizeBuiltinAction,
  normalizeBuiltinVariant,
  normalizeLegacySheetSpec,
  parseMetaJson,
  resolveActionFrameCount,
  resolveActionRow,
} from "../model/sprite-grid.js";
import { extractSessionApprovals } from "../model/approvals.js";
import { classifyPetSession, classifySessionSummary } from "../model/session.js";
import { inspectZipArchiveBudget, validateImportFile } from "../services/blob.js";
import { createDecodeBudgetTracker, createSheetDecoder } from "../services/decode.js";
import { createDragController } from "../state/drag.js";
import { createPetRuntime } from "../state/runtime.js";
import { splitPetStyles } from "../ui/dom.js";
import { createFloatingPetRenderer } from "../ui/floating.js";
import { createRightPanelRenderer } from "../ui/panel.js";

export {
  PLUGIN_ID,
  COMMAND_OPEN,
  COMMAND_TOGGLE,
  COCKPIT_COMMAND_OPEN,
  BLOB_MAX_FILE_BYTES,
  BLOB_MAX_PLUGIN_BYTES,
  BLOB_MAX_COUNT,
  BLOB_IMPORT_ZIP_MAX_BYTES,
  BLOB_IMPORT_ZIP_MAX_FILES,
  IMPORT_BUDGET,
  DECODE_BUDGET,
  PET_SIZES,
  CODEX_9_ROWS,
  CODEX_11_ROWS,
  CODEX_ACTIVE_FRAMES,
  CODEX_STANDARD_COLS,
  CODEX_TILE_RATIO_MIN,
  CODEX_TILE_RATIO_MAX,
  normalizeSettings,
  parseMetaJson,
  detectStandardCodexLayout,
  inferSpriteGrid,
  normalizeLegacySheetSpec,
  resolveActionRow,
  resolveActionFrameCount,
  normalizeBuiltinAction,
  BUILTIN_PETS,
  normalizeBuiltinVariant,
  drawBuiltinPet,
  drawSpriteFrame,
  classifyPetSession,
  classifySessionSummary,
  extractSessionApprovals,
  validateImportFile,
  inspectZipArchiveBudget,
  createDecodeBudgetTracker,
  createSheetDecoder,
  createGridConfigCache,
  createDragController,
};

const { floatingCss, panelCss } = splitPetStyles(petCssText);

export async function activate(ctx) {
  const runtime = createPetRuntime(ctx);
  runtime.initMediaAndWindowListeners();

  await runtime.loadPersistedState();
  if (runtime.isDisposed()) return { status: "disposed", dispose() {} };

  const renderRightPanel = createRightPanelRenderer(runtime, panelCss);
  const renderFloatingPet = createFloatingPetRenderer(runtime, floatingCss);

  if (ctx?.rightPanel?.mount) {
    const panelHandle = ctx.rightPanel.mount({
      title: "桌面宠物",
      render: renderRightPanel,
    });
    runtime.setPanelHandle(panelHandle);
    if (ctx?.plugin?.surface === "popout") {
      panelHandle.open?.();
    } else if (ctx?.entry?.add) {
      runtime.subscriptions.push(
        ctx.entry.add({
          id: "pet-panel",
          title: "桌面宠物",
          icon: SMILE_ICON_PATH,
          open: () => {
            runtime.getPanelHandle()?.open?.();
            void runtime.refreshBlobList();
            if (runtime.state.settings.linkSessions) {
              void runtime.refreshSessionStatus();
            }
          },
        }),
      );
    }
  }

  if (ctx?.ui?.mount && ctx?.plugin?.surface !== "popout") {
    const floatingHandle = ctx.ui.mount("floating", renderFloatingPet);
    runtime.setFloatingHandle(floatingHandle);
  }

  if (ctx?.commands?.register) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开桌面宠物图集与设置",
        run: () => {
          const panelHandle = runtime.getPanelHandle();
          panelHandle?.open?.();
          void runtime.refreshBlobList();
          if (runtime.state.settings.linkSessions) {
            void runtime.refreshSessionStatus();
          }
          return { opened: Boolean(panelHandle) };
        },
      });
      runtime.registeredCommands.push(COMMAND_OPEN);
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(cause)}`);
    }

    try {
      await ctx.commands.register(COMMAND_TOGGLE, {
        title: "显示或隐藏桌面宠物",
        run: async () => {
          const nextVisible = !runtime.state.settings.visible;
          await runtime.updateSettings({ visible: nextVisible });
          return { visible: nextVisible };
        },
      });
      runtime.registeredCommands.push(COMMAND_TOGGLE);
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_TOGGLE} 失败：${errorText(cause)}`);
    }
  }

  runtime.startGlobalVisibilityWiring();
  ctx?.onDispose?.(runtime.dispose);

  return { status: "active", dispose: runtime.dispose };
}
