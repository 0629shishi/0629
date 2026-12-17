"use client";
import { useEffect, useRef, useState } from "react";

// Locally outlined lettering from the approved Cormorant Garamond italic preview.
const lettering: [number, number, string][] = [
  [
    127.11,
    389.0,
    "M6.62 0.6Q4.56 0.6 3.22 -0.6Q1.89 -1.81 1.42 -3.82Q0.94 -5.85 1.42 -8.3Q1.89 -10.83 3.22 -12.83Q4.56 -14.83 6.45 -15.99Q8.35 -17.15 10.45 -17.15Q12.68 -17.15 14.04 -15.93Q15.39 -14.71 15.84 -12.7Q16.29 -10.71 15.78 -8.3Q15.26 -5.58 13.83 -3.56Q12.39 -1.54 10.47 -0.47Q8.56 0.6 6.62 0.6ZM8.13 -0.47Q9.89 -0.47 11.37 -2.04Q12.86 -3.61 13.37 -6.4Q13.68 -8.0 13.58 -9.69Q13.5 -11.39 12.99 -12.85Q12.47 -14.32 11.53 -15.22Q10.58 -16.12 9.21 -16.12Q7.4 -16.12 5.89 -14.53Q4.39 -12.94 3.83 -10.15Q3.49 -8.47 3.61 -6.79Q3.74 -5.11 4.27 -3.67Q4.82 -2.24 5.78 -1.35Q6.75 -0.47 8.13 -0.47Z",
  ],
  [
    144.224,
    389.0,
    "M3.49 0.56Q2.07 0.56 1.33 -0.47Q0.6 -1.5 0.9 -3.92Q1.25 -6.24 2.38 -8.58Q3.53 -10.92 5.18 -12.85Q6.83 -14.79 8.68 -15.97Q10.54 -17.15 12.21 -17.15Q13.03 -17.15 13.77 -16.87Q14.53 -16.6 15.09 -15.93Q15.65 -15.26 15.74 -14.19L13.89 -15.35Q14.45 -15.43 15.15 -16.05Q15.86 -16.68 16.08 -17.5Q16.17 -17.63 16.4 -17.58Q16.64 -17.54 16.6 -17.46L14.1 -3.83Q13.68 -1.33 14.75 -1.33Q15.22 -1.33 15.97 -1.87Q16.72 -2.4 17.58 -3.31Q17.72 -3.44 17.89 -3.26Q18.06 -3.1 17.93 -2.97Q16.56 -1.38 15.39 -0.49Q14.24 0.39 13.11 0.39Q12.08 0.39 11.78 -0.56Q11.48 -1.5 11.92 -3.83L12.94 -9.85L13.68 -10.58Q12.39 -7.31 10.67 -4.79Q8.94 -2.28 7.1 -0.86Q5.25 0.56 3.49 0.56ZM5.03 -1.54Q6.24 -1.54 7.53 -2.49Q8.82 -3.44 9.99 -4.97Q11.18 -6.49 12.06 -8.31Q12.94 -10.15 13.29 -11.92Q13.63 -13.5 12.99 -14.57Q12.35 -15.65 10.75 -15.65Q9.25 -15.61 7.7 -14.3Q6.15 -12.99 4.94 -10.81Q3.74 -8.64 3.31 -5.85Q3.01 -3.7 3.42 -2.61Q3.83 -1.54 5.03 -1.54Z",
  ],
  [
    162.885,
    389.0,
    "M4.51 0.56Q3.44 0.56 2.54 -0.02Q1.64 -0.6 1.23 -1.91Q0.82 -3.22 1.17 -5.42Q1.6 -7.82 2.73 -9.93Q3.87 -12.04 5.48 -13.67Q7.1 -15.31 8.94 -16.23Q10.79 -17.15 12.68 -17.15Q13.89 -17.15 14.92 -16.48Q15.96 -15.82 16.08 -14.28L14.28 -10.58Q12.99 -7.35 11.41 -4.83Q9.85 -2.32 8.13 -0.88Q6.4 0.56 4.51 0.56ZM5.89 -1.5Q7.31 -1.5 8.64 -2.61Q9.97 -3.74 11.06 -5.44Q12.17 -7.14 12.89 -8.9Q13.63 -10.67 13.89 -11.96Q14.24 -13.76 13.44 -14.71Q12.64 -15.65 11.14 -15.65Q8.43 -15.61 6.34 -13.44Q4.26 -11.26 3.53 -7.14Q3.05 -4.3 3.76 -2.9Q4.47 -1.5 5.89 -1.5ZM13.58 0.39Q12.47 0.39 12.21 -0.56Q11.96 -1.5 12.39 -3.83L16.68 -26.61Q16.94 -28.17 16.29 -28.55Q15.65 -28.94 13.68 -27.99Q13.5 -27.9 13.42 -28.16Q13.33 -28.42 13.5 -28.47L19.1 -31.18Q19.22 -31.26 19.39 -31.08Q19.57 -30.92 19.53 -30.83L14.53 -3.83Q14.28 -2.54 14.51 -1.93Q14.75 -1.33 15.26 -1.33Q15.74 -1.33 16.46 -1.87Q17.2 -2.4 18.1 -3.31Q18.24 -3.49 18.42 -3.31Q18.62 -3.14 18.45 -2.97Q16.99 -1.38 15.86 -0.49Q14.75 0.39 13.58 0.39Z",
  ],
  [
    181.977,
    389.0,
    "M4.68 0.39Q3.65 0.39 3.31 -0.51Q2.97 -1.42 3.44 -3.83L5.21 -12.78Q5.68 -15.31 4.47 -15.31Q4.0 -15.31 3.2 -14.79Q2.4 -14.28 1.5 -13.33Q1.38 -13.15 1.18 -13.34Q0.99 -13.54 1.17 -13.68Q2.62 -15.35 3.82 -16.17Q5.03 -16.99 6.15 -16.99Q7.22 -16.99 7.52 -16.06Q7.82 -15.14 7.35 -12.86L5.64 -3.83Q5.38 -2.54 5.58 -1.93Q5.81 -1.33 6.32 -1.33Q6.79 -1.33 7.57 -1.83Q8.35 -2.32 9.25 -3.22Q9.42 -3.4 9.58 -3.22Q9.76 -3.05 9.58 -2.88Q8.17 -1.29 6.98 -0.45Q5.81 0.39 4.68 0.39ZM7.4 -22.06Q6.54 -22.06 6.04 -22.53Q5.54 -23.0 5.54 -23.9Q5.54 -24.72 6.04 -25.2Q6.54 -25.67 7.4 -25.67Q8.3 -25.67 8.76 -25.2Q9.21 -24.72 9.21 -23.9Q9.21 -22.06 7.4 -22.06Z",
  ],
  [
    192.598,
    389.0,
    "M14.49 0.39Q13.37 0.39 13.09 -0.56Q12.82 -1.5 13.25 -3.83L14.49 -10.67Q15.48 -15.48 12.9 -15.48Q11.53 -15.48 10.02 -13.72Q8.51 -11.96 7.16 -8.56Q5.81 -5.17 4.9 -0.3L4.39 -0.35Q5.29 -5.38 6.79 -9.15Q8.3 -12.94 10.26 -15.04Q12.21 -17.15 14.32 -17.15Q16.17 -17.15 16.79 -15.82Q17.42 -14.49 16.82 -11.48L15.39 -3.83Q15.18 -2.54 15.39 -1.93Q15.61 -1.33 16.12 -1.33Q16.6 -1.33 17.32 -1.87Q18.06 -2.4 18.96 -3.31Q19.1 -3.49 19.28 -3.31Q19.47 -3.14 19.31 -2.97Q17.93 -1.38 16.77 -0.49Q15.61 0.39 14.49 0.39ZM3.53 0.35Q2.93 0.35 2.73 0.27Q2.54 0.21 2.54 0.08Q2.54 -0.08 2.77 -1.07Q3.01 -2.07 3.18 -3.18L4.94 -12.78Q5.38 -15.31 4.21 -15.31Q3.74 -15.31 2.96 -14.79Q2.19 -14.28 1.25 -13.33Q1.11 -13.15 0.92 -13.34Q0.73 -13.54 0.9 -13.68Q2.36 -15.35 3.59 -16.17Q4.82 -16.99 5.93 -16.99Q6.97 -16.99 7.24 -16.06Q7.53 -15.14 7.14 -12.86L4.9 -0.3Q4.82 0.35 3.53 0.35Z",
  ],
  [
    212.593,
    389.0,
    "M4.6 12.08Q2.28 12.08 0.75 11.35Q-0.78 10.62 -1.44 9.44Q-2.11 8.25 -1.81 6.92Q-1.38 5.03 0.58 3.59Q2.54 2.15 5.07 0.78L5.38 1.11Q4.39 1.72 3.33 2.38Q2.28 3.05 1.52 3.89Q0.78 4.73 0.6 5.93Q0.39 7.31 1.07 8.44Q1.76 9.58 3.2 10.23Q4.64 10.88 6.67 10.88Q8.99 10.88 10.24 9.91Q11.48 8.94 11.57 7.53Q11.61 6.36 10.94 5.5Q10.28 4.64 9.2 3.97Q8.13 3.31 6.94 2.73Q5.76 2.15 4.75 1.52Q3.74 0.9 3.18 0.15Q2.62 -0.6 2.79 -1.64Q3.01 -2.58 3.8 -3.44Q4.6 -4.3 5.76 -5.29L6.19 -4.94Q5.72 -4.68 5.31 -4.1Q4.9 -3.53 4.82 -2.93Q4.68 -2.03 5.3 -1.33Q5.93 -0.64 7.0 -0.06Q8.08 0.51 9.26 1.09Q10.45 1.68 11.5 2.38Q12.56 3.1 13.15 4.04Q13.76 4.99 13.63 6.28Q13.5 7.82 12.21 9.13Q10.92 10.45 8.94 11.26Q6.97 12.08 4.6 12.08ZM6.49 -4.21Q4.82 -4.21 3.74 -5.09Q2.67 -5.97 2.3 -7.41Q1.93 -8.86 2.32 -10.58Q2.67 -12.39 3.72 -13.8Q4.78 -15.22 6.28 -16.04Q7.78 -16.86 9.5 -16.86Q11.22 -16.86 12.25 -16.0Q13.29 -15.14 13.63 -13.71Q13.97 -12.29 13.63 -10.58Q13.25 -8.64 12.13 -7.22Q11.01 -5.81 9.52 -5.01Q8.04 -4.21 6.49 -4.21ZM7.57 -5.03Q8.82 -5.03 9.89 -6.18Q10.96 -7.35 11.31 -9.42Q11.57 -10.79 11.37 -12.34Q11.18 -13.89 10.47 -14.98Q9.76 -16.08 8.43 -16.08Q7.14 -16.08 6.04 -14.83Q4.94 -13.58 4.64 -11.65Q4.39 -10.15 4.62 -8.6Q4.86 -7.05 5.61 -6.04Q6.36 -5.03 7.57 -5.03ZM11.1 -14.88L11.05 -15.18Q12.35 -15.96 13.83 -16.45Q15.31 -16.94 16.51 -16.94Q16.72 -16.94 16.74 -16.58Q16.77 -16.21 16.66 -15.78Q16.56 -15.35 16.42 -15.04Q16.29 -14.75 16.17 -14.83Q15.18 -15.35 13.76 -15.35Q12.35 -15.35 11.1 -14.88Z",
  ],
  [
    107,
    389,
    "M -5 -20 C -13 -16 -12 -31 2 -33 C 14 -35 19 -31 14 -26 C 11 -23 6 -23 0 -26 L .19 -26.6 C 5 -24.3 10 -24 13 -27 C 17 -32 9 -34 2 -32 C -9 -30 -12 -21 -6 -22 Q -4 -23 -5 -20 Z",
  ],
  [107, 389, "M 13 -32 C 3 -31 6 -2 -6 -1 C -10 -1 -10 3 -6 2 C 3 0 5 -9 8 -19 C 10 -26 10 -29 14 -32 Z"],
  [107, 389, "M -7 1 C 1 -3 12 11 29 4 C 20 11 9 9 2 5 Q -5 1 -7 2 Z"],
];
function renderer(g: CanvasRenderingContext2D) {
  const letters = lettering.map(([x, y, d]) => ({ x, y, path: new Path2D(d) }));
  let { PI, sin, cos, pow, min, max } = Math;
  let cl = (x: number) => max(0, min(1, x)),
    sm = (x: number) => cl(x) ** 2 * (3 - 2 * cl(x)),
    mix = (a: number, b: number, p: number) => a + p * (b - a);
  function bg(col: string) {
    g.fillStyle = col;
    g.fillRect(0, 290, 400, 180);
  }
  function circle(x: number, y: number, r: number, color: string) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, PI * 2);
    g.fill();
  }
  function b(a: number, b: number, c: number, d: number, t: number) {
    return (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * t * t * (1 - t) * c + t * t * t * d;
  }
  function star(x: number, y: number, r: number, k: number, color: string) {
    g.save();
    g.translate(x, y);
    g.scale(r, r * k);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, -1);
    g.bezierCurveTo(0.07, -0.26, 0.18, -0.1, 1, 0);
    g.bezierCurveTo(0.18, 0.1, 0.07, 0.26, 0, 1);
    g.bezierCurveTo(-0.07, 0.26, -0.18, 0.1, -1, 0);
    g.bezierCurveTo(-0.18, -0.1, -0.07, -0.26, 0, -1);
    g.fill();
    g.restore();
  }
  // Reuse the sampled curve, arc length and ribbon normals across frames.
  // Draw a filled strip per colour run instead of hundreds of stroked segments.
  const samples = 32,
    n = 8 * samples + 1;
  const buffer = () => new Float32Array(n);
  const xs = buffer(),
    ys = buffer(),
    dist = buffer(),
    dx = buffer(),
    dy = buffer(),
    widths = buffer(),
    shade = buffer();
  for (let i = 0; i < n; i++) {
    widths[i] = 1.7 + 3.9 * pow(0.5 + 0.5 * cos((i / samples) * 4.1 - 0.25), 1.3);
    shade[i] = sin((i / samples) * 3.6) < -0.65 ? 1 : 0;
  }
  function bow(t: number, target: number, move: number) {
    const cream = "#fff9f5",
      red = "#bb364e",
      dark = "#a32a43";
    bg(cream);
    g.save();
    g.translate(mix(200, target, move), mix(369, 373, move) - 10 * sin(move * PI));
    g.rotate(-0.099 + 0.045 * sm((t - 1.1) / 0.36) + 0.23 * sin(move * PI) - 0.09 * move);
    let size = 1 - 0.1 * sm((t - 0.91) / 0.32) + 0.036 * sm((t - 1.22) / 0.23);
    size *= mix(0.84, 0.244, move);
    g.scale(size, size);
    let tighten = sm((t - 0.88) / 0.4),
      sway = 2.7 * sin(t * 6.4),
      lift = -5 * (1 - tighten);
    const knots = [
      [-115, 64 + sway],
      [-78, 76 + sway, -91, 23, -59, 28],
      [-26, 33, -22, 18, 0, 0],
      [28, -24, 56, -73 + lift, 74, -46 + lift],
      [97, -8, 42, 8, 1, 0],
      [-39, -8, -83, -4, -76, -38 + lift],
      [-70, -66 + lift, -17, -24, -1, 0],
      [16, 23, 25, 50, 52, 42],
      [86, 30, 68, 91 - sway, 110, 81 - sway],
    ];
    let [x, y] = knots[0],
      idx = 0;
    xs[0] = x;
    ys[0] = y;
    for (let j = 1; j < knots.length; j++) {
      const [ax, ay, bx, by, ex, ey] = knots[j];
      for (let m = 1; m <= samples; m++) {
        const p = m / samples;
        idx++;
        xs[idx] = b(x, ax, bx, ex, p);
        ys[idx] = b(y, ay, by, ey, p);
        const a = xs[idx] - xs[idx - 1],
          c = ys[idx] - ys[idx - 1];
        dist[idx] = dist[idx - 1] + Math.sqrt(a * a + c * c);
      }
      x = ex;
      y = ey;
    }
    const ph = cl((t + 0.045) / 1.14),
      head = dist[idx] * (ph - 0.046 * sin(ph * PI * 2));
    let tip = 1;
    while (tip < idx && dist[tip] < head) tip++;
    const f = cl((head - dist[tip - 1]) / (dist[tip] - dist[tip - 1] || 1));
    xs[tip] = mix(xs[tip - 1], xs[tip], f);
    ys[tip] = mix(ys[tip - 1], ys[tip], f);
    dist[tip] = head;
    let start = 0;
    for (let i = 0; i <= tip; i++) {
      const a = max(0, i - 1),
        b = min(tip, i + 1);
      const vx = xs[b] - xs[a],
        vy = ys[b] - ys[a];
      const span = widths[i] * min(1, 0.24 + (head - dist[i]) / 26, 0.14 + dist[i] / 32) * (1 + 0.42 * move) * 0.5;
      const normal = span / (Math.sqrt(vx * vx + vy * vy) || 1);
      dx[i] = -vy * normal;
      dy[i] = vx * normal;
      // Break at each cubic too so a loop crossing keeps its layering.
      if (i > 0 && (i === tip || shade[i] !== shade[i + 1] || i % samples === 0)) {
        g.beginPath();
        g.moveTo(xs[start] + dx[start], ys[start] + dy[start]);
        for (let k = start + 1; k <= i; k++) g.lineTo(xs[k] + dx[k], ys[k] + dy[k]);
        for (let k = i; k >= start; k--) g.lineTo(xs[k] - dx[k], ys[k] - dy[k]);
        g.closePath();
        g.fillStyle = shade[i] ? dark : red;
        g.fill();
        start = i;
      }
    }
    if (ph < 1) star(xs[tip], ys[tip], 4.8 * sin(ph * PI), 1.35, red);
    let pop = sm((t - 0.86) / 0.24);
    if (pop > 0) {
      g.save();
      g.scale(pop, pop);
      g.rotate(0.2);
      g.fillStyle = dark;
      g.beginPath();
      g.roundRect ? g.roundRect(-7, -7.4, 14, 15, 5.2) : g.rect(-7, -7.4, 14, 15);
      g.fill();
      g.fillStyle = "#d84f61";
      g.beginPath();
      g.roundRect ? g.roundRect(-5, -7, 10, 13, 4) : g.rect(-5, -7, 10, 13);
      g.fill();
      g.restore();
    }
    for (let [x, y, rad, start] of [
      [94, -38, 7.3, 1.1],
      [105, -25, 3.7, 1.21],
      [-94, -8, 5.2, 1.15],
    ]) {
      let z = sm((t - start) / 0.5);
      if (z > 0 && z < 1) star(x, y - 8 * z, rad * sin(PI * z), 1.35, red);
    }
    g.restore();
  }

  let settled = false;
  return (t: number) => {
    g.save();
    g.translate(0, -290);
    if (!settled) {
      bow(Math.min(t, 2.1) * 1.78, 288, sm((t - 0.775) / 0.322));
      const alpha = sm((t - 1.096) / 0.255);
      g.save();
      g.fillStyle = "#9f263f";
      g.globalAlpha = alpha;
      g.translate(-12, 4 * (1 - alpha));
      for (const { x, y, path } of letters) {
        g.save();
        g.translate(x, y);
        g.fill(path);
        g.restore();
      }
      g.restore();
      settled = t >= 1.36;
    } else {
      g.fillStyle = "#fff9f5";
      g.fillRect(218, 380, 43, 13);
    }
    for (let j = 0; j < 6; j++) {
      const v = ((t - 1.14) % 1.04) - j * 0.083;
      const a = sm((t - 1.126 - j * 0.024) / 0.16),
        p = sin(PI * cl(v / 0.342)) ** 2;
      g.save();
      g.globalAlpha = a * (0.43 + 0.55 * p);
      circle(222 + j * 6.85, 387.25 - 2.55 * p, 1.65 + 0.42 * p, "#bc324c");
      g.restore();
    }
    g.restore();
  };
}

export function BowIntro({ ready, onEnter }: { ready: boolean; onEnter: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setDone(true), reduced ? 0 : 2100);
    let frame = 0;
    const node = canvas.current;
    const g = node?.getContext("2d", { alpha: false });
    if (g && node) {
      const scale = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      node.width = Math.round(400 * scale);
      node.height = Math.round(180 * scale);
      g.setTransform(node.width / 400, 0, 0, node.height / 180, 0, 0);
      const draw = renderer(g);
      const start = performance.now();
      function animate(now: number) {
        draw(reduced ? 2.1 : Math.max(0, (now - start) / 1000));
        if (!reduced) frame = requestAnimationFrame(animate);
      }
      animate(start);
    }
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, []);
  useEffect(() => {
    if (done && ready) onEnter();
  }, [ready, done, onEnter]);
  return (
    <main
      className="app-root"
      role="status"
      aria-label="正在进入"
      style={{ background: "#fff9f5", display: "grid", placeItems: "center" }}
    >
      <canvas width={800} height={360} ref={canvas} style={{ width: "min(100vw, 440px)", height: "auto" }}>
        Loading……
      </canvas>
    </main>
  );
}
