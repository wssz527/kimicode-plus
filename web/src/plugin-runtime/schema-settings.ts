import type {
  Disposable,
  KitElement,
  KitSelectOption,
  KitSwitchElement,
  PluginContext,
  PluginSettingsField,
  PluginSettingsProperty,
  PluginSettingsSchema,
  SettingsModule,
} from "./context.js";

export interface SchemaSettingsRenderOptions {
  storagePrefix?: string;
  onSaved?: (values: Record<string, string | number | boolean>) => void;
}

export interface SchemaValidationResult {
  valid: boolean;
  values: Record<string, string | number | boolean>;
  errors: Record<string, string>;
}

interface NormalizedFieldMeta {
  integerOnly?: boolean;
  stepBaseZero?: boolean;
}

const NORMALIZED_FIELD_META = new WeakMap<PluginSettingsField, NormalizedFieldMeta>();

function normalizePropertyField(
  key: string,
  prop: PluginSettingsProperty,
  required: boolean,
): PluginSettingsField {
  const optionsFromEnum = Array.isArray(prop.enum) && prop.enum.length > 0
    ? prop.enum.map(item => String(item))
    : undefined;
  const options = Array.isArray(prop.options) && prop.options.length > 0
    ? prop.options
    : optionsFromEnum;

  let type: PluginSettingsField["type"];
  if (options && options.length > 0) {
    type = "select";
  } else if (prop.type === "boolean") {
    type = "boolean";
  } else if (prop.type === "number" || prop.type === "integer") {
    type = "number";
  } else if (prop.type === "select") {
    type = "select";
  } else if (prop.type === "secret" || prop.format === "password") {
    type = "secret";
  } else if (prop.type === "textarea" || prop.format === "textarea") {
    type = "textarea";
  } else if (prop.type === "string") {
    type = "string";
  } else if (typeof prop.default === "boolean") {
    type = "boolean";
  } else if (
    typeof prop.default === "number"
    || typeof prop.minimum === "number"
    || typeof prop.maximum === "number"
    || typeof prop.multipleOf === "number"
  ) {
    type = "number";
  } else {
    type = "string";
  }

  const isInteger = prop.type === "integer";
  const step = typeof prop.multipleOf === "number"
    ? prop.multipleOf
    : isInteger
      ? 1
      : undefined;

  let defaultVal = prop.default;
  if (type === "select" && defaultVal !== undefined && typeof defaultVal !== "string") {
    defaultVal = String(defaultVal);
  }

  const field: PluginSettingsField = {
    key,
    type,
    ...(prop.title !== undefined ? { title: prop.title } : {}),
    ...(prop.description !== undefined ? { description: prop.description } : {}),
    ...(prop.help !== undefined ? { help: prop.help } : {}),
    ...(prop.placeholder !== undefined ? { placeholder: prop.placeholder } : {}),
    ...(defaultVal !== undefined ? { default: defaultVal } : {}),
    ...(required ? { required: true } : {}),
    ...(typeof prop.minimum === "number" ? { min: prop.minimum } : {}),
    ...(typeof prop.maximum === "number" ? { max: prop.maximum } : {}),
    ...(typeof step === "number" ? { step } : {}),
    ...(prop.pattern !== undefined ? { pattern: prop.pattern } : {}),
    ...(options !== undefined ? { options } : {}),
  };

  if (isInteger || typeof prop.multipleOf === "number") {
    NORMALIZED_FIELD_META.set(field, {
      integerOnly: isInteger,
      stepBaseZero: true,
    });
  }
  return field;
}

export function normalizeSettingsSchemaFields(
  schema: PluginSettingsSchema | null | undefined,
): PluginSettingsField[] {
  if (!schema || typeof schema !== "object") return [];
  const fields: PluginSettingsField[] = [];
  const seen = new Set<string>();
  if (Array.isArray(schema.fields)) {
    for (const field of schema.fields) {
      if (!field || typeof field !== "object" || !field.key || seen.has(field.key)) continue;
      seen.add(field.key);
      fields.push(field);
    }
  }
  if (schema.properties && typeof schema.properties === "object") {
    const requiredSet = new Set(Array.isArray(schema.required) ? schema.required : []);
    for (const [key, prop] of Object.entries(schema.properties)) {
      if (!key || seen.has(key) || !prop || typeof prop !== "object") continue;
      seen.add(key);
      fields.push(normalizePropertyField(key, prop, requiredSet.has(key)));
    }
  }
  return fields;
}

export function normalizeFieldOptions(field: PluginSettingsField): KitSelectOption[] {
  if (!Array.isArray(field.options)) return [];
  return field.options.map(option =>
    typeof option === "string"
      ? { value: option, label: option }
      : { value: option.value, label: option.label || option.value },
  );
}

export function defaultFieldValue(field: PluginSettingsField): string | number | boolean {
  if (field.type === "boolean") {
    return typeof field.default === "boolean" ? field.default : false;
  }
  if (field.type === "number") {
    return typeof field.default === "number" && Number.isFinite(field.default) ? field.default : 0;
  }
  if (field.type === "select") {
    const options = normalizeFieldOptions(field);
    if (typeof field.default === "string" && options.some(item => item.value === field.default)) {
      return field.default;
    }
    return options[0]?.value ?? "";
  }
  return typeof field.default === "string" ? field.default : "";
}

export function fieldDisplayLabel(field: PluginSettingsField): string {
  return field.title || field.label || field.key;
}

export function fieldDescriptionText(field: PluginSettingsField): string | undefined {
  return field.description || field.help || undefined;
}

function parseExactDecimal(raw: string | number): { int: bigint; scale: number } | null {
  const str = (typeof raw === "number" ? String(raw) : raw).trim().toLowerCase();
  if (!str) return null;
  const match = /^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/.exec(str);
  if (!match) return null;
  const sign = match[1] === "-" ? -1n : 1n;
  const intPart = match[2] ?? "";
  const fracPart = match[3] ?? match[4] ?? "";
  const exp = match[5] ? Number.parseInt(match[5], 10) : 0;
  if (!Number.isSafeInteger(exp) || Math.abs(exp) > 1000) {
    return null;
  }
  const digits = (intPart + fracPart).replace(/^0+(?=\d)/, "") || "0";
  let intVal = BigInt(digits) * sign;
  let scale = fracPart.length - exp;
  if (scale < 0) {
    intVal *= 10n ** BigInt(-scale);
    scale = 0;
  }
  return { int: intVal, scale };
}

function exactDecimalStepMatches(
  decVal: { int: bigint; scale: number },
  decStep: { int: bigint; scale: number },
  decBase: { int: bigint; scale: number },
): boolean {
  const maxScale = Math.max(decVal.scale, decStep.scale, decBase.scale);
  const scaleUp = (d: { int: bigint; scale: number }) =>
    d.scale === maxScale ? d.int : d.int * (10n ** BigInt(maxScale - d.scale));
  return (scaleUp(decVal) - scaleUp(decBase)) % scaleUp(decStep) === 0n;
}

function matchesNumberStep(value: string | number, step: number, base: number): boolean {
  if (!Number.isFinite(step) || !Number.isFinite(base) || step <= 0) {
    return false;
  }
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) {
    return false;
  }
  const decVal = parseExactDecimal(value) ?? parseExactDecimal(numeric);
  const decStep = parseExactDecimal(step);
  const decBase = parseExactDecimal(base);
  if (!decVal || !decStep || !decBase || decStep.int <= 0n) {
    return false;
  }
  if (exactDecimalStepMatches(decVal, decStep, decBase)) {
    return true;
  }
  if (typeof value === "number" && !Number.isInteger(value) && String(value).length >= 16) {
    const rounded = Number(value.toPrecision(15));
    if (
      Number.isFinite(rounded)
      && rounded !== value
      && Math.abs(value - rounded) <= 4 * Number.EPSILON * Math.max(1, Math.abs(value))
    ) {
      const decRounded = parseExactDecimal(rounded);
      if (decRounded && exactDecimalStepMatches(decRounded, decStep, decBase)) {
        return true;
      }
    }
  }
  return false;
}

export function validateSchemaField(
  field: PluginSettingsField,
  rawValue: unknown,
): { ok: true; value: string | number | boolean } | { ok: false; error: string } {
  const label = fieldDisplayLabel(field);
  if (field.type === "boolean") {
    return { ok: true, value: Boolean(rawValue) };
  }
  if (field.type === "number") {
    const text = typeof rawValue === "number" ? String(rawValue) : String(rawValue ?? "").trim();
    let parsed: number;
    if (!text) {
      if (field.required) return { ok: false, error: `${label} 不能为空` };
      if (typeof field.default === "number" && Number.isFinite(field.default)) {
        parsed = field.default;
      } else if (typeof field.min === "number" && Number.isFinite(field.min)) {
        parsed = field.min;
      } else {
        parsed = 0;
      }
    } else {
      parsed = Number(text);
    }
    if (!Number.isFinite(parsed)) {
      return { ok: false, error: `${label} 必须是有效数字` };
    }
    if (typeof field.min === "number" && parsed < field.min) {
      return { ok: false, error: `${label} 不能小于 ${field.min}` };
    }
    if (typeof field.max === "number" && parsed > field.max) {
      return { ok: false, error: `${label} 不能大于 ${field.max}` };
    }
    const meta = NORMALIZED_FIELD_META.get(field);
    if (meta?.integerOnly) {
      const intInput: string | number = typeof rawValue === "number" ? parsed : (text || parsed);
      if (!matchesNumberStep(intInput, 1, 0)) {
        return { ok: false, error: `${label} 必须是整数` };
      }
    }
    if (typeof field.step === "number" && Number.isFinite(field.step) && field.step > 0) {
      const base = meta?.stepBaseZero
        ? 0
        : (typeof field.min === "number" && Number.isFinite(field.min) ? field.min : 0);
      const stepInput: string | number = typeof rawValue === "number" ? parsed : (text || parsed);
      if (!matchesNumberStep(stepInput, field.step, base)) {
        return {
          ok: false,
          error: base === 0
            ? `${label} 必须是步长 ${field.step} 的整数倍`
            : `${label} 必须符合步长 ${field.step}（基准 ${base}）`,
        };
      }
    }
    return { ok: true, value: parsed };
  }
  if (field.type === "select") {
    const text = String(rawValue ?? "");
    const options = normalizeFieldOptions(field);
    if (!text && field.required) {
      return { ok: false, error: `请选择 ${label}` };
    }
    if (options.length > 0 && !options.some(option => option.value === text)) {
      return { ok: false, error: `${label} 的选项无效` };
    }
    return { ok: true, value: text };
  }
  const text = String(rawValue ?? "");
  if (field.required && !text.trim()) {
    return { ok: false, error: `${label} 不能为空` };
  }
  if (typeof field.min === "number" && text && text.length < field.min) {
    return { ok: false, error: `${label} 长度不能少于 ${field.min} 个字符` };
  }
  if (typeof field.max === "number" && text && text.length > field.max) {
    return { ok: false, error: `${label} 长度不能超过 ${field.max} 个字符` };
  }
  if (field.pattern && text) {
    try {
      const regex = new RegExp(field.pattern);
      if (!regex.test(text)) {
        return { ok: false, error: `${label} 格式不符合要求` };
      }
    } catch {
      // ignore invalid regex declared in schema
    }
  }
  return { ok: true, value: text };
}

function validateNormalizedFields(
  fields: readonly PluginSettingsField[],
  rawValues: Record<string, unknown>,
): SchemaValidationResult {
  const values: Record<string, string | number | boolean> = {};
  const errors: Record<string, string> = {};
  for (const field of fields) {
    const result = validateSchemaField(field, rawValues[field.key]);
    if (result.ok) {
      values[field.key] = result.value;
    } else {
      errors[field.key] = result.error;
    }
  }
  return { valid: Object.keys(errors).length === 0, values, errors };
}

export function validateSchemaValues(
  schema: PluginSettingsSchema,
  rawValues: Record<string, unknown>,
): SchemaValidationResult {
  return validateNormalizedFields(normalizeSettingsSchemaFields(schema), rawValues);
}

function storageKeyFor(fieldKey: string, prefix: string): string {
  return prefix ? `${prefix}${fieldKey}` : fieldKey;
}

export async function renderSchemaSettings(
  ctx: PluginContext,
  element: HTMLElement,
  schema: PluginSettingsSchema,
  options: SchemaSettingsRenderOptions = {},
): Promise<Disposable> {
  const doc = element.ownerDocument ?? (typeof document !== "undefined" ? document : null);
  if (!doc) {
    throw new Error("当前容器缺少 ownerDocument，无法渲染声明式设置表单");
  }
  const fields = normalizeSettingsSchemaFields(schema);
  const prefix = options.storagePrefix ?? "";
  const kit = ctx.ui.kit;
  const disposables: Array<() => void> = [];
  let disposed = false;

  const currentValues: Record<string, unknown> = {};
  let storageError = "";

  for (const field of fields) {
    const fallback = defaultFieldValue(field);
    try {
      const stored = await ctx.storage.get(storageKeyFor(field.key, prefix));
      if (stored !== undefined) {
        if (field.type === "boolean") currentValues[field.key] = Boolean(stored);
        else if (field.type === "number" && typeof stored === "number" && Number.isFinite(stored)) currentValues[field.key] = stored;
        else if (
          field.type === "string"
          || field.type === "select"
          || field.type === "textarea"
          || field.type === "secret"
        ) {
          currentValues[field.key] = String(stored);
        } else {
          currentValues[field.key] = stored;
        }
      } else {
        currentValues[field.key] = fallback;
      }
    } catch (error) {
      currentValues[field.key] = fallback;
      if (!storageError) {
        storageError = error instanceof Error ? error.message : String(error);
      }
    }
  }

  if (disposed) {
    return { dispose() {} };
  }

  const form = doc.createElement("form") as HTMLFormElement;
  form.className = "ekdp-kit-schema-form";
  form.noValidate = true;
  form.setAttribute("novalidate", "");
  form.setAttribute("data-ekdp-schema-form", "true");

  if (schema.title || schema.description) {
    const head = doc.createElement("div");
    head.className = "ekdp-kit-schema-head";
    if (schema.title) {
      const title = doc.createElement("h3");
      title.className = "ekdp-kit-schema-title";
      title.textContent = schema.title;
      head.append(title);
    }
    if (schema.description) {
      const desc = doc.createElement("p");
      desc.className = "ekdp-kit-schema-desc";
      desc.textContent = schema.description;
      head.append(desc);
    }
    form.append(head);
  }

  const fieldsContainer = doc.createElement("div");
  fieldsContainer.className = "ekdp-kit-schema-fields";

  const errorEls = new Map<string, HTMLElement>();
  const controls = new Map<
    string,
    | { kind: "input"; el: KitElement<HTMLInputElement> }
    | { kind: "textarea"; el: HTMLTextAreaElement }
    | { kind: "select"; el: KitElement<HTMLSelectElement> }
    | { kind: "switch"; el: KitSwitchElement }
  >();

  const setFieldError = (key: string, message: string) => {
    const errorEl = errorEls.get(key);
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.hidden = !message;
    if (message) errorEl.removeAttribute("hidden");
    else errorEl.setAttribute("hidden", "");
  };

  for (const field of fields) {
    const row = doc.createElement("div");
    row.className = "ekdp-kit-schema-field";
    row.setAttribute("data-ekdp-field-key", field.key);
    row.setAttribute("data-ekdp-field-type", field.type);

    const labelText = fieldDisplayLabel(field);
    const descriptionText = fieldDescriptionText(field);
    const errorEl = doc.createElement("div");
    errorEl.className = "ekdp-kit-field-error";
    errorEl.setAttribute("role", "alert");
    errorEl.hidden = true;
    errorEl.setAttribute("hidden", "");
    errorEls.set(field.key, errorEl);

    if (field.type === "boolean") {
      const sw = kit.createSwitch({
        checked: Boolean(currentValues[field.key]),
        label: labelText,
        description: descriptionText,
        ariaLabel: labelText,
        onChange: checked => {
          currentValues[field.key] = checked;
          setFieldError(field.key, "");
        },
      });
      controls.set(field.key, { kind: "switch", el: sw });
      disposables.push(() => sw.dispose());
      row.append(sw, errorEl);
    } else {
      const label = doc.createElement("label");
      label.className = "ekdp-kit-field-label";
      label.textContent = labelText;
      if (field.required) {
        label.setAttribute("data-required", "true");
        const mark = doc.createElement("span");
        mark.className = "ekdp-kit-field-required";
        mark.setAttribute("aria-hidden", "true");
        mark.textContent = "*";
        label.append(mark);
      }
      row.append(label);

      if (descriptionText) {
        const desc = doc.createElement("div");
        desc.className = "ekdp-kit-field-desc";
        desc.textContent = descriptionText;
        row.append(desc);
      }

      if (field.type === "select") {
        const select = kit.createSelect({
          value: String(currentValues[field.key] ?? ""),
          options: normalizeFieldOptions(field),
          required: field.required,
          ariaLabel: labelText,
          onChange: value => {
            currentValues[field.key] = value;
            setFieldError(field.key, "");
          },
        });
        controls.set(field.key, { kind: "select", el: select });
        disposables.push(() => select.dispose());
        row.append(select, errorEl);
      } else if (field.type === "textarea") {
        const textarea = doc.createElement("textarea") as HTMLTextAreaElement;
        textarea.className = "ekdp-kit-input ekdp-kit-textarea";
        const scheme = ctx.ui.theme?.().scheme;
        if (scheme === "light" || scheme === "dark") {
          textarea.setAttribute("data-ekdp-scheme", scheme);
        }
        textarea.name = field.key;
        textarea.setAttribute("name", field.key);
        textarea.value = String(currentValues[field.key] ?? "");
        if (field.placeholder !== undefined) {
          textarea.placeholder = field.placeholder;
          textarea.setAttribute("placeholder", field.placeholder);
        }
        if (field.required) {
          textarea.required = true;
          textarea.setAttribute("required", "");
          textarea.setAttribute("aria-required", "true");
        }
        if (typeof field.min === "number") textarea.setAttribute("minlength", String(field.min));
        if (typeof field.max === "number") textarea.setAttribute("maxlength", String(field.max));
        textarea.setAttribute("aria-label", labelText);
        const onTextareaUpdate = () => {
          currentValues[field.key] = String(textarea.value ?? "");
          setFieldError(field.key, "");
        };
        textarea.addEventListener?.("input", onTextareaUpdate);
        textarea.addEventListener?.("change", onTextareaUpdate);
        disposables.push(() => {
          textarea.removeEventListener?.("input", onTextareaUpdate);
          textarea.removeEventListener?.("change", onTextareaUpdate);
          textarea.remove?.();
        });
        controls.set(field.key, { kind: "textarea", el: textarea });
        row.append(textarea, errorEl);
      } else {
        const inputType = field.type === "number"
          ? "number"
          : field.type === "secret"
            ? "password"
            : "text";
        const input = kit.createInput({
          type: inputType,
          value: String(currentValues[field.key] ?? ""),
          placeholder: field.placeholder,
          name: field.key,
          min: field.type === "number" ? field.min : undefined,
          max: field.type === "number" ? field.max : undefined,
          step: field.type === "number" ? field.step : undefined,
          pattern: field.type === "number" ? undefined : field.pattern,
          required: field.required,
          autocomplete: field.type === "secret" ? "off" : undefined,
          ariaLabel: labelText,
          onInput: value => {
            currentValues[field.key] = value;
            setFieldError(field.key, "");
          },
          onChange: value => {
            currentValues[field.key] = value;
            setFieldError(field.key, "");
          },
        });
        if (field.type !== "number") {
          if (typeof field.min === "number") input.setAttribute("minlength", String(field.min));
          if (typeof field.max === "number") input.setAttribute("maxlength", String(field.max));
        }
        controls.set(field.key, { kind: "input", el: input });
        disposables.push(() => input.dispose());
        row.append(input, errorEl);
      }
    }

    fieldsContainer.append(row);
  }

  form.append(fieldsContainer);

  const actionsBar = doc.createElement("div");
  actionsBar.className = "ekdp-kit-schema-actions";

  const statusEl = doc.createElement("span");
  statusEl.className = "ekdp-kit-schema-status";
  statusEl.setAttribute("role", "status");
  if (storageError) {
    statusEl.className = "ekdp-kit-schema-status is-error";
    statusEl.textContent = `读取已保存配置失败：${storageError}`;
  }

  const setStatus = (tone: "neutral" | "success" | "error", text: string) => {
    statusEl.className =
      tone === "success"
        ? "ekdp-kit-schema-status is-success"
        : tone === "error"
          ? "ekdp-kit-schema-status is-error"
          : "ekdp-kit-schema-status";
    statusEl.textContent = text;
  };

  let saving = false;

  const save = async () => {
    if (saving || disposed) return;
    const rawSnapshot: Record<string, unknown> = {};
    for (const field of fields) {
      const ctrl = controls.get(field.key);
      if (ctrl?.kind === "switch") rawSnapshot[field.key] = ctrl.el.checked;
      else if (ctrl?.kind === "select") rawSnapshot[field.key] = ctrl.el.value;
      else if (ctrl?.kind === "textarea") rawSnapshot[field.key] = ctrl.el.value;
      else if (ctrl?.kind === "input") rawSnapshot[field.key] = ctrl.el.value;
      else rawSnapshot[field.key] = currentValues[field.key];
    }

    const checked = validateNormalizedFields(fields, rawSnapshot);
    for (const field of fields) {
      setFieldError(field.key, checked.errors[field.key] ?? "");
    }
    if (!checked.valid) {
      setStatus("error", "请先修正表单中的无效项");
      return;
    }

    saving = true;
    saveBtn.disabled = true;
    saveBtn.setAttribute("disabled", "");
    setStatus("neutral", "正在保存…");
    try {
      for (const field of fields) {
        const value = checked.values[field.key];
        await ctx.storage.set(storageKeyFor(field.key, prefix), value);
        currentValues[field.key] = value;
      }
      if (!disposed) {
        setStatus("success", "设置已保存");
        options.onSaved?.(checked.values);
      }
    } catch (error) {
      if (!disposed) {
        setStatus("error", `保存失败：${error instanceof Error ? error.message : String(error)}`);
      }
    } finally {
      saving = false;
      if (!disposed) {
        saveBtn.disabled = false;
        saveBtn.removeAttribute("disabled");
      }
    }
  };

  const resetToDefaults = () => {
    if (saving || disposed) return;
    for (const field of fields) {
      const fallback = defaultFieldValue(field);
      currentValues[field.key] = fallback;
      setFieldError(field.key, "");
      const ctrl = controls.get(field.key);
      if (ctrl?.kind === "switch") {
        ctrl.el.setChecked(Boolean(fallback));
      } else if (ctrl?.kind === "select") {
        ctrl.el.value = String(fallback);
      } else if (ctrl?.kind === "textarea") {
        ctrl.el.value = String(fallback);
      } else if (ctrl?.kind === "input") {
        ctrl.el.value = String(fallback);
        ctrl.el.setAttribute("value", String(fallback));
      }
    }
    setStatus("neutral", "已恢复默认值，点击「保存设置」生效");
  };

  const submitForm = (event?: Event) => {
    event?.preventDefault?.();
    void save();
  };

  const saveBtn = kit.createButton({
    label: "保存设置",
    variant: "primary",
    size: "sm",
    type: "submit",
    onClick: event => submitForm(event),
  });
  const resetBtn = kit.createButton({
    label: "恢复默认",
    variant: "ghost",
    size: "sm",
    onClick: () => resetToDefaults(),
  });
  disposables.push(() => saveBtn.dispose(), () => resetBtn.dispose());

  actionsBar.append(saveBtn, resetBtn, statusEl);
  form.append(actionsBar);

  const onSubmit = (event: Event) => {
    submitForm(event);
  };
  form.addEventListener?.("submit", onSubmit);
  disposables.push(() => form.removeEventListener?.("submit", onSubmit));

  element.append(form);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const cleanup of disposables.splice(0, disposables.length)) {
        try {
          cleanup();
        } catch {
          // ignore cleanup failures
        }
      }
      form.remove?.();
    },
  };
}

export function createSchemaSettingsModule(
  schema: PluginSettingsSchema,
  options?: SchemaSettingsRenderOptions,
): SettingsModule {
  return {
    renderSettings(context, element) {
      return renderSchemaSettings(context, element, schema, options);
    },
  };
}
