import { escapeHtml } from "../../vendor/content/utils.js";

export function moduleOption(kind, value, label, selected) {
  return `<button type="button" class="ksb-menu-opt${selected ? " ksb-on" : ""}" aria-pressed="${selected}" data-kind="${kind}" data-value="${escapeHtml(String(value))}">${label}</button>`;
}

export function focusModuleMenu(menu, previous) {
  const options = [...menu.querySelectorAll("button.ksb-menu-opt")];
  const target = previous && options.find((option) => option.dataset.kind === previous.kind && option.dataset.value === previous.value);
  (target || options.find((option) => option.getAttribute("aria-pressed") === "true") || options[0])?.focus?.();
}

export function navigateModuleMenu(event, menu) {
  const direction = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!direction) return;
  const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
  const group = horizontal ? event.target.closest?.(".ksb-menu-opts") || menu : menu;
  const options = [...group.querySelectorAll("button.ksb-menu-opt")];
  if (!options.length) return;
  const index = options.indexOf(event.target);
  event.preventDefault();
  event.stopPropagation();
  options[(index + direction + options.length) % options.length].focus();
}
