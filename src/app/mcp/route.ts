import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getStore } from "@/lib/db";
import { createTwiggyMcpServer } from "@/lib/mcp-tools";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

async function handleMcp(req: Request): Promise<Response> {
  const store = getStore();
  const user = await authenticateRequest(req, store);

  if (!user) {
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message: "Unauthorized: provide a valid Bearer token from POST /api/eval/token or /api/auth/login",
        },
        id: null,
      }),
      {
        status: 401,
        headers: {
          "Content-Type": "application/json",
          "WWW-Authenticate": 'Bearer realm="twiggy-genie-mcp"',
        },
      },
    );
  }

  const server = createTwiggyMcpServer(store, user);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    await server.close().catch(() => {});
  }
}

export async function POST(req: Request) {
  return handleMcp(req);
}

export async function GET(req: Request) {
  return handleMcp(req);
}

export async function DELETE(req: Request) {
  return handleMcp(req);
}
