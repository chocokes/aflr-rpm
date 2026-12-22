import { describe, expect, it } from 'vitest';
import { cameraFor, FOV, shotFor } from './framing';

describe('camera framing', () => {
  it('shows the face in compact views, the waist up in short ones and the whole figure in tall ones', () => {
    expect(shotFor('portrait', 44, 44)).toBe('face');
    expect(shotFor('upper', 192, 160)).toBe('bust');
    expect(shotFor('upper', 300, 380)).toBe('figure');
    expect(shotFor('upper', 150, 200)).toBe('bust'); // tall but small: the mouth would be unreadable
  });

  it('never crops him, whatever the shape of the view', () => {
    // Head and hair reach 1.80 high and about 0.55 to each side; the face shot may lose a hair tip.
    for (const [w, h] of [[390, 150], [160, 640], [820, 300], [240, 500], [512, 512], [100, 900]]) {
      const c = cameraFor('upper', w, h);
      const halfH = Math.tan((FOV * Math.PI) / 360) * c.position[2];
      expect(c.target[1] + halfH).toBeGreaterThan(1.84);
      expect(halfH * (w / h)).toBeGreaterThan(0.56);
      if (c.feet) expect(c.target[1] - halfH).toBeLessThan(0);
    }
  });
});
