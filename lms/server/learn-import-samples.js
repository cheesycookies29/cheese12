// Sample files for Learn's import (LMS-PL-06), made in code: a Moodle XML question file, a tiny
// Moodle course backup (.mbz) and a CSV of lessons and links. Used by the tests, by the guide
// screenshots (scripts/guide-screenshots.mjs "file:" steps) and to try the import in the demo school.
// The backup includes two made-up user accounts, a forum post and a handed-in file, so the preview
// can show that student data is left out. Every name here is fictional.
import { gzipTar } from './moodle-formats.js';

const cdata = (s) => `<![CDATA[${s}]]>`;

export function sampleMoodleXml() {
  const q = (type, name, body) => `  <question type="${type}">\n    <name><text>${name}</text></name>\n${body}\n  </question>`;
  const text = (s, tag = 'questiontext') => `    <${tag} format="html"><text>${cdata(s)}</text></${tag}>`;
  const ans = (fraction, t, fb = '') => `    <answer fraction="${fraction}" format="html"><text>${cdata(t)}</text><feedback format="html"><text>${fb}</text></feedback></answer>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<quiz>
  <question type="category"><category><text>$course$/top/IT201 Classes and objects</text></category></question>
${q('multichoice', 'What is an object', [
    text('<p>An <strong>object</strong> is&hellip;</p>'),
    text('An object is made from a class with <code>new</code>.', 'generalfeedback'),
    '    <defaultgrade>2.0000000</defaultgrade>', '    <single>true</single>', '    <shuffleanswers>true</shuffleanswers>',
    ans(100, 'An instance of a class', 'Right: a class is the blueprint.'), ans(0, 'A kind of loop'), ans(0, 'A file on the disk'), ans(0, 'A comment in the code'),
  ].join('\n'))}
${q('multichoice', 'Access modifiers', [
    text('<p>Which of these are access modifiers in Java?</p>'), '    <defaultgrade>2</defaultgrade>', '    <single>false</single>',
    ans(50, 'public'), ans(50, 'private'), ans(-50, 'static'), ans(-50, 'void'),
  ].join('\n'))}
${q('truefalse', 'Constructors', [text('<p>A class can have more than one constructor.</p>'), '    <defaultgrade>1</defaultgrade>', ans(100, 'true', 'Yes: constructors can be overloaded.'), ans(0, 'false')].join('\n'))}
${q('shortanswer', 'Keyword for inheritance', [text('<p>Which keyword makes one class inherit from another?</p>'), '    <defaultgrade>1</defaultgrade>', '    <usecase>0</usecase>', ans(100, 'extends'), ans(50, 'implements')].join('\n'))}
${q('matching', 'Match the terms', [
    text('<p>Match each term with its meaning.</p>'), '    <defaultgrade>3</defaultgrade>',
    '    <subquestion format="html"><text>Encapsulation</text><answer><text>Hiding data behind methods</text></answer></subquestion>',
    '    <subquestion format="html"><text>Inheritance</text><answer><text>A class built on another class</text></answer></subquestion>',
    '    <subquestion format="html"><text>Polymorphism</text><answer><text>One call, many forms</text></answer></subquestion>',
  ].join('\n'))}
${q('essay', 'Explain a class', [text('<p>In a short paragraph, explain the difference between a class and an object. Give an example from a school system.</p>'), '    <defaultgrade>5</defaultgrade>'].join('\n'))}
${q('description', 'Reading for this part', [text('<p>Read chapter 3 before you answer the next questions.</p>'), '    <defaultgrade>0</defaultgrade>'].join('\n'))}
${q('calculated', 'Area of a circle', [text('<p>What is the area of a circle of radius {r}?</p>'), '    <defaultgrade>2</defaultgrade>', ans(100, '3.14159*{r}*{r}')].join('\n'))}
</quiz>
`;
}

// A Moodle 4 course backup: two topics, a label, a page, a link, a file, an assignment, a quiz with
// three questions, a forum (not imported), and users with their work (never imported).
export function sampleMbz() {
  const f = [];
  const add = (path, data) => f.push({ path, data });
  const activity = (id, mod, ctx, inner) => `<?xml version="1.0" encoding="UTF-8"?>\n<activity id="${id}" moduleid="${id + 100}" modulename="${mod}" contextid="${ctx}">\n  <${mod} id="${id}">\n${inner}\n  </${mod}>\n</activity>`;
  const acts = [
    [1, 'label', 1, '0'], [2, 'page', 1, '0'], [3, 'url', 1, '0'], [4, 'resource', 2, '1'], [5, 'assign', 2, '1'], [6, 'quiz', 2, '1'], [7, 'forum', 1, '0'],
  ];
  const titles = { 1: 'Welcome', 2: 'Course outline', 3: 'Java documentation', 4: 'Week 1 slides', 5: 'Lab report 1', 6: 'Quiz 1: Classes and objects', 7: 'Questions forum' };
  add('moodle_backup.xml', `<?xml version="1.0" encoding="UTF-8"?>
<moodle_backup>
  <information>
    <name>backup-moodle2-course-12-it201-20260601-0800.mbz</name>
    <moodle_version>2022112800</moodle_version>
    <moodle_release>4.1 (Build: 20221128)</moodle_release>
    <backup_version>2022112800</backup_version>
    <type>course</type>
    <original_course_fullname>IT201 Object-Oriented Programming (old LMS)</original_course_fullname>
    <original_course_shortname>IT201-OLD</original_course_shortname>
    <contents>
      <activities>
${acts.map(([id, mod, section]) => `        <activity><moduleid>${id + 100}</moduleid><sectionid>${section}</sectionid><modulename>${mod}</modulename><title>${titles[id]}</title><directory>activities/${mod}_${id + 100}</directory></activity>`).join('\n')}
      </activities>
      <sections>
        <section><sectionid>1</sectionid><title>General</title><directory>sections/section_1</directory></section>
        <section><sectionid>2</sectionid><title>Week 1: Classes and objects</title><directory>sections/section_2</directory></section>
      </sections>
      <course><courseid>12</courseid><title>IT201-OLD</title><directory>course</directory></course>
    </contents>
    <settings>
      <setting><level>root</level><name>users</name><value>1</value></setting>
      <setting><level>root</level><name>anonymize</name><value>0</value></setting>
    </settings>
  </information>
</moodle_backup>`);
  add('sections/section_1/section.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<section id="1"><number>0</number><name>$@NULL@$</name><summary>${cdata('<p>Welcome to IT201. Read the course outline first.</p>')}</summary><summaryformat>1</summaryformat><sequence>101,102,103,107</sequence><visible>1</visible></section>`);
  add('sections/section_2/section.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<section id="2"><number>1</number><name>Week 1: Classes and objects</name><summary>${cdata('<p>What a class is, what an object is, and how Java makes one with <em>new</em>.</p>')}</summary><summaryformat>1</summaryformat><sequence>104,105,106</sequence><visible>1</visible></section>`);
  add('activities/label_101/label.xml', activity(1, 'label', 11, `    <name>Welcome</name><intro>${cdata('<p>Class meets Monday and Wednesday in Lab 1. Bring your laptop.</p>')}</intro><introformat>1</introformat>`));
  add('activities/page_102/page.xml', activity(2, 'page', 12, `    <name>Course outline</name><intro></intro><introformat>1</introformat><content>${cdata('<h3>Grading</h3><ul><li>Assignments and laboratory</li><li>Quizzes</li><li>Examinations</li></ul><p>See the <a href="https://example.org/it201-outline">full outline</a>.</p><p><img src="@@PLUGINFILE@@/chart.png" alt="chart"></p>')}</content><contentformat>1</contentformat>`));
  add('activities/url_103/url.xml', activity(3, 'url', 13, `    <name>Java documentation</name><intro>${cdata('<p>The official reference.</p>')}</intro><introformat>1</introformat><externalurl>https://docs.oracle.com/en/java/</externalurl>`));
  add('activities/resource_104/resource.xml', activity(4, 'resource', 14, '    <name>Week 1 slides</name><intro></intro><introformat>1</introformat>'));
  add('activities/resource_104/inforef.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<inforef><fileref><file><id>1</id></file></fileref></inforef>');
  add('activities/assign_105/assign.xml', activity(5, 'assign', 15, `    <name>Lab report 1</name><intro>${cdata('<p>Write a class <code>Student</code> with a name and a student number, and two objects of it. Hand in your code and a screenshot.</p>')}</intro><introformat>1</introformat><duedate>1780000000</duedate><grade>50</grade>
    <submissions><submission id="1"><userid>3</userid><status>submitted</status></submission></submissions>`));
  add('activities/quiz_106/quiz.xml', activity(6, 'quiz', 16, `    <name>Quiz 1: Classes and objects</name><intro>${cdata('<p>Ten minutes, one attempt.</p>')}</intro><introformat>1</introformat><timelimit>600</timelimit><attempts_number>1</attempts_number><shuffleanswers>1</shuffleanswers>
    <question_instances>
      <question_instance id="1"><slot>1</slot><page>1</page><maxmark>2.0000000</maxmark><question_reference id="1"><usingcontextid>16</usingcontextid><component>mod_quiz</component><questionarea>slot</questionarea><questionbankentryid>21</questionbankentryid><version>$@NULL@$</version></question_reference></question_instance>
      <question_instance id="2"><slot>2</slot><page>1</page><maxmark>1.0000000</maxmark><question_reference id="2"><questionbankentryid>22</questionbankentryid></question_reference></question_instance>
      <question_instance id="3"><slot>3</slot><page>1</page><maxmark>5.0000000</maxmark><question_reference id="3"><questionbankentryid>23</questionbankentryid></question_reference></question_instance>
      <question_instance id="4"><slot>4</slot><page>2</page><maxmark>1.0000000</maxmark><question_set_reference id="4"><questionscontextid>16</questionscontextid></question_set_reference></question_instance>
    </question_instances>
    <attempts><attempt id="1"><userid>3</userid><sumgrades>7</sumgrades></attempt></attempts>`));
  add('activities/forum_107/forum.xml', activity(7, 'forum', 17, '    <name>Questions forum</name><intro></intro><introformat>1</introformat><discussions><discussion id="1"><name>When is the lab due?</name><userid>3</userid></discussion></discussions>'));
  const qv = (entry, id, version, name, qtype, text, mark, plugin) => `      <question_bank_entry id="${entry}"><questioncategoryid>5</questioncategoryid><idnumber>$@NULL@$</idnumber><ownerid>2</ownerid>
        <question_version><question_versions id="${entry}"><version>${version}</version><status>ready</status><questions>
          <question id="${id}"><parent>0</parent><name>${name}</name><questiontext>${cdata(text)}</questiontext><questiontextformat>1</questiontextformat><generalfeedback></generalfeedback><generalfeedbackformat>1</generalfeedbackformat><defaultmark>${mark}</defaultmark><penalty>0.3333333</penalty><qtype>${qtype}</qtype>
            ${plugin}
          </question></questions></question_versions></question_version>
      </question_bank_entry>`;
  const answer = (id, t, fraction, fb = '') => `<answer id="${id}"><answertext>${cdata(t)}</answertext><answerformat>1</answerformat><fraction>${fraction}</fraction><feedback>${fb}</feedback><feedbackformat>1</feedbackformat></answer>`;
  add('questions.xml', `<?xml version="1.0" encoding="UTF-8"?>
<question_categories>
  <question_category id="5"><name>Default for IT201</name><contextid>16</contextid><contextlevel>50</contextlevel>
    <question_bank_entries>
${qv(21, 301, 1, 'Instance of a class', 'multichoice', '<p>What do you get when you call <code>new Student()</code>?</p>', 1, `<plugin_qtype_multichoice_question><answers>${answer(1, 'An object of the class Student', '1.0000000')}${answer(2, 'A new class', '0.0000000')}${answer(3, 'A method', '0.0000000')}</answers><multichoice id="1"><layout>0</layout><single>1</single><shuffleanswers>1</shuffleanswers></multichoice></plugin_qtype_multichoice_question>`)}
${qv(22, 302, 1, 'Constructor name', 'truefalse', '<p>A constructor has the same name as its class.</p>', 1, `<plugin_qtype_truefalse_question><answers>${answer(4, 'True', '1.0000000')}${answer(5, 'False', '0.0000000')}</answers><truefalse id="1"><trueanswer>4</trueanswer><falseanswer>5</falseanswer></truefalse></plugin_qtype_truefalse_question>`)}
${qv(23, 303, 1, 'Classes in a school system', 'essay', '<p>Name two classes a school system would have, and two fields of each.</p>', 5, '<plugin_qtype_essay_question><essay id="1"><responseformat>editor</responseformat></essay></plugin_qtype_essay_question>')}
    </question_bank_entries>
  </question_category>
</question_categories>`);
  add('files.xml', `<?xml version="1.0" encoding="UTF-8"?>
<files>
  <file id="1"><contenthash>5f3c0d1a2b4e6f8091a2b3c4d5e6f708192a3b4c</contenthash><contextid>14</contextid><component>mod_resource</component><filearea>content</filearea><itemid>0</itemid><filepath>/</filepath><filename>week1-slides.txt</filename><userid>2</userid><filesize>120</filesize><mimetype>text/plain</mimetype></file>
  <file id="2"><contenthash>0a1b2c3d4e5f60718293a4b5c6d7e8f901234567</contenthash><contextid>15</contextid><component>assignsubmission_file</component><filearea>submission_files</filearea><itemid>1</itemid><filepath>/</filepath><filename>my-lab-report.txt</filename><userid>3</userid><filesize>40</filesize><mimetype>text/plain</mimetype></file>
</files>`);
  add('files/5f/5f3c0d1a2b4e6f8091a2b3c4d5e6f708192a3b4c', 'Week 1: Classes and objects\n\n1. A class is a blueprint.\n2. An object is an instance of a class.\n3. new makes an object.\n');
  add('files/0a/0a1b2c3d4e5f60718293a4b5c6d7e8f901234567', 'A student\'s handed-in report.\n');
  add('users.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<users>\n  <user id="2" contextid="5"><username>teacher.sample</username><firstname>Sample</firstname><lastname>Teacher</lastname></user>\n  <user id="3" contextid="6"><username>student.sample</username><firstname>Sample</firstname><lastname>Student</lastname></user>\n</users>');
  add('gradebook.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<gradebook><grade_items><grade_item id="1"><grade_grades><grade_grade id="1"><userid>3</userid><finalgrade>45</finalgrade></grade_grade></grade_grades></grade_item></grade_items></gradebook>');
  add('course/course.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<course id="12"><shortname>IT201-OLD</shortname><fullname>IT201 Object-Oriented Programming (old LMS)</fullname></course>');
  return gzipTar(f);
}

export function sampleCsv() {
  return [
    'type,title,text,link',
    'lesson,Week 1: Introduction to classes,"What a class is, and how Java makes objects with new.",',
    'lesson,Week 2: Constructors and methods,"Read chapter 4 before class. We write constructors in the laboratory.",https://example.org/chapter-4',
    'link,Java documentation,The official reference,https://docs.oracle.com/en/java/',
    'link,Online compiler,For practice at home,ftp://example.org/compiler',
    'video,Recorded lecture,,https://example.org/lecture-1',
  ].join('\n');
}

// For the screenshots script: name → { mimeType, buffer }.
export function sampleFiles() {
  return {
    'it201-questions.xml': { mimeType: 'text/xml', buffer: Buffer.from(sampleMoodleXml(), 'utf8') },
    'it201-old-lms.mbz': { mimeType: 'application/vnd.moodle.backup', buffer: sampleMbz() },
    'it201-lessons.csv': { mimeType: 'text/csv', buffer: Buffer.from(sampleCsv(), 'utf8') },
  };
}
