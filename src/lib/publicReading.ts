// Only lookups in the bundled books may cross this boundary. Never accept a
// model prompt, book id, user id or enumerated key from the caller/UI.
import library from "./libraryBooks.json";
import starters from "./starterBooks.json";
import { publicWords } from "../../server/publicWords.mjs";
import { topicFallback } from "../../server/topicFallback.mjs";
import { topicNumber } from "../../server/editorialTopics.mjs";
import { childSafe } from "../../server/shyraq-talk.mjs";
import type { Language } from "./types";
import { contentWords, sameWord } from "../../server/retellGrade.mjs";

export interface Card {
  kind: "who"|"what"|"how"|"why"|"where"; quote:string; question:string; answer:string; hint:string;
}
type Material = {available:boolean; cards?:Card[]; items?:unknown[]; answer?:string; more?:string};
type Load = (key:string,signal:AbortSignal)=>Promise<Material>;
const books = [...library,...starters];
const normal = (s:string)=>s.normalize("NFC").replace(/\s+/gu," ").trim();
const texts = new Map<string,typeof books[number]>();
const pages = new Map<string,{page:string;id:string}>();
for (const book of books) {
  texts.set(book.language+"|"+normal(book.pages.join("\n\n")),book);
  for(const page of book.pages) pages.set(book.language+"|"+normal(page),{id:book.id,page});
}
export function publicPage(language:Language, text?:string) {
  return text && text.length<=30000 ? pages.get(language+"|"+normal(text)) : undefined;
}
const clean = (s:unknown):s is string => typeof s==="string" && !!s.trim() && s.length<=220 && childSafe(s) && !/[<>@]|https?:|www\.|\d{6}/iu.test(s);
function safeCards(pack:Material|undefined, source:string) {
  return Array.isArray(pack?.cards) ? pack.cards.filter(c=>c && clean(c.quote) && c.quote.length>=8 &&
    source.includes(c.quote) && clean(c.answer) && clean(c.question) && clean(c.hint)) : [];
}

export function makeLibraryReader(load:Load) {
  const pending = new Map<string,Promise<Material|undefined>>();
  const cache = new Map<string,Material>();
  let vocabulary: ReturnType<typeof publicWords> | undefined;
  function get(key:string) {
    if(cache.has(key)) return Promise.resolve(cache.get(key));
    const previous = pending.get(key);
    if(previous) return previous;
    const abort = new AbortController();
    const timer = setTimeout(()=>abort.abort(),16000);
    const job = Promise.resolve().then(()=>load(key,abort.signal)).then(value=>{
      if(value?.available === true) {
        if (cache.size>=128) cache.delete(cache.keys().next().value!);
        cache.set(key,value);
        return value;
      }
    }).catch(()=>undefined).finally(()=>{clearTimeout(timer); pending.delete(key);});
    pending.set(key,job);
    return job;
  }
  // A cold request warms the shared library for the next turn. Never make a
  // reader wait through a model timeout, and never forward a turn on failure.
  async function bounded(key:string,ms:number) {
    if(cache.has(key)) return cache.get(key);
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
      return await Promise.race([get(key),new Promise<undefined>(resolve=>{timer=setTimeout(()=>resolve(undefined),ms);})]);
    } finally { clearTimeout(timer); }
  }
  return {
    async definition(language:Language,word:string,wait=5000) {
      vocabulary ??= publicWords(books);
      const key = vocabulary[language].get(word.normalize("NFC").toLowerCase());
      if(!key) return;
      const pack = await bounded(key,wait);
      return clean(pack?.answer) ? pack.answer : undefined;
    },
    async science(language:Language,question:string) {
      const n=topicNumber(question);
      if(n<0) return;
      const pack=await bounded("topic/"+language+"/"+n,1800);
      return clean(pack?.answer) && clean(pack?.more) ? {answer:pack.answer,more:pack.more} : topicFallback(language,n) ?? undefined;
    },
    async guide(language:Language,text:string) {
      const book=texts.get(language+"|"+normal(text));
      if(!book) return [];
      return safeCards(await bounded("guide/"+book.id,350),book.pages.join("\n\n"));
    },
    async pageCards(language:Language,text:string) {
      const source=publicPage(language,text);
      if(!source) return [];
      return safeCards(await bounded("guide/"+source.id,420),source.page);
    },
    async quiz(language:Language,text:string) {
      const book=texts.get(language+"|"+normal(text));
      if(!book) return [];
      const pack=await bounded("quiz/"+book.id,500);
      return Array.isArray(pack?.items)?pack.items:[];
    },
    warm(language:Language,text:string) {
      const book=texts.get(language+"|"+normal(text));
      if(book) { void get("guide/"+book.id); void get("quiz/"+book.id); }
    },
  };
}

// A verified quote anchors every suggestion. Match locally, never by sending
// the child's wording or even a hash of it.
export function relevantCard(cards:Card[], language:Language, question:string) {
  const q=question.toLowerCase().trim();
  const kind=/почему|зачем|неге|неліктен|\bwhy\b/iu.test(q)?"why":
    /где|қайда|\bwhere\b/iu.test(q)?"where":/кто|кім|\bwho\b/iu.test(q)?"who":
    /как|қалай|\bhow\b/iu.test(q)?"how":/что|не болды|\bwhat\b/iu.test(q)?"what":undefined;
  if(!kind) return;
  const words=contentWords(q,language);
  return cards.find(c=>{
    if(c.kind!==kind) return false;
    const prompt=contentWords(c.question,language);
    const overlap=prompt.filter(w=>words.some(v=>sameWord(w,v))).length;
    return overlap>=2 && overlap>=Math.max(words.length,prompt.length)*.65;
  });
}

export const materials = makeLibraryReader(async (key,signal)=>{
  const {LOCAL_DATA,localRequest}=await import("./localData");
  return LOCAL_DATA ? localRequest<Material>("retell/material",{key},signal) : {available:false};
});
