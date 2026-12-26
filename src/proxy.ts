import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { createClerkSupabaseClient } from "@/lib/supabase/client";

function isAssistantEnabled() {
  const raw = (process.env.ASSISTANT_ENABLED ?? "").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

export default clerkMiddleware(
  async (auth, request) => {
    const path = request.nextUrl.pathname;
    if (path === "/dashboard" || path.startsWith("/dashboard/")) {
      const session = await auth.protect();
      if (path === "/dashboard/assistant" || path.startsWith("/dashboard/assistant/")) {
        if (!isAssistantEnabled()) {
          return new NextResponse("Not Found", { status: 404 });
        }
        try {
          const client = createClerkSupabaseClient(() => session.getToken());
          const { data, error } = await client
            .from("assistant_participants")
            .select("enabled")
            .eq("user_id", session.userId)
            .maybeSingle();
          if (error || !data?.enabled) {
            return new NextResponse("Not Found", { status: 404 });
          }
        } catch {
          return new NextResponse("Not Found", { status: 404 });
        }
      }
    }
  },
  { signInUrl: "/sign-in" },
);

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
