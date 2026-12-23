export interface RngResult<T> {
  readonly value: T;
  readonly nextState: number;
}

/**
 * 将字符串或数字种子归一化为非零 uint32 初始状态。
 */
export function hashSeed(seed: string | number): number {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    const normalized = Math.trunc(seed) >>> 0;
    return normalized === 0 ? 0x6d2b79f5 : normalized;
  }
  const text = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h === 0 ? 0x6d2b79f5 : h;
}

/**
 * Mulberry32 确定性 PRNG 单步推进（纯函数，零全局状态）。
 * 返回区间 [0, 1) 的均匀浮点数与下一个 uint32 状态。
 */
export function nextFloat(rngState: number): RngResult<number> {
  const nextState = (rngState + 0x6d2b79f5) >>> 0;
  let t = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

/**
 * 返回闭区间 [min, max] 内的整数。
 */
export function nextInt(rngState: number, min: number, max: number): RngResult<number> {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    throw new RangeError(`nextInt bounds must be finite numbers, got [${min}, ${max}]`);
  }
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  if (lo > hi) {
    throw new RangeError(`nextInt range [${min}, ${max}] contains no integer`);
  }
  const { value, nextState } = nextFloat(rngState);
  return {
    value: lo + Math.floor(value * (hi - lo + 1)),
    nextState,
  };
}

/**
 * 从非空只读数组中均匀随机抽取一项；空数组安全返回 undefined。
 */
export function pickOne<T>(
  rngState: number,
  items: readonly T[],
): RngResult<T | undefined> {
  if (items.length === 0) {
    return { value: undefined, nextState: rngState >>> 0 };
  }
  const { value: index, nextState } = nextInt(rngState, 0, items.length - 1);
  return { value: items[index], nextState };
}

/**
 * 供 DEV 调试「指定下次骰点」使用的确定性种子求解：
 * 从当前 rngState 起递增寻找首个能掷出 desiredRoll (1..6) 且不误触发双骰遗物的 uint32 状态。
 */
export function findRngStateForForcedDice(
  startState: number,
  desiredRoll: number,
  hasFateTwinDice: boolean,
  twinDiceChance: number,
): number {
  const clamped = Math.max(1, Math.min(6, Math.trunc(desiredRoll)));
  let candidate = startState >>> 0;
  for (let i = 0; i < 1024; i += 1) {
    let cursor = candidate;
    let valid = true;
    if (hasFateTwinDice) {
      const trig = nextFloat(cursor);
      cursor = trig.nextState;
      if (trig.value < twinDiceChance) {
        valid = false;
      }
    }
    if (valid && nextInt(cursor, 1, 6).value === clamped) {
      return candidate;
    }
    candidate = (candidate + 1) >>> 0;
  }
  return startState >>> 0;
}
