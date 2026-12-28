import { Container, Graphics } from 'pixi.js';
import type { MapNode } from '../../config/mapArchipelagoV2.ts';
import type { GameConfig, GameState } from '../../engine/state.ts';
import type { NodeId, PlayerId } from '../../types/ids.ts';
import { forecastRoute, plotCourse, type RouteTone } from '../routePlan.ts';

const colors: Record<RouteTone, number> = {
  gold: 0xffca58, robot: 0xd397ff, secret: 0xb4a5ff, danger: 0xff6354, stamp: 0x38efb9,
};

export class NavigationLayer {
  readonly container = new Container();
  private readonly lines = new Graphics();
  private readonly ends = new Graphics();
  private elapsed = 0;

  constructor() {
    this.container.eventMode = 'none';
    this.container.addChild(this.lines, this.ends);
  }

  render(config: GameConfig, state: GameState, nodes: ReadonlyMap<NodeId, MapNode>,
    viewer: PlayerId, goal: NodeId | null, option: number | null, astral: boolean): void {
    const g = this.lines.clear();
    this.ends.clear();
    const fork = state.pendingInteraction;
    const first = option !== null && fork?.kind === 'JUNCTION_CHOICE' && fork.playerId === viewer
      ? fork.options[option] : null;
    const forecast = first && fork?.kind === 'JUNCTION_CHOICE' ? forecastRoute(config, state, fork, first) : null;
    const course = goal && !forecast ? plotCourse(config, state, viewer, goal) : null;
    const normal = astral ? colors.gold : 0xb67013;
    const accent = astral ? 0x6ce9ff : 0x136682;
    const draw = (a: MapNode, b: MapNode, certain: boolean, color: number) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length < 50) return;
      const ux = dx / length;
      const uy = dy / length;
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color, width: 14, alpha: certain ? 0.28 : 0.13 });
      for (let d = 23; d < length - 23; d += certain ? length : 15) {
        const end = Math.min(length - 23, d + (certain ? length : 7));
        g.moveTo(a.x + ux * d, a.y + uy * d).lineTo(a.x + ux * end, a.y + uy * end);
      }
      g.stroke({ color, width: certain ? 5 : 4, cap: 'round' });
    };
    if (course) {
      for (let i = 1; i < course.length; i++) draw(nodes.get(course[i - 1]!)!, nodes.get(course[i]!)!, false, accent);
    }
    if (forecast) {
      for (const { from, to, certain } of forecast.segments) {
        const tone = forecast.ends.get(to);
        draw(nodes.get(from)!, nodes.get(to)!, certain, tone && tone !== 'gold' ? colors[tone] : normal);
      }
      for (const [id, tone] of forecast.ends) {
        const n = nodes.get(id)!;
        const color = tone === 'gold' ? normal : colors[tone];
        this.ends.circle(n.x, n.y, 30).stroke({ color, alpha: 0.25, width: 12 });
        this.ends.circle(n.x, n.y, 30).stroke({ color, width: 3 });
        this.ends.poly([n.x, n.y - 46, n.x + 6, n.y - 40, n.x, n.y - 34, n.x - 6, n.y - 40]).fill(color);
      }
    }
    const target = goal && nodes.get(goal);
    if (target) {
      const { x, y } = target;
      g.circle(x, y, 26).stroke({ color: accent, width: 4 });
      g.moveTo(x, y - 24).lineTo(x, y - 58).stroke({ color: accent, width: 3 });
      g.poly([x, y - 58, x + 24, y - 50, x, y - 42]).fill(accent).stroke({ color: 0x173653, width: 1.5 });
    }
  }

  update(dt: number, reduced: boolean): void {
    this.elapsed += dt;
    this.ends.alpha = reduced ? 1 : 0.8 + Math.sin(this.elapsed * 4) * 0.2;
  }

  dispose(): void {
    this.container.destroy({ children: true });
  }
}
