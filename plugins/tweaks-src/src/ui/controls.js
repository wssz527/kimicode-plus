import { el } from "../utils/dom.js";

export function makeSelect(doc, options, onChange) {
  const select = el(doc, "select", { class: "ekds-select", onChange: () => onChange(select.value) });
  for (const [value, label] of options) select.append(el(doc, "option", { value, text: label }));
  return select;
}

export function makeRange(doc, { label, min, max, step = 1, unit = "%", onInput }) {
  const valEl = el(doc, "span", { class: "ekds-range__val", text: `${min}${unit}` });
  const input = el(doc, "input", {
    type: "range",
    class: "ekds-range__input",
    min: String(min),
    max: String(max),
    step: String(step),
    onInput: () => {
      const v = Number(input.value);
      valEl.textContent = `${v}${unit}`;
      onInput(v);
    },
  });
  return {
    el: el(doc, "label", { class: "ekds-range" },
      el(doc, "div", { class: "ekds-range__head" }, el(doc, "span", { text: label }), valEl),
      input,
    ),
    set(v) {
      input.value = String(v);
      valEl.textContent = `${v}${unit}`;
    },
  };
}

export function makeFieldRow(doc, label, ...controls) {
  return el(doc, "div", { class: "ekds-field-row" }, el(doc, "span", { text: label }), ...controls);
}

export function makeCheckRow(doc, input, label) {
  return el(doc, "label", { class: "ekds-check-row" }, input, el(doc, "span", { text: label }));
}
