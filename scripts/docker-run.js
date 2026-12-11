import { spawnSync } from "node:child_process";
import pg from "pg";

const {
  DB_USER,
  DB_PASSWORD,
  DB_HOST = "db",
  DB_PORT = "5432",
  TEST_DB_NAME = "bookstore_docker_test",
} = process.env;

if (!DB_USER || !DB_PASSWORD) {
  console.error("Потрібні змінні середовища DB_USER і DB_PASSWORD");
  process.exit(1);
}
if (!/^[a-zA-Z0-9_]+$/.test(TEST_DB_NAME)) {
  console.error("TEST_DB_NAME може містити лише латинські літери, цифри та _");
  process.exit(1);
}

const urlFor = (database) =>
  `postgresql://${encodeURIComponent(DB_USER)}:${encodeURIComponent(DB_PASSWORD)}` +
  `@${DB_HOST}:${DB_PORT}/${database}`;

async function recreateDatabase(name) {
  const client = new pg.Client({ connectionString: urlFor("postgres") });
  await client.connect();
  try {
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await client.query(`CREATE DATABASE "${name}"`);
  } finally {
    await client.end();
  }
}

function run(title, command, args, env) {
  console.log(`\n=== ${title} ===`);
  const result = spawnSync(command, args, {
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) {
    console.error(`\nКрок "${title}" завершився з помилкою (код ${result.status})`);
    process.exit(result.status ?? 1);
  }
}

console.log(`=== Створення чистої бази ${TEST_DB_NAME} ===`);
await recreateDatabase(TEST_DB_NAME);

const env = { DATABASE_URL: urlFor(TEST_DB_NAME) };

run(
  "Міграції Prisma",
  process.execPath,
  ["node_modules/prisma/build/index.js", "migrate", "deploy", "--config", "prisma7.config.ts"],
  env,
);

run(
  "Тести",
  process.execPath,
  ["--test", "--test-concurrency=1", "test/**/*.test.js"],
  env,
);