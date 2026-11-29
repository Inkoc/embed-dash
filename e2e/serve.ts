import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { createApp } from "../apps/server/src/app.js";
import { fakeGuilds, fakeOAuth, startFakeDiscord } from "./fake-discord.js";
const dataDir = mkdtempSync(join(tmpdir(), "embed-e2e-"));
const discordDataDir = mkdtempSync(join(tmpdir(), "embed-e2e-discord-"));
const port = Number(process.env.E2E_PORT ?? 28742);
const fake = startFakeDiscord(0);
await once(fake, "listening");
// #results in Lanternfall Cup EU refuses its first post, so specs can see a failure and then retry it.
fake.fail(fakeGuilds[2].channels[2].id, { status: 403, code: 50013 });
// Posts take a moment, so specs can see a send in progress before its results.
fake.slow(300);
const address = fake.address();
if (!address || typeof address === "string")
  throw new Error("No fake API address");
const discordApiBase = `http://127.0.0.1:${address.port}/api`;
const spaRoot = resolve("apps/web/dist");
// A second instance in Discord login mode, one port above, for the sign-in specs.
// It listens first so the main instance's health check covers both.
const discordPort = port + 1;
const discordApp = await createApp(
  {
    botToken: "e2e-test-token",
    authMode: "discord",
    host: "127.0.0.1",
    port: discordPort,
    dataDir: discordDataDir,
    maxUploadMb: 10,
    uploadRetentionDays: 14,
    discordApiBase,
    publicUrl: `http://127.0.0.1:${discordPort}`,
    // Each sign-in spec names its own client address, so repeated runs don't
    // share the sign-in rate limit; the limit itself is unchanged.
    trustProxy: ["127.0.0.1"],
    discordLogin: {
      clientId: fakeOAuth.clientId,
      clientSecret: fakeOAuth.secret,
      allowedUserIds: ["111111111111111111"],
    },
  },
  { spaRoot, logger: false },
);
await discordApp.listen({ port: discordPort, host: "127.0.0.1" });
let scheduleOffset = 0;
const app = await createApp(
  {
    botToken: "e2e-test-token",
    authMode: process.env.E2E_AUTH_MODE === "none" ? "none" : "password",
    adminPassword: "e2e-password",
    host: "127.0.0.1",
    port,
    dataDir,
    maxUploadMb: 10,
    uploadRetentionDays: 14,
    discordApiBase,
  },
  {
    spaRoot,
    logger: false,
    sendClock: { now: () => Date.now() + scheduleOffset, intervalMs: 50 },
  },
);
app.get("/__test/messages", async () => fake.messages);
// A bot message that exists in Discord without having been sent through the app, for specs that open one by its link.
app.post("/api/test/seed-message", async (request) => {
  const { channel, ...message } = request.body as { channel: string } & Omit<
    Parameters<typeof fake.seed>[0],
    "channelId"
  >;
  const seeded = fake.seed({ channelId: channel, ...message });
  const guild = fakeGuilds.find((g) =>
    g.channels.some((c) => c.id === channel),
  )!;
  return {
    id: seeded.id,
    link: `https://discord.com/channels/${guild.id}/${channel}/${seeded.id}`,
  };
});
app.post("/api/test/edit-refusal", async () => {
  fake.failEdit(fakeGuilds[2].channels.find((c) => c.name === "news")!.id, {
    status: 403,
    code: 50013,
  });
  return { ok: true };
});

// This route exists only in the fake-Discord test harness, behind the ordinary auth and CSRF hooks.
app.delete("/api/test/scheduler/advance", async () => {
  scheduleOffset = 0;
  return { ok: true };
});
app.post("/api/test/scheduler/advance", async () => {
  scheduleOffset += 60000;
  return { ok: true };
});
await app.listen({ port, host: "127.0.0.1" });
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    void Promise.all([app.close(), discordApp.close()]).then(() => {
      fake.close();
      rmSync(dataDir, { recursive: true });
      rmSync(discordDataDir, { recursive: true });
    });
  });
