#!/usr/bin/env node
/**
 * Compares the question bank with the official Table of Specifications (TOS) for psychometricians:
 * PRC Board of Psychology Resolution No. 02, s. 2023, Annex "B".
 *
 * The TOS areas and weights below are copied from that annex. Which area a question belongs to is
 * OUR classification (by topic and subtopic); the PRC does not classify this bank.
 *
 *   node scripts/tos-coverage.mjs        writes docs/TOS_COVERAGE.md
 */
import { readFileSync, writeFileSync } from 'node:fs';

const bank = JSON.parse(readFileSync('public/data/questions.json', 'utf8'));
const NONE = 'Supporting content (not named in the TOS)';
const has = (re) => (q) => re.test(q.subtopic);
const topic = (re) => (q) => re.test(q.topic);
const text = (re) => (q) => re.test(`${q.stem} ${q.choices[q.answer]} ${q.objective}`);

/** First matching rule wins. `weight` = official percentage. */
const TOS = {
  developmental: {
    name: 'Developmental Psychology', items: 100,
    areas: [
      ['A. Perspectives on nature and nurture', 5], ['B. Research methods and ethics', 5], ['C. Developmental theories', 25],
      ['D. Developmental principles', 5], ['E–F. Issues, tasks, challenges and milestones by stage', 60],
    ],
    rules: [
      [0, has(/^(Behavior genetics|Gene–environment correlation|Epigenetics|Patterns of inheritance|Genetic foundations)$/)],
      [1, has(/^(Research designs|Research methods|Research ethics|Infancy research methods)$/)],
      [3, has(/^(Life-span perspective|Domains of development|Developmental issues|Contextual influences|Growth patterns)$/)],
      [2, topic(/^(Cognitive Development|Psychosexual|Moral)/)],
      [2, has(/^(Ecological systems theory|Learning theories|Ethological theory|Contemporary theories|Theories of attachment|Attachment|Attachment theory|Attachment patterns|Assessing attachment|Influences on attachment|Culture and attachment)$/)],
      [4, () => true],
    ],
    points: [
      ['Freud', 3, text(/Freud|psychosexual|oral stage|anal stage|phallic|latency|fixation/i)], ['Erikson', 4, text(/Erikson|initiative versus|industry versus|integrity versus|generativity|autonomy versus|trust versus|intimacy versus|identity versus/i)],
      ['Piaget (cognitive)', 3, (q) => /^Cognitive/.test(q.topic) && /Piaget|Sensorimotor|Preoperational|Concrete op|Formal op/.test(q.subtopic + q.stem)],
      ['Kohlberg', 2, (q) => /Kohlberg/.test(q.subtopic + q.stem)], ['Bronfenbrenner', 2, (q) => /Ecological/.test(q.subtopic)], ['Vygotsky', 2, (q) => /Vygotsky|Sociocultural/.test(q.subtopic)],
      ['Ainsworth and attachment', 3, (q) => /[Aa]ttachment/.test(q.subtopic)], ['Mahler (separation–individuation)', 'with Ainsworth', text(/Mahler|separation–individuation/)],
      ['Marcia (identity statuses)', 2, (q) => /Identity statuses/.test(q.subtopic)], ['Behaviorism and social learning compared', 2, has(/^Learning theories$/)], ['Wilson (evolutionary theory)', 2, text(/Wilson|sociobiology/)],
      ['Death, dying and bereavement', 7, has(/^Death and dying$/)],
    ],
  },
  abnormal: {
    name: 'Abnormal Psychology', items: 100,
    areas: [
      ['A. Normal and abnormal behavior', 5], ['B. Disorders and symptoms (DSM-5)', 50], ['C. Etiology: theoretical approaches', 20], ['D. Therapeutic interventions', 10],
      ['E. Socio-cultural factors and ethics in diagnosis', 5], ['F. Global health crisis (COVID-19) and RA 11036', 10],
    ],
    rules: [
      [5, (q) => /Philippine mental health law|Civil commitment/.test(q.subtopic) || /COVID|11036/.test(q.stem)],
      [0, has(/^(Defining abnormality|Defining disorder)$/)],
      [4, has(/^(Culture and assessment|Consequences of diagnosis|Professional ethics|Criminal law)$/)],
      [3, has(/[Tt]reatment|^Prevention$/)],
      [2, has(/[Mm]odel(s)?( of|$)|Integrative|Gene–environment|Developmental psychopathology|[Ff]actors|Etiology|theories of|Theories of|Risk and resilience|Biology of|Brain abnormalities/)],
      [NONE, topic(/^(Foundations|Classification)/)],
      [1, () => true],
    ],
    points: [
      ['Anxiety disorders', 5, text(/anxiety disorder|phobia|panic|agoraphobia/i)], ['Trauma- and stressor-related', 4, has(/^(Posttraumatic stress disorder|Acute stress disorder|Adjustment disorder|Disorders of early deprivation|Grief|Treatment of PTSD)$/)],
      ['Obsessive-compulsive and related', 4, has(/[Oo]bsessive-[Cc]ompulsive( related)? (disorder|related)|OCD/)], ['Somatic symptom and related', 4, has(/[Ss]omatic|Illness anxiety|Conversion|Factitious|Malingering/)],
      ['Dissociative disorders', 3, has(/[Dd]issociative|Depersonalization/)], ['Depressive disorders (with bipolar)', 5, topic(/^Depressive/)], ['Eating disorders', 3, has(/Anorexia|Bulimia|Binge|Feeding|eating/)], ['Sleep-wake disorders', 'with eating', has(/Sleep/)],
      ['Sexual dysfunctions, paraphilic disorders, gender dysphoria', 2, text(/sexual dysfunction|paraphil|gender dysphoria|erectile|voyeur|fetish/i)], ['Substance-related and addictive', 2, topic(/^Substance/)],
      ['Impulse-control and conduct', 3, has(/Disruptive|Impulse-control/)], ['Personality disorders', 5, topic(/^Personality/)], ['Schizophrenia and psychotic', 5, topic(/^Schizophrenia/)],
      ['Neurodevelopmental', 3, topic(/^Neurodevelopmental/)], ['Neurocognitive', 2, topic(/^Neurocognitive/)],
      ['RA 11036 (Mental Health Act)', 'area F: 10', text(/11036/)], ['COVID-19 and global health crisis', 'area F: 10', text(/COVID|pandemic/i)],
    ],
  },
  industrial: {
    name: 'Industrial-Organizational Psychology', items: 100,
    areas: [
      ['A. Organization theory (with motivation, leadership)', 20], ['B. Organizational structures and systems', 20], ['C. Human resource development and management', 25], ['D. Team dynamics', 15], ['E. Organizational change and development', 20],
    ],
    rules: [
      [1, has(/^(Organizational structure|Job design|Job characteristics model)$/)],
      [0, has(/^(Classical organization theory|Hawthorne studies|Scientific management|Organization theory)$/)], [0, topic(/^(Work Motivation|Leadership)/)],
      [2, topic(/^(Job Analysis|Recruitment|Performance Appraisal|Training|Job Attitudes)/)], [3, topic(/^Groups/)], [4, topic(/^Organizational Culture/)],
      [NONE, () => true],
    ],
    points: [
      ['Organization theories by name (classical, human relations, open systems, contingency)', 'area A: 20', has(/^(Classical organization theory|Hawthorne studies|Scientific management|Organization theory|Contingency models|Fiedler's model)$/)],
      ['Types of structure (functional, divisional, flat, matrix, team, network)', 6, text(/matrix (organi|struct)|divisional|flat (organi|struct)|network (organi|struct)|functional structure|mechanistic/i)],
      ['Span of control, chain of command, departmentation, delegation', 2, text(/span of control|chain of command|unity of command|departmentali?[sz]?ation|delegation/i)],
      ['HRD, HRM and OD told apart; HR manager and HRD manager roles', 9, text(/\bHRD\b|human resource development/i)], ['Stages of team development', 3, has(/^Group development$/)],
      ['Organizational change compared with OD and transformation', 3, text(/organizational transformation/i)], ['Drivers and types of large-scale change', 10, text(/large-scale|merger|downsizing|restructuring/i)], ['OD interventions', 3, has(/^OD interventions$/)], ['Managing change and resistance', 4, has(/^(Organizational change|Resistance to change)$/)],
    ],
  },
  assessment: {
    name: 'Psychological Assessment', items: 130,
    areas: [
      ['A. Psychometric properties and principles', 30], ['B. Research methods and statistics', 15], ['C–D. Uses, limits and selection of methods and tools', 25], ['E. Administration, scoring, interpretation and usage', 15], ['F. Ethical principles and standards of practice', 15],
    ],
    rules: [
      [4, topic(/^Ethics/)], [4, has(/^(Ethics and controversies|Ethics of personality testing|Ethics in career assessment)$/)],
      [1, topic(/^Statistics/)],
      [3, has(/[Ii]nterpretation$|Administration concepts|MMPI validity scales|Response styles|Neuropsychological interpretation|Norm-referenced|Criterion-referenced interpretation|Interpreting|Scoring models|Computer-based testing|Performance validity|Mental status|Behavioral observation|Rorschach/)],
      [0, topic(/^(Norms|Reliability|Validity|Test Development)/)], [NONE, has(/^(Early history|Binet and intelligence testing|Personality testing history)$/)],
      [2, () => true],
    ],
    points: [
      ['Reliability', 'area A: 30', topic(/^Reliability/)], ['Validity and utility', 'area A: 30', topic(/^Validity/)], ['Norms and standardization', 'area A: 30', topic(/^Norms/)], ['Test construction and item analysis', 'area A: 30', topic(/^Test Development/)],
      ['Philippine law and psychometrician scope', 'area F: 15', has(/^(Philippine law|Psychometrician scope)$/)], ['Sikolohiyang Pilipino and Filipino measures', 'not named', has(/Sikolohiyang|Filipino|Indigenous/)],
    ],
  },
};

const row = (c) => `| ${c.join(' | ')} |`;
const out = [
  '# Coverage against the official Table of Specifications', '',
  'Source: PRC Board of Psychology Resolution No. 02, s. 2023, Annex "B" (Table of Specifications, Board for Psychometrician, as of February 2023): <https://www.prc.gov.ph/sites/default/files/2023-02%20published%20Annex%20ABpsycho.pdf>.', '',
  'The areas and weights come from that annex. **Which area each question belongs to is our own classification** by topic and subtopic; it is not a PRC classification. The bank is practice material and is not claimed to be fully aligned with, or approved by, the PRC.', '',
  'Generated by `node scripts/tos-coverage.mjs`.', '',
  'Reading the last column: **under** = the bank has less than 60% of the official share, **over** = more than 150%.', '',
];
const summary = {};
for (const [id, t] of Object.entries(TOS)) {
  const qs = bank.filter((q) => q.subject === id);
  const counts = new Map();
  for (const q of qs) { const [a] = t.rules.find(([, f]) => f(q)); counts.set(a, (counts.get(a) ?? 0) + 1); }
  out.push(`## ${t.name}`, '', `${qs.length} questions in the bank. The official examination set has ${t.items} items for this subject.`, '',
    row(['TOS area', 'Official %', 'Questions', 'Bank %', 'Result']), row(['---', '---:', '---:', '---:', '---']));
  summary[id] = {};
  t.areas.forEach(([name, w], i) => {
    const n = counts.get(i) ?? 0; const p = (100 * n) / qs.length;
    const res = p < w * 0.6 ? 'under' : p > w * 1.5 ? 'over' : 'close';
    summary[id][name] = `${n} (${p.toFixed(1)}% / ${w}%) ${res}`;
    out.push(row([name, `${w}%`, n, `${p.toFixed(1)}%`, res]));
  });
  if (counts.get(NONE)) out.push(row([NONE, '–', counts.get(NONE), `${((100 * counts.get(NONE)) / qs.length).toFixed(1)}%`, '–']));
  out.push('', row(['Competency or topic', `Official items (of ${t.items})`, 'Questions in the bank', 'Verified by reference']), row(['---', '---', '---:', '---:']));
  for (const [name, w, f] of t.points) {
    const m = qs.filter(f); summary[id][`· ${name}`] = m.length;
    out.push(row([m.length <= 2 ? `**${name}**` : name, w, m.length, m.filter((q) => q.validation?.audit?.status === 'verified').length]));
  }
  out.push('', 'Rows in bold have two questions or fewer.', '');
}
writeFileSync('docs/TOS_COVERAGE.md', out.join('\n'));
console.log(JSON.stringify(summary, null, 1));
