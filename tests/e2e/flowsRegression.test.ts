import { describe, expect, it } from 'vitest';
import { decideAiCommand } from '../../src/ai/agent.ts';
import {
  AudioManager,
  type HtmlAudioEventType,
  type HtmlAudioLike,
} from '../../src/audio/audioManager.ts';
import { SfxSynth } from '../../src/audio/sfxSynth.ts';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { FIXED_PLAYBACK_MS, TOTAL_ITEM_COUNT } from '../../src/config/constants.ts';
import { TALENT_DEFINITIONS } from '../../src/config/entities.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import type { GameCommand } from '../../src/engine/commands.ts';
import type { DomainEvent } from '../../src/engine/events.ts';
import { executeCommand } from '../../src/engine/reducer.ts';
import {
  createInitialGameState,
  type GameConfig,
  type GameState,
  type PendingInteraction,
} from '../../src/engine/state.ts';
import {
  EventPlaybackController,
  resolveEventPlaybackDurationMs,
} from '../../src/runtime/playbackController.ts';
import { LocalSessionTransport } from '../../src/runtime/transport.ts';
import { resolveRunEndFromTransition } from '../../src/state/gameStore.ts';
import {
  extractCompendiumProgress,
  recordRunConclusion,
} from '../../src/storage/compendium.ts';
import {
  createPersistenceManager,
  type StorageLike,
  type StorageNotice,
} from '../../src/storage/persistence.ts';
import { ok } from '../../src/types/result.ts';
import {
  buildNewGameOptions,
  DEFAULT_LOBBY_DRAFT,
  resolveLobbyResumeCard,
} from '../../src/ui/lobby/lobbyModel.ts';

const CONFIG: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

class InMemoryStorage implements StorageLike {
  readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

class ReadOnlyBrokenStorage implements StorageLike {
  getItem(): string | null {
    return null;
  }
  setItem(): void {
    const err = new Error('QuotaExceededError: private browsing disabled storage');
    err.name = 'QuotaExceededError';
    throw err;
  }
  removeItem(): void {
    throw new Error('SecurityError');
  }
}

function createMockHtmlAudio(rejectPlayFirst = true): {
  audio: HtmlAudioLike;
  setAllowPlay: (allow: boolean) => void;
  getPlayAttempts: () => number;
} {
  let allowPlay = !rejectPlayFirst;
  let playAttempts = 0;
  let isPaused = true;
  const listeners = new Map<HtmlAudioEventType, Set<() => void>>();

  const audio: HtmlAudioLike = {
    src: '',
    preload: 'none',
    loop: false,
    volume: 0.4,
    muted: false,
    get paused() {
      return isPaused;
    },
    play() {
      playAttempts += 1;
      if (!allowPlay) {
        const err = new Error('The play() request was interrupted by browser autoplay policy');
        err.name = 'NotAllowedError';
        return Promise.reject(err);
      }
      isPaused = false;
      listeners.get('playing')?.forEach((fn) => fn());
      return Promise.resolve();
    },
    pause() {
      isPaused = true;
      listeners.get('pause')?.forEach((fn) => fn());
    },
    addEventListener(type, listener) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
  };

  return {
    audio,
    setAllowPlay: (allow: boolean) => {
      allowPlay = allow;
    },
    getPlayAttempts: () => playAttempts,
  };
}

function dispatchOk(
  state: GameState,
  command: GameCommand,
): { nextState: GameState; events: readonly DomainEvent[] } {
  const res = executeCommand(state, command, CONFIG);
  if (!res.ok) {
    throw new Error(
      `Expected command ${command.type} to succeed, got ${res.error.code} (${res.error.messageKey})`,
    );
  }
  return res.value;
}

describe('Story 5.3 — EXPERIENCE.md Flow 1–3 双端核心旅程全回归套件', () => {
  it('Flow 1（桌面端 · 认知建立、购地连携、巡视补贴、远程敕建升级、图鉴闭环与无痕降级）', () => {
    // 1. S01 冷启动改名与自定义新局 -> 通过 LocalSessionTransport 派发
    const options = buildNewGameOptions(
      {
        ...DEFAULT_LOBBY_DRAFT,
        humanName: '星海领航员',
        aiCount: 3,
        victoryMode: 'dual',
        cashGoal: DEFAULT_BALANCE_CONFIG.defaultCashGoal,
      },
      'flow-1-seed',
    );
    expect(options.humanName).toBe('星海领航员');
    expect(options.aiPlayerIds).toHaveLength(3);
    expect(TOTAL_ITEM_COUNT).toBe(13);

    let state = createInitialGameState(options, CONFIG);
    const transport = new LocalSessionTransport();
    const dispatchedTypes: string[] = [];
    transport.setHandler((envelope) => {
      const cmd = envelope.payload as GameCommand;
      const res = executeCommand(state, cmd, CONFIG);
      if (!res.ok) return res;
      state = res.value.nextState;
      dispatchedTypes.push(cmd.type);
      return ok(undefined);
    });

    // 2. 购地建立相邻连携（harbor_02 + harbor_03）触发悬赏①
    state = {
      ...state,
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'TILE_ACTION',
        playerId: 'human',
        nodeId: 'harbor_02',
        actions: ['BUY', 'SKIP'],
      },
      players: {
        ...state.players,
        human: {
          ...state.players.human!,
          position: 'harbor_02',
          cash: 3000,
          timber: 10,
          crystal: 6,
          items: ['remote_dice', 'evolution_blueprint'],
        },
      },
    };
    const buyFirstCmd: GameCommand = {
      type: 'BUY_PROPERTY',
      actorId: 'human',
      clientSeq: 1,
      nodeId: 'harbor_02',
    };
    const buyFirst = transport.dispatch({
      type: buyFirstCmd.type,
      actorId: buyFirstCmd.actorId,
      clientSeq: buyFirstCmd.clientSeq,
      payload: buyFirstCmd,
    });
    expect(buyFirst.ok).toBe(true);
    expect(state.nodes.harbor_02?.ownerId).toBe('human');
    expect(state.nodes.harbor_02?.level).toBe(1);

    // 购买相邻格 harbor_03 触发相邻连携与悬赏① bounty_synergy_start
    state = {
      ...state,
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'TILE_ACTION',
        playerId: 'human',
        nodeId: 'harbor_03',
        actions: ['BUY', 'SKIP'],
      },
      players: {
        ...state.players,
        human: { ...state.players.human!, position: 'harbor_03' },
      },
    };
    const buySecondRes = dispatchOk(state, {
      type: 'BUY_PROPERTY',
      actorId: 'human',
      clientSeq: 2,
      nodeId: 'harbor_03',
    });
    state = buySecondRes.nextState;
    expect(state.nodes.harbor_03?.ownerId).toBe('human');
    expect(state.players.human!.completedBounties).toContain('bounty_synergy_start');

    // 3. 巡视己方地（40% 巡视补贴）与免费就地升级
    const prePatrolCash = state.players.human!.cash;
    state = {
      ...state,
      phase: 'PRE_ROLL_ACTION',
      pendingInteraction: null,
      players: {
        ...state.players,
        human: {
          ...state.players.human!,
          position: 'harbor_02',
          lastNodeId: 'harbor_01',
          items: ['remote_dice', 'evolution_blueprint'],
        },
      },
    };
    // 遥控骰步进 1 格到己方相邻地 harbor_03（验证巡视补贴到账与就地免费升级）
    const moveRes = dispatchOk(state, {
      type: 'USE_ITEM',
      actorId: 'human',
      clientSeq: 3,
      itemId: 'remote_dice',
      diceValue: 1,
    });
    state = moveRes.nextState;
    let landingEvents: readonly DomainEvent[] = moveRes.events;
    if (state.pendingInteraction?.kind === 'JUNCTION_CHOICE') {
      const nextToOwned = state.pendingInteraction.options.includes('harbor_03')
        ? 'harbor_03'
        : state.pendingInteraction.options[0]!;
      const chooseRes = dispatchOk(state, {
        type: 'CHOOSE_JUNCTION',
        actorId: 'human',
        clientSeq: 4,
        nextNodeId: nextToOwned,
      });
      state = chooseRes.nextState;
      landingEvents = chooseRes.events;
    }
    expect(state.players.human!.position).toBe('harbor_03');
    expect(landingEvents.some((ev) => ev.type === 'inspection:paid')).toBe(true);
    expect(state.players.human!.cash).toBeGreaterThan(prePatrolCash);
    expect(state.pendingInteraction?.kind).toBe('TILE_ACTION');

    // 就地升级 harbor_03（Lv.1 -> Lv.2）
    const localUp = dispatchOk(state, {
      type: 'UPGRADE_PROPERTY',
      actorId: 'human',
      clientSeq: 5,
      nodeId: 'harbor_03',
      isRemote: false,
    });
    state = localUp.nextState;
    expect(state.nodes.harbor_03?.level).toBe(2);

    // 4. 免费远程升级被拒（须消耗 evolution_blueprint），使用远程敕建卷成功升 Lv.2
    const blockedFreeRemote = executeCommand(
      state,
      {
        type: 'UPGRADE_PROPERTY',
        actorId: 'human',
        clientSeq: 6,
        nodeId: 'harbor_02',
        isRemote: true,
      },
      CONFIG,
    );
    expect(blockedFreeRemote.ok).toBe(false);
    if (!blockedFreeRemote.ok) {
      expect(blockedFreeRemote.error.code).toBe('REMOTE_EVOLUTION_REQUIRES_BLUEPRINT');
    }

    const remoteWithBlueprint = dispatchOk(state, {
      type: 'USE_ITEM',
      actorId: 'human',
      clientSeq: 7,
      itemId: 'evolution_blueprint',
      targetNodeId: 'harbor_02',
    });
    state = remoteWithBlueprint.nextState;
    expect(state.nodes.harbor_02?.level).toBe(2);

    // 5. S15 图鉴收藏写入（道具/遗物增量提取与持久化）
    const storage = new InMemoryStorage();
    const persistence = createPersistenceManager({ storage });
    const initialCompendium = persistence.loadMetaCompendium();
    expect(initialCompendium.ok).toBe(true);
    if (!initialCompendium.ok) {
      throw new Error('Failed to load initial meta compendium');
    }
    const enrichedState: GameState = {
      ...state,
      players: {
        ...state.players,
        human: {
          ...state.players.human!,
          items: ['remote_dice', 'rps_robot'],
          relics: ['golden_abacus'],
        },
      },
    };
    const compResult = extractCompendiumProgress(
      initialCompendium.value,
      state,
      enrichedState,
      remoteWithBlueprint.events,
    );
    expect(compResult.nextRecord.unlockedItems).toContain('remote_dice');
    expect(compResult.nextRecord.unlockedItems).toContain('rps_robot');
    expect(compResult.nextRecord.unlockedRelics).toContain('golden_abacus');
    expect(persistence.saveMetaCompendium(compResult.nextRecord).ok).toBe(true);

    // 6. 异常分支：无痕模式本地存储禁写 -> 平滑降级内存模式 + 非阻塞提示 + 不白屏不卡局
    const notices: StorageNotice[] = [];
    const incognitoPersistence = createPersistenceManager({
      storage: new ReadOnlyBrokenStorage(),
      onNotice: (n) => notices.push(n),
    });
    const saveFallback = incognitoPersistence.saveActiveRun(enrichedState);
    expect(saveFallback.ok).toBe(true);
    expect(incognitoPersistence.isMemoryFallback()).toBe(true);
    expect(notices.length).toBeGreaterThanOrEqual(1);
    const reloadFromMemory = incognitoPersistence.loadActiveRun();
    expect(reloadFromMemory.ok).toBe(true);
    expect(reloadFromMemory.ok && reloadFromMemory.value?.state.players.human?.name).toBe(
      '星海领航员',
    );
    expect(dispatchedTypes).toContain('BUY_PROPERTY');
  });

  it('Flow 2（移动端竖/横屏 · 续玩100%中断原位恢复、黑市操盘、遗物前置天赋、4章回港爆发与自动播放降级）', async () => {
    const sharedStorage = new InMemoryStorage();
    const writer = createPersistenceManager({ storage: sharedStorage });

    const base = createInitialGameState(
      buildNewGameOptions({ ...DEFAULT_LOBBY_DRAFT, aiCount: 2 }, 'flow-2-seed'),
      CONFIG,
    );

    // 1. 跨刷新/进程回收 100% 原位恢复验证（覆盖 4 类关键中断态）
    const pendingCases: readonly { phase: GameState['phase']; pending: PendingInteraction }[] = [
      {
        phase: 'MOVING',
        pending: {
          kind: 'JUNCTION_CHOICE',
          playerId: 'human',
          nodeId: 'harbor_02',
          options: ['harbor_03', 'harbor_08'],
          remainingSteps: 3,
          lookaheads: {
            harbor_03: {
              firstStepNodeId: 'harbor_03',
              maxDepth: 3,
              reachableNodeIds: ['harbor_03', 'harbor_04'],
              checkpoints: [],
              secrets: [],
              buyableNodes: ['harbor_03', 'harbor_04'],
              facilities: [],
              chokepoints: [],
              portals: [],
              hazards: [],
            },
            harbor_08: {
              firstStepNodeId: 'harbor_08',
              maxDepth: 3,
              reachableNodeIds: ['harbor_08', 'harbor_07'],
              checkpoints: [],
              secrets: [],
              buyableNodes: [],
              facilities: ['harbor_08', 'harbor_07'],
              chokepoints: [],
              portals: [],
              hazards: [],
            },
          },
        },
      },
      {
        phase: 'LANDING_SETTLEMENT',
        pending: {
          kind: 'FIRST_DISCOVERY_CHOICE',
          playerId: 'human',
          nodeId: 'peak_10',
        },
      },
      {
        phase: 'LANDING_SETTLEMENT',
        pending: {
          kind: 'MYSTERY_CHOICE',
          playerId: 'human',
          nodeId: 'harbor_09',
          eventId: 'starlight_coffer',
        },
      },
      {
        phase: 'LANDING_SETTLEMENT',
        pending: {
          kind: 'PORTAL_CHOICE',
          playerId: 'human',
          nodeId: 'peak_11',
          targetNodeId: 'peninsula_13',
        },
      },
    ];

    for (const item of pendingCases) {
      const pendingState: GameState = {
        ...base,
        phase: item.phase,
        pendingInteraction: item.pending,
      };
      expect(writer.saveActiveRun(pendingState).ok).toBe(true);

      // 模拟页面刷新后全新 PersistenceManager 实例读取摘要与全量态
      const afterReload = createPersistenceManager({ storage: sharedStorage });
      const resumeCard = resolveLobbyResumeCard(afterReload);
      expect(resumeCard.hasResume).toBe(true);
      expect(resumeCard.corruptedDetected).toBe(false);

      const loaded = afterReload.loadActiveRun();
      expect(loaded.ok).toBe(true);
      expect(loaded.ok && loaded.value?.state.pendingInteraction).toEqual(item.pending);
    }

    // 2. 实际执行岔路（推进离开 harbor_02 且步数消耗）、首登秘境、奇遇、星门跃迁
    let state: GameState = {
      ...base,
      phase: 'MOVING',
      pendingInteraction: pendingCases[0]!.pending,
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_02', lastNodeId: 'harbor_01' },
      },
    };
    state = dispatchOk(state, {
      type: 'CHOOSE_JUNCTION',
      actorId: 'human',
      clientSeq: 1,
      nextNodeId: 'harbor_03',
    }).nextState;
    expect(state.players.human!.position).not.toBe('harbor_02');
    if (state.pendingInteraction?.kind === 'JUNCTION_CHOICE') {
      expect(state.pendingInteraction.remainingSteps).toBeLessThan(3);
    }

    state = dispatchOk(
      { ...base, phase: 'LANDING_SETTLEMENT', pendingInteraction: pendingCases[1]!.pending },
      { type: 'RESOLVE_FIRST_DISCOVERY', actorId: 'human', clientSeq: 2, choice: 'GOLD' },
    ).nextState;
    expect(state.pendingInteraction?.kind).not.toBe('FIRST_DISCOVERY_CHOICE');

    state = dispatchOk(
      { ...base, phase: 'LANDING_SETTLEMENT', pendingInteraction: pendingCases[2]!.pending },
      { type: 'RESOLVE_MYSTERY_CHOICE', actorId: 'human', clientSeq: 3, choice: 'SAFE' },
    ).nextState;
    expect(state.pendingInteraction).toBeNull();

    state = dispatchOk(
      {
        ...base,
        phase: 'LANDING_SETTLEMENT',
        pendingInteraction: pendingCases[3]!.pending,
        players: { ...base.players, human: { ...base.players.human!, position: 'peak_11' } },
      },
      { type: 'RESOLVE_PORTAL_CHOICE', actorId: 'human', clientSeq: 4, warp: true },
    ).nextState;
    expect(state.players.human!.position).toBe('peninsula_13');

    // 3. 发动「市场操盘书」+ 黑市高位限额抛售
    state = {
      ...base,
      phase: 'PRE_ROLL_ACTION',
      pendingInteraction: null,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          timber: 8,
          crystal: 4,
          items: ['market_manipulator'],
        },
      },
    };
    const manipRes = dispatchOk(state, {
      type: 'USE_MARKET_MANIPULATOR',
      actorId: 'human',
      clientSeq: 5,
    });
    state = manipRes.nextState;
    expect(state.marketSurgeTurnsRemaining).toBeGreaterThan(0);

    const cashBeforeSell = state.players.human!.cash;
    const sellRes = dispatchOk(state, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      clientSeq: 6,
      resource: 'timber',
      side: 'SELL',
      quantity: 3,
    });
    state = sellRes.nextState;
    expect(state.players.human!.cash).toBeGreaterThan(cashBeforeSell);
    expect(state.players.human!.timber).toBe(5);

    // 4. 遗物前置不消耗解锁 T2 天赋（synergy_network 需要前置 expedition_dividend + 1 遗物）
    const tier2Talent = TALENT_DEFINITIONS.synergy_network;
    expect(tier2Talent.requiredRelics).toBe(1);
    expect(tier2Talent.prerequisite).toBe('expedition_dividend');
    const talentReadyState: GameState = {
      ...base,
      phase: 'PRE_ROLL_ACTION',
      pendingInteraction: null,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          crystal: 10,
          relics: ['golden_abacus'],
          talents: ['expedition_dividend'],
        },
      },
    };
    const unlockRes = dispatchOk(talentReadyState, {
      type: 'UNLOCK_TALENT',
      actorId: 'human',
      clientSeq: 7,
      talentId: 'synergy_network',
    });
    expect(unlockRes.nextState.players.human!.talents).toContain('synergy_network');
    // 关键断言：遗物仅作为前置条件，绝不消耗
    expect(unlockRes.nextState.players.human!.relics).toEqual(['golden_abacus']);

    // 5. 4 章回港爆发清算与宝库晋升
    const harborReturnState: GameState = {
      ...base,
      phase: 'PRE_ROLL_ACTION',
      pendingInteraction: null,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_02',
          lastNodeId: 'harbor_03',
          stamps: ['glacier', 'peninsula', 'lava', 'reef'],
          cash: 1200,
          items: ['remote_dice'],
        },
      },
    };
    let settleState = dispatchOk(harborReturnState, {
      type: 'USE_ITEM',
      actorId: 'human',
      clientSeq: 8,
      itemId: 'remote_dice',
      diceValue: 1,
    }).nextState;
    if (settleState.pendingInteraction?.kind === 'JUNCTION_CHOICE') {
      const toHarbor = settleState.pendingInteraction.options.includes('harbor_01')
        ? 'harbor_01'
        : settleState.pendingInteraction.options[0]!;
      settleState = dispatchOk(settleState, {
        type: 'CHOOSE_JUNCTION',
        actorId: 'human',
        clientSeq: 9,
        nextNodeId: toHarbor,
      }).nextState;
    }
    expect(settleState.players.human!.position).toBe('harbor_01');
    expect(settleState.players.human!.stamps).toEqual([]);
    expect(settleState.players.human!.cash).toBeGreaterThan(1200);
    expect(settleState.players.human!.cumulativeSettledGold).toBeGreaterThan(0);

    // 6. 异常分支：浏览器自动播放策略拦截（NotAllowedError）静默降级纯 SFX + 首次手势解锁 BGM
    const mockAudio = createMockHtmlAudio(true);
    const sfxPlayed: string[] = [];
    const mockSfx = {
      play: (id: string) => sfxPlayed.push(id),
      setVolume: () => {},
      setMuted: () => {},
      unlock: () => {},
      dispose: () => {},
    } as unknown as SfxSynth;
    const audioMgr = new AudioManager({
      createAudioElement: () => mockAudio.audio,
      sfxSynth: mockSfx,
    });
    await audioMgr.playCurrentBgm();
    expect(audioMgr.getSnapshot().autoplayBlocked).toBe(true);
    expect(audioMgr.getSnapshot().isBgmPlaying).toBe(false);
    // 静默降级下纯 SFX 仍可正常播放
    audioMgr.playSfx('dice_roll');
    expect(sfxPlayed).toEqual(['dice_roll']);

    // 模拟首次用户手势后浏览器放行自动播放
    mockAudio.setAllowPlay(true);
    audioMgr.unlockWithUserGesture();
    await Promise.resolve();
    await Promise.resolve();
    expect(audioMgr.getSnapshot().autoplayBlocked).toBe(false);
    expect(audioMgr.getSnapshot().isBgmPlaying).toBe(true);
    audioMgr.dispose();
  });

  it('Flow 3（双端 · 定速播演、护盾抉择、债务赎身/机器人欠费恢复/破产、脚下道具、强买、传送石、Lv.4双进化与无尽模式）', () => {
    const base = createInitialGameState(
      buildNewGameOptions({ ...DEFAULT_LOBBY_DRAFT, aiCount: 2, cashGoal: 10000 }, 'flow-3-seed'),
      CONFIG,
    );
    const aiId = base.playerOrder[1]!;

    // 1. 固定节奏有序事件播演（遵循 SSOT 时长常量且无倍速）+ AI 确定性决策
    const stepEvtHuman: DomainEvent = {
      type: 'token:stepped',
      playerId: 'human',
      fromNodeId: 'harbor_01',
      toNodeId: 'harbor_02',
      remainingSteps: 1,
    };
    const stepEvtAi: DomainEvent = {
      type: 'token:stepped',
      playerId: aiId,
      fromNodeId: 'harbor_01',
      toNodeId: 'harbor_02',
      remainingSteps: 1,
    };
    const isHumanActor = (pid: string): boolean => pid === 'human';
    expect(resolveEventPlaybackDurationMs(stepEvtHuman, isHumanActor, false)).toBe(
      FIXED_PLAYBACK_MS.HUMAN_STEP,
    );
    expect(resolveEventPlaybackDurationMs(stepEvtAi, isHumanActor, false)).toBe(
      FIXED_PLAYBACK_MS.AI_STEP,
    );
    // reduced-motion 保持统一舒缓步进节奏，绝不加速棋子
    expect(resolveEventPlaybackDurationMs(stepEvtHuman, isHumanActor, true)).toBe(
      FIXED_PLAYBACK_MS.HUMAN_STEP,
    );

    const playedEvents: string[] = [];
    const controller = new EventPlaybackController({
      scheduler: {
        setTimeout: (cb) => {
          cb();
          return 1;
        },
        clearTimeout: () => {},
      },
      isReducedMotion: () => false,
    });
    controller.enqueue([stepEvtHuman, stepEvtAi], {
      isHumanActor,
      onEvent: (e) => {
        if (e.type === 'token:stepped') {
          playedEvents.push(`${e.type}:${e.playerId}`);
        }
      },
    });
    expect(playedEvents).toEqual([`token:stepped:human`, `token:stepped:${aiId}`]);
    controller.dispose();

    const aiTurnState: GameState = {
      ...base,
      activePlayerIndex: 1,
      activePlayerId: aiId,
      phase: 'PRE_ROLL_ACTION',
    };
    const aiCmd = decideAiCommand(aiTurnState, aiId, CONFIG);
    expect(aiCmd).not.toBeNull();
    expect(aiCmd!.actorId).toBe(aiId);

    // 2. 高危过路费自主护盾抉择
    const shieldState: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      nodes: {
        ...base.nodes,
        lava_02: { ...base.nodes.lava_02!, ownerId: aiId, level: 3 },
      },
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'lava_02', shieldStacks: 1, cash: 1000 },
      },
      pendingInteraction: {
        kind: 'SHIELD_CHOICE',
        playerId: 'human',
        nodeId: 'lava_02',
        rawToll: 900,
        shieldedToll: 270,
      },
    };
    const afterShield = dispatchOk(shieldState, {
      type: 'RESOLVE_SHIELD_CHOICE',
      actorId: 'human',
      clientSeq: 1,
      useShield: true,
    }).nextState;
    expect(afterShield.players.human!.shieldStacks).toBe(0);
    expect(afterShield.players.human!.cash).toBe(730);
    expect(afterShield.pendingInteraction?.kind).not.toBe('SHIELD_CHOICE');

    // 3. S14 交互式债务赎身（清偿恢复含 AFTER_ROBOT_DUEL 挂起恢复 / 资产耗尽破产）
    const debtState: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'human', level: 2 },
      },
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_02', cash: 50, timber: 6, crystal: 2 },
      },
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'human',
        creditorId: null,
        amountDue: 400,
        resumeStep: {
          kind: 'AFTER_ROBOT_DUEL',
          nodeId: 'harbor_02',
          remainingSteps: 1,
          reversedFromNodeId: 'harbor_03',
          robotReversalsThisMove: 1,
        },
      },
    };
    const afterDebt = dispatchOk(debtState, {
      type: 'RESOLVE_DEBT',
      actorId: 'human',
      clientSeq: 2,
      sellTimber: 6,
      sellCrystal: 2,
      mortgageNodeIds: ['harbor_02'],
    }).nextState;
    expect(afterDebt.players.human!.bankrupt).toBe(false);
    expect(afterDebt.pendingInteraction?.kind).not.toBe('DEBT_LIQUIDATION');

    // 破产分支 -> 直入 S17 终局
    const bankruptDebtState: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...base.players,
        human: { ...base.players.human!, cash: 0, timber: 0, crystal: 0 },
      },
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'human',
        creditorId: aiId,
        amountDue: 999,
        resumeStep: { kind: 'AFTER_EXPEDITION_TAX' },
      },
    };
    const bankruptRes = dispatchOk(bankruptDebtState, {
      type: 'RESOLVE_DEBT',
      actorId: 'human',
      clientSeq: 3,
      sellTimber: 0,
      sellCrystal: 0,
      mortgageNodeIds: [],
      declareBankrupt: true,
    });
    expect(bankruptRes.nextState.players.human!.bankrupt).toBe(true);
    const bankruptSummary = resolveRunEndFromTransition(
      bankruptDebtState,
      bankruptRes.nextState,
      bankruptRes.events,
      0,
    );
    expect(bankruptSummary?.kind).toBe('BANKRUPT');

    // 4. 脚下道具（建桥断桥令、猜拳机器人、绝对路障、地貌重塑卷）+ 无反制亲身强买 + 量子传送石
    const firstBridge = ARCHIPELAGO_V2_MAP.bridges[0]!;
    const bridgeState: GameState = {
      ...base,
      phase: 'PRE_ROLL_ACTION',
      pendingInteraction: null,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: firstBridge.from,
          items: ['bridge_decree', 'rps_robot', 'absolute_barricade', 'terraform_scroll'],
        },
      },
    };
    const afterBridge = dispatchOk(bridgeState, {
      type: 'USE_ITEM',
      actorId: 'human',
      clientSeq: 4,
      itemId: 'bridge_decree',
      bridgeId: firstBridge.id,
    }).nextState;
    expect(afterBridge.bridges[firstBridge.id]).toBe(!bridgeState.bridges[firstBridge.id]);

    const tacticalState: GameState = {
      ...base,
      phase: 'PRE_ROLL_ACTION',
      pendingInteraction: null,
      nodes: {
        ...base.nodes,
        harbor_04: { ...base.nodes.harbor_04!, ownerId: null, level: 0 },
      },
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_04',
          items: ['rps_robot', 'absolute_barricade', 'terraform_scroll'],
        },
      },
    };
    const afterRobot = dispatchOk(tacticalState, {
      type: 'USE_ITEM',
      actorId: 'human',
      clientSeq: 5,
      itemId: 'rps_robot',
    }).nextState;
    expect(afterRobot.nodes.harbor_04?.rpsRobotPool).toBeGreaterThanOrEqual(0);

    const afterBarricade = dispatchOk(afterRobot, {
      type: 'USE_ITEM',
      actorId: 'human',
      clientSeq: 6,
      itemId: 'absolute_barricade',
    }).nextState;
    expect(afterBarricade.nodes.harbor_04?.barricadeOwnerId).toBe('human');

    const afterTerraformAsk = dispatchOk(afterBarricade, {
      type: 'USE_ITEM',
      actorId: 'human',
      clientSeq: 7,
      itemId: 'terraform_scroll',
    }).nextState;
    expect(afterTerraformAsk.pendingInteraction?.kind).toBe('TERRAFORM_CHOICE');
    const afterTerraform = dispatchOk(afterTerraformAsk, {
      type: 'RESOLVE_TERRAFORM_CHOICE',
      actorId: 'human',
      clientSeq: 8,
      terrain: 'swamp',
    }).nextState;
    expect(afterTerraform.nodes.harbor_04?.terrain).toBe('swamp');

    // 无反制亲身强买（付清即成交，无反制弹窗）
    const buyoutState: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'TILE_ACTION',
        playerId: 'human',
        nodeId: 'harbor_02',
        actions: ['HOSTILE_BUYOUT', 'SKIP'],
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: aiId, level: 1 },
      },
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_02', cash: 3000 },
      },
    };
    const afterBuyout = dispatchOk(buyoutState, {
      type: 'HOSTILE_BUYOUT',
      actorId: 'human',
      clientSeq: 9,
      nodeId: 'harbor_02',
    }).nextState;
    expect(afterBuyout.nodes.harbor_02?.ownerId).toBe('human');
    expect(afterBuyout.pendingInteraction).toBeNull();

    // 量子传送石回港不触发清算（保留印章）
    const teleportState: GameState = {
      ...base,
      phase: 'PRE_ROLL_ACTION',
      pendingInteraction: null,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'lava_02',
          stamps: ['glacier', 'lava'],
          items: ['quantum_teleport'],
        },
      },
    };
    const afterTeleport = dispatchOk(teleportState, {
      type: 'USE_ITEM',
      actorId: 'human',
      clientSeq: 10,
      itemId: 'quantum_teleport',
      targetNodeId: 'harbor_01',
    }).nextState;
    expect(afterTeleport.players.human!.position).toBe('harbor_01');
    expect(afterTeleport.players.human!.stamps).toEqual(['glacier', 'lava']);

    // 5. Lv.4 双分支进化（要塞 fortress / 奇观 wonder）
    const lv4State: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'human', level: 3 },
      },
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_02', cash: 5000, timber: 10, crystal: 10 },
      },
      pendingInteraction: {
        kind: 'LV4_EVOLUTION',
        playerId: 'human',
        nodeId: 'harbor_02',
        isRemote: false,
      },
    };
    const afterFortress = dispatchOk(lv4State, {
      type: 'RESOLVE_LV4_EVOLUTION',
      actorId: 'human',
      clientSeq: 11,
      branch: 'fortress',
    }).nextState;
    expect(afterFortress.nodes.harbor_02?.level).toBe(4);
    expect(afterFortress.nodes.harbor_02?.evolution).toBe('fortress');

    // 6. S17 胜负与无尽过渡 + AI 达标判负 + 生涯战绩归档
    const victoryPromptState: GameState = {
      ...base,
      phase: 'TURN_START_TAX_AND_WIN_CHECK',
      players: {
        ...base.players,
        human: { ...base.players.human!, cash: 13500 },
      },
      pendingInteraction: {
        kind: 'VICTORY_PROMPT',
        winnerId: 'human',
        reason: 'CASH_GOAL',
      },
    };
    const endlessRes = dispatchOk(victoryPromptState, {
      type: 'RESOLVE_VICTORY_PROMPT',
      actorId: 'human',
      clientSeq: 12,
      enterEndless: true,
    });
    expect(endlessRes.nextState.options.endlessMode).toBe(true);
    expect(endlessRes.nextState.pendingInteraction).toBeNull();

    // AI 现金达标判负（resolveRunEndFromTransition）
    const aiWinNextState: GameState = {
      ...base,
      phase: 'GAME_OVER',
      players: {
        ...base.players,
        [aiId]: { ...base.players[aiId]!, cash: 14000 },
      },
    };
    const aiWinEvents: readonly DomainEvent[] = [
      { type: 'victory:triggered', winnerId: aiId, reason: 'CASH_GOAL' },
    ];
    const aiDefeatSummary = resolveRunEndFromTransition(base, aiWinNextState, aiWinEvents, 1);
    expect(aiDefeatSummary?.kind).toBe('AI_VICTORY');
    expect(aiDefeatSummary?.winnerId).toBe(aiId);

    // 胜利/认输结算写入图鉴与生涯战绩
    const persistence = createPersistenceManager({ storage: new InMemoryStorage() });
    const baseComp = persistence.loadMetaCompendium();
    expect(baseComp.ok).toBe(true);
    if (!baseComp.ok) {
      throw new Error('Failed to load base meta compendium');
    }
    const updatedCareer = recordRunConclusion(baseComp.value, {
      won: true,
      reason: 'ELIMINATION',
      turn: 28,
      humanCash: 13500,
    });
    expect(updatedCareer.career.totalGamesPlayed).toBe(1);
    expect(updatedCareer.career.totalWins).toBe(1);
    expect(updatedCareer.career.highestCash).toBe(13500);
    expect(updatedCareer.career.fastestEliminationTurns).toBe(28);
  });
});
