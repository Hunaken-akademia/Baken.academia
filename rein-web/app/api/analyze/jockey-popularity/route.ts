import {jockeyReturnsResponse} from '@/lib/jockey-popularity-server';
export const dynamic='force-dynamic';
export async function GET(){return jockeyReturnsResponse();}
