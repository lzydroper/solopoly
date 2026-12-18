import { CAMERA_DRAG_THRESHOLD_PX } from './constants.ts';

export interface PlatformConfig {
  readonly isMobile: boolean;
  readonly isLandscapeCompact: boolean;
  readonly dprCap: number;
  readonly maxParticles: number;
  readonly maxFloatingTexts: number;
  readonly dragThresholdPx: number;
}

const DESKTOP_PARTICLE_LIMIT = 120;
const DESKTOP_FLOATING_TEXT_LIMIT = 24;

/**
 * 第 ④ 层 SSOT：端侧自适应参数。
 * 移动端粒子并发上限自动为桌面 50%，DPR 封顶 2，守住移动 ≤ 150 MB 内存预算。
 */
export function detectPlatformConfig(
  viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280,
  viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 720,
  devicePixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio : 1,
): PlatformConfig {
  const safeW = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280;
  const safeH = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 720;
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;

  const isMobile = safeW < 768;
  const isLandscapeCompact = safeW > safeH && safeH < 520;
  const particleFactor = isMobile ? 0.5 : 1;

  return {
    isMobile,
    isLandscapeCompact,
    dprCap: Math.min(Math.max(safeDpr, 1), 2),
    maxParticles: Math.round(DESKTOP_PARTICLE_LIMIT * particleFactor),
    maxFloatingTexts: Math.round(DESKTOP_FLOATING_TEXT_LIMIT * particleFactor),
    dragThresholdPx: CAMERA_DRAG_THRESHOLD_PX,
  };
}
