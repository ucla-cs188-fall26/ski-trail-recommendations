import { useState } from 'react';
import styles from '../layouts/Page.module.css';
import safety from './Safety.module.css';

export const SKI_PATROL_PHONE = '(760) 934-0611';
const SKI_PATROL_TEL = 'tel:+17609340611';
export const PARTNER_URL = 'https://www.seakersunco.com';
export const PARTNER_CODE = 'TRAILWISE';

function CopyCodeButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked; the code is still shown on screen to type in.
    }
  };
  return (
    <button type="button" className={safety.copy} onClick={copy} aria-label={`Copy code ${code}`}>
      {copied ? 'Copied!' : 'Copy'}
    </button>
  );
}

/** Mountain safety: ski patrol contact and sun safety, with our community partner. */
export function Safety() {
  return (
    <>
      <header className={styles.hero}>
        <h1>Mountain safety</h1>
        <p className={styles.heroSub}>Who to call and how to stay safe out there.</p>
      </header>
      <div className={styles.body}>
        <section className={styles.panel} aria-labelledby="patrol-heading">
          <h2 id="patrol-heading">Mammoth Mountain Ski Patrol</h2>
          <p>If you or someone near you is hurt or in trouble on the mountain, call ski patrol.</p>
          <a className={safety.call} href={SKI_PATROL_TEL}>
            <span aria-hidden="true">📞</span> Call {SKI_PATROL_PHONE}
          </a>
          <ul className={safety.tips}>
            <li>Tell patrol your run name, the nearest lift or trail sign, and what happened.</li>
            <li>Mark the spot by crossing skis or planting a board upright in the snow, uphill of the injured person.</li>
            <li>Stay with the person until patrol arrives if it is safe to do so.</li>
            <li>For a life-threatening emergency, call 911.</li>
          </ul>
          <p className={styles.muted}>Tip: save this number in your phone before you head up.</p>
        </section>

        <section className={styles.panel} aria-labelledby="sun-heading">
          <h2 id="sun-heading">Sun safety</h2>
          <p>
            The sun is stronger at altitude, and snow reflects UV back up at you, so you can burn even on a cold or
            cloudy day.
          </p>
          <ul className={safety.tips}>
            <li>Protect exposed skin and lips before you go out, and reapply through the day.</li>
            <li>Wear goggles or sunglasses with UV protection.</li>
            <li>Drink water often. Dry mountain air dehydrates you quickly.</li>
          </ul>

          <aside className={safety.partner} aria-labelledby="partner-heading">
            <span className={safety.partnerBadge}>Community partner</span>
            <h3 id="partner-heading">Seaker Sun Co.</h3>
            <p>
              Seaker Sun Co. makes an all-natural sun balm designed to be safe for nature and for your skin, so you
              can protect yourself without leaving anything harmful behind on the mountain.
            </p>
            <div className={safety.codeRow}>
              <span>
                Use code <strong className={safety.code}>{PARTNER_CODE}</strong> for 10% off at checkout.
              </span>
              <CopyCodeButton code={PARTNER_CODE} />
            </div>
            <a className={styles.cta} href={PARTNER_URL} target="_blank" rel="noopener noreferrer">
              Shop seakersunco.com
            </a>
          </aside>
        </section>
      </div>
    </>
  );
}
