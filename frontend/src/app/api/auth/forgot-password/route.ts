export async function POST(request: Request) {
  const apiBase = (process.env.API_INTERNAL_URL || "http://localhost:3001/api").replace(/\/$/, "");
  const requestUrl = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0].trim();
  const requestHost = forwardedHost || request.headers.get("host")?.split(",")[0].trim();
  const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();
  let frontendOrigin = requestUrl.origin;
  try {
    const origin = new URL(`${forwardedProtocol === "https" ? "https:" : requestUrl.protocol}//${requestHost || requestUrl.host}`);
    if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
      throw new Error("Invalid frontend host");
    }
    origin.port = "3000";
    frontendOrigin = origin.origin;
  } catch {
    const fallback = new URL(requestUrl.origin);
    fallback.port = "3000";
    frontendOrigin = fallback.origin;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ message: "Yêu cầu không hợp lệ." }, { status: 400 });
  }

  try {
    const upstream = await fetch(`${apiBase}/auth/forgot-password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EduMind-Frontend-Origin": frontendOrigin,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    return new Response(upstream.body, {
      status: upstream.status,
      headers: { "Content-Type": upstream.headers.get("Content-Type") || "application/json" },
    });
  } catch {
    return Response.json({ message: "Không kết nối được dịch vụ khôi phục mật khẩu." }, { status: 503 });
  }
}
