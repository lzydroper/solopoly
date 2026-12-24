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

const MAX_HTTP_BODY_BYTES = 16 * 1024;

function jsonError(code: string, message: string, status: number): Response {
  return new Response(JSON.stringify({ code, message }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function readBoundedBodyText(
  request: Request,
  maxBytes: number = MAX_HTTP_BODY_BYTES,
): Promise<{ readonly ok: true; readonly text: string } | { readonly ok: false; readonly response: Response }> {
  const contentLengthHeader = request.headers.get('Content-Length');
  if (contentLengthHeader !== null) {
    const parsedLength = Number(contentLengthHeader);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return {
        ok: false,
        response: jsonError('PAYLOAD_TOO_LARGE', '请求体体积超过上限（16 KiB）', 413),
      };
    }
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await request.arrayBuffer());
  } catch {
    return {
      ok: false,
      response: jsonError('INVALID_BODY', '无法读取请求体内容', 400),
    };
  }

  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      response: jsonError('PAYLOAD_TOO_LARGE', '请求体体积超过上限（16 KiB）', 413),
    };
  }

  return {
    ok: true,
    text: new TextDecoder().decode(bytes),
  };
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
      const bodyResult = await readBoundedBodyText(request);
      if (!bodyResult.ok) {
        return bodyResult.response;
      }

      let rawBody: unknown;
      try {
        rawBody = JSON.parse(bodyResult.text);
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
      const bodyResult = await readBoundedBodyText(request);
      if (!bodyResult.ok) {
        return bodyResult.response;
      }
      return forwardToRoom(env, code, '/internal/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyResult.text,
      });
    }

    const roomReconnectMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/reconnect$/);
    if (request.method === 'POST' && roomReconnectMatch?.[1]) {
      const code = safeDecodeRoomCode(roomReconnectMatch[1]);
      if (!code) {
        return jsonError('INVALID_ROOM_CODE', '房间码格式无效', 400);
      }
      const bodyResult = await readBoundedBodyText(request);
      if (!bodyResult.ok) {
        return bodyResult.response;
      }
      return forwardToRoom(env, code, '/internal/reconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyResult.text,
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
