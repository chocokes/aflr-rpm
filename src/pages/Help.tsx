import { Link } from 'react-router-dom';
import { Apple, Bot, Database, Download, HardDrive, Heart, Monitor, PlayCircle, Route as RouteIcon, ShieldCheck, Smartphone, WifiOff } from 'lucide-react';
import { Card, PageHeader } from '@/components/ui';
import { HimmelAvatar3D } from '@/kyle/avatar/HimmelAvatar3D';
import { KyleSpeechStatus, KyleVoiceControls } from '@/kyle/KylePanel';
import { kyleSpeech } from '@/kyle/speech/controller';
import { useKyleSpeech } from '@/kyle/speech/useKyleSpeech';
import { replayIntro, replayTour } from '@/components/onboarding/Onboarding';
import { APP } from '@/db/defaults';
import { PERSONA } from '@/ai/persona';
import { FAITH } from '@/ai/faith';
import { useEffect, type ReactNode } from 'react';

const HELP_TALK = `Hi! I'm HIMMEL, an AI study companion, not a real person. On this page you can learn how to install the app, how it works offline, how to back up your data, and how I answer questions. You can replay my introduction or the app walkthrough any time with the buttons here.`;

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Card>
      <h2 className="section-title mb-2 flex items-center gap-2"><span className="text-accent">{icon}</span>{title}</h2>
      <div className="space-y-2 text-sm text-muted [&_b]:text-ink [&_li]:ml-5 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ul]:list-disc [&_ul]:space-y-1">{children}</div>
    </Card>
  );
}

export default function Help() {
  const snap = useKyleSpeech();
  useEffect(() => {
    kyleSpeech.load(HELP_TALK, { sourceId: 'help', intent: 'guidance', idleExpression: 'friendly' });
    return () => { if (kyleSpeech.getSnapshot().sourceId === 'help') kyleSpeech.stop(); };
  }, []);
  return (
    <>
      <PageHeader eyebrow={APP.tagline} title="Help & Install" />
      <Card className="mb-4 flex flex-wrap items-center gap-4">
        <HimmelAvatar3D size={76} bindSpeech expression="friendly" debugId="help" />
        <div className="min-w-0 flex-[1_1_15rem]">
          <div className="font-display text-lg font-bold">{APP.tutor} — {APP.tutorDescription}</div>
          <p className="text-sm text-muted">HIMMEL is an AI tutor created by {APP.creator}. HIMMEL is not a person, can make mistakes, and is not a substitute for a licensed professional.</p>
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer font-semibold text-accent">Why the name HIMMEL?</summary>
            <div className="mt-1.5 space-y-1.5 text-muted">
              {PERSONA.nameOrigin.map((line) => <p key={line}>{line}</p>)}
              <p>The character is the inspiration, not HIMMEL’s identity: HIMMEL is an AI and has no connection to the anime or its creators.</p>
            </div>
          </details>
          {snap.sourceId === 'help' && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <KyleVoiceControls snap={snap} size="sm" />
              <KyleSpeechStatus snap={snap} />
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={replayIntro}><PlayCircle size={16} /> Replay Introduction</button>
          <button className="btn" onClick={replayTour}><RouteIcon size={16} /> Replay app walkthrough</button>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section icon={<Download size={18} />} title="Install AFLR RPm">
          <p>AFLR RPm is a <b>Progressive Web App</b>: you install it from the website, not from an app store. It is not a native App Store or Play Store app, and no Apple Developer account is needed.</p>
          <p className="flex items-center gap-1.5 font-semibold text-ink"><Apple size={16} /> iPhone and iPad</p>
          <ol><li>Open the website in <b>Safari</b>.</li><li>Tap <b>Share</b>.</li><li>Choose <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>.</li></ol>
          <p className="flex items-center gap-1.5 font-semibold text-ink"><Smartphone size={16} /> Android phones and tablets</p>
          <ol><li>Open the website in <b>Chrome</b>.</li><li>Choose <b>Install app</b> or <b>Add to Home screen</b> from the menu (⋮).</li></ol>
          <p className="flex items-center gap-1.5 font-semibold text-ink"><Monitor size={16} /> Windows and desktop</p>
          <ol><li>Open the website in a current <b>Chrome</b> or <b>Edge</b>.</li><li>Choose <b>Install this site as an app</b> (the install icon in the address bar, or the browser menu → Apps).</li></ol>
        </Section>

        <Section icon={<WifiOff size={18} />} title="Working offline">
          <p>After the first visit, lessons, the question bank, exams, flashcards, notes, the planner, analytics and PDF reports work <b>without internet</b>. Answers and scores are always saved on the device — never on a server.</p>
          <p>HIMMEL needs either the internet (online AI) or the <b>offline AI model</b>, which you can download in <Link className="text-accent" to="/settings#kyle-ai">Settings → HIMMEL AI</Link>. The offline model is smaller and less accurate than the online one.</p>
          <p>Voice playback uses your device's built-in voices. Some voices need internet, and voices differ between devices.</p>
        </Section>

        <Section icon={<Database size={18} />} title="Your data stays on this device">
          <ul>
            <li>No account, no login and no cloud database. Your profile, answers, notes and imports are stored in this browser on this device.</li>
            <li><b>Devices do not sync.</b> Your phone and laptop each keep their own data. Use <Link className="text-accent" to="/settings#backup">Backup & Restore</Link> to move data between devices.</li>
            <li><b>Use Google Chrome</b> (Android and computers) <b>or Safari</b> (iPhone and iPad), and always the same one. Every browser keeps its own copy: opening AFLR RPm in another browser, or inside Facebook or Messenger, starts without your records. Move them with a backup.</li>
            <li>Browsers can delete website data when storage is low or if you clear browsing data. On iPhone/iPad, Safari may remove data of sites you haven't opened for a few weeks unless the app is installed to the Home Screen. <b>Export backups regularly.</b></li>
            <li>Installing the app and allowing “persistent storage” in Settings makes eviction much less likely.</li>
          </ul>
        </Section>

        <Section icon={<Bot size={18} />} title="How HIMMEL answers">
          <ul>
            <li>HIMMEL first searches the app's own lessons, glossary and question bank (and your imported reviewers if you allow it), then answers and lists the sources it used.</li>
            <li>Online, HIMMEL uses <b>Groq</b>, then <b>Gemini</b> if Groq is busy or unavailable. If both are unavailable, HIMMEL uses the offline model if installed. The status chip at the top shows which one is active.</li>
            <li>When online, your question and the relevant passages are sent to that AI provider to generate the answer. Turn on <b>Local AI Only</b> in Settings to keep everything on this device.</li>
            <li>AI answers can be wrong. Check important facts against the lessons and your textbooks. HIMMEL never claims to have official PRC questions or answer keys.</li>
          </ul>
        </Section>

        <Section icon={<Heart size={18} />} title="HIMMEL's faith and values">
          <div data-testid="help-faith">
            <ul>
              <li>HIMMEL is a Christ-centered companion: kind, patient, humble and hopeful. When you seem discouraged, anxious or tired, or when you ask, HIMMEL may share a Bible verse, explain it simply, or offer a short prayer.</li>
              <li>Verses are quoted word for word from the <b>World English Bible</b> (public domain), from a checked list built into the app. A box under the reply shows the exact text. A passage outside that list is marked as unchecked, so a misquoted verse never passes as Scripture.</li>
              <li>Faith never replaces evidence-based psychology or professional care. HIMMEL never suggests that anxiety, depression or any mental illness comes from weak faith.</li>
              <li>HIMMEL respects every belief. Choose <b>Only when I ask</b> under Settings → HIMMEL AI, or say "no religious content, please" in chat.</li>
              <li>HIMMEL is an AI that assists, teaches, encourages and supports. HIMMEL is not a pastor, a prophet, a divine messenger, or a replacement for God, and never claims spiritual authority or messages from God.</li>
            </ul>
            <p className="mt-2 font-semibold">{FAITH.principle}</p>
          </div>
        </Section>
        <Section icon={<ShieldCheck size={18} />} title="About the question bank">
          <ul>
            <li>The built-in questions are <b>original practice items</b> written for this app and aligned to the PRC Table of Specifications (Developmental 20%, Abnormal 20%, Industrial-Organizational 20%, Psychological Assessment 40%). They are not actual board exam questions.</li>
            <li>Items were checked automatically (structure, duplicates, balanced answer positions) and answered blind by independent AI models. Items where any check disagreed are labelled <b>Review required</b> and kept out of exams.</li>
            <li>Only a person can mark an item <b>Verified</b> in Content Review. Labels on each question tell you which kind it is.</li>
          </ul>
        </Section>

        <Section icon={<HardDrive size={18} />} title="Platform limits (honest notes)">
          <ul>
            <li>iPhone/iPad: background downloads stop when you leave the app — keep it open while downloading the offline AI model. Memory limits may prevent the larger model from loading.</li>
            <li>Notifications only appear while the app is open; export your plan to your calendar for reminders when it's closed.</li>
            <li>Offline AI is much slower on phones and computers without WebGPU.</li>
            <li>Very large or scanned reviewer files take a while to read with OCR, and OCR can misread text — always check imported questions.</li>
          </ul>
        </Section>

        <Section icon={<Smartphone size={18} />} title="Crisis and support">
          <p>HIMMEL is a study companion, not a counselor. If you or someone you know is in crisis, contact the <b>NCMH Crisis Hotline 1553</b> (landline, toll-free) or <b>0917-899-8727</b>, or emergency services at <b>911</b>.</p>
        </Section>
      </div>
    </>
  );
}
