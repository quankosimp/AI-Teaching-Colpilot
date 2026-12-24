import { test } from "node:test";
import { strict as assert } from "node:assert";
import { once } from "node:events";
import { Client } from "minio";
import { createApp } from "../../../server/app";
import { db } from "../../../server/context";

test("liveness endpoint responds without reporting dependency readiness", async () => {
  const server = createApp().listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const response = await fetch(`http://127.0.0.1:${address.port}/health/live`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
    assert.equal(response.headers.get("x-powered-by"), null);
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("readiness bounds a stalled bucket check, shares it, and recovers", async t => {
  const previousEnv = { ...process.env };
  Object.assign(process.env, {
    MINIO_ENDPOINT: "127.0.0.1",
    MINIO_ACCESS_KEY: "local-test-key",
    MINIO_SECRET_KEY: "local-test-secret",
    MINIO_BUCKET: "health-fixture",
  });
  t.after(() => { process.env = previousEnv; });

  const query = db.$queryRaw;
  const count = db.sessionEventOutbox.count;
  Reflect.set(db, "$queryRaw", async () => []);
  Reflect.set(db.sessionEventOutbox, "count", async () => 0);
  t.after(() => {
    Reflect.set(db, "$queryRaw", query);
    Reflect.set(db.sessionEventOutbox, "count", count);
  });

  let unblock!: (exists: boolean) => void;
  const stalled = new Promise<boolean>(resolve => { unblock = resolve; });
  const bucket = t.mock.method(Client.prototype, "bucketExists", () => stalled);
  const origin = "http://127.0.0.1";
  const server = createApp({
    mode: "test",
    origin,
    allowedOrigins: [origin],
    jwtSecret: new TextEncoder().encode("health-fixture-secret-only-local"),
  }).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const url = `${origin}:${address.port}/api/v1/health`;
    const options = { signal: AbortSignal.timeout(5_000) };
    for (const response of await Promise.all([fetch(url, options), fetch(url, options)])) {
      assert.equal(response.status, 503);
      const info = await response.json();
      assert.equal(info.dependencies.database, "ready");
      assert.equal(info.dependencies.storage, "unavailable");
    }
    assert.equal(bucket.mock.callCount(), 1);
    unblock(true);
    const recovered = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    assert.equal(recovered.status, 200);
    assert.equal((await recovered.json()).dependencies.storage, "ready");
  } finally {
    unblock(false);
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
