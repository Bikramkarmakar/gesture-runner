// Real collision detection: 3-axis AABB overlap in (x, y, z).
// Vertical intervals encode the game rules:
//   hurdle  [0.0, 0.9] -> running player hits it, jumping player clears it
//   block   [0.0, 2.4] -> too tall to jump; only a lane change avoids it
//   gate    [1.0, 2.8] -> standing/jumping player hits it, sliding player fits under

export function checkCollision(player, obstacles, distance) {
  const hb = player.hitbox();
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    const zc = ob.d - distance;                    // depth relative to player plane
    if (zc + ob.halfD <= hb.zMin || zc - ob.halfD >= hb.zMax) continue; // z miss
    if (hb.xMax <= ob.xMin || hb.xMin >= ob.xMax) continue;             // x miss
    if (hb.yBottom >= ob.top || hb.yTop <= ob.bottom) continue;         // y miss
    return ob;
  }
  return null;
}
