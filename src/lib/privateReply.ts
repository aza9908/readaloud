// Typed and spoken turns share the same boundary. The only optional requests
// concern generic materials in Bookser's publisher catalogue.
import { privateConversation, conversationWord } from "../../server/privateConversation.mjs";
import { type ShyraqTurn } from "../../server/shyraq-talk.mjs";
import { localMeaning } from "./wordMeaning";
import { getBookserReply, parentHandoff } from "./bookserConversation";
import { materials, publicPage, relevantCard } from "./publicReading";

export function privateReply(turn:ShyraqTurn, library = materials) {
  return getBookserReply(turn, async ()=>{
    const {language,question,page} = turn;
    const source = publicPage(language,page);
    const word = conversationWord(turn);
    const meaning = word ? localMeaning(word,language,new Map())?.meaning ??
      await library.definition(language,word,1700) : undefined;
    const local = privateConversation(turn,{page:source?.page,meaning});
    const fallback = {answer:local.text,mood:local.mood};
    if(word || local.mood==="calm" || parentHandoff(language,local.text)) return fallback;
    if(source && page && /[?？]|почему|зачем|неге|неліктен|\bwhy\b/iu.test(question)){
      const card=relevantCard(await library.pageCards(language,page),language,question);
      if(card) return {answer:card.answer,mood:"gentle"};
    }
    const fact = await library.science(language,question);
    if(fact){
      const repeated = turn.history?.some(t=>t.role==="shyraq" && t.text===fact.answer);
      return {answer:repeated?fact.more:fact.answer,mood:"curious"};
    }
    return fallback;
  });
}
