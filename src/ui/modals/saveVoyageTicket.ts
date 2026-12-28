import type { VoyageReport } from './voyageReport.ts';

// 由玩家点击后在本地绘制，只导出可见战绩，不包含房间代码或连接凭据。
export async function saveVoyageTicket(report: VoyageReport) {
  const canvas = document.createElement('canvas');
  const w = 900;
  const extra = report.expanded ? 48 : 0;
  const h = 1034 + extra + report.moments.length * 44;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('CANVAS_UNAVAILABLE');
  const navy = '#111e39';
  const gold = '#edbb65';
  const paper = '#fff4d9';
  const text = (s: string, x: number, y: number, size: number, color = paper, limit = w - 120) => {
    ctx.font = `600 ${size}px "Microsoft YaHei", "PingFang SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.fillText(s, x, y, limit);
  };
  const gradient = ctx.createLinearGradient(0, 0, w, h);
  gradient.addColorStop(0, '#243661');
  gradient.addColorStop(0.55, navy);
  gradient.addColorStop(1, '#19404a');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = gold;
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, w - 48, h - 48);
  ctx.setLineDash([3, 8]);
  ctx.strokeRect(34, 34, w - 68, h - 68);
  ctx.setLineDash([]);
  for (const x of [151, 749]) {
    ctx.beginPath();
    ctx.arc(x, 135, 64, 0, 2 * Math.PI);
    ctx.strokeStyle = '#dbb7757a';
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = Math.PI * i / 8;
      const r = i % 4 === 0 ? 77 : i % 2 === 0 ? 48 : 15;
      ctx.lineTo(x + r * Math.cos(a), 135 + r * Math.sin(a));
    }
    ctx.closePath();
    ctx.stroke();
  }
  text('浮 空 秘 藏    /    航 海 纪 念 票', 450, 84, 25, gold);
  text(report.title, 450, 160, 55, paper, 440);
  text(report.name, 450, 210, 31, paper, 465);
  text(report.map + '   ·   ' + report.rules, 450, 264, 24, gold);
  text(`第 ${report.turn} 轮    ${report.result}    ${report.cash.toLocaleString('en-US')} 金币`, 450, 318, 32);
  report.stats.forEach(([label, amount], i) => {
    const x = 194 + i % 3 * 256;
    const y = 382 + Math.floor(i / 3) * 96;
    text(label, x, y, 23, '#a6c4db');
    text(amount.toLocaleString('en-US'), x, y + 42, 33, gold);
  });
  const { rows, seats, peak } = report;
  text(`金币走势    第 ${rows[0]!.turn} 至 ${report.turn} 轮`, 450, 587, 26);
  ctx.fillStyle = paper;
  ctx.beginPath();
  ctx.roundRect(72, 613, 756, 260, 19);
  ctx.fill();
  for (const j of [0, 0.5, 1]) {
    const y = 822 - 182 * j;
    ctx.strokeStyle = '#8e714747';
    ctx.beginPath();
    ctx.moveTo(185, y);
    ctx.lineTo(801, y);
    ctx.stroke();
    text(Math.round(j * peak).toLocaleString('en-US'), 131, y + 7, 19, navy, 90);
  }
  const x = (i: number) => 185 + 616 * i / Math.max(1, rows.length - 1);
  for (const i of new Set([0, Math.floor((rows.length - 1) / 2), rows.length - 1])) {
    text('R' + rows[i]!.turn, x(i), 855, 19, navy, 55);
  }
  seats.forEach((seat, j) => {
    const y = (i: number) => 822 - 182 * Math.max(0, rows[i]!.cash[j] ?? 0) / peak;
    ctx.strokeStyle = seat.color;
    ctx.lineWidth = seat.id === report.viewer ? 5 : 3;
    ctx.beginPath();
    rows.forEach((_, i) => ctx.lineTo(x(i), y(i)));
    ctx.stroke();
    ctx.fillStyle = seat.color;
    ctx.beginPath();
    ctx.arc(x(rows.length - 1), y(rows.length - 1), 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(80 + (j % 3) * 252, 899 + Math.floor(j / 3) * 38, 21, 21);
    text(seat.name, 211 + (j % 3) * 252, 919 + Math.floor(j / 3) * 38, 23, paper, 202);
  });
  if (report.expanded) {
    text(`交付委托 ${report.orders}    ·    守住争夺地 ${report.contests}    ·    完成悬赏 ${report.hunts}`, 450, 1013, 24);
  }
  for (const [i, moment] of report.moments.entries()) {
    text(`第 ${moment.turn} 轮   ${moment.caption}    ${moment.detail}`, 450, 1013 + extra + i * 44, 23, gold);
  }
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw Error('TICKET_EXPORT_FAILED');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = '浮空秘藏-航海纪念票-第' + report.turn + '轮.png';
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
