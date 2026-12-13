// Room around the way to the nearest signal, kept clear of the panel. A plain module so the page
// and the tests share it.

/**
 * Padding for fitting bounds in a [width] x [height] window clear of the [panel] (its rect's
 * right and bottom): beside it or below it, whichever leaves more of the map. Where that is less
 * than 100 px across, a small margin all round, and the panel covers part of the way.
 */
export function padding({ right, bottom }, width, height) {
  const room = { top: 40, right: 40, bottom: 40, left: 40 };
  if ((width - right) * height > width * (height - bottom)) room.left = right + 20;
  else room.top = bottom + 20;
  const fits = width - room.left - room.right >= 100 && height - room.top - room.bottom >= 100;
  return fits ? room : 30;
}
