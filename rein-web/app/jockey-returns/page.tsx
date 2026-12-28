import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import {canAccessReinArea,hasActiveReinAccess,type ReinMembership} from '@/lib/rein-access';
import {JockeyReturns} from '@/components/jockey-returns';
export const dynamic='force-dynamic';
export const metadata={title:'騎手の人気別 単勝・複勝回収率（中央） | REIN'};
export default async function JockeyReturnsPage({searchParams}:{searchParams:Promise<{q?:string}>}){
 const supabase=await createClient();const {data:claims}=await supabase.auth.getClaims();if(!claims?.claims?.sub)redirect('/login');
 const {data}=await supabase.from('rein_memberships').select('plan,status,access_starts_at,access_ends_at').maybeSingle();const membership=data as ReinMembership|null;
 if(!hasActiveReinAccess(membership))redirect('/access');if(!canAccessReinArea(membership,'jra'))redirect('/access?required=jra');
 const {q}=await searchParams;
 return <JockeyReturns initialQuery={typeof q==='string'?q.slice(0,40):''}/>;
}
