// Both placeholders are bounded integers, validated by browser_scroll.
(() => {
  const dx = DELTA_X, dy = DELTA_Y;
  for (let node = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
       node && node !== document.scrollingElement; node = node.parentElement) {
    const style = getComputedStyle(node);
    const overflow = dx ? style.overflowX : style.overflowY;
    if (overflow !== "auto" && overflow !== "scroll") continue;
    const x = node.scrollLeft, y = node.scrollTop;
    node.scrollBy({ left: dx, top: dy, behavior: "instant" });
    if (node.scrollLeft !== x || node.scrollTop !== y) return { x: node.scrollLeft, y: node.scrollTop };
  }
  window.scrollBy({ left: dx, top: dy, behavior: "instant" });
  return { x: scrollX, y: scrollY };
})()
