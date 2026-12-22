import type { BgmId } from '../types/ids.ts';

export interface BgmTrack {
  readonly id: BgmId;
  readonly title: string;
  readonly src: string;
  readonly defaultOrder: number;
}

/**
 * 可扩展多曲目 Lyria BGM 流式歌单清单。
 * 严格约束：播放端必须使用 HTML5 <audio preload="none"> 按需流式加载，
 * 严禁使用 Web Audio decodeAudioData 整首解码为 PCM。
 */
export const BGM_PLAYLIST: readonly BgmTrack[] = [
  {
    id: 'skyward_cartography',
    title: 'Skyward Cartography',
    src: '/assets/audio/bgm/skyward_cartography.m4a',
    defaultOrder: 1,
  },
  {
    id: 'distant_horizon',
    title: 'Distant Horizon',
    src: '/assets/audio/bgm/distant_horizon.m4a',
    defaultOrder: 2,
  },
  {
    id: 'catharsis',
    title: 'Catharsis',
    src: '/assets/audio/bgm/catharsis.m4a',
    defaultOrder: 3,
  },
  {
    id: 'cloud_gen_shin',
    title: 'Cloud Gen Shin',
    src: '/assets/audio/bgm/cloud_gen_shin.m4a',
    defaultOrder: 4,
  },
] as const;

export function getBgmTrackById(id: BgmId): BgmTrack | undefined {
  return BGM_PLAYLIST.find((track) => track.id === id);
}
