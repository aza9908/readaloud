/** The child's words and scores stay in Bookser. A shared library hint can
 * help recall a missed event, but it can never set the score or verdict. */
import type { Language } from "./types";
import { checkAnswer, gradeRetelling, retellFeedback,
  type AnswerCheck, type RetellGrade, type StoryQuestion } from "../../server/retellGrade.mjs";
import { privateQuestions } from "../../server/privateQuestions.mjs";
import { materials } from "./publicReading";
export type { AnswerCheck, AnswerVerdict, QuestionKind, RetellGrade, StoryQuestion } from "../../server/retellGrade.mjs";
export const STORY_CHARS = 6000;
type BookText = { language: Language; age: number; title: string; text: string };

export async function evaluateRetelling({language,text,retelling}: BookText & {retelling:string}, library=materials): Promise<RetellGrade> {
  const grade=gradeRetelling({language,text,retelling});
  if (!grade.missed.length || !retelling.trim()) return grade;
  const cards=await library.guide(language,text);
  const card=cards.find(c=>grade.missed.some(p=>p.includes(c.quote) || (p.length>=12 && c.quote.includes(p))));
  return card ? {...grade, feedback:retellFeedback(language,grade.score,[])+" "+card.hint} : grade;
}

export async function storyQuestions({language,text}:BookText,library=materials): Promise<StoryQuestion[]> {
  const local=privateQuestions({text,language});
  const cards=await library.guide(language,text);
  return local.map(q=>{
    const card=cards.find(c=>c.kind===q.kind);
    return card ? {kind:q.kind, question:card.question, answer:card.answer, accepted:[card.answer]} : q;
  });
}

export async function checkStoryAnswer({language,question,answer,turn}: { language: Language; question: StoryQuestion; answer: string; text: string; turn: number }): Promise<AnswerCheck> {
  return checkAnswer({ answer, expected:question.answer, accepted:question.accepted,language,kind:question.kind,turn });
}

export function retellStars(score:number):1|2|3 {
  return score >= 75 ? 3 : score >= 40 ? 2 : 1;
}
