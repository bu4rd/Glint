import { limits, limitReached, takeUpload } from "./limits";

export function pickImage(maxSide: number, avatar = false): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/gif";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      if (avatar && file.size > limits().avatarBytes) return (limitReached(`Profile pictures can be up to ${limits().avatarBytes / 1048576} MB.`), resolve(null));
      if (!takeUpload()) return resolve(null);
      try {
        resolve(await store(file, maxSide, avatar));
      } catch {
        resolve(null);
      }
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

async function store(file: File, maxSide: number, still: boolean): Promise<string> {
  const read = (f: Blob) =>
    new Promise<string>((ok, fail) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = fail;
      r.readAsDataURL(f);
    });
  let dataUrl: string;
  if (!still && file.type === "image/gif" && file.size < 8_000_000) dataUrl = await read(file);
  else {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    dataUrl = c.toDataURL("image/jpeg", 0.88);
  }
  if (!window.glint?.desktop) return dataUrl;
  return window.glint.saveImage(dataUrl);
}
