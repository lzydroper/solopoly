import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { MapDefinition, MapNode } from '../../config/mapArchipelagoV2.ts';
import type { DomainEvent } from '../../engine/events.ts';
import type { NodeId } from '../../types/ids.ts';

const gold = 0xffcc57;
const aqua = 0x68efff;

export class CueLayer {
  readonly container = new Container();
  private cues: { root: Container; age: number; duration: number; signal: boolean; animate: (t: number) => void }[] = [];

  constructor() { this.container.eventMode = 'none'; }

  private add(
    x: number, y: number, duration: number,
    make: (g: Graphics, root: Container) => (t: number) => void,
    signal = false,
  ) {
    const root = signal ? new Container() : new Graphics();
    root.position.set(x, y);
    const graphic = root instanceof Graphics ? root : root.addChild(new Graphics());
    const animate = make(graphic, root);
    this.container.addChild(root);
    this.cues.push({ root, age: 0, duration, animate, signal });
  }

  signal(n: MapNode, message: string, ping: boolean, icon?: Texture) {
    this.add(n.x, n.y, 3.5, (g, root) => {
      const tint = ping ? aqua : gold;
      if (ping) {
        g.circle(0, 0, 32).stroke({ color: tint, width: 4 });
        g.poly([-8,-48,0,-35,8,-48]).fill(tint);
      }
      const bubble = new Container();
      const text = new Text({
        text: message,
        resolution: 2,
        style: { fontSize: 16, fill: tint, fontWeight: 'bold', stroke: { color: 0x091026, width: 4 } },
      });
      text.anchor.set(0.5);
      const sprite = icon && icon !== Texture.EMPTY ? new Sprite(icon) : null;
      if (sprite) {
        const width = text.width + 50;
        const bg = new Graphics();
        bg.roundRect(-width/2, -18, width, 36, 17).fill({ color: 0x101b32, alpha: 0.95 })
          .stroke({ color: tint, width: 1.5 });
        bubble.addChild(bg, sprite);
        sprite.anchor.set(0.5);
        sprite.x = 21 - width/2;
        sprite.width = sprite.height = 26;
        text.x = 14;
      }
      bubble.addChild(text);
      bubble.y = -66;
      root.addChild(bubble);
      return t => {
        bubble.y = -66 - 6 * Math.abs(Math.sin(t * Math.PI * 4));
        if (sprite) {
          sprite.rotation = 0.19 * Math.sin(t * Math.PI * 8);
          sprite.scale.set((26 + 6 * Math.sin(t * Math.PI * 6)) / sprite.texture.width);
        }
      };
    }, true);
  }

  play(event: DomainEvent, map: MapDefinition, lookup: ReadonlyMap<NodeId, MapNode>) {
    if (event.type === 'bridge:toggled') {
      const b = map.bridges.find(item => item.id === event.bridgeId);
      if (!b) return;
      const a = lookup.get(b.from)!, z = lookup.get(b.to)!;
      const angle = Math.atan2(z.y-a.y,z.x-a.x);
      const length = Math.hypot(z.y-a.y,z.x-a.x);
      for (let i=1;i<12;i++) {
        const u = i/12, x = a.x+(z.x-a.x)*u, y = a.y+(z.y-a.y)*u;
        this.add(x,y,0.55,g => {
          g.roundRect(-length/26,-6,length/13,12,2).fill(event.isOpen ? aqua : 0xdfa05d).stroke({color:0x603324,width:1});
          g.rotation = angle;
          return t => {
            const drop = event.isOpen ? 1-t : t;
            g.rotation = angle + (i%2 ? 1 : -1)*drop*2;
            g.y = y + drop*drop*(32+i%3*17);
            g.alpha = 1-drop*0.7;
          };
        });
      }
    } else if (event.type === 'harbor:settled' && event.stamps >= 3) {
      const harbor = map.nodes.find(n => n.terrain === 'start');
      if (!harbor) return;
      const full = event.stamps === 5;
      this.add(harbor.x, harbor.y, full ? 0.94 : 0.65, g => {
        g.ellipse(0, 0, 57, 38).stroke({ color: gold, width: 2.5 });
        g.ellipse(0, 0, 65, 43).stroke({ color: 0xfff8c3, width: 1, alpha: 0.9 });
        if (full) {
          for (let i = 0; i < 18; i++) {
            const a = i * Math.PI / 9;
            const x = Math.cos(a), y = Math.sin(a);
            g.moveTo(43*x,43*y).lineTo(87*x,87*y).stroke({ color: gold, width: 2.5, alpha: 0.65 });
          }
        }
        return t => {
          g.scale.set(0.36 + (1 - (1 - t) ** 3) * 1.15);
          g.alpha = 1 - t;
        };
      });
    } else if (event.type === 'property:upgraded' || event.type === 'property:bought' ||
      event.type === 'property:evolved' || event.type === 'property:boughtOut') {
      const n = lookup.get(event.nodeId);
      if (!n) return;
      const level = event.type === 'property:upgraded' ? event.toLevel : event.type === 'property:evolved' ? 4 : 1;
      const wonder = event.type === 'property:evolved' && event.branch === 'wonder';
      const deed = event.type === 'property:boughtOut';
      this.add(n.x,n.y,0.62,g => {
        if (deed) {
          g.roundRect(-21,-54,42,47,4).fill(0xffefd1).stroke({color:0x975615,width:2});
          for (let i=0;i<3;i++) g.rect(-12,-44+i*7,24-i*4,2).fill(0x83592b);
          g.circle(10,-15,9).fill(0xc73224).stroke({color:gold,width:2});
        } else if (wonder) {
          g.poly([0,-66,17,-31,0,-7,-17,-31]).fill(0xba85fe).stroke({color:aqua,width:3});
          for (const y of [-15,-35]) g.ellipse(0,y,31,9).stroke({color:gold,width:3});
        } else {
          for (let i=0;i<level;i++) {
            const x = (i-(level-1)/2)*13, h = 18 + level*5 + i%2*13;
            g.rect(x-6,-h,12,h).fill(0x375579).stroke({color:gold,width:2});
            g.poly([x-9,-h,x,-h-12,x+9,-h]).fill(level===4 ? 0xef5432 : gold);
            g.rect(x-2,-h+6,4,6).fill(0xffefa2);
          }
        }
        return t => {
          const rise = Math.min(t*2,1);
          g.scale.y = deed ? 1 : rise;
          g.y = n.y - (deed ? 60*(1-rise)**2 : 0);
          g.rotation = deed ? -0.2 + rise*0.36 : 0;
        };
      });
    }
  }

  update(dt: number, reduced: boolean) {
    for (let i = this.cues.length - 1; i >= 0; i--) {
      const cue = this.cues[i]!;
      cue.age += dt;
      const t = cue.age / cue.duration;
      if (t >= 1 || (reduced && !cue.signal)) {
        cue.root.destroy({ children: true });
        this.cues.splice(i,1);
      } else if (!reduced) {
        cue.root.alpha = 1;
        cue.animate(t);
        cue.root.alpha *= Math.min(1,(1-t)*8);
      }
    }
  }

  clear() {
    for (const cue of this.cues) cue.root.destroy({ children: true });
    this.cues.length = 0;
  }
}
