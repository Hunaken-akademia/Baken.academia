import { createAccessWatch, serviceRpc } from "./access-watch.mjs";
import { SUPABASE_URL } from "./supabase/config";

const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const rpc = key ? serviceRpc(SUPABASE_URL, key) : null;
const shared = createAccessWatch({ write: rpc ? (body: unknown) => rpc("rein_access_bump", body) : undefined });

// 会員の閲覧を数える。戻り値は waitUntil に渡す「書き込みの約束」か null。
export function noteRaceAccess(info: { email: string; raceKey: string }) {
  return shared.note(info);
}
