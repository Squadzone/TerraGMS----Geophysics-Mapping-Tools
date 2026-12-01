const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export interface FocalSolution {
  strike1: number;
  dip1: number;
  rake1: number;
  strike2: number;
  dip2: number;
  rake2: number;
  pAxis: { azimuth: number; plunge: number };
  tAxis: { azimuth: number; plunge: number };
  bAxis: { azimuth: number; plunge: number };
  regime: string;
  tensor: [number, number, number, number, number, number]; // Mxx, Myy, Mzz, Mxy, Mxz, Myz in (N, E, Down)
}

function normAngle360(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

function normRake(deg: number): number {
  let r = ((deg + 180) % 360 + 360) % 360 - 180;
  if (r === -180) r = 180;
  return r;
}

function vectorToAzimuthPlunge(v: [number, number, number]): { azimuth: number; plunge: number } {
  // v = [North, East, Down]
  let [n, e, d] = v;
  if (d < 0) {
    n = -n;
    e = -e;
    d = -d;
  }
  const plunge = Math.asin(Math.max(-1, Math.min(1, d))) * RAD2DEG;
  const az = normAngle360(Math.atan2(e, n) * RAD2DEG);
  return { azimuth: Math.round(az), plunge: Math.round(plunge) };
}

function cross(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalize(v: [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/**
 * Aki & Richards (1980) double-couple focal mechanism math
 * Coordinate system: x = North, y = East, z = Down
 */
export function computeFocalSolution(strikeDeg: number, dipDeg: number, rakeDeg: number): FocalSolution {
  const s = normAngle360(strikeDeg) * DEG2RAD;
  const d = Math.max(0.5, Math.min(89.9, dipDeg)) * DEG2RAD;
  const l = normRake(rakeDeg) * DEG2RAD;

  // Fault normal n (pointing into hanging wall / upward when dip < 90)
  const n: [number, number, number] = [
    -Math.sin(d) * Math.sin(s),
    Math.sin(d) * Math.cos(s),
    -Math.cos(d),
  ];

  // Slip vector u (motion of hanging wall relative to footwall)
  const u: [number, number, number] = [
    Math.cos(l) * Math.cos(s) + Math.cos(d) * Math.sin(l) * Math.sin(s),
    Math.cos(l) * Math.sin(s) - Math.cos(d) * Math.sin(l) * Math.cos(s),
    -Math.sin(l) * Math.sin(d),
  ];

  // Double-couple symmetric moment tensor M_ij = n_i u_j + n_j u_i
  const Mxx = 2 * n[0] * u[0];
  const Myy = 2 * n[1] * u[1];
  const Mzz = 2 * n[2] * u[2];
  const Mxy = n[0] * u[1] + n[1] * u[0];
  const Mxz = n[0] * u[2] + n[2] * u[0];
  const Myz = n[1] * u[2] + n[2] * u[1];

  // Auxiliary plane: swap role of n and u (ensuring upward normal n2_z <= 0)
  let n2: [number, number, number] = [...u];
  let u2: [number, number, number] = [...n];
  if (n2[2] > 0) {
    n2 = [-n2[0], -n2[1], -n2[2]];
    u2 = [-u2[0], -u2[1], -u2[2]];
  }
  const dip2Rad = Math.acos(Math.max(-1, Math.min(1, -n2[2])));
  let strike2Rad = 0;
  let rake2Rad = 0;

  if (Math.sin(dip2Rad) > 1e-4) {
    strike2Rad = Math.atan2(-n2[0], n2[1]);
    const strikeVec: [number, number, number] = [Math.cos(strike2Rad), Math.sin(strike2Rad), 0];
    const cosR = u2[0] * strikeVec[0] + u2[1] * strikeVec[1];
    const sinR = -u2[2] / Math.sin(dip2Rad);
    rake2Rad = Math.atan2(sinR, cosR);
  } else {
    strike2Rad = 0;
    rake2Rad = Math.atan2(u2[1], u2[0]);
  }

  // P (compression), T (tension), B (null) axes
  const tVec = normalize([n[0] + u[0], n[1] + u[1], n[2] + u[2]]);
  const pVec = normalize([n[0] - u[0], n[1] - u[1], n[2] - u[2]]);
  const bVec = normalize(cross(n, u));

  const pAxis = vectorToAzimuthPlunge(pVec);
  const tAxis = vectorToAzimuthPlunge(tVec);
  const bAxis = vectorToAzimuthPlunge(bVec);

  const absRake = Math.abs(normRake(rakeDeg));
  let regime = 'Strike-Slip';
  if (normRake(rakeDeg) >= 35 && normRake(rakeDeg) <= 145) {
    regime = absRake >= 60 && absRake <= 120 ? 'Thrust / Reverse' : 'Oblique Reverse';
  } else if (normRake(rakeDeg) <= -35 && normRake(rakeDeg) >= -145) {
    regime = absRake >= 60 && absRake <= 120 ? 'Normal' : 'Oblique Normal';
  }

  return {
    strike1: Math.round(normAngle360(strikeDeg)),
    dip1: Math.round(dipDeg),
    rake1: Math.round(normRake(rakeDeg)),
    strike2: Math.round(normAngle360(strike2Rad * RAD2DEG)),
    dip2: Math.round(dip2Rad * RAD2DEG),
    rake2: Math.round(normRake(rake2Rad * RAD2DEG)),
    pAxis,
    tAxis,
    bAxis,
    regime,
    tensor: [Mxx, Myy, Mzz, Mxy, Mxz, Myz],
  };
}

/**
 * Draws an exact Lower-Hemisphere Equal-Area (Schmidt) Focal Mechanism Diagram on a Canvas 2D context.
 */
export function drawBeachballOnCanvas(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  strike: number,
  dip: number,
  rake: number,
  compColor = '#dc2626',
  extColor = '#f8fafc',
  outlineColor = '#0f172a',
  showAxes = false
) {
  const sol = computeFocalSolution(strike, dip, rake);
  const [Mxx, Myy, Mzz, Mxy, Mxz, Myz] = sol.tensor;

  const rPx = Math.max(8, Math.ceil(radius));
  const size = rPx * 2 + 4;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d');
  if (!octx) return;

  const img = octx.createImageData(size, size);
  const data = img.data;
  const ocx = size / 2;
  const ocy = size / 2;

  const parseHex = (hex: string): [number, number, number] => {
    const clean = hex.replace('#', '');
    if (clean.length === 3) {
      return [
        parseInt(clean[0] + clean[0], 16),
        parseInt(clean[1] + clean[1], 16),
        parseInt(clean[2] + clean[2], 16),
      ];
    }
    return [
      parseInt(clean.slice(0, 2), 16) || 220,
      parseInt(clean.slice(2, 4), 16) || 38,
      parseInt(clean.slice(4, 6), 16) || 38,
    ];
  };

  const cRgb = parseHex(compColor);
  const eRgb = parseHex(extColor);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      // Equal-area projection coordinates: X = East, Y = -North
      const x = (px + 0.5 - ocx) / radius;
      const y = (ocy - (py + 0.5)) / radius;
      const r2 = x * x + y * y;
      if (r2 > 1.04) continue;

      const r = Math.sqrt(r2);
      const idx = (py * size + px) * 4;

      if (r <= 1.0) {
        // Inverse Lambert azimuthal equal-area projection on lower hemisphere
        // r = sqrt(2) * sin(takeoff / 2) => cos(takeoff) = 1 - r^2, sin(takeoff) = r * sqrt(2 - r^2)
        const gz = 1 - r2; // Downward component (>= 0)
        const factor = Math.sqrt(Math.max(0, 2 - r2));
        const gx = y * factor; // North
        const gy = x * factor; // East

        // P-wave radiation amplitude gamma^T M gamma
        const amp =
          Mxx * gx * gx +
          Myy * gy * gy +
          Mzz * gz * gz +
          2 * (Mxy * gx * gy + Mxz * gx * gz + Myz * gy * gz);

        // Smooth edge antialiasing on nodal planes & outer rim
        const rimAlpha = Math.max(0, Math.min(1, (1.0 - r) * radius));
        const col = amp >= 0 ? cRgb : eRgb;
        data[idx] = col[0];
        data[idx + 1] = col[1];
        data[idx + 2] = col[2];
        data[idx + 3] = Math.round(255 * rimAlpha);
      }
    }
  }

  octx.putImageData(img, 0, 0);
  ctx.save();
  ctx.drawImage(off, cx - ocx, cy - ocy);

  // Crisp outer circle stroke
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = outlineColor;
  ctx.lineWidth = Math.max(1.2, radius * 0.06);
  ctx.stroke();

  if (showAxes && radius >= 28) {
    const plotAxis = (az: number, plunge: number, label: string, fill: string, stroke: string) => {
      const takeoff = (90 - plunge) * DEG2RAD;
      const rho = Math.SQRT2 * Math.sin(takeoff / 2) * radius;
      const ax = cx + rho * Math.sin(az * DEG2RAD);
      const ay = cy - rho * Math.cos(az * DEG2RAD);
      ctx.beginPath();
      ctx.arc(ax, ay, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = stroke;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, ax + (ax >= cx ? 11 : -11), ay);
    };
    plotAxis(sol.pAxis.azimuth, sol.pAxis.plunge, 'P', '#0f172a', '#ffffff');
    plotAxis(sol.tAxis.azimuth, sol.tAxis.plunge, 'T', '#ffffff', '#0f172a');
  }

  ctx.restore();
}
