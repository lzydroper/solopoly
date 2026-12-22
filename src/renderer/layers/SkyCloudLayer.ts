import { Container, Graphics } from 'pixi.js';

interface CloudSpec {
  readonly baseX: number;
  readonly baseY: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly speed: number;
  readonly alpha: number;
}

const CLOUD_SPECS: readonly CloudSpec[] = [
  { baseX: -720, baseY: -540, radiusX: 160, radiusY: 56, speed: 6, alpha: 0.42 },
  { baseX: 280, baseY: -610, radiusX: 195, radiusY: 64, speed: 4.5, alpha: 0.36 },
  { baseX: -820, baseY: 80, radiusX: 180, radiusY: 60, speed: 5.2, alpha: 0.34 },
  { baseX: 760, baseY: -220, radiusX: 170, radiusY: 58, speed: 5.8, alpha: 0.38 },
  { baseX: -360, baseY: 620, radiusX: 210, radiusY: 68, speed: 4.0, alpha: 0.35 },
  { baseX: 640, baseY: 520, radiusX: 185, radiusY: 62, speed: 4.8, alpha: 0.37 },
];

const CLOUD_WRAP_MIN_X = -1150;
const CLOUD_WRAP_MAX_X = 1250;
const CLOUD_SPAN_X = CLOUD_WRAP_MAX_X - CLOUD_WRAP_MIN_X;

/**
 * Z-0 晴空与低不透明度水彩漂浮云影层。
 * 热路径 update() 仅做标量位移，零对象分配与零日志调用。
 */
export class SkyCloudLayer {
  readonly container = new Container();
  private readonly clouds: Array<{ readonly gfx: Graphics; readonly spec: CloudSpec }> = [];

  constructor() {
    this.container.label = 'SkyCloudLayer';
    this.container.eventMode = 'none';
    this.buildClouds();
  }

  private buildClouds(): void {
    for (const spec of CLOUD_SPECS) {
      const g = new Graphics();
      // 多团叠圆构筑轻盈手绘水彩云朵
      g.ellipse(0, 0, spec.radiusX, spec.radiusY);
      g.ellipse(-spec.radiusX * 0.48, 8, spec.radiusX * 0.56, spec.radiusY * 0.72);
      g.ellipse(spec.radiusX * 0.45, 10, spec.radiusX * 0.52, spec.radiusY * 0.68);
      g.fill({ color: 0xfffdf7, alpha: spec.alpha });
      g.position.set(spec.baseX, spec.baseY);
      this.container.addChild(g);
      this.clouds.push({ gfx: g, spec });
    }
  }

  update(deltaSeconds: number, reducedMotion: boolean): void {
    if (reducedMotion || deltaSeconds <= 0) {
      return;
    }
    const clampedDt = deltaSeconds > 0.1 ? 0.1 : deltaSeconds;
    for (let i = 0; i < this.clouds.length; i += 1) {
      const item = this.clouds[i]!;
      let nextX = item.gfx.position.x + item.spec.speed * clampedDt;
      if (nextX > CLOUD_WRAP_MAX_X) {
        nextX -= CLOUD_SPAN_X;
      }
      item.gfx.position.x = nextX;
    }
  }

  dispose(): void {
    this.container.destroy({ children: true, texture: false, textureSource: false });
    this.clouds.length = 0;
  }
}
