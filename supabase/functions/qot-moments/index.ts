import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
const PROJECT_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BREVO_API_KEY = Deno.env.get("BREVO_API_KEY")!;
const TZ = "America/Mazatlan";
const EVENT = "qot_moment_15m";
function esc(value: unknown): string { return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!)); }
function localDate(now: Date): string {
 const parts = new Intl.DateTimeFormat("en-CA",{timeZone:TZ,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
 const p=(type:string)=>parts.find(x=>x.type===type)?.value??"";
 return p("year")+"-"+p("month")+"-"+p("day");
}
function classify(b:Record<string,unknown>) {
 const p=String(b.pickup??""), d=String(b.destination??"");
 const airport=/\b(aeropuerto|airport|sjd|san jos[eé] del cabo international)\b/i;
 const hotel=/\b(hotel|resort|villa|villas|inn|suites|marquis|riu|pueblo bonito|hard rock|dreams|hyatt|hilton|marriott|sheraton|garza blanca|solaz|le blanc|grand velas|esperanza|montage|one&only|four seasons|nobu|paradisus)\b/i;
 const dining=/\b(restaurant|restaurante|bar|cantina|lounge|club|nightclub|marina|cabo wabo|mandala|squid roe|rosa negra|sunset monalisa|flora farms|edith'?s|the office|tacos|sushi)\b/i;
 if(airport.test(p)) return "airport_arrival";
 if(airport.test(d)) return "airport_departure";
 if(dining.test(d)||dining.test(p)) return "dining";
 if(hotel.test(p)) return "hotel_pickup";
 return "adventure";
}
function copyFor(kind:string,en:boolean,name:string):[string,string] {
 const t:Record<string,{en:[string,string];es:[string,string]}> = {
 airport_arrival:{en:["You made it to paradise! Your ride is almost here 🌴",`That was a great landing, ${name}! Now, let the good times begin. Welcome to Los Cabos! Your Qué Onda Travel driver will be there shortly. Get ready to leave the airport behind and enjoy everything this beautiful destination has to offer. Paradise is calling, and we're here to take you there!`],es:["¡Buen aterrizaje! Tu aventura en Los Cabos comienza 🌴",`¡Eso fue un buen aterrizaje, ${name}! Ahora sí, que comience la aventura. ¡Bienvenido(a) a Los Cabos! Nuestro conductor de Qué Onda Travel estará contigo en unos minutos. Deja atrás el aeropuerto y prepárate para disfrutar de este maravilloso destino. ¡El paraíso te espera y nosotros te llevamos!`]},
 airport_departure:{en:["Thank you for the memories. Your airport ride is almost here ✈️",`All good things come with beautiful memories, ${name}. Thank you for riding with Qué Onda Travel. We'll be there shortly to take you to the airport. We hope Los Cabos leaves you with unforgettable moments. Have a safe flight, and until next time!`],es:["¡Gracias por tantos buenos momentos! Tu traslado al aeropuerto está cerca ✈️",`Todo lo bueno deja recuerdos inolvidables, ${name}. Gracias por viajar con Qué Onda Travel. Estaremos contigo en unos minutos para llevarte al aeropuerto. Esperamos que Los Cabos te haya regalado momentos increíbles. ¡Buen viaje y hasta la próxima!`]},
 hotel_pickup:{en:["Your next Cabo adventure is about to begin! 🌵",`Ready for your next Cabo adventure, ${name}? We'll be there shortly to pick you up. Sit back, bring your best vibes, and get ready to enjoy another beautiful moment in Los Cabos. Your journey is our pleasure!`],es:["¡Tu próxima aventura en Los Cabos está por comenzar! 🌵",`¿Listo(a) para tu próxima aventura en Los Cabos, ${name}? Estaremos contigo en unos minutos para recogerte. Ponte cómodo(a), trae tu mejor vibra y prepárate para disfrutar otro momento increíble. ¡Tu viaje es nuestro placer!`]},
 dining:{en:["Your evening is just getting started ✨",`Your evening is just getting started, ${name}! We'll be there shortly. Enjoy the food, the music, and the Cabo atmosphere. We'll take care of the ride so you can focus on making the night unforgettable.`],es:["¡Tu noche apenas comienza! ✨",`¡Tu noche apenas comienza, ${name}! Estaremos contigo en unos minutos. Disfruta la comida, la música y el ambiente de Los Cabos. Nosotros nos encargamos del traslado para que tú solo te concentres en pasarla increíble.`]},
 adventure:{en:["Your Qué Onda moment is just around the corner 🌴",`Your Qué Onda moment is just around the corner, ${name}! We'll be there shortly. Bring your best vibes and get ready to enjoy Los Cabos. Thank you for letting us be part of your journey.`],es:["¡Tu Qué Onda Moment está por comenzar! 🌴",`¡Tu Qué Onda Moment está por comenzar, ${name}! Estaremos contigo en unos minutos. Trae tu mejor vibra y prepárate para disfrutar Los Cabos. Gracias por permitirnos ser parte de tu viaje.`]}
 };
 return (t[kind]??t.adventure)[en?"en":"es"];
}
function emailMarkup(b:Record<string,unknown>,en:boolean,subject:string,message:string) {
 const rows:[[string,unknown],...Array<[string,unknown]>]=[
  [en?"Pick-up":"Recogida",b.pickup],[en?"Destination":"Destino",b.destination],[en?"Date":"Fecha",b.travel_date],[en?"Time":"Hora",b.travel_time],[en?"Vehicle":"Vehículo",b.vehicle]
 ].filter(x=>x[1]!==null&&x[1]!==undefined&&x[1]!=="") as [[string,unknown],...Array<[string,unknown]>];
 const details=rows.map(([label,value])=>`<tr><td style="padding:12px 14px;border-bottom:1px solid #E6D8C2;color:#819087;font-size:12px;width:40%;">${esc(label)}</td><td style="padding:12px 14px;border-bottom:1px solid #E6D8C2;color:#104A43;font-size:14px;font-weight:700;">${esc(value)}</td></tr>`).join("");
 const html=`<!doctype html><html lang="${en?"en":"es"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><title>Qué Onda Travel</title></head>
<body style="margin:0;padding:0;background:#FBF7EF;font-family:'Avenir Next',Avenir,'Helvetica Neue',Arial,sans-serif;color:#183D38;">
<div style="display:none;font-size:1px;color:#FBF7EF;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${esc(subject)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background:#FBF7EF;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="620" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:620px;background:#FFFEFA;border-collapse:separate;border-spacing:0;border-radius:18px;overflow:hidden;">
<tr><td colspan="4" style="height:5px;background:#0B7468;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td colspan="4" align="center" style="padding:27px 22px 22px;background:#FFFEFA;"><div style="font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:42px;line-height:1;font-weight:bold;letter-spacing:-1.4px;color:#104A43;">Qué Onda</div><div style="margin-top:7px;font-size:11px;line-height:1.3;font-weight:bold;letter-spacing:7px;color:#E64D91;">TRAVEL</div><div style="margin-top:15px;font-size:10px;line-height:1.4;font-weight:bold;letter-spacing:2.4px;color:#718078;">LOS CABOS · BAJA CALIFORNIA SUR</div></td></tr>
<tr><td colspan="4" style="padding:0;background:#104A43;"><img src="https://images.pexels.com/photos/11128188/pexels-photo-11128188.jpeg?auto=compress&amp;cs=tinysrgb&amp;w=1200" width="620" alt="El Arco de Cabo San Lucas, Baja California Sur" style="display:block;width:100%;max-width:620px;height:auto;border:0;outline:none;"></td></tr>
<tr><td colspan="4" align="center" style="padding:28px 28px 12px;background:#FFFEFA;"><div style="display:inline-block;padding:8px 15px;border:1px solid #D7C6A4;border-radius:30px;background:#EEF5EB;color:#0B7468;font-size:10px;line-height:1.2;font-weight:bold;letter-spacing:1.6px;">✦ &nbsp;${en?"YOUR QUÉ ONDA MOMENT":"TU QUÉ ONDA MOMENT"}</div><h1 style="margin:20px 0 12px;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:35px;line-height:1.18;font-weight:normal;color:#104A43;">${esc(subject)}</h1><div style="width:54px;height:3px;margin:0 auto 17px;background:#E64D91;"></div><p style="margin:0 auto;max-width:490px;font-size:15px;line-height:1.8;color:#5D716A;">${esc(message)}</p></td></tr>
<tr><td colspan="4" style="padding:24px 26px 8px;background:#FFFEFA;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border:1px solid #E6D8C2;border-collapse:separate;border-spacing:0;background:#FFFCF6;"><tr><td colspan="2" style="padding:19px 19px 13px;background:#F5EBDD;border-bottom:1px solid #E6D8C2;"><div style="font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:23px;line-height:1.3;color:#104A43;">${en?"Your moment details":"Los detalles de tu momento"}</div><div style="margin-top:4px;font-size:10px;letter-spacing:1.5px;color:#819087;">QUÉ ONDA TRAVEL · LOS CABOS</div></td></tr>${details}</table></td></tr>
<tr><td colspan="4" align="center" style="padding:26px 26px 29px;background:#FFFEFA;"><p style="margin:0 0 10px;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:25px;line-height:1.35;color:#104A43;">${en?"We'll see you very soon!":"¡Nos vemos muy pronto!"}</p><p style="margin:0;font-size:12px;line-height:1.7;color:#718078;">${en?"Thank you for choosing Qué Onda Travel.":"Gracias por elegir Qué Onda Travel."}</p><div style="margin-top:20px;font-family:Georgia,'Times New Roman',serif;font-size:17px;font-style:italic;color:#104A43;">${en?"Warm regards,":"Con cariño,"}</div><div style="margin-top:4px;font-size:13px;font-weight:bold;letter-spacing:.4px;color:#E64D91;">${en?"The Qué Onda Travel Team":"Equipo Qué Onda Travel"}</div></td></tr>
<tr><td colspan="4" align="center" style="padding:22px 18px;background:#104A43;color:#FFFCF6;"><div style="font-family:Georgia,'Times New Roman',serif;font-size:20px;font-weight:bold;">Qué Onda Travel</div><div style="margin-top:7px;font-size:10px;letter-spacing:1.5px;color:#E2EEE5;">${en?"Private transportation & moments in Los Cabos, Mexico":"Traslados privados y momentos en Los Cabos, México"}</div><div style="margin-top:12px;font-size:9px;letter-spacing:2px;color:#E5C783;">YOUR JOURNEY, OUR PLEASURE</div></td></tr>
<tr><td style="height:4px;background:#E64D91;font-size:0;line-height:0;">&nbsp;</td><td style="height:4px;background:#0B7468;font-size:0;line-height:0;">&nbsp;</td><td style="height:4px;background:#D8B978;font-size:0;line-height:0;">&nbsp;</td><td style="height:4px;background:#0B7468;font-size:0;line-height:0;">&nbsp;</td></tr>
</table></td></tr></table></body></html>`;
 const textBody=[subject,"",message,"",...rows.map(([label,value])=>`${label}: ${value}`),"","Qué Onda Travel · Los Cabos, México"].join("\n");
 return {html,textBody};
}
const CORS_HEADERS:Record<string,string>={
 "Access-Control-Allow-Origin":"*",
 "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
 "Access-Control-Allow-Methods":"POST, OPTIONS",
 "Vary":"Origin"
};
function corsJson(data:unknown,init:ResponseInit={}){const headers=new Headers(init.headers);for(const [k,v] of Object.entries(CORS_HEADERS))headers.set(k,v);return Response.json(data,{...init,headers});}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:CORS_HEADERS});
 if(req.method!=="POST") return new Response("Method not allowed",{status:405,headers:CORS_HEADERS});
 if(!PROJECT_URL||!SERVICE_ROLE_KEY||!BREVO_API_KEY) return corsJson({ok:false,error:"Email service is not configured"},{status:503});
 try{
  const db=createClient(PROJECT_URL,SERVICE_ROLE_KEY,{auth:{persistSession:false}});
  const requestBody = await req.json().catch(() => ({}));
  if (requestBody.mode === "test") {
   const authHeader=req.headers.get("authorization")??"";
   const jwt=authHeader.startsWith("Bearer ")?authHeader.slice(7):"";
   if(!jwt) return corsJson({ok:false,error:"Admin session required"},{status:401});
   const {data:userData,error:userError}=await db.auth.getUser(jwt);
   if(userError||userData.user?.email?.toLowerCase()!=="yairnarvaez58@gmail.com") return corsJson({ok:false,error:"Admin account not authorized"},{status:403});
  } else {
   const token=req.headers.get("x-qot-scheduler-token")??"";
   if(!token) return corsJson({ok:false},{status:401});
   const {data:authorized,error:authError}=await db.rpc("qot_validate_moments_scheduler_token",{p_token:token});
   if(authError||authorized!==true) return corsJson({ok:false},{status:403});
  }
  if (requestBody.mode === "test") {
   const recipient = String(requestBody.to ?? "").trim().toLowerCase();
   if (recipient !== "yairnarvaez58@gmail.com") return corsJson({ok:false,error:"Test recipient not authorized"},{status:403});
   const sample = {customer_name:"Yair",pickup:"Los Cabos International Airport (SJD)",destination:"Cabo San Lucas",travel_date:localDate(new Date()),travel_time:"18:30",vehicle:"Private transfer"};
   const outcomes = [];
   for (const en of [true,false]) {
    const [subject,message] = copyFor("airport_arrival",en,"Yair");
    const {html,textBody} = emailMarkup(sample,en,subject,message);
    const response = await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{"api-key":BREVO_API_KEY,"Content-Type":"application/json","accept":"application/json"},body:JSON.stringify({sender:{name:"Qué Onda Travel",email:"yairnarvaez58@gmail.com"},to:[{email:recipient}],subject:"[TEST] "+subject,htmlContent:html,textContent:textBody})});
    const providerResponse = await response.text();
    outcomes.push({language:en?"en":"es",status:response.status,accepted:response.ok,providerResponse:providerResponse.slice(0,300)});
   }
   return corsJson({ok:outcomes.every(x=>x.accepted),test:true,recipient,outcomes});
  }
  const now=new Date(),today=localDate(now),tomorrow=localDate(new Date(Date.parse(today+"T12:00:00-07:00")+86400000));
  const {data:bookings,error}=await db.from("booking_requests").select("id,customer_name,customer_email,preferred_language,pickup,destination,travel_date,travel_time,vehicle,status").eq("status","confirmed").gte("travel_date",today).lte("travel_date",tomorrow);
  if(error) throw error;
  let sent=0,skipped=0,failed=0;
  for(const b of bookings??[]){
   if(!b.customer_email||!b.travel_date||!b.travel_time){skipped++;continue;}
   const pickupAt=new Date(`${b.travel_date}T${String(b.travel_time).slice(0,8)}-07:00`);
   const mins=(pickupAt.getTime()-now.getTime())/60000;
   if(mins<14||mins>=16) continue;
   const recipient=String(b.customer_email).trim().toLowerCase();
   let logId:string|null=null;
   const {data:claimed,error:claimError}=await db.from("booking_email_log").insert({booking_id:b.id,event:EVENT,recipient,status:"sending"}).select("id").maybeSingle();
   if(claimError?.code==="23505"){
    const {data:old,error:oldError}=await db.from("booking_email_log").select("id,status").eq("booking_id",b.id).eq("event",EVENT).eq("recipient",recipient).maybeSingle();
    if(oldError) throw oldError;
    if(!old||old.status==="sent"||old.status==="sending"){skipped++;continue;}
    const {error:retryError}=await db.from("booking_email_log").update({status:"sending",provider_response:null}).eq("id",old.id);
    if(retryError) throw retryError;
    logId=old.id;
   }else if(claimError) throw claimError;
   else logId=claimed?.id??null;
   if(!logId){skipped++;continue;}
   try{
    const {data:current,error:currentError}=await db.from("booking_requests").select("status").eq("id",b.id).maybeSingle();
    if(currentError) throw currentError;
    if(current?.status!=="confirmed"){await db.from("booking_email_log").update({status:"failed",provider_response:"Booking no longer confirmed"}).eq("id",logId);skipped++;continue;}
    const en=String(b.preferred_language??"es").toLowerCase()==="en";
    const [subject,message]=copyFor(classify(b),en,String(b.customer_name??(en?"traveller":"viajero")));
    const {html,textBody}=emailMarkup(b,en,subject,message);
    const response=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{"api-key":BREVO_API_KEY,"Content-Type":"application/json","accept":"application/json"},body:JSON.stringify({sender:{name:"Qué Onda Travel",email:"yairnarvaez58@gmail.com"},to:[{email:recipient}],subject,htmlContent:html,textContent:textBody})});
    const providerResponse=await response.text();
    if(!response.ok) throw new Error(`Brevo API ${response.status}: ${providerResponse.slice(0,400)}`);
    await db.from("booking_email_log").update({status:"sent",provider_response:providerResponse}).eq("id",logId);sent++;
   }catch(e){await db.from("booking_email_log").update({status:"failed",provider_response:String(e).slice(0,1000)}).eq("id",logId);console.error("Qué Onda Moments delivery failed:",b.id,e);failed++;}
  }
  return corsJson({ok:true,checked:bookings?.length??0,sent,skipped,failed,timezone:TZ});
 }catch(e){console.error("qot-moments:",e);return corsJson({ok:false,error:"Moments scheduler failed"},{status:500});}
});