import { issueTemporarySession } from "@/lib/temporary-session";

export async function POST(req: Request) {
  return issueTemporarySession(req, true);
}
