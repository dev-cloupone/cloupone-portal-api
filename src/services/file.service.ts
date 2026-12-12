import { eq } from 'drizzle-orm';
import { DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { db } from '../db';
import { files } from '../db/schema';
import { getS3Client, isR2Configured } from '../config/s3';
import { getSetting } from './platform-settings.service';
import { AppError, appError } from '../utils/app-error';

const MSG = {
  FILE_TYPE_NOT_ALLOWED: { message: 'Tipo de arquivo não permitido.', code: 'FILE_TYPE_NOT_ALLOWED' },
  FILE_NOT_FOUND: { message: 'Arquivo não encontrado.', code: 'FILE_NOT_FOUND' },
} as const;
import { env } from '../config/env';
import { logger } from '../utils/logger';

export async function uploadFile(
  file: Express.Multer.File,
  userId: string,
) {
  // Validate against platform settings
  const maxSizeMb = parseInt(await getSetting('max_upload_size_mb') || '5', 10);
  const allowedTypes = (await getSetting('allowed_file_types') || 'image/jpeg,image/png,image/webp,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv').split(',');

  if (file.size > maxSizeMb * 1024 * 1024) {
    throw new AppError(`Arquivo excede o tamanho máximo de ${maxSizeMb}MB.`, 400, 'FILE_TOO_LARGE');
  }

  if (!allowedTypes.includes(file.mimetype)) {
    throw appError(MSG.FILE_TYPE_NOT_ALLOWED, 400);
  }

  const multerS3File = file as Express.Multer.File & { key?: string; location?: string };

  const storageKey = multerS3File.key || file.filename;
  const url = multerS3File.location || (env.R2_PUBLIC_URL
    ? `${env.R2_PUBLIC_URL}/${storageKey}`
    : `/tmp/${file.filename}`);

  const [record] = await db.insert(files).values({
    userId,
    filename: file.filename || storageKey,
    originalName: file.originalname,
    mimeType: file.mimetype,
    size: file.size,
    storageKey,
    url,
  }).returning();

  return record;
}

export async function deleteFile(fileId: string): Promise<void> {
  const record = await getFileById(fileId);
  if (!record) return;

  // Delete from S3/R2
  if (isR2Configured()) {
    try {
      const s3 = getS3Client()!;
      await s3.send(new DeleteObjectCommand({
        Bucket: env.R2_BUCKET_NAME!,
        Key: record.storageKey,
      }));
    } catch (err) {
      logger.error({ err, fileId }, 'Failed to delete file from S3/R2');
    }
  }

  // Delete from DB
  await db.delete(files).where(eq(files.id, fileId));
}

export async function getFileById(fileId: string) {
  return db.query.files.findFirst({
    where: eq(files.id, fileId),
  });
}

export async function getPresignedUrl(fileId: string): Promise<string> {
  const record = await getFileById(fileId);
  if (!record) throw appError(MSG.FILE_NOT_FOUND, 404);

  if (!isR2Configured()) {
    return record.url;
  }

  const s3 = getS3Client()!;
  const command = new GetObjectCommand({
    Bucket: env.R2_BUCKET_NAME!,
    Key: record.storageKey,
  });

  return getSignedUrl(s3, command, { expiresIn: 3600 });
}
