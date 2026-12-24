import {
  isValidRoomCode,
  normalizeRoomCode,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from '../src/runtime/roomProtocol.ts';
import { RoomDurableObject } from './RoomDurableObject.ts';

export { RoomDurableObject };

export interface DurableObjectStubLike {
  fetch(request: Request): Promise<Response>;
}

export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubLike;
}

export interface AssetsFetcherLike {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerEnv {
  readonly ROOMS: DurableObjectNamespaceLike;
  readonly ASSETS?: AssetsFetcherLike;
}

function generateRoomCode(): string {
  const bytes = new Uint8Array(ROOM_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_CODE_ALPHABET[bytes[i]! % ROOM_CODE_ALPHABET.length]!;
  }
  return code;
}

function safeDecodeRoomCode(raw: string): string | null {
  try {
    const decoded = decodeURIComponent(raw);
    const normalized = normalizeRoomCode(decoded);
    return isValidRoomCode(normalized) ? normalized : null;
  } catch {
    return null;
  }
}

function jsonError(code: string, message: string, status: number): Response {
  return new Response(JSON.stringify({ code, message }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function forwardToRoom(
  env: WorkerEnv,
  roomCode: string,
  internalPath: string,
  init?: RequestInit,
): Promise<Response> {
  const id = env.ROOMS.idFromName(roomCode);
  const stub = env.ROOMS.get(id);
  const req = new Request(`https://room.internal${internalPath}`, init);
  return stub.fetch(req);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const { pathname, search } = url;

    if (request.method === 'POST' && pathname === '/api/rooms') {
      let rawBody: unknown;
      try {
        rawBody = await request.json();
      } catch {
        return jsonError('INVALID_JSON', '请求体 JSON 无效', 400);
      }

      for (let attempt = 0; attempt < 4; attempt += 1) {
        const roomCode = generateRoomCode();
        const payload =
          typeof rawBody === 'object' && rawBody !== null
            ? { ...rawBody, roomCode }
            : { roomCode };
        const res = await forwardToRoom(env, roomCode, '/internal/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.status !== 409) {
          return res;
        }
      }
      return jsonError('ROOM_ALLOCATION_FAILED', '无法分配唯一房间码，请重试', 503);
    }

    const roomJoinMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/join$/);
    if (request.method === 'POST' && roomJoinMatch?.[1]) {
      const code = safeDecodeRoomCode(roomJoinMatch[1]);
      if (!code) {
        return jsonError('INVALID_ROOM_CODE', '房间码格式无效', 400);
      }
      const bodyText = await request.text();
      return forwardToRoom(env, code, '/internal/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyText,
      });
    }

    const roomStateMatch = pathname.match(/^\/api\/rooms\/([^/]+)$/);
    if (request.method === 'GET' && roomStateMatch?.[1]) {
      const code = safeDecodeRoomCode(roomStateMatch[1]);
      if (!code) {
        return jsonError('INVALID_ROOM_CODE', '房间码格式无效', 400);
      }
      return forwardToRoom(env, code, '/internal/state', { method: 'GET' });
    }

    const wsMatch = pathname.match(/^\/ws\/rooms\/([^/]+)$/);
    if (request.method === 'GET' && wsMatch?.[1]) {
      const code = safeDecodeRoomCode(wsMatch[1]);
      if (!code) {
        return jsonError('INVALID_ROOM_CODE', '房间码格式无效', 400);
      }
      const upgradeHeader = request.headers.get('Upgrade');
      if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
        return jsonError('UPGRADE_REQUIRED', '需要 WebSocket 协议升级', 426);
      }
      return forwardToRoom(env, code, `/internal/ws${search}`, {
        method: 'GET',
        headers: request.headers,
      });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return jsonError('NOT_FOUND', '未找到对应资源', 404);
  },
};
