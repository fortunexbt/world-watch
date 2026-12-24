import { existsSync } from "node:fs";

// Settings already in the environment win over the file.
if (existsSync(".env")) process.loadEnvFile(".env");
