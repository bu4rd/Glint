const SKIP = "input, textarea, select, [role=slider], [draggable=true], [data-tauri-drag-region]";

function scrollerOf(el: Element | null): HTMLElement | null {
  for (let node = el; node && node !== document.body; node = node.parentElement) {
    if (!(node instanceof HTMLElement) || node.scrollWidth <= node.clientWidth + 1) continue;
    const overflow = getComputedStyle(node).overflowX;
    if (overflow === "auto" || overflow === "scroll") return node;
  }
  return null;
}

export function installDragScroll() {
  let box: HTMLElement | null = null;
  let startX = 0;
  let startLeft = 0;
  let moved = false;

  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.pointerType !== "mouse" || (e.target as Element).closest(SKIP)) return;
    box = scrollerOf(e.target as Element);
    startX = e.clientX;
    startLeft = box?.scrollLeft ?? 0;
    moved = false;
  });

  document.addEventListener("pointermove", (e) => {
    if (!box || !(e.buttons & 1)) return;
    const dx = e.clientX - startX;
    if (!moved && Math.abs(dx) < 6) return;
    if (!moved) {
      moved = true;
      box.style.scrollBehavior = "auto";
      box.style.scrollSnapType = "none";
      document.body.style.cursor = "grabbing";
      document.body.style.userSelect = "none";
    }
    box.scrollLeft = startLeft - dx;
  });

  const end = () => {
    if (box && moved) {
      box.style.scrollBehavior = "";
      box.style.scrollSnapType = "";
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }
    box = null;
    setTimeout(() => (moved = false));
  };
  document.addEventListener("pointerup", end);
  document.addEventListener("pointercancel", end);

  document.addEventListener(
    "click",
    (e) => {
      if (!moved) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
  document.addEventListener("dragstart", (e) => {
    if (box && !(e.target as Element).closest?.("[draggable=true]")) e.preventDefault();
  });
}
