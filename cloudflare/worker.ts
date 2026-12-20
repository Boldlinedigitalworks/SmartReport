/**
 * SmartReport Cloudflare Worker (Zero-Cost Optional Backend Proxy)
 *
 * Responsibilities on free tier (Cloudflare Workers Free Plan):
 * 1. Optional Cloudflare R2 Principal Signature upload/download proxy (when R2 is enabled).
 * 2. Privileged teacher invitation verification and Teacher ID -> Identity mapping
 *    via Firebase Auth REST/Admin endpoint when configured outside Starter tier.
 * 3. Server-side environment isolation headers (Testing vs Live).
 *
 * Note: Never commit secrets into this file. Set secrets using `wrangler secret put`.
 */

export interface Env {
  ENVIRONMENT: 'testing' | 'live';
  ALLOWED_ORIGIN: string;
  SIGNATURES_BUCKET?: R2Bucket; // Optional Cloudflare R2 binding
}

interface R2Bucket {
  put(key: string, value: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<void>;
  get(key: string): Promise<{ body: ReadableStream; httpMetadata?: { contentType?: string } } | null>;
}

const MAX_SIGNATURE_BYTES = 200 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const corsOrigin = origin === env.ALLOWED_ORIGIN ? origin : env.ALLOWED_ORIGIN;

    const baseHeaders = {
      'Access-Control-Allow-Origin': corsOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'X-SmartReport-Env': env.ENVIRONMENT,
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: baseHeaders });
    }

    if (url.pathname === '/api/health') {
      return Response.json(
        {
          service: 'smartreport-worker',
          environment: env.ENVIRONMENT,
          r2Configured: Boolean(env.SIGNATURES_BUCKET),
          timestamp: new Date().toISOString(),
        },
        { headers: baseHeaders }
      );
    }

    if (url.pathname === '/api/signatures' && request.method === 'POST') {
      if (!env.SIGNATURES_BUCKET) {
        return Response.json(
          {
            error:
              'Cloudflare R2 is not bound on this Worker. SmartReport falls back to validated compressed inline signature metadata within Spark zero-cost limits.',
          },
          { status: 503, headers: baseHeaders }
        );
      }

      const authHeader = request.headers.get('Authorization');
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return Response.json({ error: 'Authorization Bearer token required.' }, { status: 401, headers: baseHeaders });
      }

      const contentType = request.headers.get('Content-Type') || '';
      if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
        return Response.json({ error: 'Only PNG, JPEG, or WebP signatures are accepted.' }, { status: 400, headers: baseHeaders });
      }

      const bytes = await request.arrayBuffer();
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_SIGNATURE_BYTES) {
        return Response.json({ error: 'Signature must be between 1 byte and 200 KB.' }, { status: 400, headers: baseHeaders });
      }

      const schoolId = (url.searchParams.get('schoolId') || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!schoolId) {
        return Response.json({ error: 'Valid schoolId query parameter required.' }, { status: 400, headers: baseHeaders });
      }

      const key = `${env.ENVIRONMENT}/schools/${schoolId}/signatures/${crypto.randomUUID()}`;
      await env.SIGNATURES_BUCKET.put(key, bytes, {
        httpMetadata: { contentType },
      });

      return Response.json({ r2ObjectKey: key, byteSize: bytes.byteLength }, { headers: baseHeaders });
    }

    return Response.json({ error: 'Not found' }, { status: 404, headers: baseHeaders });
  },
};
