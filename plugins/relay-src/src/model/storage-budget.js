import { SOURCE_TRUNCATION } from "./handoff-package.js";
import { deepClone, truncateText, utf8Length } from "./text.js";

export const STORAGE_BUDGET = 28_000;
export const MAX_HISTORY_RUNS = 20;
export const MAX_CUSTOM_TEMPLATES = 20;
export const jsonByteLength = value => utf8Length(JSON.stringify(value));

export function assertStorageBudget(value) {
  const bytes = jsonByteLength(value);
  if (bytes > STORAGE_BUDGET) throw new Error(`单条记录需要 ${bytes} 字节，超过 ${STORAGE_BUDGET} 字节存储预算`);
}

function fitStringToJsonBytes(original, maxJsonBytes, marker = SOURCE_TRUNCATION) {
  if (typeof original !== "string" || !original || jsonByteLength(original) <= maxJsonBytes) return original;
  const fallback = marker.trimStart();
  if (jsonByteLength(fallback) > maxJsonBytes) return "";
  let start = 0;
  let end = original.length;
  while (start < end) {
    const mid = Math.ceil((start + end) / 2);
    const prefix = original.slice(0, mid).replace(/[\uD800-\uDBFF]$/, "");
    const candidate = prefix ? prefix + marker : fallback;
    if (jsonByteLength(candidate) <= maxJsonBytes) start = mid;
    else end = mid - 1;
  }
  const finalPrefix = start > 0 ? original.slice(0, start).replace(/[\uD800-\uDBFF]$/, "") : "";
  return finalPrefix ? finalPrefix + marker : fallback;
}

function fitTextFields(record, fields, marker = SOURCE_TRUNCATION, { strict = true } = {}) {
  const fallback = marker.trimStart();
  const fallbackJsonBytes = jsonByteLength(fallback);
  for (const field of fields) {
    if (jsonByteLength(record) <= STORAGE_BUDGET) break;
    const original = record[field];
    if (typeof original !== "string" || !original) continue;
    if (jsonByteLength(original) <= fallbackJsonBytes) continue;
    record[field] = fallback;
    if (jsonByteLength(record) > STORAGE_BUDGET) continue;
    let start = 0;
    let end = original.length;
    while (start < end) {
      const mid = Math.ceil((start + end) / 2);
      const prefix = original.slice(0, mid).replace(/[\uD800-\uDBFF]$/, "");
      record[field] = prefix ? prefix + marker : fallback;
      if (jsonByteLength(record) <= STORAGE_BUDGET) start = mid;
      else end = mid - 1;
    }
    const finalPrefix = start > 0 ? original.slice(0, start).replace(/[\uD800-\uDBFF]$/, "") : "";
    record[field] = finalPrefix ? finalPrefix + marker : fallback;
  }
  if (strict) assertStorageBudget(record);
  return record;
}

function shrinkHandoffPackage(detail) {
  const pkg = detail.handoffPackage;
  if (!pkg || typeof pkg !== "object" || jsonByteLength(detail) <= STORAGE_BUDGET) return;
  const stringFields = ["conclusions", "files", "verification", "risks", "source", "summary", "goal", "truncation"];
  const arrayFields = ["conclusions", "changes", "verifications", "risks"];
  for (const limit of [1200, 320, 120, 48]) {
    if (jsonByteLength(detail) <= STORAGE_BUDGET) return;
    for (const key of stringFields) {
      if (typeof pkg[key] === "string" && pkg[key].length > limit && jsonByteLength(detail) > STORAGE_BUDGET) {
        pkg[key] = truncateText(pkg[key], limit);
      }
    }
    for (const key of arrayFields) {
      if (Array.isArray(pkg[key]) && pkg[key].length > 3 && jsonByteLength(detail) > STORAGE_BUDGET) {
        pkg[key] = pkg[key].slice(0, 3).map(item => truncateText(item, limit));
      }
    }
  }
  if (jsonByteLength(detail) > STORAGE_BUDGET) {
    for (const key of stringFields) {
      if (typeof pkg[key] === "string" && jsonByteLength(detail) > STORAGE_BUDGET) pkg[key] = "";
    }
    for (const key of arrayFields) {
      if (Array.isArray(pkg[key]) && jsonByteLength(detail) > STORAGE_BUDGET) pkg[key] = [];
    }
  }
  if (jsonByteLength(detail) > STORAGE_BUDGET) {
    detail.handoffPackage = null;
  }
}

export function compactRunForIndex(run) {
  return {
    id: run.id, templateId: run.templateId || "", templateName: truncateText(run.templateName || "未命名接力链", 80),
    goal: truncateText(run.goal, 180), cwd: truncateText(run.cwd, 140), status: run.status,
    startedAt: run.startedAt || "", endedAt: run.endedAt || "", durationMs: run.durationMs || 0,
    stageCount: run.stages.length, completedCount: run.stages.filter(stage => stage.status === "completed").length,
  };
}

function fitNestedTextField(record, container, key, marker = SOURCE_TRUNCATION) {
  if (!container || typeof container !== "object" || typeof container[key] !== "string" || !container[key]) return;
  if (jsonByteLength(record) <= STORAGE_BUDGET) return;
  const original = container[key];
  const fallback = marker.trimStart();
  if (jsonByteLength(original) <= jsonByteLength(fallback)) {
    container[key] = "";
    return;
  }
  container[key] = fallback;
  if (jsonByteLength(record) > STORAGE_BUDGET) {
    container[key] = "";
    return;
  }
  let start = 0;
  let end = original.length;
  while (start < end) {
    const mid = Math.ceil((start + end) / 2);
    const prefix = original.slice(0, mid).replace(/[\uD800-\uDBFF]$/, "");
    container[key] = prefix ? prefix + marker : fallback;
    if (jsonByteLength(record) <= STORAGE_BUDGET) start = mid;
    else end = mid - 1;
  }
  const finalPrefix = start > 0 ? original.slice(0, start).replace(/[\uD800-\uDBFF]$/, "") : "";
  container[key] = finalPrefix ? finalPrefix + marker : fallback;
}

function serializeStage(stage) {
  const detail = deepClone(stage);
  detail.outputSummary = truncateText(stage.outputSummary, 550);
  detail.renderedPromptPreview = truncateText(stage.renderedPromptPreview, 240);
  detail.errorMessage = truncateText(stage.errorMessage, 500);
  const { runtimeOutput, sentPrompt, prompt } = detail;
  const hadSentPromptTruncated = stage.sentPromptTruncated === true;
  const hadPromptTruncated = stage.promptTruncated === true;
  if (jsonByteLength(detail) > STORAGE_BUDGET) {
    // Reserve truncation flags up front so setting them never overshoots or triggers late untagged trims.
    if (typeof sentPrompt === "string") detail.sentPromptTruncated = true;
    if (typeof prompt === "string") detail.promptTruncated = true;
    // Keep both raw output and the actual prompt inspectable when they compete for space.
    for (const field of ["runtimeOutput", "sentPrompt"]) {
      if (typeof detail[field] === "string" && jsonByteLength(detail[field]) > 8500) {
        detail[field] = fitStringToJsonBytes(detail[field], 8500);
      }
    }
  }
  const stageTextFields = ["runtimeOutput", "sentPrompt", "incomingHandoffText", "renderedPromptPreview", "outputSummary", "prompt"];
  fitTextFields(detail, stageTextFields, SOURCE_TRUNCATION, { strict: false });
  if (jsonByteLength(detail) > STORAGE_BUDGET && detail.entryDecision && typeof detail.entryDecision === "object") {
    fitNestedTextField(detail, detail.entryDecision, "handoffText", SOURCE_TRUNCATION);
    fitNestedTextField(detail, detail.entryDecision, "note", SOURCE_TRUNCATION);
  }
  if (jsonByteLength(detail) > STORAGE_BUDGET && Array.isArray(detail.baselineTurnIds) && detail.baselineTurnIds.length > 20) {
    detail.baselineTurnIds = detail.baselineTurnIds.slice(-20);
  }
  shrinkHandoffPackage(detail);
  if (jsonByteLength(detail) > STORAGE_BUDGET && Array.isArray(detail.baselineTurnIds) && detail.baselineTurnIds.length > 0) {
    detail.baselineTurnIds = detail.baselineTurnIds.slice(-5);
  }
  fitTextFields(detail, stageTextFields, SOURCE_TRUNCATION, { strict: false });
  if (detail.handoffPackage && runtimeOutput !== detail.runtimeOutput) {
    const note = "历史中的原始产出按 UTF-8 字节截断，请打开源会话查看。";
    detail.handoffPackage.truncation = `${detail.handoffPackage.truncation || ""} ${note}`.trim();
  }
  shrinkHandoffPackage(detail);
  if (jsonByteLength(detail) > STORAGE_BUDGET) {
    fitTextFields(detail, stageTextFields, SOURCE_TRUNCATION, { strict: false });
  }
  if (jsonByteLength(detail) > STORAGE_BUDGET && detail.entryDecision && typeof detail.entryDecision === "object") {
    fitNestedTextField(detail, detail.entryDecision, "handoffText", SOURCE_TRUNCATION);
    fitNestedTextField(detail, detail.entryDecision, "note", SOURCE_TRUNCATION);
  }
  if (hadSentPromptTruncated || sentPrompt !== detail.sentPrompt) detail.sentPromptTruncated = true;
  else delete detail.sentPromptTruncated;
  if (hadPromptTruncated || prompt !== detail.prompt) detail.promptTruncated = true;
  else delete detail.promptTruncated;
  assertStorageBudget(detail);
  return detail;
}

export function serializeRunShards(run) {
  const { stages, logs = [], ...fields } = run;
  const hadGoalTruncated = fields.goalTruncated === true;
  const meta = {
    ...deepClone(fields),
    stages: stages.map(stage => ({ id: stage.id || "", name: truncateText(stage.name, 64), status: stage.status, sessionId: stage.sessionId || "", trackedTurnId: stage.trackedTurnId || "" })),
    stageSlots: stages.map(() => 0),
    logs: logs.slice(-50).map(entry => ({ ...entry, text: truncateText(entry.text, 160) })),
  };
  if (jsonByteLength(meta) > STORAGE_BUDGET && typeof meta.goal === "string" && jsonByteLength(meta.goal) > 12_000) {
    meta.goal = fitStringToJsonBytes(meta.goal, 12_000);
    meta.goalTruncated = true;
  }
  while (meta.logs.length && jsonByteLength(meta) > STORAGE_BUDGET) meta.logs.shift();
  if (jsonByteLength(meta) > STORAGE_BUDGET) {
    fitTextFields(meta, ["gateMessage", "gateReason"], SOURCE_TRUNCATION, { strict: false });
  }
  if (jsonByteLength(meta) > STORAGE_BUDGET) {
    if (typeof fields.goal === "string" && meta.goal) meta.goalTruncated = true;
    fitTextFields(meta, ["goal", "cwd", "templateName"], SOURCE_TRUNCATION, { strict: false });
  }
  if (hadGoalTruncated || (typeof fields.goal === "string" && meta.goal !== fields.goal)) meta.goalTruncated = true;
  else delete meta.goalTruncated;
  if (jsonByteLength(meta) > STORAGE_BUDGET) {
    fitTextFields(meta, ["gateMessage", "gateReason", "goal", "cwd", "templateName"], SOURCE_TRUNCATION, { strict: false });
  }
  assertStorageBudget(meta);
  return { meta, stages: stages.map(serializeStage) };
}

function budgetTemplateDraft(template) {
  const copy = deepClone(template);
  if (jsonByteLength(copy) <= STORAGE_BUDGET) return copy;
  const stages = Array.isArray(copy.stages) ? copy.stages : [];
  if (typeof copy.description === "string" && utf8Length(copy.description) > 1000) {
    copy.description = truncateText(copy.description, 320);
  }
  if (jsonByteLength(copy) > STORAGE_BUDGET && typeof copy.name === "string" && utf8Length(copy.name) > 256) {
    copy.name = truncateText(copy.name, 120);
  }
  if (jsonByteLength(copy) > STORAGE_BUDGET) {
    for (const stage of stages) {
      if (typeof stage?.name === "string" && utf8Length(stage.name) > 160) {
        stage.name = truncateText(stage.name, 64);
      }
      if (jsonByteLength(copy) <= STORAGE_BUDGET) break;
    }
  }
  if (jsonByteLength(copy) <= STORAGE_BUDGET) return copy;
  const perStageSoft = Math.max(1200, Math.floor((STORAGE_BUDGET - 2000) / Math.max(1, stages.length)));
  for (const stage of stages) {
    if (typeof stage?.prompt === "string" && jsonByteLength(stage.prompt) > perStageSoft) {
      stage.prompt = fitStringToJsonBytes(stage.prompt, perStageSoft);
    }
  }
  const fallbackJsonBytes = jsonByteLength(SOURCE_TRUNCATION.trimStart());
  const minPromptJsonBytes = fallbackJsonBytes + 16;
  while (jsonByteLength(copy) > STORAGE_BUDGET) {
    let longest = null;
    let maxBytes = 0;
    for (const stage of stages) {
      if (typeof stage?.prompt === "string") {
        const bytes = jsonByteLength(stage.prompt);
        if (bytes > maxBytes) {
          maxBytes = bytes;
          longest = stage;
        }
      }
    }
    if (!longest || maxBytes <= minPromptJsonBytes) break;
    const overflow = jsonByteLength(copy) - STORAGE_BUDGET;
    const targetBytes = Math.max(minPromptJsonBytes, maxBytes - Math.max(overflow, Math.ceil(maxBytes / 4)));
    const nextPrompt = fitStringToJsonBytes(longest.prompt, targetBytes);
    if (nextPrompt === longest.prompt) break;
    longest.prompt = nextPrompt;
  }
  if (jsonByteLength(copy) > STORAGE_BUDGET) {
    for (const stage of stages) {
      if (typeof stage?.name === "string" && stage.name.length > 32) stage.name = truncateText(stage.name, 32);
      if (jsonByteLength(copy) <= STORAGE_BUDGET) break;
    }
  }
  if (jsonByteLength(copy) > STORAGE_BUDGET) {
    fitTextFields(copy, ["description", "name"], SOURCE_TRUNCATION, { strict: false });
  }
  if (jsonByteLength(copy) > STORAGE_BUDGET) {
    for (const stage of stages) {
      if (typeof stage?.prompt === "string" && jsonByteLength(stage.prompt) > fallbackJsonBytes) {
        stage.prompt = SOURCE_TRUNCATION.trimStart();
        if (jsonByteLength(copy) <= STORAGE_BUDGET) break;
      }
    }
  }
  if (jsonByteLength(copy) > STORAGE_BUDGET) {
    for (let i = stages.length - 1; i >= 0 && jsonByteLength(copy) > STORAGE_BUDGET; i -= 1) {
      if (typeof stages[i]?.prompt === "string" && stages[i].prompt) stages[i].prompt = "";
    }
  }
  while (stages.length > 0 && jsonByteLength(copy) > STORAGE_BUDGET) {
    stages.pop();
  }
  assertStorageBudget(copy);
  return copy;
}

export function splitAndBudgetDraft(draft) {
  const raw = deepClone(draft && typeof draft === "object" ? draft : {});
  const hadDraftGoalTruncated = raw.draftGoalTruncated === true;
  const hadRightQuickGoalTruncated = raw.rightQuickGoalTruncated === true;
  const hadEditingTemplateTruncated = raw.editingTemplateTruncated === true;
  let editingTemplate = raw.editingTemplate && typeof raw.editingTemplate === "object" ? raw.editingTemplate : null;
  delete raw.editingTemplate;
  const meta = {
    ...raw,
    hasEditingTemplate: Boolean(editingTemplate),
  };
  if (editingTemplate) {
    if (jsonByteLength(editingTemplate) > STORAGE_BUDGET) {
      editingTemplate = budgetTemplateDraft(editingTemplate);
      meta.editingTemplateTruncated = true;
    } else if (hadEditingTemplateTruncated) {
      meta.editingTemplateTruncated = true;
    }
  } else {
    delete meta.editingTemplateTruncated;
  }
  const draftTextFields = ["rightQuickGoal", "draftGoal", "draftCwd"];
  if (jsonByteLength(meta) > STORAGE_BUDGET) {
    if (typeof meta.draftGoal === "string" && jsonByteLength(meta.draftGoal) > 12_000) {
      meta.draftGoal = fitStringToJsonBytes(meta.draftGoal, 12_000);
      meta.draftGoalTruncated = true;
    }
    if (jsonByteLength(meta) > STORAGE_BUDGET && typeof meta.rightQuickGoal === "string" && jsonByteLength(meta.rightQuickGoal) > 12_000) {
      meta.rightQuickGoal = fitStringToJsonBytes(meta.rightQuickGoal, 12_000);
      meta.rightQuickGoalTruncated = true;
    }
    if (jsonByteLength(meta) > STORAGE_BUDGET) {
      if (typeof raw.rightQuickGoal === "string" && meta.rightQuickGoal) meta.rightQuickGoalTruncated = true;
      if (typeof raw.draftGoal === "string" && meta.draftGoal) meta.draftGoalTruncated = true;
      fitTextFields(meta, draftTextFields, SOURCE_TRUNCATION, { strict: false });
    }
  }
  if (hadDraftGoalTruncated || (typeof raw.draftGoal === "string" && meta.draftGoal !== raw.draftGoal)) meta.draftGoalTruncated = true;
  else delete meta.draftGoalTruncated;
  if (hadRightQuickGoalTruncated || (typeof raw.rightQuickGoal === "string" && meta.rightQuickGoal !== raw.rightQuickGoal)) meta.rightQuickGoalTruncated = true;
  else delete meta.rightQuickGoalTruncated;
  if (jsonByteLength(meta) > STORAGE_BUDGET) {
    fitTextFields(meta, draftTextFields, SOURCE_TRUNCATION, { strict: true });
  }
  assertStorageBudget(meta);
  return { meta, editingTemplate };
}

export function budgetHistoryIndex(rows) {
  const index = rows.slice(0, MAX_HISTORY_RUNS).map(row => ({ ...row }));
  for (const field of ["cwd", "goal", "templateName"]) {
    if (jsonByteLength(index) <= STORAGE_BUDGET) break;
    for (const row of index) row[field] = truncateText(row[field], 70);
  }
  assertStorageBudget(index);
  return index;
}
