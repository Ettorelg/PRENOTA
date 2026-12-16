import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { pushConfigured, sendPushToUser } from "@/lib/push-notifications";

export async function POST(){const session=await auth.api.getSession({headers:await headers()});if(!session)return NextResponse.json({error:"Accedi prima di provare le notifiche."},{status:401});if(!pushConfigured())return NextResponse.json({error:"Notifiche non configurate su Railway (VAPID o Firebase)."},{status:503});try{const sent=await sendPushToUser({userId:session.user.id,title:"Alpha Prenota",body:"Le notifiche funzionano su questo dispositivo.",url:"/app"});return NextResponse.json(sent?{ok:true}:{error:"Nessun dispositivo registrato o invio non riuscito."},{status:sent?200:502});}catch(error){console.error("Push test failed",error);return NextResponse.json({error:"Invio di prova non riuscito. Controlla i log del servizio."},{status:500});}}
