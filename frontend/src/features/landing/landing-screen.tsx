"use client";

import { Check, CircleQuestionMark, Plus, Pointer } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";

import { AppHeader } from "@/components/app-header";
import { SiteFooter } from "@/components/site-footer";
import { RippleOrb } from "@/components/ui/ripple-orb";
import { useI18n } from "@/lib/i18n";
import { isJoinCodeComplete, normalizeJoinCode } from "@/lib/utils";

import { landingCopy } from "./landing-copy";
import { StudentScreenPreview } from "./student-screen-preview";
import styles from "./landing.module.css";

/** Step two: the real signal button in miniature, a finger on it, and the signal leaving as rings. */
function TapVisual() {
  return (
    <div className={styles.tapVisual}>
      <span className={styles.tapRing} />
      <span className={styles.tapRing} />
      <span className={styles.tapDisc}><CircleQuestionMark strokeWidth={1.9} /></span>
      <Pointer className={styles.tapFinger} strokeWidth={1.8} />
    </div>
  );
}

function ConversationSketch() {
  return (
    <svg className={styles.heroSketch} viewBox="0 0 320 106" fill="none" aria-hidden="true">
      <path d="M18 21C14 8 36 4 60 7L101 11C121 13 124 24 120 45C117 62 98 63 79 61L60 77L60 59C28 58 13 51 18 21Z" fill="var(--background)" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M58 26C62 15 80 19 80 28C80 37 67 34 67 43M67 49V51" stroke="var(--primary)" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M137 48C166 84 204 81 223 54" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="5 7" />
      <path d="M242 23C256 15 279 17 288 29C302 46 293 68 278 73C260 79 239 69 235 52C232 40 232 30 242 23Z" fill="var(--surface)" stroke="currentColor" strokeWidth="2" />
      <path d="M250 41L251 45M271 40L272 44M251 55C260 65 272 58 276 52" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M120 7L124 1M131 15L140 12" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function LandingScreen() {
  const { locale, t } = useI18n();
  const copy = landingCopy[locale];
  const router = useRouter();
  const [code, setCode] = useState("");
  const [hasCodeError, setHasCodeError] = useState(false);
  const [demoActive, setDemoActive] = useState(false);
  const codeInput = useRef<HTMLInputElement>(null);

  function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizeJoinCode(code);
    if (!isJoinCodeComplete(normalized)) {
      setHasCodeError(true);
      codeInput.current?.focus();
      return;
    }
    setHasCodeError(false);
    router.push(`/join/${normalized}`);
  }

  function focusJoin() {
    requestAnimationFrame(() => {
      codeInput.current?.focus({ preventScroll: true });
    });
  }


  return (
    <div className={styles.page}>
      <AppHeader variant="public" current="home" />

      <main id="main">
        <div className={styles.atmosphere}>
        <section className={`${styles.container} ${styles.hero}`} aria-labelledby="hero-title">
          <div id="join" className={styles.joinCard} role="region" aria-labelledby="join-title">
            <div className={styles.joinCardHeader}>
              <svg className={styles.joinIcon} viewBox="0 0 56 56" fill="none" aria-hidden="true">
                <path d="M10 10L45 7L49 40L14 45Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                <path d="M18 19L37 17M20 26L39 24M21 34L31 33M6 20L8 48L39 51" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              {/* Not a heading: the card comes before the h1 in reading order, and the region already carries this name. */}
              <p id="join-title" className={styles.joinTitle}>{copy.join.title}</p>
            </div>
            <form onSubmit={handleJoin} noValidate className={styles.joinForm}>
              <label className={styles.joinLabel} htmlFor="lecture-code">{copy.join.label}</label>
              <input
                ref={codeInput} id="lecture-code" name="code" value={code}
                onChange={(event) => { setCode(normalizeJoinCode(event.target.value)); setHasCodeError(false); }}
                placeholder={copy.join.placeholder} autoComplete="off" autoCapitalize="characters"
                spellCheck={false} maxLength={6} aria-invalid={hasCodeError}
                aria-describedby={hasCodeError ? "code-error" : "code-hint"}
              />
              <p id="code-hint" className={styles.joinHint}>{copy.join.hint}</p>
              {hasCodeError && <p id="code-error" role="alert" className={styles.joinError}>{t("join.invalid.body")}</p>}
              <button type="submit">{copy.join.button}</button>
            </form>
            <p className={styles.joinHelp}>{copy.join.helper}</p>
            <div className={styles.teacherEntry}>
              <span>{copy.join.teacherPrompt}</span>
              <Link href="/login">{copy.hero.teacherCta}</Link>
            </div>
          </div>
          <div className={styles.heroCopy}>
            <h1 id="hero-title">{copy.hero.title} <span>{copy.hero.accent}<svg className={styles.underline} viewBox="0 0 430 17" fill="none" preserveAspectRatio="none" aria-hidden="true"><path d="M3 11C115 0 274 4 426 8M10 15C155 5 315 9 402 12" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg></span></h1>
            <p className={styles.heroBody}>{copy.hero.body}</p>
            <ul className={styles.heroChips}>{copy.hero.chips.map((chip) => <li key={chip}><Check size={16} aria-hidden="true" />{chip}</li>)}</ul>
            <ConversationSketch />
          </div>
        </section>

        <section className={`${styles.container} ${styles.demoSection}`}>
          <div className={styles.demoIntro}>
            <h2>{copy.statement.title}</h2>
            <p>{copy.statement.body}</p>
          </div>
          <figure className={styles.demo}>
            <div className={styles.demoHeading}><span>{copy.demo.label}</span><span>DärisAI</span></div>
            <div className={styles.lectureWindow}>
              <div className={styles.lectureHeader}>
                <span>{copy.demo.teacher}</span>
                <span className={styles.demoTime}>18:24</span>
              </div>
              <div className={styles.lectureBody}>
                <p className={styles.course}>{copy.demo.course}</p>
                <h2>{copy.demo.topic}</h2>
                <div className={styles.chartCaption}><span>{t("landing.illustration.room")}</span><span>{copy.demo.timer}</span></div>
                {/* The lecturer's real orb, the same component as the live screen: the example tap moves it.
                    Hidden from assistive tech: the status line below says the same in words, without the
                    live screen's "updated live" note, which would be false for an example. */}
                <div className={styles.demoOrb} aria-hidden="true">
                  <RippleOrb
                    state={demoActive ? "cluster" : "rising"}
                    availability="ok"
                    intensity={demoActive ? 0.9 : 0.3}
                    statusLabel={demoActive ? "cluster" : "rising"}
                    size="md"
                    showLabel={false}
                  />
                </div>
                <p className={`${styles.roomStatus} ${demoActive ? styles.roomStatusActive : ""}`} aria-live="polite">
                  <span aria-hidden="true" className={styles.statusMark} />
                  {demoActive ? copy.demo.after : t("ripple.rising")}
                </p>
              </div>
            </div>
            <StudentScreenPreview
              course={copy.demo.course}
              topic={copy.demo.topic}
              label={copy.demo.student}
              describedBy="demo-caption"
              onActiveChange={setDemoActive}
            />
            <figcaption id="demo-caption">{copy.demo.caption}</figcaption>
          </figure>
        </section>
        </div>

        <section id="how" className={`${styles.container} ${styles.process}`}>
          <h2>{copy.process.title}</h2>
          <div className={styles.steps}>
            {copy.process.steps.map((step, index) => (
              <article key={step.title}>
                <div className={styles.stepVisual} aria-hidden="true">
                  {index === 0 ? <div className={styles.codeVisual}>{"ABC123".split("").map((char) => <span key={char}>{char}</span>)}</div>
                    : index === 1 ? <TapVisual />
                      // Step three: the lecturer's real Ripple orb, the one on the live screen, shown small.
                      : <div className={styles.orbVisual}><RippleOrb state="cluster" availability="ok" intensity={0.75} statusLabel="cluster" size="md" showLabel={false} /></div>}
                </div>
                <h3>{step.title}</h3><p>{step.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={styles.roles}>
          <div className={`${styles.container} ${styles.rolesGrid}`}>
            <article id="students" className={styles.studentRole}>
              <h2>{copy.roles.studentTitle}</h2>
              <p className={styles.roleBody}>{copy.roles.studentBody}</p>
              <ul>{copy.roles.studentPoints.map((point) => <li key={point}><Check size={17} aria-hidden="true" />{point}</li>)}</ul>
              <a href="#join" onClick={focusJoin} className={styles.textLink}>{copy.hero.studentCta}</a>
            </article>
            <article id="teachers" className={styles.teacherRole}>
              <h2>{copy.roles.teacherTitle}</h2>
              <p className={styles.roleBody}>{copy.roles.teacherBody}</p>
              <ul>{copy.roles.teacherPoints.map((point) => <li key={point}><Check size={17} aria-hidden="true" />{point}</li>)}</ul>
              <Link href="/login" className={styles.textLink}>{copy.hero.teacherCta}</Link>
            </article>
          </div>
        </section>

        <section id="questions" className={`${styles.container} ${styles.faq}`}>
          <div className={styles.faqAside}>
            <h2>{copy.faq.title}</h2>
            {/* The numbers come from the product's own settings: code length, signal cooldown,
                the smallest group the lecturer sees, and the identity fields a signal carries. */}
            <dl className={styles.faqFacts}>
              {copy.faq.facts.map((fact) => (
                <div key={fact.value}>
                  <dt>{fact.value}</dt>
                  <dd>{fact.label}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>{copy.faq.items.map((item, index) => (
            <details key={item.question} open={index === 0}>
              <summary>{item.question}<Plus size={20} aria-hidden="true" /></summary>
              <p>{item.answer}</p>
            </details>
          ))}</div>
        </section>

        <section className={styles.closing}>
          <div className={`${styles.container} ${styles.closingInner}`}>
            <div><h2>{copy.closing.title}</h2><p>{copy.closing.body}</p></div>
            {/* One action: lecturers already have their login in the header and in the roles section. */}
            <a href="#join" onClick={focusJoin} className={styles.lightButton}>{copy.closing.studentCta}</a>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
