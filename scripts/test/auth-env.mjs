export const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:8082";
export const E2E_EMAIL = process.env.E2E_EMAIL;
export const E2E_PASSWORD = process.env.E2E_PASSWORD;

export function assertAuthEnv() {
  if (!E2E_EMAIL || !E2E_PASSWORD) {
    throw new Error("Missing E2E_EMAIL or E2E_PASSWORD.");
  }
}
