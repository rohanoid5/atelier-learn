import React from "react";
import type { LearningMode } from "@atelier/schema";
import { MODE_IDS, MODE_META } from "../intake/modes";

export const SOURCE_CODE_URL = "https://github.com/rohanoid5/atelier-learn";

interface CreditedWork {
  title: string;
  by: string;
  detail: string;
  href?: string;
  /** False for an idea with no single publication to cite. */
  published?: boolean;
}

const MODE_CREDITS: Record<LearningMode, { idea: string; works: CreditedWork[] }> = {
  "real-world-practice": {
    idea: "Practise the real thing instead of a simplified stand-in for it.",
    works: [
      { title: "Ultralearning", by: "Scott H. Young", detail: "Book, 2019" },
    ],
  },
  "active-recall": {
    idea: "Try to remember something before you read it again, and mix topics while you do.",
    works: [
      {
        title: "Make It Stick: The Science of Successful Learning",
        by: "Peter C. Brown, Henry L. Roediger III and Mark A. McDaniel",
        detail: "Book, Harvard University Press, 2014",
        href: "https://doi.org/10.4159/9780674419377",
      },
      {
        title: "Test-Enhanced Learning",
        by: "Henry L. Roediger III and Jeffrey D. Karpicke",
        detail: "Psychological Science, 2006",
        href: "https://doi.org/10.1111/j.1467-9280.2006.01693.x",
      },
    ],
  },
  "deliberate-practice": {
    idea: "Work on the part you find hard, get feedback straight away, and try again.",
    works: [
      {
        title: "Peak: Secrets from the New Science of Expertise",
        by: "Anders Ericsson and Robert Pool",
        detail: "Book, 2016",
      },
      {
        title: "The Role of Deliberate Practice in the Acquisition of Expert Performance",
        by: "K. Anders Ericsson, Ralf Krampe and Clemens Tesch-Römer",
        detail: "Psychological Review, 1993",
        href: "https://doi.org/10.1037/0033-295X.100.3.363",
      },
    ],
  },
  explorable: {
    idea: "Change a number in the text and watch the picture respond. Words and pictures together stick better than either alone.",
    works: [
      {
        title: "Explorable Explanations",
        by: "Bret Victor",
        detail: "Essay, 2011",
        href: "https://worrydream.com/ExplorableExplanations/",
      },
      {
        title: "Mental Representations: A Dual Coding Approach",
        by: "Allan Paivio",
        detail: "Book, Oxford University Press, 1990",
        href: "https://doi.org/10.1093/acprof:oso/9780195066661.001.0001",
      },
    ],
  },
  "teach-back": {
    idea: "Explain it to someone who keeps asking why. The gaps show up quickly.",
    works: [
      { title: "A Mind for Numbers", by: "Barbara Oakley", detail: "Book, 2014" },
      {
        title: "Learning by explaining in plain words",
        by: "Richard Feynman",
        detail: "A study method widely associated with his teaching",
        published: false,
      },
    ],
  },
  "skip-what-you-know": {
    idea: "Check what someone already knows first, then spend the time on the rest.",
    works: [
      {
        title: "The 2 Sigma Problem",
        by: "Benjamin S. Bloom",
        detail: "Educational Researcher, 1984",
        href: "https://doi.org/10.3102/0013189X013006004",
      },
    ],
  },
};

const OTHER_CREDITS: ReadonlyArray<{ label: string; idea: string; works: CreditedWork[] }> = [
  {
    label: "Worked examples",
    idea: "Study a full solution one step at a time before solving one yourself.",
    works: [
      {
        title:
          "The Use of Worked Examples as a Substitute for Problem Solving in Learning Algebra",
        by: "John Sweller and Graham A. Cooper",
        detail: "Cognition and Instruction, 1985",
        href: "https://doi.org/10.1207/s1532690xci0201_3",
      },
    ],
  },
  {
    label: "Spaced review",
    idea: "Come back to a lesson after a gap. The 3, 7 and 21 day gaps are our own choice.",
    works: [
      {
        title: "Distributed Practice in Verbal Recall Tasks",
        by: "Nicholas J. Cepeda, Harold Pashler, Edward Vul, John T. Wixted and Doug Rohrer",
        detail: "Psychological Bulletin, 2006",
        href: "https://doi.org/10.1037/0033-2909.132.3.354",
      },
    ],
  },
];

function CreditEntry({
  label,
  idea,
  works,
}: {
  label: string;
  idea: string;
  works: CreditedWork[];
}) {
  return (
    <li className="al-credits__entry">
      <h3 className="al-credits__label">{label}</h3>
      <div className="al-credits__body">
        <p className="al-credits__idea">{idea}</p>
        <ul className="al-credits__works">
          {works.map((work) => (
            <li key={work.title}>
              <cite
                className="al-credits__title"
                data-published={work.published === false ? "false" : "true"}
              >
                {work.href ? (
                  <a className="al-text-link" href={work.href} target="_blank" rel="noreferrer noopener">
                    {work.title}
                  </a>
                ) : (
                  work.title
                )}
              </cite>
              <span className="al-credits__by">{work.by}</span>
              <span className="al-credits__detail">{work.detail}</span>
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}

export function CreditsPage() {
  return (
    <main className="al-home" aria-labelledby="credits-title">
      <header className="al-intake__masthead">
        <span className="al-intake__kicker">Atelier Learn · Credits</span>
        <h1 id="credits-title" className="al-intake__title">
          The people behind the ideas
        </h1>
        <p className="al-intake__lede">
          We didn’t invent the teaching methods in this app. They come from
          researchers and writers who spent years working out how people learn.
          If one of them helps you, go and read the original.
        </p>
      </header>

      <section className="al-intake__section" aria-labelledby="credits-modes">
        <h2 id="credits-modes" className="al-intake__h2">
          Learning modes
        </h2>
        <ul className="al-credits__list">
          {MODE_IDS.map((id) => (
            <CreditEntry key={id} label={MODE_META[id].label} {...MODE_CREDITS[id]} />
          ))}
        </ul>
      </section>

      <section className="al-intake__section" aria-labelledby="credits-other">
        <h2 id="credits-other" className="al-intake__h2">
          Elsewhere in the app
        </h2>
        <ul className="al-credits__list">
          {OTHER_CREDITS.map((entry) => (
            <CreditEntry key={entry.label} {...entry} />
          ))}
        </ul>
      </section>

      <section className="al-intake__section" aria-labelledby="credits-independent">
        <h2 id="credits-independent" className="al-intake__h2">
          Not affiliated
        </h2>
        <p className="al-intake__para">
          Atelier Learn is an independent project. The authors and publishers
          listed here have not reviewed, sponsored or endorsed it. Titles and
          names belong to their owners.
        </p>
      </section>

      <section className="al-intake__section" aria-labelledby="credits-licence">
        <h2 id="credits-licence" className="al-intake__h2">
          Licence and source code
        </h2>
        <p className="al-intake__para">
          Copyright © 2026 Rohan Dey. Atelier Learn is free software under the{" "}
          <a
            className="al-text-link"
            href="https://www.gnu.org/licenses/agpl-3.0.html"
            target="_blank"
            rel="noreferrer noopener"
          >
            GNU Affero General Public License, version 3
          </a>
          . It comes with no warranty. You can read, change and share the{" "}
          <a
            className="al-text-link"
            href={SOURCE_CODE_URL}
            target="_blank"
            rel="noreferrer noopener"
          >
            source code
          </a>{" "}
          under that licence.
        </p>
      </section>
    </main>
  );
}
