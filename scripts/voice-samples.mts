import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { SHYRAK_COPY } from "../src/shyrak/copy";
const { SHYRAQ_VOICES, elevenRequest } = createRequire(import.meta.url)("../speech/guide-voice.js");
const out=process.argv[2] || 'out/voice-samples';
mkdirSync(out,{recursive:true});
const api=process.env.ELEVENLABS_API_KEY;
const moods=['gentle','gentle','curious','calm','gentle','cheerful'];
const timings:Record<string,any>={};
const failures:string[]=[];
const selected:string[]=['ru-3','ru-4','kk-2'];
for (const lang of ['ru','kk','en'] as const) for(const [i,display] of SHYRAK_COPY[lang].intro.entries()) {
 const id=lang+'-'+(i+1);
 if(selected.length && !selected.includes(id))continue;
 const text=display.replace('Bookser',({ru:'Бу́ксер',kk:'Буксер',en:'Book-ser'})[lang]);
 const body=elevenRequest(lang,text.replace('батыров','баты́ров').replace('одна искра','одна и́скра'),false,moods[i]);
 if(lang==='ru'){
   body.voice_settings.stability=.56;
   body.voice_settings.speed=.9;

 }
 if(lang==='kk'){
  body.text=text;
  body.voice_settings={stability:1};
  body.apply_text_normalization='off';
 }
 if(lang==='en' && i===2)body.text=body.text.replace('batyrs','bah-teers');
 if(process.argv[3]==='test'){console.log(id,body.text,body.model_id);continue;}
 if(!api)throw Error("ElevenLabs key is required");
 try {
 const response=await fetch('https://api.elevenlabs.io/v1/text-to-speech/'+SHYRAQ_VOICES[lang].voice+'/with-timestamps?output_format=mp3_44100_128',{
   method:'POST',headers:{'Content-Type':'application/json','xi-api-key':api},signal:AbortSignal.timeout(85000),body:JSON.stringify(body)
 });
 const r=await response.json();
 if(!response.ok){
  console.error(id,response.status,String(r.detail?.status||'provider_error').slice(0,65));
  if([401,402,403,429].includes(response.status))process.exit(1);
  throw Error('tts failed');
 }
 const mp3=Buffer.from(r.audio_base64,'base64');
 if(!r.alignment?.characters.length||mp3.length<10000)throw Error("No narration");
 timings[id]=r.alignment;
 writeFileSync(out+'/'+id+'.mp3',mp3);
 writeFileSync(out+'/timings.json',JSON.stringify(timings));
 console.log(id,mp3.length,r.alignment.character_end_times_seconds.at(-1));
 } catch {failures.push(id);}
}
if(failures.length)throw Error("Missing recordings: "+failures.join(', '));
