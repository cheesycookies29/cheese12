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
      const o = line.match(OPTION);
      if (a) answer = a[1].trim();
      else if (p) points = Number(p[1]);
      else if (o && answer == null && (prompt.length || options.length)) {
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
    if (word === 'TRUE' || word === 'FALSE') return questions.push({ type: 'truefalse', prompt: label, points: points ?? 1, answer: word === 'TRUE' });
    if (word === 'ESSAY') return questions.push({ type: 'essay', prompt: label, points: points ?? 5 });
    const accepted = answer.split('|').map((x) => x.trim()).filter(Boolean);
    return questions.push({ type: 'short', prompt: label, points: points ?? 1, answers: accepted });
  });
  return { questions, errors };
}

// The same text back from a quiz's questions (to keep, share or paste into another quiz).
export function formatQuestions(questions = []) {
  return questions.map((q) => {
    const lines = [q.prompt];
    if (q.type === 'single' || q.type === 'multiple') {
      q.options.forEach((o, i) => lines.push(`${LETTERS[i]}. ${o.text}`));
      lines.push(`ANSWER: ${q.options.map((o, i) => (o.correct ? LETTERS[i] : '')).filter(Boolean).join(', ')}`);
    } else if (q.type === 'truefalse') lines.push(`ANSWER: ${q.answer ? 'TRUE' : 'FALSE'}`);
    else if (q.type === 'short') lines.push(`ANSWER: ${(q.answers || []).join(' | ')}`);
    else lines.push('ANSWER: ESSAY');
    const defaultPoints = q.type === 'essay' ? 5 : 1;
    if (Number(q.points) !== defaultPoints) lines.push(`POINTS: ${q.points}`);
    return lines.join('\n');
  }).join('\n\n') + '\n';
}
