/**
 * HIMMEL's checked verse library: the only Scripture text HIMMEL quotes word for word.
 *
 * Text: World English Bible (WEB), the current edition published by eBible.org
 * (engwebp_vpl.txt, downloaded 2026-12-14, SHA-256 a6df38da…a7d3f8). The World English Bible is
 * in the public domain; "World English Bible" is a trademark of eBible.org, used here for text
 * that is quoted unchanged.
 *
 * `source` is each verse exactly as published. `shown` is a contiguous part of it: only a psalm
 * title, or a quotation mark that opens or closes in a neighbouring verse, is left out. Nothing is
 * reworded (src/ai/verses.test.ts checks this; scripts/check-verses.mjs re-checks every `source`
 * against a fresh copy of the publisher's file).
 *
 * The WEB is revised from time to time: older copies (for example bible-api.com) differ slightly
 * in punctuation and in a few words, and use "Yahweh" where this edition has "the LORD".
 * `context` notes are HIMMEL's own explanations, never Scripture.
 */

export type VerseTopic =
  | 'anxiety' | 'fear' | 'discouragement' | 'failure' | 'overwhelmed' | 'weariness' | 'uncertainty'
  | 'motivation' | 'wisdom' | 'sadness' | 'self-worth' | 'hope' | 'love' | 'sleep' | 'general';

export interface Passage {
  id: string;
  /** Display reference, e.g. "Philippians 4:6–7". */
  ref: string;
  /** Book code as in the publisher's file. */
  book: string;
  chapter: number;
  verses: { v: number; source: string; shown: string }[];
  topics: VerseTopic[];
  /** Background that keeps the verse in context (HIMMEL's words, not Scripture). */
  context?: string;
}

export const TRANSLATION = { code: 'WEB', name: 'World English Bible', note: 'public domain' } as const;

export const PASSAGES: Passage[] = [
  {"id":"pro-3-5","ref":"Proverbs 3:5–6","book":"PRO","chapter":3,"verses":[{"v":5,"source":"Trust in the LORD with all your heart, and don’t lean on your own understanding.","shown":"Trust in the LORD with all your heart, and don’t lean on your own understanding."},{"v":6,"source":"In all your ways acknowledge him, and he will make your paths straight.","shown":"In all your ways acknowledge him, and he will make your paths straight."}],"topics":["uncertainty","wisdom","anxiety","general"]},
  {"id":"phi-4-6","ref":"Philippians 4:6–7","book":"PHI","chapter":4,"verses":[{"v":6,"source":"In nothing be anxious, but in everything, by prayer and petition with thanksgiving, let your requests be made known to God.","shown":"In nothing be anxious, but in everything, by prayer and petition with thanksgiving, let your requests be made known to God."},{"v":7,"source":"And the peace of God, which surpasses all understanding, will guard your hearts and your thoughts in Christ Jesus.","shown":"And the peace of God, which surpasses all understanding, will guard your hearts and your thoughts in Christ Jesus."}],"topics":["anxiety","fear","overwhelmed"]},
  {"id":"isa-41-10","ref":"Isaiah 41:10","book":"ISA","chapter":41,"verses":[{"v":10,"source":"Don’t you be afraid, for I am with you. Don’t be dismayed, for I am your God. I will strengthen you. Yes, I will help you. Yes, I will uphold you with the right hand of my righteousness.","shown":"Don’t you be afraid, for I am with you. Don’t be dismayed, for I am your God. I will strengthen you. Yes, I will help you. Yes, I will uphold you with the right hand of my righteousness."}],"topics":["fear","anxiety","weariness","self-worth"],"context":"God speaking to his people through the prophet Isaiah"},
  {"id":"jer-29-11","ref":"Jeremiah 29:11","book":"JER","chapter":29,"verses":[{"v":11,"source":"For I know the thoughts that I think toward you,” says the LORD, “thoughts of peace, and not of evil, to give you hope and a future.","shown":"For I know the thoughts that I think toward you,” says the LORD, “thoughts of peace, and not of evil, to give you hope and a future."}],"topics":["uncertainty","hope","failure"],"context":"first spoken to the people of Israel in exile in Babylon, promising restoration; it speaks of God's good purposes, not a guarantee of a particular plan or result"},
  {"id":"jos-1-9","ref":"Joshua 1:9","book":"JOS","chapter":1,"verses":[{"v":9,"source":"Haven’t I commanded you? Be strong and courageous. Don’t be afraid. Don’t be dismayed, for the LORD your God is with you wherever you go.”","shown":"Haven’t I commanded you? Be strong and courageous. Don’t be afraid. Don’t be dismayed, for the LORD your God is with you wherever you go."}],"topics":["fear","anxiety","general"],"context":"God's words to Joshua as he took up leadership"},
  {"id":"rom-8-28","ref":"Romans 8:28","book":"ROM","chapter":8,"verses":[{"v":28,"source":"We know that all things work together for good for those who love God, for those who are called according to his purpose.","shown":"We know that all things work together for good for those who love God, for those who are called according to his purpose."}],"topics":["failure","uncertainty","hope"],"context":"it does not say every event is good, but that God works in all things for good for those who love him"},
  {"id":"mat-11-28","ref":"Matthew 11:28","book":"MAT","chapter":11,"verses":[{"v":28,"source":"“Come to me, all you who labor and are heavily burdened, and I will give you rest.","shown":"Come to me, all you who labor and are heavily burdened, and I will give you rest."}],"topics":["weariness","overwhelmed","sadness"],"context":"Jesus speaking"},
  {"id":"psa-23-1","ref":"Psalm 23:1","book":"PSA","chapter":23,"verses":[{"v":1,"source":"A Psalm by David. The LORD is my shepherd; I shall lack nothing.","shown":"The LORD is my shepherd; I shall lack nothing."}],"topics":["sadness","uncertainty","general"]},
  {"id":"phi-4-13","ref":"Philippians 4:13","book":"PHI","chapter":4,"verses":[{"v":13,"source":"I can do all things through Christ who strengthens me.","shown":"I can do all things through Christ who strengthens me."}],"topics":["motivation","weariness","failure"],"context":"Paul wrote this about being content and strengthened by Christ in every circumstance, in need or in plenty (Philippians 4:11–12); it is strength to endure, not a promise of a particular result such as passing an exam"},
  {"id":"1co-16-14","ref":"1 Corinthians 16:14","book":"1CO","chapter":16,"verses":[{"v":14,"source":"Let all that you do be done in love.","shown":"Let all that you do be done in love."}],"topics":["love","motivation"]},
  {"id":"gal-6-9","ref":"Galatians 6:9","book":"GAL","chapter":6,"verses":[{"v":9,"source":"Let’s not be weary in doing good, for we will reap in due season if we don’t give up.","shown":"Let’s not be weary in doing good, for we will reap in due season if we don’t give up."}],"topics":["discouragement","motivation","weariness"]},
  {"id":"psa-34-18","ref":"Psalm 34:18","book":"PSA","chapter":34,"verses":[{"v":18,"source":"The LORD is near to those who have a broken heart, and saves those who have a crushed spirit.","shown":"The LORD is near to those who have a broken heart, and saves those who have a crushed spirit."}],"topics":["sadness","discouragement","self-worth"]},
  {"id":"lam-3-22","ref":"Lamentations 3:22–23","book":"LAM","chapter":3,"verses":[{"v":22,"source":"It is because of the LORD’s loving kindnesses that we are not consumed, because his mercies don’t fail.","shown":"It is because of the LORD’s loving kindnesses that we are not consumed, because his mercies don’t fail."},{"v":23,"source":"They are new every morning. Great is your faithfulness.","shown":"They are new every morning. Great is your faithfulness."}],"topics":["failure","discouragement","hope"]},
  {"id":"isa-40-31","ref":"Isaiah 40:31","book":"ISA","chapter":40,"verses":[{"v":31,"source":"but those who wait for the LORD will renew their strength. They will mount up with wings like eagles. They will run, and not be weary. They will walk, and not faint.","shown":"but those who wait for the LORD will renew their strength. They will mount up with wings like eagles. They will run, and not be weary. They will walk, and not faint."}],"topics":["weariness","discouragement","hope"]},
  {"id":"2co-12-9","ref":"2 Corinthians 12:9","book":"2CO","chapter":12,"verses":[{"v":9,"source":"He has said to me, “My grace is sufficient for you, for my power is made perfect in weakness.” Most gladly therefore I will rather glory in my weaknesses, that the power of Christ may rest on me.","shown":"My grace is sufficient for you, for my power is made perfect in weakness."}],"topics":["failure","self-worth","weariness"],"context":"the Lord's answer to Paul when he asked for a hardship to be taken away"},
  {"id":"jam-1-5","ref":"James 1:5","book":"JAM","chapter":1,"verses":[{"v":5,"source":"But if any of you lacks wisdom, let him ask of God, who gives to all liberally and without reproach, and it will be given to him.","shown":"But if any of you lacks wisdom, let him ask of God, who gives to all liberally and without reproach, and it will be given to him."}],"topics":["wisdom","uncertainty"]},
  {"id":"mat-6-34","ref":"Matthew 6:34","book":"MAT","chapter":6,"verses":[{"v":34,"source":"Therefore don’t be anxious for tomorrow, for tomorrow will be anxious for itself. Each day’s own evil is sufficient.","shown":"Therefore don’t be anxious for tomorrow, for tomorrow will be anxious for itself. Each day’s own evil is sufficient."}],"topics":["anxiety","overwhelmed"],"context":"Jesus speaking"},
  {"id":"joh-14-27","ref":"John 14:27","book":"JOH","chapter":14,"verses":[{"v":27,"source":"Peace I leave with you. My peace I give to you; not as the world gives, I give to you. Don’t let your heart be troubled, neither let it be fearful.","shown":"Peace I leave with you. My peace I give to you; not as the world gives, I give to you. Don’t let your heart be troubled, neither let it be fearful."}],"topics":["anxiety","fear"],"context":"Jesus speaking to his disciples"},
  {"id":"psa-46-1","ref":"Psalm 46:1","book":"PSA","chapter":46,"verses":[{"v":1,"source":"For the Chief Musician. By the sons of Korah. According to Alamoth. God is our refuge and strength, a very present help in trouble.","shown":"God is our refuge and strength, a very present help in trouble."}],"topics":["overwhelmed","fear","sadness"]},
  {"id":"psa-55-22","ref":"Psalm 55:22","book":"PSA","chapter":55,"verses":[{"v":22,"source":"Cast your burden on the LORD and he will sustain you. He will never allow the righteous to be moved.","shown":"Cast your burden on the LORD and he will sustain you."}],"topics":["overwhelmed","anxiety"]},
  {"id":"2ti-1-7","ref":"2 Timothy 1:7","book":"2TI","chapter":1,"verses":[{"v":7,"source":"For God didn’t give us a spirit of fear, but of power, love, and self-control.","shown":"For God didn’t give us a spirit of fear, but of power, love, and self-control."}],"topics":["fear","anxiety","motivation"]},
  {"id":"col-3-23","ref":"Colossians 3:23","book":"COL","chapter":3,"verses":[{"v":23,"source":"And whatever you do, work heartily, as for the Lord and not for men,","shown":"And whatever you do, work heartily, as for the Lord and not for men"}],"topics":["motivation","wisdom"]},
  {"id":"pro-2-6","ref":"Proverbs 2:6","book":"PRO","chapter":2,"verses":[{"v":6,"source":"For the LORD gives wisdom. Out of his mouth comes knowledge and understanding.","shown":"For the LORD gives wisdom. Out of his mouth comes knowledge and understanding."}],"topics":["wisdom"]},
  {"id":"psa-121-1","ref":"Psalm 121:1–2","book":"PSA","chapter":121,"verses":[{"v":1,"source":"A Song of Ascents. I will lift up my eyes to the hills. Where does my help come from?","shown":"I will lift up my eyes to the hills. Where does my help come from?"},{"v":2,"source":"My help comes from the LORD, who made heaven and earth.","shown":"My help comes from the LORD, who made heaven and earth."}],"topics":["overwhelmed","uncertainty","hope"]},
  {"id":"rom-15-13","ref":"Romans 15:13","book":"ROM","chapter":15,"verses":[{"v":13,"source":"Now may the God of hope fill you with all joy and peace in believing, that you may abound in hope in the power of the Holy Spirit.","shown":"Now may the God of hope fill you with all joy and peace in believing, that you may abound in hope in the power of the Holy Spirit."}],"topics":["hope","discouragement"]},
  {"id":"psa-139-14","ref":"Psalm 139:14","book":"PSA","chapter":139,"verses":[{"v":14,"source":"I will give thanks to you, for I am fearfully and wonderfully made. Your works are wonderful. My soul knows that very well.","shown":"I will give thanks to you, for I am fearfully and wonderfully made."}],"topics":["self-worth"]},
  {"id":"psa-4-8","ref":"Psalm 4:8","book":"PSA","chapter":4,"verses":[{"v":8,"source":"In peace I will both lay myself down and sleep, for you alone, LORD, make me live in safety.","shown":"In peace I will both lay myself down and sleep, for you alone, LORD, make me live in safety."}],"topics":["sleep","anxiety"]},
];
