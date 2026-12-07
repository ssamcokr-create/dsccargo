import { jsPDF } from 'jspdf';
import PptxGenJS from 'pptxgenjs';

export interface DashboardExportPayload {
  periodLabel: string;
  selectedYear: string;
  kpiStats: {
    total: number;
    totalVehicles: number;
    completedCount: number;
    pendingStatusCount: number;
    cancelledCount: number;
    unspecifiedStatusCount: number;
    completionRate: number;
    downsizedCount: number;
    consolidatedCount: number;
    urgentCount: number;
  };
  monthlyStats: Array<{
    month: string;
    total: number;
    vehicles: number;
    completedVehicles: number;
    pendingVehicles: number;
    cancelledVehicles: number;
    consolidated: number;
    downsized: number;
    plt: number;
    weightKg: number;
  }>;
  yearlyStats: Array<{
    year: string;
    total: number;
    vehicles: number;
    completed: number;
    pending: number;
    cancelled: number;
    savingsOrConsolidated: number;
    plt: number;
    weightKg: number;
  }>;
  tonnageRows: Array<{ label: string; vehicles: number }>;
  bodyRows: Array<{ label: string; vehicles: number }>;
  requesters: Array<{
    name: string;
    count: number;
    vehicles: number;
    completed: number;
    optimized: number;
  }>;
  categories: Array<{
    name: string;
    count: number;
    plt: number;
    weightKg: number;
  }>;
  routes: Array<{
    route: string;
    count: number;
    vehicles: number;
    consolidated: number;
  }>;
}

const FONT_SANS = '"Plus Jakarta Sans", "Noto Sans KR", "Malgun Gothic", sans-serif';
const FONT_MONO = '"JetBrains Mono", "Consolas", monospace';

function buildFileSuffix(periodLabel: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  const cleanPeriod = periodLabel.replace(/\s+/g, '_').replace(/[^\w가-힣_-]/g, '');
  return `${cleanPeriod}_${stamp}`;
}

function getExportTimestamp(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${now.toLocaleTimeString('ko-KR', { hour12: false })}`;
}

function drawTruncatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  align: CanvasTextAlign = 'left'
): void {
  ctx.textAlign = align;
  if (ctx.measureText(text).width <= maxWidth) {
    ctx.fillText(text, x, y);
    return;
  }
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  ctx.fillText(`${clipped}…`, x, y);
}

function createReportCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('브라우저 캔버스 컨텍스트를 생성할 수 없습니다.');
  }
  ctx.fillStyle = '#111113';
  ctx.fillRect(0, 0, width, height);
  return { canvas, ctx };
}

function drawPageHeader(
  ctx: CanvasRenderingContext2D,
  width: number,
  title: string,
  periodLabel: string,
  pageInfo: string,
  exportedAt: string
): void {
  ctx.fillStyle = '#fdba74';
  ctx.font = `700 16px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText('선행기술팀 · LOGISTICS & DISPATCH ANALYTICS', 56, 56);

  ctx.fillStyle = '#f2efeb';
  ctx.font = `800 32px ${FONT_SANS}`;
  ctx.fillText(title, 56, 98);

  ctx.fillStyle = '#a8a29e';
  ctx.font = `600 15px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.fillText(`조회 기간: ${periodLabel}  |  출력: ${exportedAt}  |  ${pageInfo}`, width - 56, 96);

  ctx.strokeStyle = 'rgba(242, 239, 235, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(56, 118);
  ctx.lineTo(width - 56, 118);
  ctx.stroke();
}

export async function exportDashboardToPdf(data: DashboardExportPayload): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const W = 1684;
  const H = 1190;
  const exportedAt = getExportTimestamp();

  // --- PAGE 1: KPI Strip + 12-Month Vehicle Trend Chart ---
  const p1 = createReportCanvas(W, H);
  const ctx1 = p1.ctx;
  drawPageHeader(
    ctx1,
    W,
    '년·월별 용차 배차 통계 대시보드',
    data.periodLabel,
    'PAGE 1 / 2',
    exportedAt
  );

  // 3 KPI Cards
  const kpiY = 148;
  const kpiH = 160;
  const kpiTotalW = W - 112;
  const cardW = kpiTotalW / 3;

  ctx1.fillStyle = '#1c1c1f';
  ctx1.fillRect(56, kpiY, kpiTotalW, kpiH);
  ctx1.strokeStyle = 'rgba(242, 239, 235, 0.2)';
  ctx1.lineWidth = 1.5;
  ctx1.strokeRect(56, kpiY, kpiTotalW, kpiH);

  for (let i = 1; i < 3; i += 1) {
    ctx1.beginPath();
    ctx1.moveTo(56 + cardW * i, kpiY);
    ctx1.lineTo(56 + cardW * i, kpiY + kpiH);
    ctx1.stroke();
  }

  const kpis = [
    {
      label: '총 배차 건수 / 투입 차량',
      value: `${data.kpiStats.total}건  /  ${data.kpiStats.totalVehicles}대`,
      valueColor: '#fdba74',
      sub: `정상·대기 ${data.kpiStats.total - data.kpiStats.cancelledCount}건 · 취소 ${data.kpiStats.cancelledCount}건`,
    },
    {
      label: '배차 완료율 (취소 제외)',
      value: `${data.kpiStats.completionRate}%`,
      valueColor: '#27c96d',
      sub: `완료 ${data.kpiStats.completedCount} · 대기 ${data.kpiStats.pendingStatusCount + data.kpiStats.unspecifiedStatusCount} · 취소 ${data.kpiStats.cancelledCount}`,
    },
    {
      label: '적정 톤수 절감 · 합차 실적',
      value: `${data.kpiStats.downsizedCount + data.kpiStats.consolidatedCount}건 최적화`,
      valueColor: '#f2efeb',
      sub: `절감 ${data.kpiStats.downsizedCount} · 합차 ${data.kpiStats.consolidatedCount} · 긴급 ${data.kpiStats.urgentCount}건`,
    },
  ];

  kpis.forEach((item, idx) => {
    const x = 56 + cardW * idx + 28;
    ctx1.textAlign = 'left';
    ctx1.fillStyle = 'rgba(242, 239, 235, 0.65)';
    ctx1.font = `700 15px ${FONT_MONO}`;
    ctx1.fillText(item.label, x, kpiY + 38);

    ctx1.fillStyle = item.valueColor;
    ctx1.font = `800 38px ${FONT_SANS}`;
    ctx1.fillText(item.value, x, kpiY + 96);

    ctx1.fillStyle = 'rgba(242, 239, 235, 0.62)';
    ctx1.font = `500 15px ${FONT_MONO}`;
    ctx1.fillText(item.sub, x, kpiY + 134);
  });

  // 12-Month Trend Chart Panel
  const chartBoxY = 338;
  const chartBoxH = 796;
  ctx1.fillStyle = '#1c1c1f';
  ctx1.fillRect(56, chartBoxY, kpiTotalW, chartBoxH);
  ctx1.strokeStyle = 'rgba(242, 239, 235, 0.2)';
  ctx1.strokeRect(56, chartBoxY, kpiTotalW, chartBoxH);

  ctx1.textAlign = 'left';
  ctx1.fillStyle = '#fdba74';
  ctx1.font = `700 14px ${FONT_MONO}`;
  ctx1.fillText(
    `MONTHLY TREND · ${data.selectedYear === '전체' ? '전체 년도 월별 배차 대수 합산' : `${data.selectedYear}년 월별 배차 대수 추이`}`,
    84,
    chartBoxY + 38
  );

  ctx1.fillStyle = '#f2efeb';
  ctx1.font = `700 22px ${FONT_SANS}`;
  ctx1.fillText('월별 배차 대수 및 상태 분포 (1월 ~ 12월)', 84, chartBoxY + 70);

  // Legend
  const legendItems = [
    { label: '배차완료', color: '#27c96d', x: W - 430 },
    { label: '배차대기·기타', color: '#f59e0b', x: W - 305 },
    { label: '배차취소', color: '#fdba74', x: W - 165 },
  ];
  legendItems.forEach((lg) => {
    ctx1.fillStyle = lg.color;
    ctx1.fillRect(lg.x, chartBoxY + 52, 16, 16);
    ctx1.fillStyle = '#f2efeb';
    ctx1.font = `600 15px ${FONT_MONO}`;
    ctx1.textAlign = 'left';
    ctx1.fillText(lg.label, lg.x + 24, chartBoxY + 66);
  });

  ctx1.strokeStyle = 'rgba(242, 239, 235, 0.14)';
  ctx1.beginPath();
  ctx1.moveTo(84, chartBoxY + 90);
  ctx1.lineTo(W - 84, chartBoxY + 90);
  ctx1.stroke();

  // Bars area
  const maxVehicles = Math.max(1, ...data.monthlyStats.map((m) => m.vehicles));
  const barsTop = chartBoxY + 135;
  const barsHeight = 360;
  const barsBottom = barsTop + barsHeight;
  const colGap = 16;
  const barsInnerW = kpiTotalW - 56;
  const colW = (barsInnerW - colGap * 11) / 12;

  // Horizontal grid lines
  for (let g = 0; g <= 4; g += 1) {
    const gy = barsBottom - (barsHeight * g) / 4;
    ctx1.strokeStyle = 'rgba(242, 239, 235, 0.08)';
    ctx1.beginPath();
    ctx1.moveTo(84, gy);
    ctx1.lineTo(W - 84, gy);
    ctx1.stroke();
  }

  data.monthlyStats.forEach((m, idx) => {
    const x = 84 + idx * (colW + colGap);
    ctx1.fillStyle = '#111113';
    ctx1.fillRect(x, barsTop - 28, colW, barsHeight + 68);
    ctx1.strokeStyle = 'rgba(242, 239, 235, 0.12)';
    ctx1.strokeRect(x, barsTop - 28, colW, barsHeight + 68);

    // Top count
    ctx1.textAlign = 'center';
    ctx1.fillStyle = m.vehicles > 0 ? '#f2efeb' : 'rgba(242, 239, 235, 0.35)';
    ctx1.font = `700 16px ${FONT_MONO}`;
    ctx1.fillText(m.vehicles > 0 ? `${m.vehicles}대` : '-', x + colW / 2, barsTop - 6);

    if (m.vehicles > 0) {
      const totalBarH = Math.max(16, (m.vehicles / maxVehicles) * (barsHeight - 24));
      const barX = x + 14;
      const barW = colW - 28;
      let cursorY = barsBottom - 6;

      const segments = [
        { val: m.completedVehicles, color: '#27c96d' },
        { val: m.pendingVehicles, color: '#f59e0b' },
        { val: m.cancelledVehicles, color: '#fdba74' },
      ];
      segments.forEach((seg) => {
        if (seg.val <= 0) return;
        const sh = (seg.val / m.vehicles) * totalBarH;
        ctx1.fillStyle = seg.color;
        ctx1.fillRect(barX, cursorY - sh, barW, sh);
        cursorY -= sh;
      });
    } else {
      ctx1.fillStyle = 'rgba(242, 239, 235, 0.18)';
      ctx1.fillRect(x + 14, barsBottom - 8, colW - 28, 2);
    }

    ctx1.fillStyle = '#f2efeb';
    ctx1.font = `700 16px ${FONT_MONO}`;
    ctx1.fillText(`${Number(m.month)}월`, x + colW / 2, barsBottom + 26);
  });

  // Monthly numeric table under chart
  const mTableY = barsBottom + 64;
  const mColW = barsInnerW / 13;
  const rowLabels = ['구분', '배차대수', '등록건수', '완료(대)', '대기(대)', '취소(대)', 'PLT'];
  const rowH = 30;

  ctx1.fillStyle = '#111113';
  ctx1.fillRect(84, mTableY, barsInnerW, rowH * rowLabels.length);
  ctx1.strokeStyle = 'rgba(242, 239, 235, 0.16)';
  ctx1.strokeRect(84, mTableY, barsInnerW, rowH * rowLabels.length);

  rowLabels.forEach((lbl, rIdx) => {
    const ry = mTableY + rIdx * rowH;
    if (rIdx === 0) {
      ctx1.fillStyle = 'rgba(253, 186, 116, 0.18)';
      ctx1.fillRect(84, ry, barsInnerW, rowH);
    }
    ctx1.strokeStyle = 'rgba(242, 239, 235, 0.1)';
    ctx1.beginPath();
    ctx1.moveTo(84, ry);
    ctx1.lineTo(84 + barsInnerW, ry);
    ctx1.stroke();

    ctx1.textAlign = 'left';
    ctx1.fillStyle = rIdx === 0 ? '#fdba74' : 'rgba(242, 239, 235, 0.78)';
    ctx1.font = `700 13px ${FONT_MONO}`;
    ctx1.fillText(lbl, 94, ry + 20);

    data.monthlyStats.forEach((m, mIdx) => {
      const cx = 84 + mColW * (mIdx + 1) + mColW / 2;
      ctx1.textAlign = 'center';
      let val = '';
      if (rIdx === 0) {
        ctx1.fillStyle = '#f2efeb';
        val = `${Number(m.month)}월`;
      } else if (rIdx === 1) {
        ctx1.fillStyle = '#fdba74';
        val = `${m.vehicles}`;
      } else if (rIdx === 2) {
        ctx1.fillStyle = '#f2efeb';
        val = `${m.total}`;
      } else if (rIdx === 3) {
        ctx1.fillStyle = '#27c96d';
        val = `${m.completedVehicles}`;
      } else if (rIdx === 4) {
        ctx1.fillStyle = '#f59e0b';
        val = `${m.pendingVehicles}`;
      } else if (rIdx === 5) {
        ctx1.fillStyle = '#fed7aa';
        val = `${m.cancelledVehicles}`;
      } else {
        ctx1.fillStyle = 'rgba(242, 239, 235, 0.75)';
        val = `${m.plt}`;
      }
      ctx1.font = `${rIdx <= 1 ? 700 : 500} 13px ${FONT_MONO}`;
      ctx1.fillText(val, cx, ry + 20);
    });
  });

  // --- PAGE 2: Yearly Comparison, Tonnage/Body Distribution & Top Tables ---
  const p2 = createReportCanvas(W, H);
  const ctx2 = p2.ctx;
  drawPageHeader(
    ctx2,
    W,
    '년도별 누적 실적 · 톤수 분포 · 세부 현황',
    data.periodLabel,
    'PAGE 2 / 2',
    exportedAt
  );

  // Top Left: Yearly Comparison Table
  const topY = 148;
  const topH = 440;
  const leftW = 900;
  const rightX = 56 + leftW + 24;
  const rightW = W - 56 - rightX;

  ctx2.fillStyle = '#1c1c1f';
  ctx2.fillRect(56, topY, leftW, topH);
  ctx2.strokeStyle = 'rgba(242, 239, 235, 0.2)';
  ctx2.strokeRect(56, topY, leftW, topH);

  ctx2.fillStyle = '#111113';
  ctx2.fillRect(56, topY, leftW, 46);
  ctx2.fillStyle = '#f2efeb';
  ctx2.font = `700 18px ${FONT_SANS}`;
  ctx2.textAlign = 'left';
  ctx2.fillText('년도별 누적 실적 비교', 78, topY + 30);

  const yHeaders = ['년도', '건수', '차량(대)', '완료', '대기', '취소', '절감·합차', 'PLT', '중량(t)'];
  const yColX = [78, 220, 310, 410, 495, 580, 685, 795, 895];
  ctx2.fillStyle = 'rgba(242, 239, 235, 0.65)';
  ctx2.font = `700 14px ${FONT_MONO}`;
  yHeaders.forEach((h, i) => {
    ctx2.textAlign = i === 0 ? 'left' : 'right';
    ctx2.fillText(h, yColX[i], topY + 78);
  });

  data.yearlyStats.slice(0, 9).forEach((row, idx) => {
    const ry = topY + 112 + idx * 34;
    ctx2.strokeStyle = 'rgba(242, 239, 235, 0.1)';
    ctx2.beginPath();
    ctx2.moveTo(72, ry - 22);
    ctx2.lineTo(56 + leftW - 16, ry - 22);
    ctx2.stroke();

    const vals = [
      row.year === '미지정' ? '날짜 미지정' : `${row.year}년`,
      `${row.total}`,
      `${row.vehicles}`,
      `${row.completed}`,
      `${row.pending}`,
      `${row.cancelled}`,
      `${row.savingsOrConsolidated}`,
      `${row.plt.toLocaleString('ko-KR')}`,
      `${(row.weightKg / 1000).toFixed(1)}`,
    ];
    vals.forEach((v, i) => {
      ctx2.textAlign = i === 0 ? 'left' : 'right';
      ctx2.fillStyle =
        i === 3 ? '#27c96d' : i === 4 ? '#f59e0b' : i === 5 || i === 6 ? '#fdba74' : '#f2efeb';
      ctx2.font = `${i <= 2 || i === 6 ? 700 : 500} 14px ${FONT_MONO}`;
      ctx2.fillText(v, yColX[i], ry);
    });
  });

  // Top Right: Tonnage & Body Type Distribution
  ctx2.fillStyle = '#1c1c1f';
  ctx2.fillRect(rightX, topY, rightW, topH);
  ctx2.strokeStyle = 'rgba(242, 239, 235, 0.2)';
  ctx2.strokeRect(rightX, topY, rightW, topH);

  ctx2.fillStyle = '#111113';
  ctx2.fillRect(rightX, topY, rightW, 46);
  ctx2.fillStyle = '#f2efeb';
  ctx2.font = `700 18px ${FONT_SANS}`;
  ctx2.textAlign = 'left';
  ctx2.fillText('톤수·차종 분포 (배차 대수)', rightX + 22, topY + 30);

  const maxTonV = Math.max(1, ...data.tonnageRows.map((r) => r.vehicles));
  data.tonnageRows.slice(0, 7).forEach((row, idx) => {
    const ry = topY + 84 + idx * 34;
    const share =
      data.kpiStats.totalVehicles > 0
        ? Math.round((row.vehicles / data.kpiStats.totalVehicles) * 100)
        : 0;
    const barTrackX = rightX + 125;
    const barTrackW = rightW - 260;

    ctx2.textAlign = 'left';
    ctx2.fillStyle = '#f2efeb';
    ctx2.font = `700 14px ${FONT_MONO}`;
    ctx2.fillText(row.label, rightX + 22, ry);

    ctx2.fillStyle = '#111113';
    ctx2.fillRect(barTrackX, ry - 12, barTrackW, 14);
    if (row.vehicles > 0) {
      ctx2.fillStyle = '#fdba74';
      ctx2.fillRect(barTrackX, ry - 12, Math.max(8, (row.vehicles / maxTonV) * barTrackW), 14);
    }

    ctx2.textAlign = 'right';
    ctx2.fillStyle = 'rgba(242, 239, 235, 0.85)';
    ctx2.font = `600 14px ${FONT_MONO}`;
    ctx2.fillText(`${row.vehicles}대 (${share}%)`, rightX + rightW - 22, ry);
  });

  // Body type boxes inside Top Right
  ctx2.textAlign = 'left';
  ctx2.fillStyle = 'rgba(242, 239, 235, 0.6)';
  ctx2.font = `700 13px ${FONT_MONO}`;
  ctx2.fillText('차종 비중 (배차 대수)', rightX + 22, topY + 345);

  const bodyCardW = (rightW - 56) / 2;
  data.bodyRows.slice(0, 4).forEach((row, idx) => {
    const col = idx % 2;
    const r = Math.floor(idx / 2);
    const bx = rightX + 22 + col * (bodyCardW + 12);
    const by = topY + 360 + r * 36;
    const share =
      data.kpiStats.totalVehicles > 0
        ? Math.round((row.vehicles / data.kpiStats.totalVehicles) * 100)
        : 0;
    ctx2.fillStyle = '#111113';
    ctx2.fillRect(bx, by, bodyCardW, 30);
    ctx2.strokeStyle = 'rgba(242, 239, 235, 0.14)';
    ctx2.strokeRect(bx, by, bodyCardW, 30);

    ctx2.textAlign = 'left';
    ctx2.fillStyle = '#f2efeb';
    ctx2.font = `600 13px ${FONT_MONO}`;
    ctx2.fillText(row.label, bx + 10, by + 20);

    ctx2.textAlign = 'right';
    ctx2.fillStyle = '#fdba74';
    ctx2.font = `700 13px ${FONT_MONO}`;
    ctx2.fillText(`${row.vehicles}대 (${share}%)`, bx + bodyCardW - 10, by + 20);
  });

  // Bottom 3 Tables: Requesters, Categories, Routes
  const botY = 614;
  const botH = 520;
  const botColGap = 22;
  const botColW = (kpiTotalW - botColGap * 2) / 3;

  const bottomSections = [
    {
      title: '요청자별 배차 실적 (TOP 8)',
      headers: ['요청자', '건수', '차량', '완료', '절감·합차'],
      rows: data.requesters.slice(0, 8).map((r) => [
        r.name,
        `${r.count}`,
        `${r.vehicles}`,
        `${r.completed}`,
        `${r.optimized}`,
      ]),
    },
    {
      title: '품목구분별 물량 통계',
      headers: ['품목구분', '건수', 'PLT', '총 중량(kg)'],
      rows: data.categories.slice(0, 8).map((c) => [
        c.name,
        `${c.count}`,
        `${c.plt.toLocaleString('ko-KR')}`,
        `${c.weightKg.toLocaleString('ko-KR')}`,
      ]),
    },
    {
      title: '주요 운송 노선 (TOP 8)',
      headers: ['구간', '건수', '차량', '합차'],
      rows: data.routes.slice(0, 8).map((rt) => [
        rt.route,
        `${rt.count}`,
        `${rt.vehicles}`,
        `${rt.consolidated}`,
      ]),
    },
  ];

  bottomSections.forEach((sec, sIdx) => {
    const sx = 56 + sIdx * (botColW + botColGap);
    ctx2.fillStyle = '#1c1c1f';
    ctx2.fillRect(sx, botY, botColW, botH);
    ctx2.strokeStyle = 'rgba(242, 239, 235, 0.2)';
    ctx2.strokeRect(sx, botY, botColW, botH);

    ctx2.fillStyle = '#111113';
    ctx2.fillRect(sx, botY, botColW, 46);
    ctx2.fillStyle = '#f2efeb';
    ctx2.font = `700 17px ${FONT_SANS}`;
    ctx2.textAlign = 'left';
    ctx2.fillText(sec.title, sx + 18, botY + 30);

    const numCols = sec.headers.length;
    const labelColMaxW = numCols === 5 ? 160 : 210;

    // Header row
    ctx2.fillStyle = 'rgba(242, 239, 235, 0.6)';
    ctx2.font = `700 13px ${FONT_MONO}`;
    sec.headers.forEach((h, hIdx) => {
      if (hIdx === 0) {
        ctx2.textAlign = 'left';
        ctx2.fillText(h, sx + 18, botY + 78);
      } else {
        const rightPos = sx + botColW - 18 - (numCols - 1 - hIdx) * (numCols === 5 ? 74 : 84);
        ctx2.textAlign = 'right';
        ctx2.fillText(h, rightPos, botY + 78);
      }
    });

    sec.rows.forEach((row, rIdx) => {
      const ry = botY + 114 + rIdx * 46;
      ctx2.strokeStyle = 'rgba(242, 239, 235, 0.1)';
      ctx2.beginPath();
      ctx2.moveTo(sx + 14, ry - 26);
      ctx2.lineTo(sx + botColW - 14, ry - 26);
      ctx2.stroke();

      row.forEach((val, vIdx) => {
        if (vIdx === 0) {
          ctx2.fillStyle = '#f2efeb';
          ctx2.font = `600 14px ${FONT_SANS}`;
          drawTruncatedText(ctx2, val, sx + 18, ry, labelColMaxW, 'left');
        } else {
          const rightPos = sx + botColW - 18 - (numCols - 1 - vIdx) * (numCols === 5 ? 74 : 84);
          ctx2.textAlign = 'right';
          ctx2.fillStyle = vIdx === 1 ? '#f2efeb' : vIdx === numCols - 1 ? '#fdba74' : 'rgba(242, 239, 235, 0.8)';
          ctx2.font = `${vIdx === 1 ? 700 : 500} 14px ${FONT_MONO}`;
          ctx2.fillText(val, rightPos, ry);
        }
      });
    });
  });

  // Build PDF document
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });
  const pdfW = pdf.internal.pageSize.getWidth();
  const pdfH = pdf.internal.pageSize.getHeight();

  pdf.addImage(p1.canvas.toDataURL('image/png'), 'PNG', 0, 0, pdfW, pdfH);
  pdf.addPage();
  pdf.addImage(p2.canvas.toDataURL('image/png'), 'PNG', 0, 0, pdfW, pdfH);

  pdf.save(`선행기술팀_배차통계대시보드_${buildFileSuffix(data.periodLabel)}.pdf`);
}

export async function exportDashboardToPpt(data: DashboardExportPayload): Promise<void> {
  const pres = new PptxGenJS();
  pres.layout = 'LAYOUT_WIDE';
  pres.author = '선행기술팀 용차 배차 관리대장';
  pres.subject = `배차 통계 대시보드 (${data.periodLabel})`;
  pres.title = `선행기술팀 배차 통계 대시보드 - ${data.periodLabel}`;

  const exportedAt = getExportTimestamp();
  const BG = '111113';
  const SURFACE = '1C1C1F';
  const INK = 'F2EFEB';
  const MUTED = 'A8A29E';
  const ACCENT = 'FDBA74';
  const GREEN = '27C96D';
  const AMBER = 'F59E0B';
  const BORDER = '34343A';
  const PPT_FONT = 'Malgun Gothic';

  const addSlideChrome = (slide: PptxGenJS.Slide, title: string, pageTag: string) => {
    slide.background = { color: BG };
    slide.addText('선행기술팀 · LOGISTICS & DISPATCH ANALYTICS', {
      x: 0.5,
      y: 0.25,
      w: 8.5,
      h: 0.25,
      fontSize: 9,
      bold: true,
      color: ACCENT,
      fontFace: PPT_FONT,
    });
    slide.addText(title, {
      x: 0.5,
      y: 0.48,
      w: 8.2,
      h: 0.42,
      fontSize: 20,
      bold: true,
      color: INK,
      fontFace: PPT_FONT,
    });
    slide.addText(`조회 기간: ${data.periodLabel}  |  ${exportedAt}  |  ${pageTag}`, {
      x: 7.3,
      y: 0.56,
      w: 5.5,
      h: 0.3,
      fontSize: 9,
      color: MUTED,
      align: 'right',
      fontFace: PPT_FONT,
    });
    slide.addShape(pres.ShapeType.line, {
      x: 0.5,
      y: 0.96,
      w: 12.33,
      h: 0,
      line: { color: INK, width: 1 },
    });
  };

  // --- SLIDE 1: KPI Summary & 12-Month Vehicle Trend ---
  const slide1 = pres.addSlide();
  addSlideChrome(slide1, '년·월별 용차 배차 통계 대시보드', '1 / 3');

  const kpiCards = [
    {
      title: '총 배차 건수 / 투입 차량',
      value: `${data.kpiStats.total}건 / ${data.kpiStats.totalVehicles}대`,
      color: ACCENT,
      sub: `정상·대기 ${data.kpiStats.total - data.kpiStats.cancelledCount}건 · 취소 ${data.kpiStats.cancelledCount}건`,
    },
    {
      title: '배차 완료율 (취소 제외)',
      value: `${data.kpiStats.completionRate}%`,
      color: GREEN,
      sub: `완료 ${data.kpiStats.completedCount} · 대기 ${data.kpiStats.pendingStatusCount + data.kpiStats.unspecifiedStatusCount} · 취소 ${data.kpiStats.cancelledCount}`,
    },
    {
      title: '적정 톤수 절감 · 합차 실적',
      value: `${data.kpiStats.downsizedCount + data.kpiStats.consolidatedCount}건 최적화`,
      color: INK,
      sub: `절감 ${data.kpiStats.downsizedCount} · 합차 ${data.kpiStats.consolidatedCount} · 긴급 ${data.kpiStats.urgentCount}건`,
    },
  ];

  kpiCards.forEach((card, idx) => {
    const x = 0.5 + idx * 4.18;
    slide1.addShape(pres.ShapeType.rect, {
      x,
      y: 1.15,
      w: 3.97,
      h: 1.25,
      fill: { color: SURFACE },
      line: { color: BORDER, width: 1 },
    });
    slide1.addText(card.title, {
      x: x + 0.18,
      y: 1.27,
      w: 3.6,
      h: 0.22,
      fontSize: 9,
      bold: true,
      color: MUTED,
      fontFace: PPT_FONT,
    });
    slide1.addText(card.value, {
      x: x + 0.18,
      y: 1.54,
      w: 3.6,
      h: 0.45,
      fontSize: 22,
      bold: true,
      color: card.color,
      fontFace: PPT_FONT,
    });
    slide1.addText(card.sub, {
      x: x + 0.18,
      y: 2.04,
      w: 3.6,
      h: 0.25,
      fontSize: 9,
      color: MUTED,
      fontFace: PPT_FONT,
    });
  });

  // Native Stacked Bar Chart for 12 Months
  const monthLabels = data.monthlyStats.map((m) => `${Number(m.month)}월`);
  slide1.addChart(
    pres.ChartType.bar,
    [
      {
        name: '배차완료(대)',
        labels: monthLabels,
        values: data.monthlyStats.map((m) => m.completedVehicles),
      },
      {
        name: '배차대기·기타(대)',
        labels: monthLabels,
        values: data.monthlyStats.map((m) => m.pendingVehicles),
      },
      {
        name: '배차취소(대)',
        labels: monthLabels,
        values: data.monthlyStats.map((m) => m.cancelledVehicles),
      },
    ],
    {
      x: 0.5,
      y: 2.58,
      w: 12.33,
      h: 3.1,
      barDir: 'col',
      barGrouping: 'stacked',
      chartColors: [GREEN, AMBER, ACCENT],
      showLegend: true,
      legendPos: 't',
      legendColor: INK,
      legendFontSize: 9,
      showTitle: true,
      title: `월별 배차 대수 및 상태 분포 (${data.selectedYear === '전체' ? '전체 년도 합산' : `${data.selectedYear}년`})`,
      titleColor: INK,
      titleFontSize: 12,
      titleFontFace: PPT_FONT,
      catAxisLabelColor: INK,
      catAxisLabelFontSize: 9,
      valAxisLabelColor: MUTED,
      valAxisLabelFontSize: 9,
      valGridLine: { color: BORDER, style: 'dot', size: 0.5 },
      plotArea: { fill: { color: SURFACE } },
      showValue: true,
      dataLabelColor: INK,
      dataLabelFontSize: 8,
    }
  );

  // Compact Monthly Table under chart
  const monthlyTableRows: PptxGenJS.TableRow[] = [
    [
      { text: '월', options: { bold: true, color: ACCENT, fill: { color: SURFACE } } },
      ...data.monthlyStats.map((m) => ({
        text: `${Number(m.month)}월`,
        options: { bold: true, color: INK, align: 'center' as const, fill: { color: SURFACE } },
      })),
    ],
    [
      { text: '배차대수', options: { bold: true, color: INK, fill: { color: BG } } },
      ...data.monthlyStats.map((m) => ({
        text: `${m.vehicles}대`,
        options: { bold: true, color: ACCENT, align: 'center' as const, fill: { color: BG } },
      })),
    ],
    [
      { text: '등록건수', options: { color: MUTED, fill: { color: BG } } },
      ...data.monthlyStats.map((m) => ({
        text: `${m.total}건`,
        options: { color: INK, align: 'center' as const, fill: { color: BG } },
      })),
    ],
  ];

  slide1.addTable(monthlyTableRows, {
    x: 0.5,
    y: 5.82,
    w: 12.33,
    h: 1.15,
    fontSize: 9,
    fontFace: PPT_FONT,
    border: { type: 'solid', pt: 0.5, color: BORDER },
    colW: [1.05, ...Array(12).fill(0.94)],
  });

  // --- SLIDE 2: Yearly Comparison & Tonnage / Body Type Breakdown ---
  const slide2 = pres.addSlide();
  addSlideChrome(slide2, '년도별 누적 실적 및 톤수·차종 분포', '2 / 3');

  slide2.addText('년도별 누적 실적 비교', {
    x: 0.5,
    y: 1.15,
    w: 7.2,
    h: 0.3,
    fontSize: 13,
    bold: true,
    color: INK,
    fontFace: PPT_FONT,
  });

  const yearlyTableRows: PptxGenJS.TableRow[] = [
    [
      { text: '년도', options: { bold: true, color: INK, fill: { color: SURFACE } } },
      { text: '건수', options: { bold: true, color: INK, align: 'right', fill: { color: SURFACE } } },
      { text: '차량(대)', options: { bold: true, color: INK, align: 'right', fill: { color: SURFACE } } },
      { text: '완료', options: { bold: true, color: GREEN, align: 'right', fill: { color: SURFACE } } },
      { text: '대기', options: { bold: true, color: AMBER, align: 'right', fill: { color: SURFACE } } },
      { text: '취소', options: { bold: true, color: ACCENT, align: 'right', fill: { color: SURFACE } } },
      { text: '절감·합차', options: { bold: true, color: ACCENT, align: 'right', fill: { color: SURFACE } } },
      { text: 'PLT', options: { bold: true, color: INK, align: 'right', fill: { color: SURFACE } } },
      { text: '중량(t)', options: { bold: true, color: INK, align: 'right', fill: { color: SURFACE } } },
    ],
    ...data.yearlyStats.slice(0, 12).map((row) => [
      {
        text: row.year === '미지정' ? '날짜 미지정' : `${row.year}년`,
        options: { bold: true, color: INK, fill: { color: BG } },
      },
      { text: `${row.total}`, options: { color: INK, align: 'right' as const, fill: { color: BG } } },
      { text: `${row.vehicles}`, options: { bold: true, color: INK, align: 'right' as const, fill: { color: BG } } },
      { text: `${row.completed}`, options: { color: GREEN, align: 'right' as const, fill: { color: BG } } },
      { text: `${row.pending}`, options: { color: AMBER, align: 'right' as const, fill: { color: BG } } },
      { text: `${row.cancelled}`, options: { color: ACCENT, align: 'right' as const, fill: { color: BG } } },
      {
        text: `${row.savingsOrConsolidated}`,
        options: { bold: true, color: ACCENT, align: 'right' as const, fill: { color: BG } },
      },
      {
        text: `${row.plt.toLocaleString('ko-KR')}`,
        options: { color: INK, align: 'right' as const, fill: { color: BG } },
      },
      {
        text: `${(row.weightKg / 1000).toFixed(1)}`,
        options: { color: MUTED, align: 'right' as const, fill: { color: BG } },
      },
    ]),
  ];

  slide2.addTable(yearlyTableRows, {
    x: 0.5,
    y: 1.52,
    w: 7.45,
    fontSize: 10,
    fontFace: PPT_FONT,
    border: { type: 'solid', pt: 0.5, color: BORDER },
    colW: [1.15, 0.72, 0.85, 0.72, 0.72, 0.72, 0.95, 0.82, 0.8],
  });

  slide2.addText('요청 톤수별 배차 대수 및 차종 비중', {
    x: 8.2,
    y: 1.15,
    w: 4.6,
    h: 0.3,
    fontSize: 13,
    bold: true,
    color: INK,
    fontFace: PPT_FONT,
  });

  const tonnageRows: PptxGenJS.TableRow[] = [
    [
      { text: '톤수', options: { bold: true, color: INK, fill: { color: SURFACE } } },
      { text: '배차 대수', options: { bold: true, color: ACCENT, align: 'right', fill: { color: SURFACE } } },
      { text: '비중', options: { bold: true, color: INK, align: 'right', fill: { color: SURFACE } } },
    ],
    ...data.tonnageRows.map((row) => {
      const share =
        data.kpiStats.totalVehicles > 0
          ? Math.round((row.vehicles / data.kpiStats.totalVehicles) * 100)
          : 0;
      return [
        { text: row.label, options: { bold: true, color: INK, fill: { color: BG } } },
        { text: `${row.vehicles}대`, options: { bold: true, color: ACCENT, align: 'right' as const, fill: { color: BG } } },
        { text: `${share}%`, options: { color: MUTED, align: 'right' as const, fill: { color: BG } } },
      ];
    }),
  ];

  slide2.addTable(tonnageRows, {
    x: 8.2,
    y: 1.52,
    w: 4.63,
    fontSize: 10,
    fontFace: PPT_FONT,
    border: { type: 'solid', pt: 0.5, color: BORDER },
    colW: [2.03, 1.4, 1.2],
  });

  const bodyTableRows: PptxGenJS.TableRow[] = [
    [
      { text: '차종', options: { bold: true, color: INK, fill: { color: SURFACE } } },
      { text: '배차 대수', options: { bold: true, color: ACCENT, align: 'right', fill: { color: SURFACE } } },
      { text: '비중', options: { bold: true, color: INK, align: 'right', fill: { color: SURFACE } } },
    ],
    ...data.bodyRows.map((row) => {
      const share =
        data.kpiStats.totalVehicles > 0
          ? Math.round((row.vehicles / data.kpiStats.totalVehicles) * 100)
          : 0;
      return [
        { text: row.label, options: { bold: true, color: INK, fill: { color: BG } } },
        { text: `${row.vehicles}대`, options: { bold: true, color: INK, align: 'right' as const, fill: { color: BG } } },
        { text: `${share}%`, options: { color: MUTED, align: 'right' as const, fill: { color: BG } } },
      ];
    }),
  ];

  slide2.addTable(bodyTableRows, {
    x: 8.2,
    y: 4.75,
    w: 4.63,
    fontSize: 10,
    fontFace: PPT_FONT,
    border: { type: 'solid', pt: 0.5, color: BORDER },
    colW: [2.03, 1.4, 1.2],
  });

  // --- SLIDE 3: Requesters, Categories & Top Routes ---
  const slide3 = pres.addSlide();
  addSlideChrome(slide3, '요청자 · 품목구분 · 주요 운송 노선 통계', '3 / 3');

  slide3.addText('요청자별 배차 실적 (TOP 8)', {
    x: 0.5,
    y: 1.15,
    w: 3.9,
    h: 0.3,
    fontSize: 12,
    bold: true,
    color: INK,
    fontFace: PPT_FONT,
  });
  slide3.addTable(
    [
      [
        { text: '요청자', options: { bold: true, color: INK, fill: { color: SURFACE } } },
        { text: '건수', options: { bold: true, color: INK, align: 'right', fill: { color: SURFACE } } },
        { text: '차량', options: { bold: true, color: INK, align: 'right', fill: { color: SURFACE } } },
        { text: '완료', options: { bold: true, color: GREEN, align: 'right', fill: { color: SURFACE } } },
        { text: '절감', options: { bold: true, color: ACCENT, align: 'right', fill: { color: SURFACE } } },
      ],
      ...data.requesters.slice(0, 8).map((r) => [
        { text: r.name, options: { color: INK, fill: { color: BG } } },
        { text: `${r.count}`, options: { bold: true, color: INK, align: 'right' as const, fill: { color: BG } } },
        { text: `${r.vehicles}`, options: { color: MUTED, align: 'right' as const, fill: { color: BG } } },
        { text: `${r.completed}`, options: { color: GREEN, align: 'right' as const, fill: { color: BG } } },
        { text: `${r.optimized}`, options: { color: ACCENT, align: 'right' as const, fill: { color: BG } } },
      ]),
    ],
    {
      x: 0.5,
      y: 1.52,
      w: 3.95,
      fontSize: 9.5,
      fontFace: PPT_FONT,
      border: { type: 'solid', pt: 0.5, color: BORDER },
      colW: [1.55, 0.6, 0.6, 0.6, 0.6],
    }
  );

  slide3.addText('품목구분별 물량 통계', {
    x: 4.68,
    y: 1.15,
    w: 3.9,
    h: 0.3,
    fontSize: 12,
    bold: true,
    color: INK,
    fontFace: PPT_FONT,
  });
  slide3.addTable(
    [
      [
        { text: '품목구분', options: { bold: true, color: INK, fill: { color: SURFACE } } },
        { text: '건수', options: { bold: true, color: INK, align: 'right', fill: { color: SURFACE } } },
        { text: 'PLT', options: { bold: true, color: AMBER, align: 'right', fill: { color: SURFACE } } },
        { text: '총 중량(kg)', options: { bold: true, color: INK, align: 'right', fill: { color: SURFACE } } },
      ],
      ...data.categories.slice(0, 8).map((c) => [
        { text: c.name, options: { color: INK, fill: { color: BG } } },
        { text: `${c.count}`, options: { bold: true, color: INK, align: 'right' as const, fill: { color: BG } } },
        { text: `${c.plt.toLocaleString('ko-KR')}`, options: { color: AMBER, align: 'right' as const, fill: { color: BG } } },
        { text: `${c.weightKg.toLocaleString('ko-KR')}`, options: { color: MUTED, align: 'right' as const, fill: { color: BG } } },
      ]),
    ],
    {
      x: 4.68,
      y: 1.52,
      w: 3.95,
      fontSize: 9.5,
      fontFace: PPT_FONT,
      border: { type: 'solid', pt: 0.5, color: BORDER },
      colW: [1.45, 0.7, 0.7, 1.1],
    }
  );

  slide3.addText('주요 운송 노선 TOP 8', {
    x: 8.86,
    y: 1.15,
    w: 3.97,
    h: 0.3,
    fontSize: 12,
    bold: true,
    color: INK,
    fontFace: PPT_FONT,
  });
  slide3.addTable(
    [
      [
        { text: '구간 (출발 → 도착)', options: { bold: true, color: INK, fill: { color: SURFACE } } },
        { text: '건수', options: { bold: true, color: INK, align: 'right', fill: { color: SURFACE } } },
        { text: '차량', options: { bold: true, color: INK, align: 'right', fill: { color: SURFACE } } },
        { text: '합차', options: { bold: true, color: GREEN, align: 'right', fill: { color: SURFACE } } },
      ],
      ...data.routes.slice(0, 8).map((rt) => [
        { text: rt.route, options: { color: INK, fill: { color: BG } } },
        { text: `${rt.count}`, options: { bold: true, color: INK, align: 'right' as const, fill: { color: BG } } },
        { text: `${rt.vehicles}`, options: { color: MUTED, align: 'right' as const, fill: { color: BG } } },
        { text: `${rt.consolidated}`, options: { color: GREEN, align: 'right' as const, fill: { color: BG } } },
      ]),
    ],
    {
      x: 8.86,
      y: 1.52,
      w: 3.97,
      fontSize: 9.5,
      fontFace: PPT_FONT,
      border: { type: 'solid', pt: 0.5, color: BORDER },
      colW: [2.17, 0.6, 0.6, 0.6],
    }
  );

  await pres.writeFile({
    fileName: `선행기술팀_배차통계대시보드_${buildFileSuffix(data.periodLabel)}.pptx`,
  });
}
