import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { getDemoUserById, type DemoUser } from "./demo-users";

/**
 * Cookie-backed demo session. Every function here needs a live Next request, so
 * this module must not be imported by code that runs outside one - services,
 * tests or jobs. The pure role predicates used to live here too, which is why
 * `service.ts` importing one of them pulled `next/headers` into `tsx --test`.
 * They now live in `./policy`, and are re-exported below so existing call sites
 * keep working.
 */
export {
  canManageAdmin,
  isReadOnlyUser,
  canWriteOwnedRecords,
  canEditOwnedRecord
} from "./policy";

const SESSION_COOKIE = "crm_demo_user";

export async function getCurrentUser(): Promise<DemoUser | null> {
  const cookieStore = await cookies();
  return getDemoUserById(cookieStore.get(SESSION_COOKIE)?.value);
}

export async function requireUser(): Promise<DemoUser> {
  const user = await getCurrentUser();

  if (!user) {
    // `redirect()` throws a Next control-flow signal, so nothing after it runs in
    // the app. TypeScript cannot see that, and this function promises a DemoUser,
    // so the throw below is what satisfies the return type. It is unreachable in
    // practice: if you ever see this message, `redirect` did not behave the way
    // Next documents, and the request must fail rather than continue with no user.
    redirect("/login");
    throw new Error("redirect did not terminate the request");
  }

  return user;
}

export async function setDemoSession(userId: string) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, userId, {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/"
  });
}

export async function clearDemoSession() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}
