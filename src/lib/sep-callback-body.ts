const MAX_CALLBACK_BYTES = 16384;

export async function readSepCallbackBody(request: Request): Promise<FormData | null> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!/^application\/x-www-form-urlencoded(?:\s*;|\s*$)/i.test(contentType)) return null;
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_CALLBACK_BYTES)) return null;
  if (!request.body) return null;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_CALLBACK_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const params = new URLSearchParams(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    const form = new FormData();
    for (const [key, value] of params) form.append(key, value);
    return form;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
