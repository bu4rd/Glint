/**
 * Pick a picture from your computer, shrink it (covers 1000 px, banners 2000 px wide) and keep it
 * in Glint's data folder. Animated GIFs are kept as they are. Returns a glint-media:// url.
 */
export function pickImage(maxSide: number): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/gif";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try {
        resolve(await store(file, maxSide));
      } catch {
        resolve(null);
      }
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

async function store(file: File, maxSide: number): Promise<string> {
  const read = (f: Blob) =>
    new Promise<string>((ok, fail) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = fail;
      r.readAsDataURL(f);
    });
  let dataUrl: string;
  if (file.type === "image/gif" && file.size < 8_000_000) dataUrl = await read(file);
  else {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    dataUrl = c.toDataURL("image/jpeg", 0.88);
  }
  if (!window.glint) return dataUrl; // browser preview: keep it inline
  return window.glint.saveImage(dataUrl);
}
