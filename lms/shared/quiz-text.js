// Quiz questions as plain text (LMS-PL-18): paste questions written in a word processor, and copy a
// quiz's questions out as text. The format is Aiken's (used by Moodle and others), with a few
// additions for ATLAS's other question types. Questions are separated by a blank line:
//
//   What does CPU stand for?            One answer: lettered choices, one ANSWER letter
//   A. Central Processing Unit
//   B. Computer Personal Unit
//   ANSWER: A
//
//   Which are prime numbers?            Several answers: more than one letter
//   A) 2   B) 4 ...  (one per line)
//   ANSWER: A, C
//
//   The sun rises in the east.          True or false
//   ANSWER: TRUE
//
//   The capital of the Philippines?     Short answer: accepted answers separated by |
//   ANSWER: Manila | City of Manila
//
//   Explain recursion.                  Essay (the teacher scores it)
//   ANSWER: ESSAY
//
// An optional line "POINTS: 2" sets the points (default 1, essays 5). Lines of the question before
// the first choice are kept together as the prompt.

const OPTION = /^\(?([A-Za-z])[.)]\s+(.*)$/;
const TIGHT_OPTION = /^\(?([A-Za-z])[.)](\S.*)$/; // "A.text": a choice only when it is the next letter expected
const LETTER_ANSWER = /^[A-Z](\s*[,;\s]\s*[A-Z])*$/i;
const ANSWER = /^ANSWER\s*:\s*(.*)$/i;
const POINTS = /^POINTS\s*:\s*(.*)$/i;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const MAX_PASTE_QUESTIONS = 200;

// → { questions: [...], errors: ['Question 3: …'] }. Questions are in the shape the quiz builder
// keeps (no ids); nothing is saved here.
export function parseQuestions(source) {
  const blocks = String(source || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean)).filter((b) => b.length);
  const questions = [];
  const errors = [];
  if (blocks.length > MAX_PASTE_QUESTIONS) errors.push(`At most ${MAX_PASTE_QUESTIONS} questions at a time (${blocks.length} pasted).`);
  blocks.slice(0, MAX_PASTE_QUESTIONS).forEach((lines, i) => {
    const n = i + 1;
    const prompt = [];
    const options = [];
    let answer = null;
    let points = null;
    for (const line of lines) {
      const a = line.match(ANSWER);
      const p = line.match(POINTS);
      const tight = line.match(TIGHT_OPTION);
      const o = line.match(OPTION) || (tight && tight[1].toUpperCase() === LETTERS[options.length] ? tight : null);
      if (a) {
        if (answer != null) return errors.push(`Question ${n}: more than one ANSWER line.`);
        answer = a[1].trim();
      } else if (p) points = Number(p[1]);
      else if (answer != null) return errors.push(`Question ${n}: "${line.slice(0, 40)}" comes after the ANSWER line. Put the choices before ANSWER, and leave a blank line before the next question.`);
      else if (o && (prompt.length || options.length)) {
        const letter = o[1].toUpperCase();
        if (letter !== LETTERS[options.length]) {
          errors.push(`Question ${n}: choice ${letter} is out of order (expected ${LETTERS[options.length]}).`);
          return;
        }
        options.push({ text: o[2].trim(), correct: false });
      } else if (options.length) options[options.length - 1].text += ` ${line}`; // a choice that wraps
      else prompt.push(line);
    }
    const label = prompt.join('\n');
    if (!label) return errors.push(`Question ${n}: the question is missing.`);
    if (answer == null || answer === '') return errors.push(`Question ${n} ("${label.slice(0, 40)}"): add an ANSWER line.`);
    if (points != null && !(points > 0 && points <= 100)) return errors.push(`Question ${n}: POINTS must be between 0.5 and 100.`);
    if (options.length) {
      if (options.length < 2) return errors.push(`Question ${n}: give at least two choices.`);
      const picks = answer.toUpperCase().split(/[\s,;]+/).filter(Boolean);
      const bad = picks.filter((l) => !/^[A-Z]$/.test(l) || LETTERS.indexOf(l) >= options.length);
      if (!picks.length || bad.length) return errors.push(`Question ${n}: ANSWER must be the letter of a choice (A to ${LETTERS[options.length - 1]}).`);
      for (const l of picks) options[LETTERS.indexOf(l)].correct = true;
      const several = new Set(picks).size > 1;
      return questions.push({ type: several ? 'multiple' : 'single', prompt: label, points: points ?? 1, options });
    }
    const word = answer.toUpperCase();
    if (LETTER_ANSWER.test(answer) && !['TRUE', 'FALSE'].includes(word)) return errors.push(`Question ${n}: ANSWER is a letter, but no choices were found. Write each choice on its own line before ANSWER, as "A. …".`);
    if (word === 'TRUE' || word === 'FALSE') return questions.push({ type: 'truefalse', prompt: label, points: points ?? 1, answer: word === 'TRUE' });
    if (word === 'ESSAY') return questions.push({ type: 'essay', prompt: label, points: points ?? 5 });
    const accepted = answer.split('|').map((x) => x.trim()).filter(Boolean);
    if (!accepted.length) return errors.push(`Question ${n}: give at least one accepted answer.`);
    return questions.push({ type: 'short', prompt: label, points: points ?? 1, answers: accepted });
  });
  return { questions, errors };
}

// A question the text format cannot carry exactly: a line of its prompt that reads as a choice, an
// answer line, or a short answer containing "|". Saved anyway; the teacher is told to check it.
export function textProblem(q) {
  const extra = String(q.prompt || '').split('\n').slice(1).map((l) => l.trim());
  if (extra.some((l) => OPTION.test(l) || ANSWER.test(l) || POINTS.test(l))) return true;
  return q.type === 'short' && (q.answers || []).some((x) => String(x).includes('|'));
}

// The same text back from a quiz's questions (to keep, share or paste into another quiz). A blank line
// inside a prompt would start a new question, so prompts are kept to single line breaks.
export function formatQuestions(questions = []) {
  return questions.map((q) => {
    const lines = [String(q.prompt || '').replace(/\r\n?/g, '\n').replace(/\n\s*\n+/g, '\n').trim()];
    if (q.type === 'single' || q.type === 'multiple') {
      q.options.forEach((o, i) => lines.push(`${LETTERS[i]}. ${String(o.text).replace(/\s*\n\s*/g, ' ')}`));
      lines.push(`ANSWER: ${q.options.map((o, i) => (o.correct ? LETTERS[i] : '')).filter(Boolean).join(', ')}`);
    } else if (q.type === 'truefalse') lines.push(`ANSWER: ${q.answer ? 'TRUE' : 'FALSE'}`);
    else if (q.type === 'short') lines.push(`ANSWER: ${(q.answers || []).join(' | ')}`);
    else lines.push('ANSWER: ESSAY');
    const defaultPoints = q.type === 'essay' ? 5 : 1;
    if (Number(q.points) !== defaultPoints) lines.push(`POINTS: ${q.points}`);
    return lines.join('\n');
  }).join('\n\n') + '\n';
}
