export function exposeGlobal(name, value, original = Object.getOwnPropertyDescriptor(globalThis, name)) {
  if (original && !original.configurable) return () => {};
  Object.defineProperty(globalThis, name, {
    configurable: true,
    enumerable: original?.enumerable ?? false,
    writable: true,
    value
  });
  return () => {
    const current = Object.getOwnPropertyDescriptor(globalThis, name);
    if (current?.value !== value || !current.configurable) return;
    if (original) Object.defineProperty(globalThis, name, original);
    else delete globalThis[name];
  };
}
