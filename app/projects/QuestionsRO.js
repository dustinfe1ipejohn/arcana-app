'use client';
// The job questions as answered on the signed proposal, read-only. Change them on the ticket or proposal.
import QuestionGrid from '../leads/QuestionGrid.js';

export default function QuestionsRO({ k }) {
  return <div className="qg-ro"><QuestionGrid k={k} onChange={() => {}} disabled /></div>;
}
