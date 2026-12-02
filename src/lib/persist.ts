const bridge = window.glint?.store;
if (bridge) {
  const proto = Storage.prototype;
  const setItem = proto.setItem;
  const removeItem = proto.removeItem;
  proto.setItem = function (key: string, value: string) {
    setItem.call(this, key, value);
    if (this === window.localStorage && key.startsWith("glint") && key !== "glint:merged") bridge.set(key, String(value));
  };
  proto.removeItem = function (key: string) {
    removeItem.call(this, key);
    if (this === window.localStorage && key.startsWith("glint")) bridge.remove(key);
  };
}
export {};
