import { AppError } from '../../http/errors.js';
import { locationOfRef, thingIn } from '../resolve.js';
import type { Handler } from '../types.js';

export const uploadPhotoTool: Handler<'upload_photo'> = {
  action: 'attachments.add',
  subjectLocation: (client, input) => locationOfRef(client, input.thing_id),
  run: async ({ client, location, uploadPhoto, requestId, scope }, input) => {
    if (!location) throw new AppError('module_off', 409);
    if (!uploadPhoto) throw new AppError('internal', 503, 'File storage is not configured.');
    const thingId = await thingIn(client, location.id, input.thing_id);
    return async () => ({ data: await uploadPhoto(scope, requestId, location.id, thingId, input) });
  },
};
