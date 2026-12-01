/**
 * Vercel serverless function: POST /api/classify (multipart/form-data, images[]).
 * Holds GEMINI_API_KEY (server env only). Never stores or logs request bodies.
 */
import { classifyBatch, type ImagePart } from './_lib/classify';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

export async function POST(request: Request): Promise<Response> {
  let images: ImagePart[];
  try {
    const form = await request.formData();
    // The project's TS lib is React Native's; at runtime these are standard Web Files.
    type WebFile = { type: string; arrayBuffer(): Promise<ArrayBuffer> };
    const files = (form.getAll('images') as unknown as Array<string | WebFile>).filter(
      (v): v is WebFile => typeof v !== 'string'
    );
    images = await Promise.all(
      files.map(async (f) => ({
        mimeType: f.type && f.type.startsWith('image/') ? f.type : 'image/jpeg',
        bytes: new Uint8Array(await f.arrayBuffer()),
      }))
    );
  } catch {
    return json(400, { error: 'Bad request' });
  }
  const result = await classifyBatch(images, process.env.GEMINI_API_KEY, (url, init) =>
    fetch(url, init)
  );
  return json(result.status, result.body);
}

export function GET(): Response {
  return json(405, { error: 'Use POST' });
}
