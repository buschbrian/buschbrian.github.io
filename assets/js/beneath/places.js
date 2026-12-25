// Close the menu of maps on Escape, on a click elsewhere, or when the keyboard moves past it.
const places = document.querySelector(".places");
addEventListener("pointerdown", e => { if (!places.contains(e.target)) places.open = false; });
places.addEventListener("focusout", e => { if (e.relatedTarget && !places.contains(e.relatedTarget)) places.open = false; });
places.addEventListener("keydown", e => {
  if (e.key !== "Escape" || !places.open) return;
  places.open = false;
  places.querySelector("summary").focus();
});
