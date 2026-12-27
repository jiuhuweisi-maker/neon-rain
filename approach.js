/** Convert linear screen travel into world Z. Clip W is affine along a lane,
 * even with camera pitch, yaw and roll. Use the actual view matrix each frame. */
export function noteZ(secondsLeft, approach, view, x, y, spawnZ, judgeZ, curve='linear') {
  if (secondsLeft === 0) return judgeZ
  if (secondsLeft >= approach) return spawnZ
  const t = 1 - secondsLeft / approach
  if (curve === 'natural') return spawnZ + (judgeZ - spawnZ) * t
  const base = -(view[2] * x + view[6] * y + view[14])
  const far = base - view[10] * spawnZ
  const near = base - view[10] * judgeZ
  return spawnZ + (judgeZ - spawnZ) * (t * far) / ((1 - t) * near + t * far)
}

// A percentage of the full projected lane, independent of aspect and FOV.
export function spawnDepth(view, distance, judgeZ) {
  return noteZ(distance / 100, 1, view, 0, .105, -24.5, judgeZ)
}
