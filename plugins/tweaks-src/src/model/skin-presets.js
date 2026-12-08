import { OFFICIAL_SKIN_ID, normalizeSkin } from "./skin-schema.js";

const RETRO_QQ_CUSTOM_CSS = `
/* 复古蓝银 2009 · 经典蓝银渐变标题栏与立体聊天窗口 */
html[data-ekdp-skin-active="1"] [data-ekds-region="chat-header"] {
  background: linear-gradient(180deg, #2d82ef 0%, #1b62cb 54%, #154ea8 100%) !important;
  color: #ffffff !important;
  border-bottom: 2px solid #0e3b82 !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.38), 0 2px 6px rgba(14, 59, 130, 0.22);
}
html[data-ekdp-skin-active="1"] [data-ekds-region="chat-header"] :is(button, span, h1, h2, h3, strong, svg) {
  color: #ffffff;
}
html[data-ekdp-skin-active="1"] [data-ekds-region="chat-header"] button {
  background: rgba(255, 255, 255, 0.16);
  border-color: rgba(255, 255, 255, 0.36);
}
html[data-ekdp-skin-active="1"] [data-ekds-region="sidebar"] {
  background: linear-gradient(180deg, #e8f3ff 0%, #d4e8ff 52%, #c7e0fb 100%) !important;
  border-right: 2px solid #7fb0e5 !important;
  box-shadow: inset -1px 0 0 rgba(255, 255, 255, 0.72);
}
html[data-ekdp-skin-active="1"] [data-ekds-region="sidebar"] :is([data-session-id], .session-item, .conv-item, .sidebar-item):hover {
  background: linear-gradient(180deg, #f4faff 0%, #dceeff 100%) !important;
  border-radius: 4px;
}
html[data-ekdp-skin-active="1"] :is(.u-bub, .q-bub, [data-ekds-part="user-bubble"]) {
  background: linear-gradient(180deg, #dff1ff 0%, #bee2ff 100%) !important;
  border: 1px solid #72aee8 !important;
  border-radius: 10px 2px 10px 10px !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.84), 0 1px 3px rgba(24, 92, 168, 0.14);
}
html[data-ekdp-skin-active="1"] :is(.a-msg, [data-ekds-part="assistant-msg"]) {
  background: linear-gradient(180deg, #ffffff 0%, #f5f9ff 100%);
  border: 1px solid #9ec4ea;
  border-radius: 2px 10px 10px 10px;
  padding: 12px 16px;
  box-shadow: inset 0 1px 0 #ffffff, 0 1px 3px rgba(24, 92, 168, 0.1);
}
html[data-ekdp-skin-active="1"] :is(.composer-card, [data-ekds-region="composer"]) {
  background: linear-gradient(180deg, #ffffff 0%, #eef6ff 100%) !important;
  border: 1.5px solid #6ba4e0 !important;
  border-radius: 8px !important;
  box-shadow: inset 0 1px 2px rgba(26, 95, 196, 0.12), 0 2px 8px rgba(26, 95, 196, 0.12);
}
`.trim();

const CLAUDE_STUDIO_CUSTOM_CSS = `
/* Claude 桌面典藏 · 暖纸书卷质感与悬浮超椭圆输入框 */
html[data-ekdp-skin-active="1"] :is(.a-msg, [data-ekds-part="assistant-msg"]) {
  letter-spacing: 0.006em;
  line-height: 1.66;
}
html[data-ekdp-skin-active="1"] :is(.a-msg, [data-ekds-part="assistant-msg"]) :is(h1, h2, h3) {
  font-weight: 600;
  letter-spacing: -0.014em;
}
html[data-ekdp-skin-active="1"] :is(.composer-card, [data-ekds-region="composer"]) {
  box-shadow: 0 10px 28px -12px rgba(28, 22, 16, 0.16), 0 1px 3px rgba(28, 22, 16, 0.06);
}
html[data-ekdp-skin-active="1"] :is(.composer-card, [data-ekds-region="composer"]):focus-within {
  box-shadow: 0 12px 32px -12px rgba(196, 93, 59, 0.24), 0 0 0 1.5px var(--color-accent-bd);
}
html[data-color-scheme="dark"][data-ekdp-skin-active="1"] :is(.composer-card, [data-ekds-region="composer"]) {
  box-shadow: 0 12px 34px -12px rgba(0, 0, 0, 0.58), inset 0 1px 0 rgba(255, 248, 240, 0.07);
}
`.trim();

const CYBER_TERMINAL_CUSTOM_CSS = `
/* 霓虹终端工坊 · 等宽极客排版、锐利折角与青色辉光焦点 */
html[data-ekdp-skin-active="1"] :is(.composer-card, [data-ekds-region="composer"]) {
  box-shadow: 0 0 0 1px rgba(45, 212, 191, 0.34), 0 0 22px -6px rgba(45, 212, 191, 0.24);
}
html[data-ekdp-skin-active="1"] :is(.composer-card, [data-ekds-region="composer"]):focus-within {
  box-shadow: 0 0 0 1.5px rgba(45, 212, 191, 0.65), 0 0 28px -6px rgba(45, 212, 191, 0.38);
}
html[data-ekdp-skin-active="1"] :is(.u-bub, .q-bub, [data-ekds-part="user-bubble"]) {
  border-left: 2px solid var(--color-accent) !important;
  box-shadow: inset 0 0 0 1px rgba(45, 212, 191, 0.22);
}
html[data-ekdp-skin-active="1"] :is(pre, .code-block) {
  border-color: rgba(45, 212, 191, 0.28) !important;
  box-shadow: inset 0 1px 0 rgba(45, 212, 191, 0.14);
}
`.trim();

const RAW_BUILTIN_SKINS = [
  // ================= Tier 1: 轻量护眼 (5) =================
  {
    id: OFFICIAL_SKIN_ID,
    name: "官方原版",
    subtitle: "完全保持 Kimi Code 原生外观，不注入任何额外样式",
    author: "KimiCode+",
    tier: "simple",
    tags: ["默认", "原生"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#ffffff",
        sidebarBg: "#f9fbfc",
        surfaceCard: "#f5f5f5",
        surfaceRaised: "#ffffff",
        composerBg: "#ffffff",
        userBubbleBg: "#f5f5f5",
        text: "#1a1a1a",
        accent: "#1783ff",
      },
      dark: {
        bg: "#121212",
        sidebarBg: "#0d0d0d",
        surfaceCard: "#1f1f1f",
        surfaceRaised: "#292929",
        composerBg: "#1f1f1f",
        userBubbleBg: "#292929",
        text: "#d6d6d6",
        accent: "#1a88ff",
      },
    },
  },
  {
    id: "claude-warm",
    name: "Claude 暖纸陶橙",
    subtitle: "柔和暖白纸感与深炭暖黑，陶橙点缀，长时间阅读不刺眼",
    author: "KimiCode+",
    tier: "simple",
    tags: ["护眼", "双色"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#fbf8f3",
        sidebarBg: "#f2ede4",
        surfaceCard: "#efe9dd",
        surfaceRaised: "#fffdf9",
        composerBg: "#fffdf9",
        userBubbleBg: "#ebe2d4",
        text: "#1e1a16",
        textMuted: "#655c52",
        accent: "#c45b38",
        line: "#ddd4c5",
        codeBg: "#f3ede3",
        syntaxString: "#267346",
        syntaxKeyword: "#a03f27",
        syntaxFunction: "#1d5fa7",
        syntaxNumber: "#94580b",
      },
      dark: {
        bg: "#1a1917",
        sidebarBg: "#131210",
        surfaceCard: "#23211e",
        surfaceRaised: "#2c2925",
        composerBg: "#22201d",
        userBubbleBg: "#302b26",
        text: "#f1ede5",
        textMuted: "#aba296",
        accent: "#e0815e",
        line: "#3b3630",
        codeBg: "#201e1b",
        syntaxString: "#89c997",
        syntaxKeyword: "#f09778",
        syntaxFunction: "#8ab4f8",
        syntaxNumber: "#e7b96b",
      },
    },
  },
  {
    id: "codex-slate",
    name: "Codex 冷灰深空",
    subtitle: "干净利落的冷石板灰与清冽电蓝，代码差异与层次一目了然",
    author: "KimiCode+",
    tier: "simple",
    tags: ["极简", "双色"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#f8fafd",
        sidebarBg: "#eff3f8",
        surfaceCard: "#eaf0f7",
        surfaceRaised: "#ffffff",
        composerBg: "#ffffff",
        userBubbleBg: "#e5eefb",
        text: "#111827",
        textMuted: "#4f5e73",
        accent: "#2563eb",
        line: "#d4dde9",
        codeBg: "#f0f4fa",
        syntaxKeyword: "#7c3aed",
        syntaxString: "#15803d",
        syntaxFunction: "#1d4ed8",
        syntaxNumber: "#b45309",
        diffAdd: "#15803d",
        diffDel: "#c83232",
      },
      dark: {
        bg: "#0e131b",
        sidebarBg: "#090d13",
        surfaceCard: "#161d28",
        surfaceRaised: "#1e2736",
        composerBg: "#141b25",
        userBubbleBg: "#202b3d",
        text: "#e8eff8",
        textMuted: "#95a5bb",
        accent: "#5294ff",
        line: "#283446",
        codeBg: "#131923",
        syntaxKeyword: "#c084fc",
        syntaxString: "#4ade80",
        syntaxFunction: "#60a5fa",
        syntaxNumber: "#fbbf24",
        diffAdd: "#3fb950",
        diffDel: "#f85149",
      },
    },
  },
  {
    id: "nord-mist",
    name: "北欧极光雾蓝",
    subtitle: "低饱和雪雾蓝灰与静谧极夜色，长时间写代码更放松",
    author: "KimiCode+",
    tier: "simple",
    tags: ["护眼", "低疲劳"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#f3f6fb",
        sidebarBg: "#e7eef6",
        surfaceCard: "#e2ebf4",
        surfaceRaised: "#fbfdff",
        composerBg: "#fbfdff",
        userBubbleBg: "#dce6f2",
        text: "#222b38",
        textMuted: "#516177",
        accent: "#3570a3",
        line: "#cbd8e6",
        codeBg: "#e9eff6",
        syntaxKeyword: "#6d4c91",
        syntaxString: "#2b7556",
        syntaxFunction: "#2b6ca3",
        syntaxNumber: "#9a6020",
      },
      dark: {
        bg: "#232934",
        sidebarBg: "#1c212b",
        surfaceCard: "#2d3442",
        surfaceRaised: "#394253",
        composerBg: "#2a313e",
        userBubbleBg: "#384356",
        text: "#eef1f6",
        textMuted: "#b0bacb",
        accent: "#7bc0dc",
        line: "#434e62",
        codeBg: "#29303d",
        syntaxKeyword: "#b99ee6",
        syntaxString: "#a3be8c",
        syntaxFunction: "#88c0d0",
        syntaxNumber: "#ebcb8b",
      },
    },
  },
  {
    id: "rose-pine",
    name: "玫瑰松林",
    subtitle: "晨光象牙白与丝绒夜梅紫，柔和克制的文艺阅读氛围",
    author: "KimiCode+",
    tier: "simple",
    tags: ["文艺", "双色"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#faf4ed",
        sidebarBg: "#f2e8dc",
        surfaceCard: "#eee3d5",
        surfaceRaised: "#fffaf3",
        composerBg: "#fffaf3",
        userBubbleBg: "#eeddd3",
        text: "#332c45",
        textMuted: "#6a607a",
        accent: "#b24c64",
        line: "#ded1c5",
        codeBg: "#f3ebe0",
        syntaxKeyword: "#7a4c8f",
        syntaxString: "#256780",
        syntaxFunction: "#9e4860",
        syntaxNumber: "#9e5c1e",
      },
      dark: {
        bg: "#181623",
        sidebarBg: "#12101b",
        surfaceCard: "#201d2f",
        surfaceRaised: "#28243c",
        composerBg: "#211e31",
        userBubbleBg: "#2f2946",
        text: "#e5e3f6",
        textMuted: "#a49ec0",
        accent: "#eb949b",
        line: "#3b3655",
        codeBg: "#1d1a2b",
        syntaxKeyword: "#c4a7e7",
        syntaxString: "#9ccfd8",
        syntaxFunction: "#f2b8bc",
        syntaxNumber: "#f6c177",
      },
    },
  },

  // ================= Tier 2: 氛围高定 (5) =================
  {
    id: "dream-glass",
    name: "幻梦弥散玻璃",
    subtitle: "流体极光背景搭配通透侧栏、护眼阅读底板与轻盈星尘",
    author: "KimiCode+",
    tier: "showcase",
    tags: ["通透", "极光", "轻星尘"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#f3f7fd",
        sidebarBg: "#ebf1fb",
        surfaceCard: "#e5eefb",
        surfaceRaised: "#ffffff",
        composerBg: "#ffffff",
        userBubbleBg: "#e0ecff",
        text: "#142034",
        textMuted: "#4e5f78",
        accent: "#2d74ec",
        line: "#c9d7ef",
        codeBg: "#edf3fc",
        syntaxKeyword: "#7c3aed",
        syntaxString: "#15803d",
        syntaxFunction: "#1d5fd6",
        syntaxNumber: "#b45309",
      },
      dark: {
        bg: "#0a1120",
        sidebarBg: "#080e1b",
        surfaceCard: "#121c32",
        surfaceRaised: "#1b2845",
        composerBg: "#111b30",
        userBubbleBg: "#1d2f52",
        text: "#edf3ff",
        textMuted: "#98accb",
        accent: "#64a8ff",
        line: "#273a5c",
        codeBg: "#101a2e",
        syntaxKeyword: "#c084fc",
        syntaxString: "#4ade80",
        syntaxFunction: "#7dd3fc",
        syntaxNumber: "#fbbf24",
      },
    },
    typography: {
      uiFont: "humanist",
      transcriptFont: "humanist",
      codeFont: "jetbrains",
    },
    geometry: {
      radiusScale: "soft",
      composerStyle: "floating",
      bubbleStyle: "pill",
      borderWeight: "hairline",
    },
    material: {
      surfaceStyle: "glass",
      sidebarOpacity: 80,
      panelOpacity: 86,
      composerOpacity: 88,
      readingPlate: true,
      readingPlateOpacity: 88,
      glassBlurPx: 14,
      homeExpressive: true,
    },
    wallpaper: {
      mode: "procedural",
      procedural: "aurora-glass",
      opacity: 92,
      blurPx: 0,
      dimOpacity: 16,
      vignette: 16,
    },
    ambient: {
      effect: "stardust",
      intensity: 38,
    },
  },
  {
    id: "claude-studio",
    name: "Claude 桌面典藏",
    subtitle: "暖纸书卷背景配优雅衬线正文与悬浮圆润输入框，沉浸阅读首选",
    author: "KimiCode+",
    tier: "showcase",
    tags: ["衬线阅读", "书卷质感"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#f7f3eb",
        sidebarBg: "#eee8dc",
        surfaceCard: "#ebe3d5",
        surfaceRaised: "#fdfbf7",
        composerBg: "#fdfbf7",
        userBubbleBg: "#e9dfd0",
        text: "#1c1814",
        textMuted: "#655b4f",
        accent: "#c05836",
        line: "#d8cebe",
        codeBg: "#f1ebe0",
        syntaxString: "#256e44",
        syntaxKeyword: "#9d3e26",
        syntaxFunction: "#1f5897",
        syntaxNumber: "#8e540c",
      },
      dark: {
        bg: "#181715",
        sidebarBg: "#12110f",
        surfaceCard: "#22201d",
        surfaceRaised: "#2c2925",
        composerBg: "#22201d",
        userBubbleBg: "#2f2a24",
        text: "#f3efe7",
        textMuted: "#aea497",
        accent: "#e2825e",
        line: "#3c3730",
        codeBg: "#1e1c19",
        syntaxString: "#89c997",
        syntaxKeyword: "#f09677",
        syntaxFunction: "#8ab4f8",
        syntaxNumber: "#e7b96b",
      },
    },
    typography: {
      uiFont: "humanist",
      transcriptFont: "serif",
      codeFont: "jetbrains",
    },
    geometry: {
      radiusScale: "superellipse",
      composerStyle: "floating",
      bubbleStyle: "outlined",
      borderWeight: "hairline",
    },
    material: {
      surfaceStyle: "paper",
      sidebarOpacity: 96,
      panelOpacity: 96,
      composerOpacity: 98,
      readingPlate: false,
      readingPlateOpacity: 94,
      glassBlurPx: 0,
      homeExpressive: true,
    },
    wallpaper: {
      mode: "procedural",
      procedural: "warm-paper",
      opacity: 90,
      blurPx: 0,
      dimOpacity: 6,
      vignette: 12,
    },
    customCss: CLAUDE_STUDIO_CUSTOM_CSS,
  },
  {
    id: "codex-anime-stage",
    name: "樱落绘境 · 壁纸舞台",
    subtitle: "樱色暮光画卷搭配柔雾飘樱与对话护眼底板，也可拖图换成自选壁纸",
    author: "KimiCode+",
    tier: "showcase",
    tags: ["壁纸舞台", "飘樱"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#fdf5f8",
        sidebarBg: "#f8ecf0",
        surfaceCard: "#f4e5eb",
        surfaceRaised: "#fffafc",
        composerBg: "#fffafc",
        userBubbleBg: "#f5dde7",
        text: "#281b24",
        textMuted: "#6c5363",
        accent: "#cb466b",
        line: "#e6cbd6",
        codeBg: "#f9eef2",
        syntaxKeyword: "#8b3d88",
        syntaxString: "#257054",
        syntaxFunction: "#b84066",
        syntaxNumber: "#9e5a1d",
      },
      dark: {
        bg: "#16111d",
        sidebarBg: "#100c17",
        surfaceCard: "#21192c",
        surfaceRaised: "#2c213a",
        composerBg: "#1f1729",
        userBubbleBg: "#332444",
        text: "#f6ecf5",
        textMuted: "#b9a2bc",
        accent: "#f2789f",
        line: "#423156",
        codeBg: "#1b1425",
        syntaxKeyword: "#d8a0ff",
        syntaxString: "#8bd5a4",
        syntaxFunction: "#f694b4",
        syntaxNumber: "#f5c27b",
      },
    },
    typography: {
      uiFont: "humanist",
      transcriptFont: "default",
      codeFont: "jetbrains",
    },
    geometry: {
      radiusScale: "soft",
      composerStyle: "pill",
      bubbleStyle: "pill",
      borderWeight: "hairline",
    },
    material: {
      surfaceStyle: "glass",
      sidebarOpacity: 84,
      panelOpacity: 88,
      composerOpacity: 90,
      readingPlate: true,
      readingPlateOpacity: 90,
      glassBlurPx: 12,
      homeExpressive: true,
    },
    wallpaper: {
      mode: "procedural",
      procedural: "sakura-dusk",
      opacity: 94,
      blurPx: 0,
      dimOpacity: 18,
      vignette: 20,
    },
    ambient: {
      effect: "sakura",
      intensity: 44,
    },
  },
  {
    id: "retro-qq-2009",
    name: "复古蓝银 2009",
    subtitle: "经典蓝银渐变标题栏、立体聊天气泡与清脆复古提示音",
    author: "KimiCode+",
    tier: "showcase",
    tags: ["复古经典", "提示音"],
    builtin: true,
    appearance: "light",
    palette: {
      light: {
        bg: "#edf5fd",
        sidebarBg: "#d8eaff",
        surfaceCard: "#e3effc",
        surfaceRaised: "#ffffff",
        composerBg: "#ffffff",
        userBubbleBg: "#cde7ff",
        text: "#11253e",
        textMuted: "#3c5a80",
        accent: "#196bd1",
        line: "#8cb7e4",
        codeBg: "#e8f2fe",
        syntaxKeyword: "#0d4fa8",
        syntaxString: "#156f42",
        syntaxFunction: "#195ec2",
        syntaxNumber: "#94520c",
      },
    },
    typography: {
      uiFont: "default",
      transcriptFont: "default",
      codeFont: "mono",
    },
    geometry: {
      radiusScale: "sharp",
      composerStyle: "retro",
      bubbleStyle: "retro",
      borderWeight: "retro",
    },
    material: {
      surfaceStyle: "retro",
      sidebarOpacity: 96,
      panelOpacity: 98,
      composerOpacity: 100,
      readingPlate: false,
      readingPlateOpacity: 94,
      glassBlurPx: 0,
      homeExpressive: true,
    },
    wallpaper: {
      mode: "procedural",
      procedural: "retro-blue",
      opacity: 85,
      blurPx: 0,
      dimOpacity: 0,
      vignette: 0,
    },
    sound: {
      preset: "retro-qq",
      enabled: true,
      volume: 42,
      onStart: true,
      onComplete: true,
      onApproval: true,
      onError: true,
    },
    customCss: RETRO_QQ_CUSTOM_CSS,
  },
  {
    id: "cyber-terminal",
    name: "霓虹终端工坊",
    subtitle: "等宽极客排版、锐利折角、荧光青描边与克制复古扫描线",
    author: "KimiCode+",
    tier: "showcase",
    tags: ["极客终端", "扫描线"],
    builtin: true,
    appearance: "dark",
    palette: {
      dark: {
        bg: "#090f14",
        sidebarBg: "#060b0f",
        surfaceCard: "#101921",
        surfaceRaised: "#16232e",
        composerBg: "#0e1720",
        userBubbleBg: "#132631",
        text: "#dcf5f1",
        textMuted: "#80b0ab",
        accent: "#14b8a6",
        line: "#203d43",
        codeBg: "#0c141b",
        syntaxKeyword: "#f472b6",
        syntaxString: "#34d399",
        syntaxFunction: "#38bdf8",
        syntaxNumber: "#fbbf24",
      },
    },
    typography: {
      uiFont: "mono",
      transcriptFont: "mono",
      codeFont: "jetbrains",
    },
    geometry: {
      radiusScale: "sharp",
      composerStyle: "terminal",
      bubbleStyle: "terminal",
      borderWeight: "crisp",
    },
    material: {
      surfaceStyle: "neon",
      sidebarOpacity: 90,
      panelOpacity: 92,
      composerOpacity: 94,
      readingPlate: true,
      readingPlateOpacity: 90,
      glassBlurPx: 0,
      homeExpressive: true,
    },
    wallpaper: {
      mode: "procedural",
      procedural: "cyber-grid",
      opacity: 88,
      blurPx: 0,
      dimOpacity: 20,
      vignette: 28,
    },
    ambient: {
      effect: "scanlines",
      intensity: 34,
    },
    customCss: CYBER_TERMINAL_CUSTOM_CSS,
  },
];

export const BUILTIN_SKINS = Object.freeze(RAW_BUILTIN_SKINS.map((item) => Object.freeze(normalizeSkin(item))));
export const BUILTIN_SKIN_MAP = new Map(BUILTIN_SKINS.map((skin) => [skin.id, skin]));

export const SIMPLE_SKIN_PRESETS = Object.freeze(BUILTIN_SKINS.filter((skin) => skin.tier === "simple"));
export const SHOWCASE_SKIN_PRESETS = Object.freeze(BUILTIN_SKINS.filter((skin) => skin.tier === "showcase"));

export function findSkinById(skinId, customSkins = []) {
  const id = String(skinId || OFFICIAL_SKIN_ID);
  if (BUILTIN_SKIN_MAP.has(id)) return BUILTIN_SKIN_MAP.get(id);
  for (const skin of Array.isArray(customSkins) ? customSkins : []) {
    if (skin?.id === id) return skin;
  }
  return BUILTIN_SKIN_MAP.get(OFFICIAL_SKIN_ID);
}
