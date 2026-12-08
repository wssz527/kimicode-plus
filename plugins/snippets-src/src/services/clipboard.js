export async function copyText(doc, text) {
  const nav = doc.defaultView?.navigator;
  if (nav?.clipboard && typeof nav.clipboard.writeText === "function") {
    try {
      await nav.clipboard.writeText(text);
      return true;
    } catch {}
  }
  if (typeof doc.execCommand !== "function") return false;
  const previous = doc.activeElement;
  const field = doc.createElement("textarea");
  try {
    field.value = text;
    field.readOnly = true;
    field.style.position = "fixed";
    field.style.left = "-9999px";
    field.style.opacity = "0";
    doc.body.appendChild(field);
    field.focus();
    field.select();
    return Boolean(doc.execCommand("copy"));
  } catch {
    return false;
  } finally {
    field.remove();
    previous?.focus?.({ preventScroll: true });
  }
}
