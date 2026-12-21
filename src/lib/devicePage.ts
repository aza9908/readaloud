import type {Language} from "./types";
import {taleProblem} from "../../server/taleSafety.mjs";

type PageReader = { read(input:{image:string;language:Language}):Promise<{text:string;supported:boolean}> };
export const deviceBooksCopy = {
  ru:{
    read:"Выберите язык книги. Текст с фотографий и сканов распознаётся на устройстве. Проверьте его перед сохранением.",
    unsupported:"Устройство не распознаёт этот язык. Вставьте текст или выберите файл с текстом.",
    cover:"Выберите оформление. Снимок попадёт в библиотеку семьи только при выборе его обложкой.",
  },
  kk:{
    read:"Кітаптың тілін таңдаңыз. Фотосуреттер мен сканерленген беттердегі мәтін осы құрылғыда танылады. Сақтамас бұрын тексеріңіз.",
    unsupported:"Құрылғы бұл тілді танымайды. Мәтінді енгізіңіз немесе мәтіні бар файлды таңдаңыз.",
    cover:"Мұқабаны таңдаңыз. Фотосурет мұқаба ретінде таңдалса ғана отбасы кітапханасына сақталады.",
  },
  en:{
    read:"Choose the book’s language. Photos and scans are read on this device. Review the text before saving.",
    unsupported:"This device cannot read that language. Paste the text or choose a file with selectable text.",
    cover:"Choose a cover. A photo is saved to the family library only if you select it as the cover.",
  },
};
export async function devicePage(image:string,language:Language,reader:PageReader) {
  const empty = { text:"", language, hasText:false, mature:false, offline:true } as const;
  if (!image.startsWith("data:image/jpeg;base64,") || image.length>1398130) return {...empty,reason:"failed" as const};
  try {
    const page=await reader.read({image,language});
    if(page?.supported===false) return {...empty,reason:"language" as const};
    if(page?.supported!==true || typeof page.text!=="string" || page.text.length>30000) return {...empty,reason:"failed" as const};
    const text=page.text.trim();
    if(taleProblem(text)) return {...empty,offline:false,unsafe:true};
    return {text,language,hasText:!!text,mature:false,offline:false};
  } catch {
    // Never retry with a cloud provider or a different language.
    return {...empty,reason:"failed" as const};
  }
}
