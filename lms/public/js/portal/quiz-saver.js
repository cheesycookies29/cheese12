// The saving and the clock of a quiz being taken, apart from the page so that they can be tested
// (test/quiz-time.test.js).

// Time left, counted from the server's time: the computer's clock may be wrong. Every answer from the
// server that carries `serverNow` sets it again, with the deadline (the teacher may move it).
export function createClock(computer = () => Date.now()) {
  let ahead = 0; // how far the computer's clock is ahead of the server's
  let deadline = Infinity;
  return {
    set({ serverNow, deadline: at } = {}) {
      if (serverNow) ahead = computer() - serverNow;
      if (at) deadline = new Date(at).getTime();
    },
    left: () => deadline - (computer() - ahead),
  };
}

const RETRY_MS = [2000, 5000, 10000, 15000];
const ENDED = /Time is up|already been submitted/;
// No answer at all, a busy or failing server, too many requests: worth sending again.
const passing = (err) => !err.status || err.status >= 500 || err.status === 429 || err.status === 408;

// Sends the answers one save at a time, each after the last whether that one worked or not, and tries
// a failed one again by itself.
//   send(body)            the request; body() gives the newest answers when it is sent
//   onState(state, text)  'unsaved' | 'saving' | 'saved' | 'failed', with the words to show
//   onSaved(answer, how)  what the server answered; how: the { submit, timeUp, next } it was sent with
//   onEnded(message)      the server says the attempt is over (called once; nothing is sent after it)
export function createSaver({ send, body = () => ({}), onState = () => {}, onSaved = () => {}, onEnded = () => {}, wait = 900, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let chain = Promise.resolve();
  let timer = null;
  let version = 0; // counts the changes made on the page…
  let savedVersion = 0; // …and up to which one the server has them
  let failures = 0;
  let ended = false;
  let stopped = false;

  const later = (ms, how) => {
    clearTimer(timer);
    timer = stopped ? null : setTimer(() => save(how).catch(() => {}), ms);
  };

  async function sendNow(how) {
    if (ended) return null;
    onState('saving', how.submit ? 'Submitting…' : 'Saving…');
    const sending = version;
    let answer;
    try {
      answer = await send({ ...body(), ...how });
    } catch (err) {
      if (ENDED.test(err.message)) {
        ended = true;
        clearTimer(timer);
        onEnded(err.message);
        return null;
      }
      const again = passing(err);
      const why = err.status ? err.message : 'No connection.';
      onState('failed', again ? `Not saved yet. ${why} Trying again…` : why);
      // Submit and Next are the student's to press again; the end of the time is not.
      if (again) later(RETRY_MS[Math.min(failures, RETRY_MS.length - 1)], how.timeUp ? how : {});
      failures += 1;
      throw err.status ? err : Object.assign(new Error('No connection. Your answers are still on this page; try again in a moment.'), { cause: err });
    }
    failures = 0;
    savedVersion = Math.max(savedVersion, sending);
    if (savedVersion === version) onState('saved', 'All answers saved.');
    else onState('unsaved', 'Unsaved changes…');
    onSaved(answer, how);
    return answer;
  }

  function save(how = {}) {
    clearTimer(timer);
    chain = chain.catch(() => {}).then(() => sendNow(how));
    return chain;
  }

  return {
    save,
    changed() {
      version += 1;
      onState('unsaved', 'Unsaved changes…');
      later(wait, {});
    },
    unsaved: () => savedVersion !== version,
    // The page is closing: what is on its way still goes out, nothing is tried again.
    stop() {
      stopped = true;
      clearTimer(timer);
    },
  };
}
