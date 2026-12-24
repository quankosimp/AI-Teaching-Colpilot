import "dotenv/config";
import { randomUUID } from "node:crypto";
import { db, loadConfig } from "./context.js";
import { seedRichTeacherWorkspace } from "./demoSeed.js";

const config = loadConfig();
if (config.mode !== "local_mock" && config.mode !== "test")
  throw new Error("Seed is allowed only in local_mock/test");

const accounts = [
  {
    subject: "teacher-a",
    name: "Hoàng Nam",
    email: "nam.demo@example.invalid",
  },
  {
    subject: "teacher-b",
    name: "Mai An",
    email: "an.demo@example.invalid",
  },
];

for (const account of accounts) {
  const identity = await db.teacherOAuthIdentity.upsert({
    where: {
      provider_providerSubject: {
        provider: "mock",
        providerSubject: account.subject,
      },
    },
    update: {},
    create: {
      provider: "mock",
      providerSubject: account.subject,
      teacherIdRef: {
        create: {
          name: account.name,
          email: account.email,
          workspaceId: randomUUID(),
        },
      },
    },
  });

  await seedRichTeacherWorkspace(
    identity.teacherId,
    account.subject === "teacher-a",
  );
}

console.log("Local demo teachers, students, classes, sessions, claims, and PDF materials are ready.");
await db.$disconnect();
