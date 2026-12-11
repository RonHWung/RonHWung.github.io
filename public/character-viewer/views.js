// From nadir to zenith. Near the poles, fewer azimuths cover the same arc.
export const rings = [1, 8, 16, 24, 32, 40, 48, 56, 64, 64, 64, 56, 48, 40, 32, 24, 16, 8, 1];
// True intermediate camera poses in the lower-resolution drag sheets.
export const motionRings = Array.from({length:2*rings.length-1}, (_,i) => {
  if (i === 0 || i === 2*rings.length-2) return 1;
  return 2*rings[Math.min(rings.length-2, Math.max(1, Math.round(i/2)))];
});
export const tileSize = 448;
export const tilesPerSheet = 4;
export const frameName = (ring, index) => 'r' + ring + '-' + index;
