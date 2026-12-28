// Filipino for the public portal. The English text is the key, so a line without a translation still
// reads. DRAFT wording, to be checked by a native speaker; Maranao and Maguindanaon can be added the same way.
export const FIL = {
  'Home': 'Home', 'Requirements and fees': 'Mga kailangan at bayarin', 'My permits': 'Aking mga permit', 'Check a permit': 'Suriin ang permit', 'Sign in': 'Mag-sign in', 'Sign out': 'Mag-sign out', 'Create an account': 'Gumawa ng account',
  'Get your business permit without going from office to office.': 'Kunin ang business permit nang hindi nagpapalipat-lipat ng opisina.',
  'Send one application. The offices review it at the same time, you pay, and you print the signed permit yourself.': 'Isang aplikasyon lang ang ipapasa. Sabay-sabay itong susuriin ng mga opisina, magbabayad ka, at ikaw na ang magpi-print ng pirmadong permit.',
  'What do you need to do?': 'Ano ang kailangan mong gawin?',
  'Open a new business': 'Magbukas ng bagong negosyo', 'Renew a permit': 'Mag-renew ng permit', 'Change permit details': 'Baguhin ang detalye ng permit', 'Close a business': 'Isara ang negosyo',
  'For a business that has no permit here yet.': 'Para sa negosyong wala pang permit dito.', 'Due by 20 January each year.': 'Hanggang ika-20 ng Enero bawat taon.', 'New name, address, owner or line of business.': 'Bagong pangalan, address, may-ari o uri ng negosyo.', 'Settle what is due and get a certificate of closure.': 'Bayaran ang natitira at kumuha ng certificate of closure.',
  'How long it takes': 'Gaano ito katagal', 'What to prepare and what it may cost': 'Mga ihahanda at posibleng babayaran', 'How it works': 'Paano ito gumagana', 'Line of business': 'Uri ng negosyo', 'Show estimate': 'Ipakita ang tantiya',
  'Capital': 'Puhunan', 'Gross sales last year': 'Kabuuang benta noong nakaraang taon', 'New business': 'Bagong negosyo', 'Renewal': 'Renewal',
  'My businesses': 'Aking mga negosyo', 'My applications': 'Aking mga aplikasyon', 'Messages': 'Mga mensahe', 'Continue': 'Magpatuloy', 'Back': 'Bumalik', 'Send application': 'Ipasa ang aplikasyon', 'Save and finish later': 'I-save at ituloy mamaya',
  'Draft': 'Draft', 'Submitted': 'Naipasa na', 'Returned to applicant': 'Ibinalik para itama', 'Under review': 'Sinusuri', 'Fees being computed': 'Kinukuwenta ang bayarin', 'Waiting for payment': 'Naghihintay ng bayad', "For the Mayor's approval": 'Para sa pag-apruba ng Mayor', 'Released': 'Nailabas na', 'Disapproved': 'Hindi naaprubahan',
  'Permit number': 'Numero ng permit', 'Check': 'Suriin', 'Larger text': 'Mas malaking titik', 'High contrast': 'Mataas na contrast', 'Dark': 'Madilim',
};
export const translate = (lang) => (s) => (lang === 'fil' && FIL[s]) || s;
