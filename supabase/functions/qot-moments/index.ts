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
 [en?"Pickup":"Recogida",b.pickup],[en?"Destination":"Destino",b.destination],[en?"Date":"Fecha",b.travel_date],[en?"Time":"Hora",b.travel_time],[en?"Vehicle":"Vehículo",b.vehicle]
 ].filter(x=>x[1]!==null&&x[1]!==undefined&&x[1]!=="") as [[string,unknown],...Array<[string,unknown]>];
 const details=rows.map(([l,v])=>`<tr><td style="padding:10px 12px;border-bottom:1px solid #e9e1d5;color:#8a918a;font-size:12px;width:34%">${esc(l)}</td><td style="padding:10px 12px;border-bottom:1px solid #e9e1d5;color:#123F35;font-size:13px;font-weight:700">${esc(v)}</td></tr>`).join("");
 const html=`<!doctype html><html lang="${en?"en":"es"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:28px 12px;background:#F5F1E7;font-family:Arial,Helvetica,sans-serif;color:#153F36"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center"><table role="presentation" width="620" cellspacing="0" cellpadding="0" border="0" style="max-width:620px;width:100%;background:#FFFCF6;border:1px solid #DCCBAA;border-radius:22px;overflow:hidden"><tr><td style="height:5px;background:#C7A96B"></td></tr><tr><td align="center" style="padding:30px 22px 25px;background:#F9F5EC"><div style="font:700 italic 42px/1 Georgia,serif;letter-spacing:-1px;color:#123F35">Qué Onda</div><div style="margin-top:8px;font-size:10px;font-weight:bold;letter-spacing:7px;color:#16836D">TRAVEL</div><div style="margin-top:15px;font-size:10px;letter-spacing:2.5px;color:#9B835C">PRIVATE TRANSPORTATION · LOS CABOS</div></td></tr><tr><td style="padding:0 22px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#103F39;border:1px solid #C7A96B;border-radius:17px"><tr><td align="center" style="padding:23px 18px"><div style="font-size:10px;font-weight:bold;letter-spacing:3px;color:#E6D1A4">QUÉ ONDA TRAVEL · LOS CABOS</div><div style="margin-top:12px;font:700 25px/1.25 Georgia,serif;letter-spacing:1px;color:#FFFCF6">${en?"HOSPITALITY, THE MEXICAN WAY":"HOSPITALIDAD MEXICANA"}</div><div style="margin-top:9px;font:italic 17px Georgia,serif;color:#E7DCC6">${en?"Your journey, our attention to every detail":"Tu viaje, cuidando cada detalle"}</div></td></tr></table></td></tr><tr><td align="center" style="padding:23px 28px 8px"><div style="display:inline-block;padding:8px 15px;border:1px solid #C7D9C7;border-radius:30px;background:#E8F2E8;color:#176B53;font-size:10px;font-weight:bold;letter-spacing:1.5px">QUÉ ONDA MOMENTS</div><h1 style="font:700 29px/1.2 Georgia,serif;color:#123F35;margin:17px 0 10px">${esc(subject)}</h1><p style="font-size:15px;line-height:1.8;color:#596D61;margin:0">${esc(message)}</p></td></tr><tr><td style="padding:22px 28px 8px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #E3D8C5;border-radius:13px;overflow:hidden"><tr><td colspan="2" style="padding:15px 13px;background:#F2EBDD;color:#123F35;font:700 18px Georgia,serif">${en?"Your ride details":"Detalles de tu traslado"}</td></tr>${details}</table></td></tr><tr><td align="center" style="padding:24px 24px 28px"><p style="font:italic 19px Georgia,serif;color:#176B53;margin:0 0 7px">${en?"See you very soon!":"¡Nos vemos muy pronto!"}</p><p style="font-size:12px;color:#718078;line-height:1.7;margin:0">${en?"Thank you for choosing Qué Onda Travel.":"Gracias por elegir Qué Onda Travel."}</p><p style="font-size:10px;letter-spacing:2px;color:#9B835C;margin:17px 0 0">YOUR JOURNEY, OUR PLEASURE</p></td></tr><tr><td style="height:5px;background:#C7A96B"></td></tr></table></td></tr></table></body></html>`;
 return {html,textBody:[subject,"",message,"",...rows.map(([l,v])=>`${l}: ${v}`),"","Qué Onda Travel · Your journey, our pleasure"].join("\n")};
}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST") return new Response("Method not allowed",{status:405});
 if(!PROJECT_URL||!SERVICE_ROLE_KEY||!BREVO_API_KEY) return Response.json({ok:false,error:"Email service is not configured"},{status:503});
 try{
  const db=createClient(PROJECT_URL,SERVICE_ROLE_KEY,{auth:{persistSession:false}});
  const token=req.headers.get("x-qot-scheduler-token")??"";
  if(!token) return Response.json({ok:false},{status:401});
  const {data:authorized,error:authError}=await db.rpc("qot_validate_moments_scheduler_token",{p_token:token});
  if(authError||authorized!==true) return Response.json({ok:false},{status:403});
  const requestBody = await req.json().catch(() => ({}));
  if (requestBody.mode === "test") {
   const recipient = String(requestBody.to ?? "").trim().toLowerCase();
   if (recipient !== "yairnarvaez58@gmail.com") return Response.json({ok:false,error:"Test recipient not authorized"},{status:403});
   const sample = {customer_name:"Yair",pickup:"Los Cabos International Airport (SJD)",destination:"Cabo San Lucas",travel_date:localDate(new Date()),travel_time:"18:30",vehicle:"Private transfer"};
   const outcomes = [];
   for (const en of [true,false]) {
    const [subject,message] = copyFor("airport_arrival",en,"Yair");
    const {html,textBody} = emailMarkup(sample,en,subject,message);
    const response = await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{"api-key":BREVO_API_KEY,"Content-Type":"application/json","accept":"application/json"},body:JSON.stringify({sender:{name:"Qué Onda Travel",email:"yairnarvaez58@gmail.com"},to:[{email:recipient}],subject:"[TEST] "+subject,htmlContent:html,textContent:textBody})});
    const providerResponse = await response.text();
    outcomes.push({language:en?"en":"es",status:response.status,accepted:response.ok,providerResponse:providerResponse.slice(0,300)});
   }
   return Response.json({ok:outcomes.every(x=>x.accepted),test:true,recipient,outcomes});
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
  return Response.json({ok:true,checked:bookings?.length??0,sent,skipped,failed,timezone:TZ});
 }catch(e){console.error("qot-moments:",e);return Response.json({ok:false,error:"Moments scheduler failed"},{status:500});}
});