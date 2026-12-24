import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pipeline } from 'node:stream/promises';

const { Client } = createRequire('/app/package.json')('minio');
const { MINIO_ENDPOINT, MINIO_PORT, MINIO_REGION, MINIO_ACCESS_KEY, MINIO_SECRET_KEY, MINIO_BUCKET } = process.env;
const client = new Client({
  endPoint: MINIO_ENDPOINT,
  port: Number(MINIO_PORT),
  region: MINIO_REGION,
  accessKey: MINIO_ACCESS_KEY,
  secretKey: MINIO_SECRET_KEY,
  useSSL: true,
});
const manifestPath = '/backup/objects.json';
const contentPath = (index) => `/backup/objects/${index}`;
const bucket = MINIO_BUCKET;

async function fingerprint(stream) {
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of stream) {
    hash.update(chunk);
    size += chunk.length;
  }
  return { size, sha256: hash.digest('hex') };
}

function assertFingerprint(actual, entry) {
  if (actual.size !== entry.size || actual.sha256 !== entry.sha256) {
    throw new Error('Object size or checksum differs from the manifest');
  }
}

async function backup() {
  await mkdir('/backup/objects', { mode: 0o700 });
  const requiredKeys = new Set((await readFile('/backup/references.txt', 'utf8')).split('\n').filter(Boolean));
  const entries = [];
  for await (const item of client.listObjectsV2(bucket, '', true)) {
    const path = contentPath(entries.length);
    const stat = await client.statObject(bucket, item.name);
    await pipeline(await client.getObject(bucket, item.name), createWriteStream(path, { mode: 0o600 }));
    const digest = await fingerprint(createReadStream(path));
    if (digest.size !== stat.size) throw new Error('Object size changed during backup');
    entries.push({ key: item.name, contentType: stat.metaData['content-type'], ...digest });
    requiredKeys.delete(item.name);
  }
  if (requiredKeys.size) throw new Error(`${requiredKeys.size} database file references are missing from storage`);
  await writeFile(manifestPath, JSON.stringify(entries), { mode: 0o600 });
  console.log(`Archived ${entries.length} private objects`);
}

async function restore() {
  for await (const object of client.listObjectsV2(bucket, '', true)) {
    if (object) throw new Error('Restore bucket must be empty');
  }
  const entries = JSON.parse(await readFile(manifestPath, 'utf8'));
  for (const [index, entry] of entries.entries()) {
    assertFingerprint(await fingerprint(createReadStream(contentPath(index))), entry);
  }
  for (const [index, entry] of entries.entries()) {
    const metadata = entry.contentType ? { 'Content-Type': entry.contentType } : {};
    await client.fPutObject(bucket, entry.key, contentPath(index), metadata);
    assertFingerprint(await fingerprint(await client.getObject(bucket, entry.key)), entry);
    if (entry.contentType && (await client.statObject(bucket, entry.key)).metaData['content-type'] !== entry.contentType) {
      throw new Error('Restored object media type differs from the manifest');
    }
  }
  console.log(`Restored and verified ${entries.length} private objects`);
}

try {
  if (!(await client.bucketExists(bucket))) throw new Error('The configured private bucket must already exist');
  if (process.argv[2] === 'backup') await backup();
  else if (process.argv[2] === 'restore') await restore();
  else throw new Error('Expected backup or restore');
} catch (error) {
  console.error(`Object backup/restore failed (${error.code ?? error.message})`);
  process.exitCode = 1;
}
