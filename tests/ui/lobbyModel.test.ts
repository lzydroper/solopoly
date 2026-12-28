import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { STORAGE_KEYS } from '../../src/config/constants.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { createInitialGameState, type GameConfig } from '../../src/engine/state.ts';
import { useUiStore } from '../../src/state/uiStore.ts';
import { createPersistenceManager, type StorageLike } from '../../src/storage/persistence.ts';
import {
  buildFriendRoomStartValidation,
  buildNewGameOptions,
  buildRestartOptions,
  buildRoomInviteUrl,
  CASH_GOAL_PRESETS,
  clampAiCount,
  computeMaxAiFillCount,
  computeMinAiFillCount,
  DEFAULT_LOBBY_DRAFT,
  formatVictoryModeBadge,
  getSelectedAiProfileDefs,
  normalizeHumanName,
  parseRoomCodeFromSearch,
  PRESSURE_MODE_OPTIONS,
  rememberPreferredPlayerName,
  resolveLobbyResumeCard,
  resolvePreferredPlayerName,
  selectAiFillProfilesForRoom,
  VICTORY_MODE_OPTIONS,
} from '../../src/ui/lobby/lobbyModel.ts';

const TEST_CONFIG: GameConfig = {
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

describe('Story 4.2 — S01 开局航海日志大厅数据模型与续玩卡决策', () => {
  it('重开保留航海规则、地图种子和席位，清除上一局的进度', () => {
    const options = buildNewGameOptions({
      ...DEFAULT_LOBBY_DRAFT, voyage: 'storm', aiCount: 2, mapId: 'procedural', mapSeed: 'skymap',
    }, 'first');
    const state = createInitialGameState(options, TEST_CONFIG);
    const restarted = buildRestartOptions({
      ...state, options: { ...state.options, endlessMode: true }, turn: 21, huntClaimedTurn: 20,
    }, 'human', 'again');
    expect(restarted).toMatchObject({ ...options, seed: 'again' });
    expect(restarted).not.toHaveProperty('endlessMode');
    expect(createInitialGameState(restarted, TEST_CONFIG).turn).toBe(1);
  });

  it('默认新局表单严格预填：领主、4 位 AI、标准双轨 15,000、标准硬核档', () => {
    expect(DEFAULT_LOBBY_DRAFT).toEqual({
      humanName: '领主',
      aiCount: 4,
      victoryMode: 'dual',
      cashGoal: 15000,
      pressureMode: 'standard',
      mapId: 'archipelago_v2',
      mapSeed: 'sky-voyage-1',
    });
    expect(CASH_GOAL_PRESETS).toEqual([10000, 15000, 25000]);
    expect(VICTORY_MODE_OPTIONS.map((o) => o.id)).toEqual(['dual', 'elimination', 'sandbox']);
    expect(PRESSURE_MODE_OPTIONS.map((o) => o.id)).toEqual(['standard', 'relaxed']);
  });

  it('昵称归一化与 AI 人数 1–5 边界钳制正确生效', () => {
    expect(normalizeHumanName('   ')).toBe('领主');
    expect(normalizeHumanName('  云海   船长  ')).toBe('云海 船长');
    expect(normalizeHumanName('这是一个非常非常长的浮空领主称号测试')).toHaveLength(12);
    // 代理对字符按 Unicode 码点安全截断，不产生孤立代理码元
    const astralName = normalizeHumanName('一二三四五六七八九十甲𠀀乙');
    expect(Array.from(astralName)).toHaveLength(12);
    expect(astralName.endsWith('𠀀')).toBe(true);

    expect(clampAiCount(0)).toBe(1);
    expect(clampAiCount(-3)).toBe(1);
    expect(clampAiCount(3)).toBe(3);
    expect(clampAiCount(9)).toBe(5);
    expect(clampAiCount(Number.NaN)).toBe(4);

    expect(getSelectedAiProfileDefs(1)).toHaveLength(1);
    expect(getSelectedAiProfileDefs(5)).toHaveLength(5);
  });

  it('buildNewGameOptions 正确生成全项自定义配置并与引擎开局无缝衔接', () => {
    const dualOpts = buildNewGameOptions(
      {
        humanName: '林舟',
        aiCount: 5,
        victoryMode: 'dual',
        cashGoal: 25000,
        pressureMode: 'relaxed',
      },
      'seed-dual',
    );
    const dualState = createInitialGameState(dualOpts, TEST_CONFIG);
    expect(dualState.players.human?.name).toBe('林舟');
    expect(dualState.playerOrder).toHaveLength(6); // 1 人类 + 5 AI
    expect(dualState.options.victoryMode).toBe('dual');
    expect(dualState.options.cashGoal).toBe(25000);
    expect(dualState.options.pressureMode).toBe('relaxed');
    expect(dualState.options.endlessMode).toBe(false);

    const eliminationOpts = buildNewGameOptions(
      {
        humanName: '远征者',
        aiCount: 3,
        victoryMode: 'elimination',
        cashGoal: 15000,
        pressureMode: 'standard',
      },
      'seed-elim',
    );
    const eliminationState = createInitialGameState(eliminationOpts, TEST_CONFIG);
    expect(eliminationState.players.human?.name).toBe('远征者');
    expect(eliminationState.playerOrder).toHaveLength(4);
    expect(eliminationState.options.victoryMode).toBe('elimination');
    expect(eliminationState.options.cashGoal).toBe(15000);
    expect(eliminationState.options.pressureMode).toBe('standard');
    expect(eliminationState.options.endlessMode).toBe(false);

    const sandboxOpts = buildNewGameOptions(
      {
        humanName: '',
        aiCount: 2,
        victoryMode: 'sandbox',
        cashGoal: 10000,
        pressureMode: 'standard',
      },
      'seed-sandbox',
    );
    const sandboxState = createInitialGameState(sandboxOpts, TEST_CONFIG);
    expect(sandboxState.players.human?.name).toBe('领主');
    expect(sandboxState.playerOrder).toHaveLength(3);
    expect(sandboxState.options.victoryMode).toBe('sandbox');
    expect(sandboxState.options.endlessMode).toBe(true);
  });

  it('resolveLobbyResumeCard 按无存档/有效存档/坏档准确控制续玩卡显隐与摘要直显', () => {
    const storage = new InMemoryStorage();
    const notices: string[] = [];
    const persistence = createPersistenceManager({
      storage,
      onNotice: (n) => notices.push(n.message),
    });

    // 1. 冷启动无存档：隐藏续玩卡
    expect(resolveLobbyResumeCard(persistence)).toEqual({
      hasResume: false,
      summary: null,
      corruptedDetected: false,
    });

    // 2. 存在有效存档：置顶展示回合数、净现金、印章数与存活 AI 数
    const base = createInitialGameState(buildNewGameOptions(DEFAULT_LOBBY_DRAFT, 's1'), TEST_CONFIG);
    const saved = {
      ...base,
      turn: 14,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          name: '苏晚',
          cash: 2340,
          stamps: ['glacier', 'lava', 'peak'] as const,
        },
        [base.playerOrder[1]!]: {
          ...base.players[base.playerOrder[1]!]!,
          bankrupt: true,
        },
      },
    };
    persistence.saveActiveRun(saved);

    const resume = resolveLobbyResumeCard(persistence);
    expect(resume.hasResume).toBe(true);
    expect(resume.corruptedDetected).toBe(false);
    expect(resume.summary?.turn).toBe(14);
    expect(resume.summary?.humanName).toBe('苏晚');
    expect(resume.summary?.humanCash).toBe(2340);
    expect(resume.summary?.stampsCount).toBe(3);
    expect(resume.summary?.aliveAiCount).toBe(3);
    expect(resume.summary?.totalAiCount).toBe(4);
    expect(formatVictoryModeBadge(resume.summary!)).toBe('胜利 · 15,000 金币');

    // 3. 存档损坏：清理主键并隐藏续玩卡回退新局表单
    storage.map.set(STORAGE_KEYS.ACTIVE_RUN, '{broken_json');
    const corrupted = resolveLobbyResumeCard(persistence);
    expect(corrupted).toEqual({
      hasResume: false,
      summary: null,
      corruptedDetected: true,
    });
    expect(storage.map.has(STORAGE_KEYS.ACTIVE_RUN)).toBe(false);
    expect(notices.length).toBeGreaterThanOrEqual(1);
  });

  it('formatVictoryModeBadge 覆盖双轨/清场/无尽三种徽章格式', () => {
    const baseSummary = {
      turn: 8,
      humanName: '领主',
      humanCash: 4200,
      stampsCount: 2,
      aliveAiCount: 3,
      totalAiCount: 4,
      victoryMode: 'dual' as const,
      cashGoal: 10000 as const,
      pressureMode: 'standard' as const,
      endlessMode: false,
      hasPendingInteraction: false,
    };
    expect(formatVictoryModeBadge(baseSummary)).toBe('胜利 · 10,000 金币');
    expect(
      formatVictoryModeBadge({ ...baseSummary, victoryMode: 'elimination', endlessMode: false }),
    ).toBe('淘汰胜利');
    expect(
      formatVictoryModeBadge({ ...baseSummary, victoryMode: 'sandbox', endlessMode: true }),
    ).toBe('无尽模式');
    expect(
      formatVictoryModeBadge({ ...baseSummary, victoryMode: 'dual', endlessMode: true }),
    ).toBe('无尽模式');
  });

  it('useUiStore 路由切屏严格清空抽屉/浮层/选目标等局内瞬态，且结案清理后不展示续玩卡', () => {
    const ui = useUiStore.getState();
    ui.enterGame();
    expect(useUiStore.getState().activeScreen).toBe('game');
    ui.openDrawer('items');
    ui.setBridgePreview({
      bridgeId: 'b1',
      name: '冰穹桥',
      fromIslandName: '破碎港湾',
      toIslandName: '北境冰原',
      isOpen: true,
    });
    expect(useUiStore.getState().activeDrawer).toBe('items');

    ui.returnToLobby();
    const afterReturn = useUiStore.getState();
    expect(afterReturn.activeScreen).toBe('lobby');
    expect(afterReturn.activeDrawer).toBeNull();
    expect(afterReturn.activePopover).toBeNull();
    expect(afterReturn.targetingState).toBeNull();
    expect(afterReturn.bridgePreview).toBeNull();

    // 模拟战局结案清空 active-run 后返回大厅不再展示续玩主卡
    const storage = new InMemoryStorage();
    const persistence = createPersistenceManager({ storage, onNotice: () => {} });
    const state = createInitialGameState(buildNewGameOptions(DEFAULT_LOBBY_DRAFT, 's-end'), TEST_CONFIG);
    persistence.saveActiveRun(state);
    expect(resolveLobbyResumeCard(persistence).hasResume).toBe(true);
    persistence.clearActiveRun();
    expect(resolveLobbyResumeCard(persistence)).toEqual({
      hasResume: false,
      summary: null,
      corruptedDetected: false,
    });
  });

  it('Story 6.1: 好友房间邀请参数解析、邀请链接构建与 2–6 席 AI 补位校验准确生效', () => {
    expect(parseRoomCodeFromSearch('?room=hk9-w2m')).toBe('HK9W2M');
    expect(parseRoomCodeFromSearch('?foo=1&room=AB23CD')).toBe('AB23CD');
    expect(parseRoomCodeFromSearch('?room=0OI1XY')).toBeNull();
    expect(parseRoomCodeFromSearch('')).toBeNull();

    expect(buildRoomInviteUrl('https://solopoly.tlragso.cc.cd/', 'hk9w2m')).toBe(
      'https://solopoly.tlragso.cc.cd/?room=HK9W2M',
    );

    expect(computeMinAiFillCount(1)).toBe(1);
    expect(computeMaxAiFillCount(1)).toBe(5);
    expect(computeMinAiFillCount(2)).toBe(0);
    expect(computeMaxAiFillCount(2)).toBe(4);
    expect(computeMaxAiFillCount(6)).toBe(0);

    expect(selectAiFillProfilesForRoom(0, 1)).toHaveLength(1);
    expect(selectAiFillProfilesForRoom(9, 2)).toHaveLength(4);
    expect(selectAiFillProfilesForRoom(2, 6)).toHaveLength(0);

    expect(buildFriendRoomStartValidation(1, 0).valid).toBe(false);
    expect(buildFriendRoomStartValidation(1, 1)).toEqual({ valid: true, totalPlayers: 2 });
    expect(buildFriendRoomStartValidation(4, 2)).toEqual({ valid: true, totalPlayers: 6 });
    expect(buildFriendRoomStartValidation(5, 2).valid).toBe(false);
  });

  it('单机大厅与好友房间共用本地记忆玩家名称，空白输入不覆盖已保存称谓并按端侧上限截断', () => {
    const storage = new InMemoryStorage();
    const persistence = createPersistenceManager({ storage, onNotice: () => {} });

    // 未保存时默认回退 '领主'
    expect(resolvePreferredPlayerName(persistence)).toBe('领主');
    expect(resolvePreferredPlayerName(persistence, 16)).toBe('领主');

    // 保存后单机（12字）与好友房（16字）共用同一记忆名称
    expect(rememberPreferredPlayerName(persistence, '  星海远航领主阿明  ')).toBe('星海远航领主阿明');
    expect(resolvePreferredPlayerName(persistence)).toBe('星海远航领主阿明');
    expect(resolvePreferredPlayerName(persistence, 16)).toBe('星海远航领主阿明');

    // 留空不覆盖已有记忆名称
    expect(rememberPreferredPlayerName(persistence, '   ')).toBeNull();
    expect(resolvePreferredPlayerName(persistence)).toBe('星海远航领主阿明');

    // 超过 12 字但在 16 字内的好友房名称：单机读取自动截断至 12 字，好友房保留 16 字
    const longRoomName = '一二三四五六七八九十甲乙丙丁戊己庚';
    expect(rememberPreferredPlayerName(persistence, longRoomName)).toBe('一二三四五六七八九十甲乙丙丁戊己');
    expect(resolvePreferredPlayerName(persistence, 16)).toBe('一二三四五六七八九十甲乙丙丁戊己');
    expect(resolvePreferredPlayerName(persistence, 12)).toBe('一二三四五六七八九十甲乙');
  });
});
