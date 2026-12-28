type Brush = CanvasRenderingContext2D;

export function paintStars(ctx: Brush, width: number, height: number) {
  let seed = 829;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let i = 0; i < 950; i++) {
    const x = random() * width;
    const y = (i < 600 ? random() : (1.25 - x / width) * 0.6 + (random() - 0.5) * random() * 0.35) * height;
    const size = 0.16 + random() * 0.37;
    ctx.fillStyle = i % 7 === 0 ? '#ffdb9b' : '#c2e4ff';
    ctx.globalAlpha = 0.2 + random() * 0.64;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export function paintPlanet(ctx: Brush, w: number, h: number) {
  const r = w * 0.218;
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-0.38);
  const haze = ctx.createRadialGradient(0, 0, r - 2, 0, 0, r * 1.51);
  haze.addColorStop(0, '#90c3ff83');
  haze.addColorStop(0.13, '#4870e25c');
  haze.addColorStop(1, '#895bea00');
  ctx.fillStyle = haze;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  function rings(start: number) {
    for (let i = 0; i < 20; i++) {
      const radius = r * (1.28 + 0.045 * i);
      ctx.beginPath();
      ctx.ellipse(0, 0, radius, radius * 0.215, 0, start, start + Math.PI);
      ctx.strokeStyle = i % 4 === 0 ? '#d9ecff' : i % 5 === 0 ? '#e7b96a' : '#7f89d8';
      ctx.globalAlpha = i > 11 && i < 16 ? 0.09 : 0.28 + (i % 4) * 0.11;
      ctx.lineWidth = i === 11 ? 4 : i > 16 ? 0.8 : 2;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  rings(Math.PI);
  ctx.save();
  const orb = ctx.createRadialGradient(-r * 0.2, -r * 0.84, 0, -r * 0.14, -r * 0.8, r * 1.65);
  orb.addColorStop(0, '#8fccea');
  orb.addColorStop(0.26, '#5181bb');
  orb.addColorStop(0.46, '#46548e');
  orb.addColorStop(0.62, '#262d62');
  orb.addColorStop(1, '#10132b');
  ctx.fillStyle = orb;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.clip();
  for (let i = 0; i < 52; i++) {
    const y = -r * 1.22 + i * r / 22;
    ctx.beginPath();
    ctx.moveTo(-r, y);
    ctx.bezierCurveTo(-r / 2, y + 25, r / 2, y + 34 + Math.sin(i * 0.58) * 6, r, y);
    ctx.lineWidth = i % 9 === 0 ? 12 : 1 + i % 5;
    ctx.strokeStyle = i % 3 === 0 ? '#110e44' : '#f8cad2';
    ctx.globalAlpha = 0.025 + (i % 5) * 0.017;
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = '#b9e6ff';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, r, Math.PI * 1.1, Math.PI * 1.91);
  ctx.stroke();
  rings(0);
}

export function paintCloud(ctx: Brush, w: number, h: number) {
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, '#fffdf0');
  shade.addColorStop(0.36, '#fffbec');
  shade.addColorStop(0.67, '#fffaf0bf');
  shade.addColorStop(1, '#c4d6e600');
  ctx.fillStyle = shade;
  ctx.beginPath();
  for (let i = 1; i < 18; i++) {
    const x = w * i / 18;
    const lift = Math.sin(Math.PI * x / w) ** 1.6;
    const rx = Math.min(w / 20 + (i % 4) * 12, x, w - x);
    const ry = (0.06 + lift * (0.17 + 0.12 * Math.sin(i * 1.79))) * h;
    const y = h * (0.74 - lift * 0.28);
    ctx.moveTo(x + rx, y);
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff9dc9e';
  for (let i = 1; i < 5; i++) {
    const x = w * i / 5;
    ctx.beginPath();
    ctx.moveTo(x - 46, 0.68 * h);
    ctx.quadraticCurveTo(x + 10, 0.62 * h, x + 64, 0.68 * h);
    ctx.stroke();
  }
}

/** 古卷云海的远景云鲸，留出足够的明暗区分，缓慢游过群岛下方。 */
export function paintSkyWhale(ctx: Brush, w: number, h: number) {
  ctx.scale(w / 360, h / 144);
  const back = ctx.createLinearGradient(0, 25, 0, 122);
  back.addColorStop(0, '#477e96');
  back.addColorStop(0.78, '#99bfc3');
  back.addColorStop(1, '#ecdec5');
  ctx.fillStyle = back;
  ctx.beginPath();
  ctx.moveTo(5, 10);
  ctx.quadraticCurveTo(48, 16, 55, 49);
  ctx.quadraticCurveTo(63, 14, 119, 13);
  ctx.quadraticCurveTo(94, 44, 68, 52);
  ctx.bezierCurveTo(88, 92, 155, 72, 189, 59);
  ctx.bezierCurveTo(256, 33, 333, 32, 351, 70);
  ctx.bezierCurveTo(339, 123, 244, 127, 176, 107);
  ctx.quadraticCurveTo(75, 106, 49, 55);
  ctx.quadraticCurveTo(22, 41, 5, 10);
  ctx.fill();
  ctx.fillStyle = '#fff3d7';
  ctx.beginPath();
  ctx.moveTo(350, 73);
  ctx.bezierCurveTo(320, 95, 270, 101, 212, 92);
  ctx.lineTo(174, 104);
  ctx.bezierCurveTo(258, 139, 334, 116, 350, 73);
  ctx.fill();
  ctx.fillStyle = '#568399';
  ctx.beginPath();
  ctx.moveTo(250, 87);
  ctx.quadraticCurveTo(217, 125, 116, 139);
  ctx.quadraticCurveTo(153, 95, 206, 86);
  ctx.fill();
  ctx.fillStyle = '#ffefbf';
  for (let i = 0; i < 20; i++) {
    ctx.beginPath();
    ctx.arc(113 + i * 9, 83 - i * 1.3 + Math.sin(i * 2) * 4, i % 3 + 1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#24506c';
  ctx.beginPath();
  ctx.arc(302, 77, 3.5, 0, Math.PI * 2);
  ctx.fill();
}
