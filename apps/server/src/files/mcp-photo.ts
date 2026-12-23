import { rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import type { ToolInput, ToolOutput } from '@kept/mcp';
import { newId } from '@kept/shared';
import { actorOf } from '../audit/actor.js';
import type { Scope } from '../db/scope.js';
import { AppError, invalid } from '../http/errors.js';
import { locationModuleSet } from '../http/modules.js';
import { requireCan, requireMembership } from '../locations/access.js';
import { guardedFetch } from '../net/ssrf.js';
import { gateFor } from '../serialize/gates.js';
import { thingIn } from '../tools/resolve.js';
import { createAttachment, lockOwner } from './attachments.js';
import { type IngestDeps, imagesBusy, ingestFile } from './ingest.js';
import { payloadTooLarge, receive, tooManyUploads, UploadSlots } from './upload.js';

async function downloadPhoto(fetch: typeof globalThis.fetch, url: URL, maxBytes: number) {
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !url.hostname.endsWith('.oaiusercontent.com')
  ) {
    throw invalid('Use the download URL for a photo attached in ChatGPT, or send photo_base64.');
  }
  // The download URL is temporary and can carry credentials in its query. It stays out of
  // errors and audit events. The guard also refuses private addresses and redirects.
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => {
    throw invalid('Could not download the photo. Attach it again and retry.');
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw invalid('Could not download the photo. Attach it again and retry.');
  }
  if (Number(response.headers.get('content-length')) > maxBytes) {
    await response.body.cancel().catch(() => {});
    throw payloadTooLarge(maxBytes);
  }
  return Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
}

/** Downloads outside a database transaction, then stores and attaches in one commit.
 * The existing upload path owns deduplication, image processing and blob cleanup. */
export function uploadPhoto(deps: IngestDeps) {
  const slots = new UploadSlots();
  const fetch = guardedFetch({ allowPrivate: false });
  const { files, limiter } = deps;
  return async (
    scope: Scope,
    requestId: string,
    locationId: string,
    thingId: string,
    input: ToolInput<'upload_photo'>,
  ): Promise<ToolOutput<'upload_photo'>> => {
    const release = slots.take(scope.userId);
    if (!release) throw tooManyUploads();
    try {
      if (limiter.full) throw imagesBusy();
      const body = input.photo
        ? await downloadPhoto(fetch, new URL(input.photo.download_url), files.maxFileBytes)
        : Readable.from([Buffer.from(input.photo_base64 ?? '', 'base64')]);
      const received = await receive(body, files.tmpDir, files.maxFileBytes);
      try {
        if (!received.bytes) throw invalid('The photo is empty.');
        let attachmentId = newId();
        const upload = await ingestFile(
          deps,
          scope,
          { ...received, fileId: newId(), locationId, class: 'photo' },
          {
            requestId,
            requireImage: true,
            onStored: async (tx, client, fileId) => {
              const member = await requireMembership(client, locationId);
              requireCan(member.role, 'attachments.add');
              if (!(await locationModuleSet(tx, locationId))?.has('mcp')) {
                throw new AppError('module_off', 409);
              }
              // Serialize with the app's photo add/reorder, so two retries cannot attach twice.
              await lockOwner(client, { kind: 'thing', id: thingId });
              await thingIn(client, locationId, thingId);
              const { rows } = await client.query<{ id: string }>(
                `SELECT id FROM public.attachments
                  WHERE thing_id = $1 AND location_id = $2 AND file_id = $3 AND role = 'photo'
                    AND NOT in_review
                  ORDER BY sort, id LIMIT 1`,
                [thingId, locationId, fileId],
              );
              if (rows[0]) {
                attachmentId = rows[0].id;
                return;
              }
              await createAttachment(
                tx,
                client,
                files,
                (id) => gateFor(tx, id, scope),
                scope.userId,
                { id: attachmentId, locationId, fileId, subject: { thingId }, role: 'photo' },
                requestId,
                actorOf(scope),
              );
            },
          },
        );
        return {
          attachment_id: attachmentId,
          thing_id: thingId,
          file_id: upload.body.id,
          mime_type: upload.body.mime,
          bytes: upload.body.bytes,
        };
      } finally {
        await rm(received.file, { force: true });
      }
    } finally {
      release();
    }
  };
}
