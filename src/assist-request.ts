import { responseProblem } from "./lyssna-api";
import { lyssnaAccountRequest } from "./lyssna-account";

export async function assistRequest(...args: Parameters<typeof lyssnaAccountRequest>) {
  const response = await lyssnaAccountRequest(...args);
  const body = args[1];
  if (response?.status !== 422 || !body || !("assist" in body) || !body.assist) return response;
  const problem = await responseProblem(response);
  if (problem?.error !== "invalid_assist") return response;
  const { assist, ...retry } = body;
  console.warn("Lyssna rejected editing hints. Retrying without them.", assist);
  args[1] = retry;
  return lyssnaAccountRequest(...args);
}
